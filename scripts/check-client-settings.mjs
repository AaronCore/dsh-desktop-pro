/** Settings read diagnostics must explain corruption without echoing file contents. */
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'

const home = mkdtempSync(join(tmpdir(), 'dsh-client-settings-'))
const originalWarn = console.warn
try {
  const outfile = join(home, 'store.mjs')
  await build({ entryPoints: ['src/main/client-settings.ts'], bundle: true, platform: 'node', format: 'esm', outfile })
  const { createClientSettingsStore, shouldShowOnboarding } = await import(pathToFileURL(outfile).href)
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

  // FIX-033: leave-organisation copy is consistent across settings surfaces and confirmation dialog.
  for (const file of ['src/main/preload/connection-card.ts', 'src/main/pages/settings-script.ts', 'src/main/index.ts']) {
    const content = readFileSync(file, 'utf8')
    assert.ok(!content.includes('解除组织关联'), file + ' still contains legacy copy 解除组织关联')
    assert.ok(content.includes('离开组织'), file + ' is missing unified copy 离开组织')
  }
  assert.match(readFileSync('src/main/index.ts', 'utf8'), /离开组织 ' \+ organization/)

  // Leaving an organisation resets onboardingCompleted to false so next launch opens the mode chooser.
  assert.equal(shouldShowOnboarding({ hasSettingsFile: false, enterpriseActive: false, joinable: true }), true, 'clean install shows onboarding')
  assert.equal(shouldShowOnboarding({ hasSettingsFile: true, onboardingCompleted: undefined, enterpriseActive: false, joinable: true }), false, 'existing personal install skips onboarding')
  assert.equal(shouldShowOnboarding({ hasSettingsFile: true, onboardingCompleted: true, enterpriseActive: false, joinable: true }), false, 'completed onboarding skips chooser')
  assert.equal(shouldShowOnboarding({ hasSettingsFile: true, onboardingCompleted: false, enterpriseActive: false, joinable: true }), true, 'leaving an organisation re-opens onboarding even when settings.json exists')
  assert.equal(shouldShowOnboarding({ hasSettingsFile: true, onboardingCompleted: false, enterpriseActive: true, joinable: false }), false, 'active enterprise mode skips onboarding')
  assert.equal(shouldShowOnboarding({ hasSettingsFile: true, onboardingCompleted: false, enterpriseActive: false, joinable: false }), false, 'non-joinable enrolled machine skips onboarding')
  assert.equal(shouldShowOnboarding({ hasSettingsFile: true, onboardingCompleted: false, enterpriseActive: false, joinable: true, skipOnboarding: true }), false, 'dev skip flag overrides onboarding')
  rmSync(file, { recursive: true, force: true })
  store.patchSettings({ onboardingCompleted: false })
  assert.equal(store.loadSettings().onboardingCompleted, false, 'onboardingCompleted: false persists in settings.json')
  store.patchSettings({ onboardingCompleted: true })
  assert.equal(store.loadSettings().onboardingCompleted, true, 'onboardingCompleted: true persists in settings.json')
  assert.match(readFileSync('src/main/index.ts', 'utf8'), /if \(leaving\) patchSettings\(\{ onboardingCompleted: false \}\)/)

  // Agent Python runtime source and auto-import opt-out persist cleanly.
  store.patchSettings({ agentPythonSource: 'bundled', agentRuntimeAutoImportDisabled: true })
  assert.equal(store.loadSettings().agentPythonSource, 'bundled')
  assert.equal(store.loadSettings().agentRuntimeAutoImportDisabled, true)
  store.patchSettings({ agentPythonSource: 'auto' }, ['agentRuntimeAutoImportDisabled'])
  assert.equal(store.loadSettings().agentPythonSource, 'auto')
  assert.equal(store.loadSettings().agentRuntimeAutoImportDisabled, undefined)

  // Outbound network proxy & personal plugin registry settings persist and unset cleanly.
  store.patchSettings({
    networkProxyMode: 'custom',
    networkProxyUrl: 'http://127.0.0.1:7890/',
    pluginRegistryMode: 'custom',
    pluginRegistryUrl: 'https://npm.example.com',
  })
  assert.equal(store.loadSettings().networkProxyMode, 'custom')
  assert.equal(store.loadSettings().networkProxyUrl, 'http://127.0.0.1:7890')
  assert.equal(store.loadSettings().pluginRegistryMode, 'custom')
  assert.equal(store.loadSettings().pluginRegistryUrl, 'https://npm.example.com/')
  store.patchSettings({ networkProxyMode: 'system', pluginRegistryMode: 'auto' }, ['networkProxyUrl', 'pluginRegistryUrl'])
  assert.equal(store.loadSettings().networkProxyMode, 'system')
  assert.equal(store.loadSettings().networkProxyUrl, undefined)
  assert.equal(store.loadSettings().pluginRegistryMode, 'auto')
  assert.equal(store.loadSettings().pluginRegistryUrl, undefined)

  // FIX-034: managed discover notice is wired into settings observer.
  const noticeSource = readFileSync('src/main/preload/managed-discover-notice.ts', 'utf8')
  assert.ok(noticeSource.includes('由公司统一管理') && noticeSource.includes('managed by your organisation'))
  assert.ok(readFileSync('src/main/preload/settings-observer.ts', 'utf8').includes('injectManagedDiscoverNotice'))
} finally {
  console.warn = originalWarn
  rmSync(home, { recursive: true, force: true })
}
console.log('client-settings: PASS (quiet first launch, bounded diagnostics, no content leakage, recovery)')
