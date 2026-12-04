/**
 * End-to-end boot check against the pinned DSH runtime:
 * launches `dsh web --patch <overlay> --port 0 --no-open` in a disposable DSH_HOME,
 * confirms `window.__DSH_BOOT__` includes `@dsh-desktop-pro/workbench-plugin` and its
 * `/plugins/` client bundle serves HTTP 200, and asserts the user's profile files
 * (`package.json`, `cordis.patch.yml`) remain untouched.
 * @module desktop/scripts/check-workbench-boot
 */

import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const APP_DIR = fileURLToPath(new URL('..', import.meta.url))
const MODULES = join(APP_DIR, '.runtime', 'node_modules')
const DSH_ANCHOR = join(MODULES, '@deepseek-ai', 'dsh', 'package.json')
const DSH_BIN = join(dirname(DSH_ANCHOR), 'lib', 'bin.js')
const LAUNCHER = join(APP_DIR, '.build', 'runtime-launcher.mjs')
const WORKBENCH_ENTRY = join(APP_DIR, '.build', 'workbench-plugin', 'lib', 'index.js')

assert.ok(existsSync(DSH_BIN), 'run npm run prepare:runtime first')
assert.ok(existsSync(LAUNCHER), 'run npm run build first')
assert.ok(existsSync(WORKBENCH_ENTRY), 'run npm run build first')

const temp = mkdtempSync(join(tmpdir(), 'dsh-workbench-boot-'))
const helperOut = join(temp, 'helpers.mjs')
await build({
  stdin: {
    contents: [
      `export * from ${JSON.stringify(join(APP_DIR, 'src', 'main', 'workbench-plugin.ts'))};`,
      `export * from ${JSON.stringify(join(APP_DIR, 'src', 'main', 'dsh-browser-session.ts'))};`,
      `export * from ${JSON.stringify(join(APP_DIR, 'src', 'main', 'local-web-port.ts'))};`,
      `export * from ${JSON.stringify(join(APP_DIR, 'src', 'main', 'process-tree.ts'))};`,
    ].join('\n'),
    resolveDir: APP_DIR,
    loader: 'ts',
  },
  bundle: true,
  platform: 'node',
  format: 'esm',
  outfile: helperOut,
  logLevel: 'silent',
})

const {
  writeWorkbenchOverlayPatch,
  createDshBrowserSessionCookie,
  webSpawnArgs,
  killProcessTree,
  WORKBENCH_PLUGIN_PACKAGE,
} = await import(pathToFileURL(helperOut).href)

const dshHome = join(temp, 'dsh-home')
const clientHome = join(temp, 'client-home')
mkdirSync(dshHome, { recursive: true })
mkdirSync(clientHome, { recursive: true })

const overlayPath = writeWorkbenchOverlayPatch(clientHome, WORKBENCH_ENTRY)
const spawnArgs = webSpawnArgs(0, true, [overlayPath])

const detached = process.platform !== 'win32'
const child = spawn(process.execPath, [LAUNCHER, ...spawnArgs], {
  cwd: dshHome,
  env: {
    ...process.env,
    DSH_HOME: dshHome,
    DSH_DESKTOP_RUNTIME_ENTRY: DSH_BIN,
  },
  stdio: ['ignore', 'pipe', 'pipe'],
  windowsHide: true,
  detached,
})

let stdoutBuf = ''
let stderrBuf = ''
let readyUrl
let readyResolve
let readyReject
const readyPromise = new Promise((resolve, reject) => {
  readyResolve = resolve
  readyReject = reject
})

const timer = setTimeout(() => {
  readyReject(new Error('Timed out waiting for dsh web readiness.\nstdout:\n' + stdoutBuf + '\nstderr:\n' + stderrBuf))
}, 45_000)
timer.unref()

child.stdout.setEncoding('utf8')
child.stdout.on('data', (chunk) => {
  stdoutBuf += chunk
  for (const line of stdoutBuf.split(/\r?\n/)) {
    const m = /^dsh web:\s+(https?:\/\/\S+)/.exec(line.trim())
    if (m?.[1] !== undefined && readyUrl === undefined) {
      readyUrl = m[1]
      clearTimeout(timer)
      readyResolve(readyUrl)
    }
  }
})
child.stderr.setEncoding('utf8')
child.stderr.on('data', (chunk) => { stderrBuf += chunk })
child.on('exit', (code, signal) => {
  if (readyUrl === undefined) {
    clearTimeout(timer)
    readyReject(new Error(`dsh web exited before readiness (${String(code)}/${String(signal)}).\nstdout:\n${stdoutBuf}\nstderr:\n${stderrBuf}`))
  }
})

try {
  const baseUrl = await readyPromise
  const cookie = createDshBrowserSessionCookie(dshHome, baseUrl)
  assert.ok(cookie !== undefined, 'expected native browser-session cookie in DSH_HOME/.credentials.yaml')

  const headers = { cookie: cookie.header }
  const htmlRes = await fetch(baseUrl, { headers })
  assert.equal(htmlRes.status, 200)
  const html = await htmlRes.text()

  const bootMatch = /globalThis\["__DSH_BOOT__"\]\s*=\s*(\{[\s\S]*?\})\s*(?:;|<\/script>)/.exec(html)
  assert.ok(bootMatch !== null, 'HTML did not contain window.__DSH_BOOT__')
  const bootGraph = JSON.parse(bootMatch[1].replaceAll('\\u003c', '<'))
  const entry = bootGraph.entries.find(item => item.id === WORKBENCH_PLUGIN_PACKAGE)
  assert.ok(entry !== undefined, `boot graph missing ${WORKBENCH_PLUGIN_PACKAGE}`)
  assert.ok(typeof entry.url === 'string' && entry.url.length > 0)

  const bundleUrl = new URL(entry.url, baseUrl).href
  const bundleRes = await fetch(bundleUrl, { headers })
  assert.equal(bundleRes.status, 200, `expected HTTP 200 for ${bundleUrl}`)
  const bundleJs = await bundleRes.text()
  assert.ok(bundleJs.includes(WORKBENCH_PLUGIN_PACKAGE), 'served client bundle carries plugin package id')

  const profileManifest = readFileSync(join(dshHome, 'profiles', 'web', 'package.json'), 'utf8')
  assert.equal(profileManifest.includes('workbench-plugin'), false, 'user profile package.json must remain clean')
  const profilePatchPath = join(dshHome, 'profiles', 'web', 'cordis.patch.yml')
  if (existsSync(profilePatchPath)) {
    const patchText = readFileSync(profilePatchPath, 'utf8')
    assert.equal(patchText.includes('workbench-plugin'), false, 'user cordis.patch.yml must remain clean')
  }

  console.log('✓ dsh web --patch booted with @dsh-desktop-pro/workbench-plugin, served client.js, and kept user profile untouched')
} finally {
  await killProcessTree(child, detached)
  await new Promise((resolve) => {
    const done = () => resolve()
    if (child.exitCode !== null || child.signalCode !== null) {
      done()
      return
    }
    child.once('exit', done)
    setTimeout(done, 3000).unref()
  })
  rmSync(temp, { recursive: true, force: true })
}
