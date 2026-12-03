/** Settings read diagnostics must explain corruption without echoing file contents. */
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const home = mkdtempSync(join(tmpdir(), 'dsh-client-settings-'))
const originalWarn = console.warn
try {
  const outfile = join(home, 'store.mjs')
  await build({ entryPoints: ['src/main/client-settings.ts'], bundle: true, platform: 'node', format: 'esm', outfile })
  const { createClientSettingsStore } = await import(pathToFileURL(outfile).href)
  const store = createClientSettingsStore(home)
  const warnings = []
  console.warn = (...parts) => { warnings.push(parts.join(' ')) }
  assert.deepEqual(store.loadSettings(), {})
  assert.equal(warnings.length, 0, 'first launch is not an error')
  const file = join(home, 'settings.json')
  writeFileSync(file, '{"serverUrl":"DO_NOT_LOG_FIXTURE_CONTENT",')
  assert.deepEqual(store.loadSettings(), {})
  store.loadSettings()
  assert.equal(warnings.length, 1, 'polling does not flood diagnostics')
  assert.match(warnings[0], /invalid JSON/)
  assert.ok(!warnings[0].includes('DO_NOT_LOG_FIXTURE_CONTENT'))
  assert.ok(!warnings[0].includes(home))
  writeFileSync(file, '{"connectionMode":"connect","serverUrl":"http://localhost:1234"}')
  assert.equal(store.loadSettings().connectionMode, 'connect')
  store.patchSettings({ updateDismissedVersion: '1.2.3' })
  assert.equal(store.loadSettings().serverUrl, 'http://localhost:1234')
  rmSync(file)
  mkdirSync(file)
  assert.deepEqual(store.loadSettings(), {})
  assert.equal(warnings.length, 2, 'a later failure after recovery is reported')
  assert.match(warnings[1], /read failed/)

  // FIX-022: DeepSeek API key validation against local mock /models endpoint (never real API).
  const { createServer } = await import('node:http')
  const keyCheckOut = join(home, 'deepseek-key-check.mjs')
  await build({ entryPoints: ['src/main/deepseek-key-check.ts'], bundle: true, platform: 'node', format: 'esm', outfile: keyCheckOut })
  const { validateDeepSeekApiKey } = await import(pathToFileURL(keyCheckOut).href)
  const mockApi = createServer((req, res) => {
    if (req.url === '/models' && req.headers.authorization === 'Bearer sk-valid-fixture') {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end('{"data":[{"id":"deepseek-chat"}]}')
      return
    }
    res.writeHead(401, { 'content-type': 'application/json' })
    res.end('{"error":{"message":"Authentication Fails"}}')
  })
  await new Promise((resolve, reject) => { mockApi.once('error', reject); mockApi.listen(0, '127.0.0.1', resolve) })
  try {
    const apiBase = 'http://127.0.0.1:' + String(mockApi.address().port)
    assert.deepEqual(await validateDeepSeekApiKey('sk-wrong-fixture', apiBase, 2000), { status: 'invalid', httpStatus: 401 })
    assert.deepEqual(await validateDeepSeekApiKey('sk-valid-fixture', apiBase, 2000), { status: 'valid', httpStatus: 200 })
    assert.deepEqual(await validateDeepSeekApiKey('sk-any', 'http://127.0.0.1:1', 300), { status: 'unknown' })
  } finally {
    mockApi.closeAllConnections()
    await new Promise(resolve => mockApi.close(resolve))
  }
} finally {
  console.warn = originalWarn
  rmSync(home, { recursive: true, force: true })
}
console.log('client-settings: PASS (quiet first launch, bounded diagnostics, no content leakage, recovery)')
