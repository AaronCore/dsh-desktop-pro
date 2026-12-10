/**
 * Package the macOS DMG via electron-builder, retrying transient hdiutil /
 * dmgbuild detach busy errors ("Resource busy") that can occur on macOS CI
 * runners when Spotlight or Finder briefly locks the mounted volume.
 *
 * Usage: node scripts/package-mac-dmg.mjs --arm64|--x64
 * @module desktop/scripts/package-mac-dmg
 */

import { execFile as execFileCallback, spawn } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { readdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { dump as dumpYaml, load as loadYaml } from 'js-yaml'

const execFile = promisify(execFileCallback)
const APP_DIR = fileURLToPath(new URL('..', import.meta.url))
const RELEASE_DIR = join(APP_DIR, 'release')
const MAX_ATTEMPTS = 3
const MAX_OUTPUT_CHARS = 65_536
const TRANSIENT_DMG_ERROR = /Unable to detach device cleanly|couldn't eject|Resource busy|hdiutil.*failed/i

if (process.platform !== 'darwin') {
  console.error('package-mac-dmg is macOS-only: dmgbuild and hdiutil only exist on darwin')
  process.exit(1)
}

function parseArch(argv) {
  const args = argv.filter(arg => arg !== '--')
  if (args.length !== 1 || (args[0] !== '--arm64' && args[0] !== '--x64')) {
    console.error('Usage: node scripts/package-mac-dmg.mjs --arm64|--x64')
    process.exit(1)
  }
  return args[0].slice(2)
}

function appendTail(current, chunk) {
  const next = current + chunk
  return next.length <= MAX_OUTPUT_CHARS ? next : next.slice(next.length - MAX_OUTPUT_CHARS)
}

async function cleanupBeforeRetry() {
  try {
    const volumes = await readdir('/Volumes')
    for (const entry of volumes) {
      if (!entry.startsWith('DSH Desktop Pro')) continue
      try {
        await execFile('hdiutil', ['detach', '-force', join('/Volumes', entry)])
      } catch {
        // Best-effort cleanup before retrying DMG assembly.
      }
    }
  } catch {
    // /Volumes listing failed; continue cleanup of partial DMG artifacts.
  }

  if (!existsSync(RELEASE_DIR)) return
  try {
    const entries = await readdir(RELEASE_DIR)
    for (const entry of entries) {
      if (!entry.endsWith('.dmg')) continue
      try {
        await rm(join(RELEASE_DIR, entry), { force: true })
      } catch {
        // Best-effort cleanup of partial DMG artifact.
      }
    }
  } catch {
    // Ignore release directory read errors before retry.
  }
}

async function runBuilder(builderBin, arch) {
  const args = ['--mac', 'dmg', `--${arch}`, '--publish', 'never']
  let tempConfigPath
  if (arch === 'arm64') {
    const armRuntimeDir = join(APP_DIR, '.agent-runtime', 'mac-arm64')
    const hasZip = existsSync(armRuntimeDir) && (await readdir(armRuntimeDir)).some(f => f.endsWith('.zip'))
    if (hasZip) {
      const baseConfig = loadYaml(readFileSync(join(APP_DIR, 'electron-builder.yml'), 'utf8'))
      baseConfig.mac ??= {}
      baseConfig.mac.extraResources = [
        ...(baseConfig.mac.extraResources ?? []),
        { from: '.agent-runtime/mac-arm64', to: 'agent-runtime', filter: ['*.zip'] },
      ]
      tempConfigPath = join(APP_DIR, '.agent-runtime', 'electron-builder.mac-arm64.yml')
      writeFileSync(tempConfigPath, dumpYaml(baseConfig))
      args.push('--config', tempConfigPath)
    }
  }
  try {
    return await new Promise((resolve) => {
      const child = spawn(builderBin, args, {
        cwd: APP_DIR,
        env: process.env,
        stdio: ['inherit', 'pipe', 'pipe'],
      })
      let outputTail = ''
      child.stdout?.on('data', (chunk) => {
        process.stdout.write(chunk)
        outputTail = appendTail(outputTail, chunk.toString())
      })
      child.stderr?.on('data', (chunk) => {
        process.stderr.write(chunk)
        outputTail = appendTail(outputTail, chunk.toString())
      })
      child.once('error', (error) => {
        console.error('[package-mac-dmg] failed to start electron-builder:', error)
        resolve({ code: 1, outputTail })
      })
      child.once('close', (code) => {
        resolve({ code: code ?? 1, outputTail })
      })
    })
  } finally {
    if (tempConfigPath !== undefined) {
      await rm(tempConfigPath, { force: true }).catch(() => undefined)
    }
  }
}

const arch = parseArch(process.argv.slice(2))
const builderBin = join(APP_DIR, 'node_modules', '.bin', 'electron-builder')

for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
  const { code, outputTail } = await runBuilder(builderBin, arch)
  if (code === 0) process.exit(0)
  if (attempt === MAX_ATTEMPTS || !TRANSIENT_DMG_ERROR.test(outputTail)) {
    process.exit(code || 1)
  }
  const delaySec = attempt * 5
  console.warn(`[package-mac-dmg] transient hdiutil/dmgbuild busy failure (attempt ${attempt}/${MAX_ATTEMPTS}); retrying in ${delaySec}s...`)
  await cleanupBeforeRetry()
  await new Promise(resolve => setTimeout(resolve, delaySec * 1_000))
}
