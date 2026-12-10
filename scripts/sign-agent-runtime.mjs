#!/usr/bin/env node
/**
 * Sign, verify, or generate Ed25519 keys for offline Agent runtime manifests and zips.
 *
 * Usage:
 *   node scripts/sign-agent-runtime.mjs generate <outDir>
 *   node scripts/sign-agent-runtime.mjs sign <manifest.json|pack.zip> --key <pemPath|env:VAR> [--out <path>]
 *   node scripts/sign-agent-runtime.mjs verify <manifest.json|pack.zip> [--keys <publicKeyJsonPath>]
 *
 * @module desktop/scripts/sign-agent-runtime
 */

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  generateOrganizationKey,
  isSignedDocument,
  signDocument,
  verifyDocument,
} from '@dsh-desktop-pro/protocol'
import { openZipArchive, createZipArchive } from '../src/main/agent-runtime-zip.ts'
import { AGENT_RUNTIME_PUBLIC_KEYS } from '../src/main/agent-runtime-keys.ts'

const MAX_MANIFEST_BYTES = 16 * 1024 * 1024

function usage() {
  console.error([
    'Usage:',
    '  node scripts/sign-agent-runtime.mjs generate <outDir>',
    '  node scripts/sign-agent-runtime.mjs sign <manifest.json|pack.zip> --key <pemPath|env:VAR> [--out <path>]',
    '  node scripts/sign-agent-runtime.mjs verify <manifest.json|pack.zip> [--keys <publicKeyJsonPath>]',
  ].join('\n'))
  process.exit(1)
}

function parseFlag(args, flag) {
  const idx = args.indexOf(flag)
  if (idx === -1) return undefined
  const val = args[idx + 1]
  if (val === undefined || val.startsWith('--')) {
    console.error(`Missing value for ${flag}`)
    process.exit(1)
  }
  return val
}

function readPrivateKeyPem(spec) {
  if (spec.startsWith('env:')) {
    const name = spec.slice(4)
    const val = process.env[name]
    if (val === undefined || val.trim() === '') {
      throw new Error(`Environment variable ${name} is empty or unset`)
    }
    return val
  }
  return readFileSync(resolve(spec), 'utf8')
}

function readPublicKeys(keysPath) {
  if (keysPath === undefined) return AGENT_RUNTIME_PUBLIC_KEYS
  const raw = JSON.parse(readFileSync(resolve(keysPath), 'utf8'))
  if (Array.isArray(raw)) return raw
  if (raw !== null && typeof raw === 'object' && Array.isArray(raw.keys)) return raw.keys
  if (raw !== null && typeof raw === 'object' && typeof raw.keyId === 'string' && typeof raw.publicKey === 'string') {
    return [raw]
  }
  throw new Error('Invalid public keys JSON format')
}

async function signZipFile(zipPath, privateKeyPem, outPath) {
  const archive = await openZipArchive(zipPath)
  const writeEntries = []
  try {
    const manifestEntry = archive.entries.find(e => e.name === 'runtime.json')
    if (manifestEntry === undefined) throw new Error('ZIP does not contain runtime.json')
    const rawManifest = JSON.parse((await archive.readEntryBuffer(manifestEntry, MAX_MANIFEST_BYTES)).toString('utf8'))
    const payload = isSignedDocument(rawManifest) ? rawManifest.payload : rawManifest
    const signed = signDocument(payload, privateKeyPem)
    writeEntries.push({
      name: 'runtime.json',
      kind: 'file',
      data: Buffer.from(JSON.stringify(signed, null, 2) + '\n', 'utf8'),
      executable: false,
    })

    for (const entry of archive.entries) {
      if (entry.name === 'runtime.json' || entry.isDirectory) continue
      const buf = await archive.readEntryBuffer(entry, 512 * 1024 * 1024)
      if (entry.isSymlink) {
        writeEntries.push({
          name: entry.name,
          kind: 'symlink',
          target: buf.toString('utf8'),
        })
      } else {
        writeEntries.push({
          name: entry.name,
          kind: 'file',
          data: buf,
          executable: entry.executable,
        })
      }
    }
  } finally {
    await archive.close()
  }

  const target = resolve(outPath ?? zipPath)
  const tmp = target + '.' + String(process.pid) + '.signing.tmp'
  try {
    await createZipArchive(writeEntries, tmp)
    renameSync(tmp, target)
  } catch (err) {
    await rm(tmp, { force: true }).catch(() => undefined)
    throw err
  }
}

