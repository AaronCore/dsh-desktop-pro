#!/usr/bin/env node
/**
 * Download and hash-verify the pinned offline Agent runtime zip for the target
 * desktop build platform, placing it under `.agent-runtime/<platform>/`.
 *
 * When `pin.json` has no published sha256 for the platform yet (e.g. local dev
 * or before the first runtime release is cut), exits cleanly without failing
 * unless `--require` is passed.
 *
 * Usage:
 *   node scripts/prepare-agent-runtime.mjs --platform win-x64|mac-arm64 [--require]
 *
 * @module desktop/scripts/prepare-agent-runtime
 */

import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream, existsSync } from 'node:fs'
import { copyFile, mkdir, readdir, rm } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadPinManifest } from '../src/main/agent-runtime.ts'

const APP_DIR = fileURLToPath(new URL('..', import.meta.url))
const PIN_PATH = join(APP_DIR, 'runtime-packs', 'agent', 'pin.json')
const OUT_ROOT = join(APP_DIR, '.agent-runtime')
const CACHE_ROOT = join(APP_DIR, '.agent-runtime-cache')

const args = process.argv.slice(2)
const platIdx = args.indexOf('--platform')
const platform = platIdx !== -1 ? args[platIdx + 1] : undefined
const required = args.includes('--require')

if (platform !== 'win-x64' && platform !== 'mac-arm64') {
  console.error('Usage: node scripts/prepare-agent-runtime.mjs --platform win-x64|mac-arm64 [--require]')
  process.exit(1)
}

const pin = loadPinManifest(PIN_PATH)
if (pin === undefined) {
  console.error(`Invalid or missing ${PIN_PATH}`)
  process.exit(1)
}

const outDir = join(OUT_ROOT, platform)
await mkdir(outDir, { recursive: true })
for (const existing of await readdir(outDir)) {
  if (existing.endsWith('.zip')) await rm(join(outDir, existing), { force: true })
}

const pkg = pin.packages[platform]
if (pkg === undefined || pkg.sha256 === '' || !/^[0-9a-f]{64}$/i.test(pkg.sha256)) {
  const msg = `[prepare-agent-runtime] ${platform}: no published zip SHA-256 pinned in runtime-packs/agent/pin.json; building without bundled Python runtime`
  if (required) {
    console.error(msg)
    process.exit(1)
  }
  console.log(msg)
  process.exit(0)
}

async function sha256(file) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(file)) hash.update(chunk)
  return hash.digest('hex')
}

const expectedSha = pkg.sha256.toLowerCase()
const destZip = join(outDir, pkg.fileName)
await mkdir(CACHE_ROOT, { recursive: true })
const cachedZip = join(CACHE_ROOT, `${expectedSha}-${pkg.fileName}`)

if (existsSync(cachedZip) && (await sha256(cachedZip)) === expectedSha) {
  await copyFile(cachedZip, destZip)
  console.log(`✓ Reused cached Agent runtime pack for ${platform}: ${pkg.fileName}`)
  process.exit(0)
}

const repo = process.env.GH_REPO || process.env.GITHUB_REPOSITORY || 'bruc3van/dsh-desktop-pro'
const url = process.env.DSH_AGENT_RUNTIME_BASE_URL
  ? `${process.env.DSH_AGENT_RUNTIME_BASE_URL.replace(/\/+$/, '')}/${pkg.fileName}`
  : `https://github.com/${repo}/releases/download/${encodeURIComponent(pin.releaseTag)}/${encodeURIComponent(pkg.fileName)}`

console.log(`[prepare-agent-runtime] downloading ${url}`)
const res = await fetch(url, { redirect: 'follow' })
if (!res.ok || res.body === null) {
  throw new Error(`Failed to download ${url}: HTTP ${String(res.status)}`)
}

const tmpZip = resolve(cachedZip + '.' + String(process.pid) + '.tmp')
const out = createWriteStream(tmpZip)
const hash = createHash('sha256')
try {
  for await (const chunk of res.body) {
    const buf = Buffer.from(chunk)
    hash.update(buf)
    if (!out.write(buf)) await new Promise(r => out.once('drain', r))
  }
  await new Promise((r, rej) => { out.once('error', rej); out.end(r) })
  const actualSha = hash.digest('hex')
  if (actualSha !== expectedSha) {
    throw new Error(`Downloaded ${pkg.fileName} SHA-256 mismatch: expected ${expectedSha}, got ${actualSha}`)
  }
  await copyFile(tmpZip, cachedZip)
  await copyFile(cachedZip, destZip)
  console.log(`✓ Prepared Agent runtime pack for ${platform}: ${destZip}`)
} finally {
  await rm(tmpZip, { force: true }).catch(() => undefined)
}
