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

  // FIX-033: leave-organisation copy is consistent across settings surfaces and confirmation dialog.
  for (const file of ['src/main/preload/connection-card.ts', 'src/main/pages/settings-script.ts', 'src/main/index.ts']) {
    const content = readFileSync(file, 'utf8')
    assert.ok(!content.includes('解除组织关联'), file + ' still contains legacy copy 解除组织关联')
    assert.ok(content.includes('离开组织'), file + ' is missing unified copy 离开组织')
  }
  assert.match(readFileSync('src/main/index.ts', 'utf8'), /离开组织 ' \+ organization/)

  // FIX-034: managed discover notice is wired into settings observer.
  const noticeSource = readFileSync('src/main/preload/managed-discover-notice.ts', 'utf8')
  assert.ok(noticeSource.includes('由公司统一管理') && noticeSource.includes('managed by your organisation'))
  assert.ok(readFileSync('src/main/preload/settings-observer.ts', 'utf8').includes('injectManagedDiscoverNotice'))
} finally {
  console.warn = originalWarn
  rmSync(home, { recursive: true, force: true })
}
console.log('client-settings: PASS (quiet first launch, bounded diagnostics, no content leakage, recovery)')