async function verifyZipFile(zipPath, keys) {
  const archive = await openZipArchive(zipPath)
  try {
    const manifestEntry = archive.entries.find(e => e.name === 'runtime.json')
    if (manifestEntry === undefined) throw new Error('ZIP does not contain runtime.json')
    const rawManifest = JSON.parse((await archive.readEntryBuffer(manifestEntry, MAX_MANIFEST_BYTES)).toString('utf8'))
    const res = verifyDocument(rawManifest, keys)
    if (!res.ok) throw new Error(`${res.path} ${res.reason}`)
    return { manifest: res.value, keyId: rawManifest.signature.keyId }
  } finally {
    await archive.close()
  }
}

const args = process.argv.slice(2)
const command = args[0]

if (command === 'generate') {
  const outDir = args[1]
  if (outDir === undefined) usage()
  const absDir = resolve(outDir)
  mkdirSync(absDir, { recursive: true })
  const privFile = join(absDir, 'agent-runtime-signing-key.pem')
  const pubFile = join(absDir, 'agent-runtime-public-key.json')
  if (existsSync(privFile)) {
    console.error(`Refusing to overwrite existing private key: ${privFile}`)
    process.exit(1)
  }
  const key = generateOrganizationKey()
  writeFileSync(privFile, key.privateKeyPem, { mode: 0o600 })
  writeFileSync(pubFile, JSON.stringify(key.record, null, 2) + '\n', { mode: 0o644 })
  console.log(`Generated Agent runtime signing key pair:\n  private: ${privFile}\n  public:  ${pubFile}\n  keyId:   ${key.record.keyId}`)
  process.exit(0)
}

if (command === 'sign') {
  const target = args[1]
  const keySpec = parseFlag(args, '--key')
  const outPath = parseFlag(args, '--out')
  if (target === undefined || keySpec === undefined) usage()
  const pem = readPrivateKeyPem(keySpec)
  const absTarget = resolve(target)
  if (absTarget.endsWith('.zip')) {
    await signZipFile(absTarget, pem, outPath)
    console.log(`✓ Signed runtime zip: ${outPath ?? absTarget}`)
  } else {
    const raw = JSON.parse(readFileSync(absTarget, 'utf8'))
    const payload = isSignedDocument(raw) ? raw.payload : raw
    const signed = signDocument(payload, pem)
    const dest = resolve(outPath ?? absTarget)
    mkdirSync(dirname(dest), { recursive: true })
    writeFileSync(dest, JSON.stringify(signed, null, 2) + '\n')
    console.log(`✓ Signed manifest (${signed.signature.keyId}): ${dest}`)
  }
  process.exit(0)
}

if (command === 'verify') {
  const target = args[1]
  const keysPath = parseFlag(args, '--keys')
  if (target === undefined) usage()
  const keys = readPublicKeys(keysPath)
  if (keys.length === 0) {
    console.error('No public keys configured in agent-runtime-keys.ts or --keys file')
    process.exit(1)
  }
  const absTarget = resolve(target)
  if (absTarget.endsWith('.zip')) {
    const { manifest, keyId } = await verifyZipFile(absTarget, keys)
    console.log(`✓ Verified runtime zip ${manifest.runtimeVersion} (${manifest.platform}) with key ${keyId}`)
  } else {
    const raw = JSON.parse(readFileSync(absTarget, 'utf8'))
    const res = verifyDocument(raw, keys)
    if (!res.ok) {
      console.error(`✗ Signature verification failed: ${res.path} ${res.reason}`)
      process.exit(1)
    }
    console.log(`✓ Verified manifest with key ${raw.signature.keyId}`)
  }
  process.exit(0)
}

void fileURLToPath(import.meta.url)
usage()
