/**
 * Verification for `.build/workbench-plugin`, overlay YAML generation,
 * `--patch` spawn args, and SVG logo sanitization.
 * @module desktop/scripts/check-workbench-plugin
 */

import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import vm from 'node:vm'
import { build } from 'esbuild'
import { load as parseYaml } from 'js-yaml'
import { logoToSafeImageUrl, validateSafeLogoSvg } from '@dsh-desktop-pro/protocol'

const APP_DIR = fileURLToPath(new URL('..', import.meta.url))
const PLUGIN_DIR = join(APP_DIR, '.build', 'workbench-plugin')

assert.ok(existsSync(join(PLUGIN_DIR, 'package.json')), 'missing .build/workbench-plugin/package.json (run npm run build)')
assert.ok(existsSync(join(PLUGIN_DIR, 'lib', 'index.js')), 'missing .build/workbench-plugin/lib/index.js')
assert.ok(existsSync(join(PLUGIN_DIR, 'lib', 'client.js')), 'missing .build/workbench-plugin/lib/client.js')

const manifest = JSON.parse(readFileSync(join(PLUGIN_DIR, 'package.json'), 'utf8'))
assert.equal(manifest.name, '@dsh-desktop-pro/workbench-plugin')
assert.equal(manifest.dsh?.client?.platform, 'web')
assert.equal(manifest.exports?.['./client'], './lib/client.js')

const hostModule = await import(pathToFileURL(join(PLUGIN_DIR, 'lib', 'index.js')).href)
assert.equal(typeof hostModule.apply, 'function')

const clientBundle = readFileSync(join(PLUGIN_DIR, 'lib', 'client.js'), 'utf8')
assert.match(clientBundle, /^window\.__ModuleLoader__\.load\(\{\s*id:\s*'@dsh-desktop-pro\/workbench-plugin'/, 'client bundle uses ModuleLoader handshake')
assert.ok(clientBundle.includes('require("react")') || clientBundle.includes("require('react')"), 'client bundle keeps react external')
assert.ok(clientBundle.includes('require("react/jsx-runtime")') || clientBundle.includes("require('react/jsx-runtime')"), 'client bundle keeps jsx-runtime external')
console.log('✓ .build/workbench-plugin artifacts and ModuleLoader handshake verified')

const tempDir = mkdtempSync(join(tmpdir(), 'dsh-workbench-plugin-check-'))
try {
  const helperOut = join(tempDir, 'workbench-plugin.mjs')
  await build({
    entryPoints: [join(APP_DIR, 'src', 'main', 'workbench-plugin.ts')],
    bundle: true,
    platform: 'node',
    format: 'esm',
    outfile: helperOut,
    logLevel: 'silent',
  })
  const helper = await import(pathToFileURL(helperOut).href)
  const winPath = 'C:\\Program Files\\DSH Desktop Pro\\resources\\workbench-plugin\\lib\\index.js'
  const yaml = helper.renderWorkbenchPatchYaml(winPath)
  const parsed = parseYaml(yaml)
  assert.ok(Array.isArray(parsed) && parsed.length === 1)
  assert.equal(parsed[0].insert[0].id, helper.WORKBENCH_PLUGIN_ID)
  assert.equal(parsed[0].insert[0].name, 'C:/Program Files/DSH Desktop Pro/resources/workbench-plugin/lib/index.js')

  const written = helper.writeWorkbenchOverlayPatch(tempDir, winPath)
  assert.equal(readFileSync(written, 'utf8'), yaml)

  assert.equal(helper.runtimeSupportsWorkbenchPatch(undefined), false)
  assert.equal(helper.runtimeSupportsWorkbenchPatch(''), false)
  assert.equal(helper.runtimeSupportsWorkbenchPatch('0.2.2-rc.5'), true)
  assert.equal(helper.runtimeSupportsWorkbenchPatch('0.2.3-alpha.3'), true)
  assert.equal(helper.runtimeSupportsWorkbenchPatch('0.1.5'), false)
  console.log('✓ overlay YAML formatting, Windows path normalization, and runtime version gate verified')

  // Verify brandWindowTitle treats replacement patterns ($&, $1) literally.
  const mainWinOut = join(tempDir, 'main-window.mjs')
  await build({
    entryPoints: [join(APP_DIR, 'src', 'main', 'main-window.ts')],
    bundle: true,
    platform: 'node',
    format: 'esm',
    plugins: [{
      name: 'stub-electron',
      setup(pluginBuild) {
        pluginBuild.onResolve({ filter: /^electron$/ }, () => ({ path: 'electron', namespace: 'stub-electron' }))
        pluginBuild.onLoad({ filter: /.*/, namespace: 'stub-electron' }, () => ({
          contents: 'export const BrowserWindow = {}; export const Menu = {}; export const clipboard = {}; export const dialog = {}; export const nativeImage = {}; export const screen = {}; export const shell = {}; export const app = { isPackaged: false, setActivationPolicy() {} };',
          loader: 'js',
        }))
      },
    }],
    outfile: mainWinOut,
    logLevel: 'silent',
  })
  const mainWin = await import(pathToFileURL(mainWinOut).href)
  assert.equal(mainWin.brandWindowTitle('DeepSeek Harness - Chat', 'ACME $& $1'), 'ACME $& $1 - Chat')

  const observerSource = readFileSync(join(APP_DIR, 'src', 'main', 'preload', 'settings-observer.ts'), 'utf8')
  const watchFn = observerSource.slice(observerSource.indexOf('export function watchSettingsDialog'))
  const teardownAt = watchFn.lastIndexOf('return () => {')
  if (teardownAt < 0 || !watchFn.slice(teardownAt, teardownAt + 600).includes('setWorkbenchPluginMounted(false)')) {
    throw new Error('watchSettingsDialog teardown must call setWorkbenchPluginMounted(false)')
  }
  console.log('✓ settings observer teardown clears workbenchPluginMounted')

  const cleanSvg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><defs><linearGradient id="g"><stop offset="0%" stop-color="#000"/></linearGradient></defs><circle fill="url(#g)" cx="12" cy="12" r="10"/></svg>'
  assert.equal(validateSafeLogoSvg('  ' + cleanSvg + '  '), cleanSvg)
  assert.ok(logoToSafeImageUrl('<svg viewBox="0 0 24 24"><rect width="20" height="20"/></svg>')?.startsWith('data:image/svg+xml;charset=utf-8,'))
  const cleanPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
  assert.equal(validateSafeLogoSvg(cleanPng), cleanPng)
  for (const bad of [
    '<svg><script>alert(1)</script></svg>',
    '<svg onload="alert(1)"><rect width="10" height="10"/></svg>',
    '<svg><foreignObject><div>hi</div></foreignObject></svg>',
    '<svg><a href="javascript:alert(1)"><rect/></a></svg>',
    '<svg><a href="jav&#x61;script:alert(1)"><rect/></a></svg>',
    '<svg><rect fill="url(//evil.example/x)"/></svg>',
    '<svg><style>svg{background:red}</style></svg>',
    '<svg><animate attributeName="x" to="10"/></svg>',
    '<svg><set attributeName="x" to="10"/></svg>',
    '<svg><image href="https://evil.example/x.png"/></svg>',
    'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=',
    'https://evil.example/logo.png',
    'not an svg',
    '<svg>' + 'a'.repeat(17_000) + '</svg>',
    'data:image/png;base64,' + 'A'.repeat(70_000),
  ]) {
    assert.throws(() => validateSafeLogoSvg(bad), 'must reject unsafe SVG: ' + bad.slice(0, 40))
  }
  console.log('✓ SVG/raster logo sanitizer accepts clean SVG & PNG/WebP data URLs and blocks XSS/external vectors')

  // Execute the built client ModuleLoader factory against DSH's real locale.getSnapshot() shape ({ active, revision }).
  let loadedModule
  const enterpriseStatus = {
    mode: 'local',
    targetUrl: 'http://127.0.0.1:3080',
    desktopVersion: '0.8.2',
    dshVersion: '0.2.2-rc.5',
    savedServerUrl: '',
    selectedMode: 'smart',
    canSwitch: true,
    bundledMarketEnabled: true,
    enterprise: {
      mode: 'server',
      organization: 'Acme Corp',
      user: 'ada@acme.example',
      revision: 3,
      problems: [],
      branding: { appName: 'Acme AI', workbenchTitle: 'Acme Space' },
    },
  }
  let statusListener
  const fakeWindow = {
    __ModuleLoader__: { load: (entry) => { loadedModule = entry } },
    desktop: {
      platform: 'win32',
      versions: { electron: '44', chrome: '130', node: '22' },
      connection: {
        getStatus: async () => enterpriseStatus,
        enterpriseSkills: async () => ({ ok: true, skills: [] }),
        enterpriseMcps: async () => ({ ok: true, mcps: [] }),
        enterpriseQuotas: async () => ({ ok: true, timeZone: 'UTC', quotas: [] }),
        subscribe: (listener) => { statusListener = listener; return () => {} },
      },
      update: {
        getStatus: async () => ({ phase: 'idle', currentVersion: '0.8.2', info: null, progress: null, error: null, dismissed: false }),
        subscribe: () => () => {},
      },
      workbench: {
        notifyMounted: () => {},
        onNavigate: () => () => {},
      },
    },
  }
  vm.runInNewContext(clientBundle, { window: fakeWindow, globalThis: fakeWindow })
  assert.ok(loadedModule !== undefined && typeof loadedModule.factory === 'function')

  const jsxStub = (type, props) => ({ type, props })
  const exportedClient = loadedModule.factory((id) => {
    if (id === 'react') {
      return {
        useState: (init) => [typeof init === 'function' ? init() : init, () => {}],
        useEffect: () => {},
        useRef: (v) => ({ current: v }),
      }
    }
    if (id === 'react/jsx-runtime') {
      return { jsx: jsxStub, jsxs: jsxStub, Fragment: Symbol('Fragment') }
    }
    return {}
  })
  assert.equal(typeof exportedClient.apply, 'function')

  let currentLocale = { active: 'zh', revision: 1 }
  const registrations = []
  const events = []
  const fakeCtx = {
    effect: (fn) => { const d = fn(); return typeof d === 'function' ? d : () => {} },
    locale: {
      register: () => () => {},
      bind: () => (key) => key,
      getSnapshot: () => currentLocale,
      subscribe: () => () => {},
    },
    layout: {
      selectPanel: (id) => { events.push(`select:${id}`) },
      panelInfo: { getSnapshot: () => ({ activePanel: 'dsh-desktop-workbench' }), subscribe: () => () => {} },
    },
    slots: {
      inject: (_key, cb) => cb(),
      register: (options, component) => {
        const key = options.key ?? options.id ?? ''
        events.push(`register:${options.name}:${key}`)
        const entry = { options, component }
        registrations.push(entry)
        return () => {
          events.push(`dispose:${options.name}:${key}`)
          const idx = registrations.indexOf(entry)
          if (idx >= 0) registrations.splice(idx, 1)
        }
      },
    },
  }
  exportedClient.apply(fakeCtx)
  await new Promise((resolve) => { setTimeout(resolve, 10) })

  const mainReg = registrations.find(r => r.options.name === 'main')
  const sidebarReg = registrations.find(r => r.options.name === 'sidebar.panellist')
  assert.ok(mainReg !== undefined && sidebarReg !== undefined, 'expected enterprise workbench slots registered')
  assert.equal(registrations.find(r => r.options.name === 'settings.section'), undefined, 'settings.section must never register in enterprise mode')
  assert.equal(sidebarReg.options.label(), 'Acme Space')

  const mainProps = mainReg.options.inject()
  assert.equal(typeof mainProps.onRepinToSidebar, 'function')
  assert.equal(mainProps.hooks.workbench.getSnapshot().sidebarPinned, true)
  assert.equal(mainProps.isChinese(), true)
  currentLocale = { active: 'en-US', revision: 2 }
  assert.equal(mainProps.isChinese(), false)
  const useEnterpriseWorkbench = (selector) => selector(mainProps.hooks.workbench.getSnapshot())
  assert.ok(mainReg.component({ ...mainProps, useWorkbench: useEnterpriseWorkbench, t: (k) => k }) !== null)

  // Simulate unpinned state in enterprise mode -> render header pin button -> click re-pin.
  mainProps.hooks.workbench.patch({ sidebarPinned: false })
  const unpinnedEnterpriseTree = mainReg.component({ ...mainProps, useWorkbench: useEnterpriseWorkbench, t: (k) => k })
  assert.ok(JSON.stringify(unpinnedEnterpriseTree).includes('wb.pinToSidebar'), 'enterprise header should render pin button when unpinned')
  events.length = 0
  mainProps.onRepinToSidebar()
  assert.equal(mainProps.hooks.workbench.getSnapshot().sidebarPinned, true, 'onRepinToSidebar should restore sidebarPinned = true')
  const selectIdx = events.indexOf('select:dsh-desktop-workbench-1')
  const disposeIdx = events.indexOf('dispose:main:dsh-desktop-workbench')
  assert.ok(selectIdx >= 0 && disposeIdx >= 0 && selectIdx < disposeIdx, 're-pin must select new epoch panel before disposing old panel')
  assert.ok(registrations.some(r => r.options.name === 'sidebar.panellist' && r.options.id === 'dsh-desktop-workbench-1'))

  assert.equal(typeof statusListener, 'function', 'expected controller to subscribe to connection status')
  statusListener({
    ...enterpriseStatus,
    enterprise: { mode: 'personal', joinable: true, problems: [] },
  })
  assert.equal(registrations.find(r => r.options.name === 'settings.section'), undefined, 'settings.section must remain unmounted in unified personal mode')
  const personalMainReg = registrations.find(r => r.options.name === 'main')
  const personalSidebarReg = registrations.find(r => r.options.name === 'sidebar.panellist')
  assert.ok(personalMainReg !== undefined && personalSidebarReg !== undefined, 'personal mode must mount unified Desktop Settings sidebar & main panel')
  assert.equal(personalSidebarReg.options.label(), 'nav.settings')
  const personalProps = personalMainReg.options.inject()
  assert.equal(typeof personalProps.onRepinToSidebar, 'function')
  assert.equal(personalProps.isChinese(), false)
  const usePersonalWorkbench = (selector) => selector(personalProps.hooks.workbench.getSnapshot())
  assert.ok(personalMainReg.component({ ...personalProps, useWorkbench: usePersonalWorkbench, t: (k) => k }) !== null)
  personalProps.hooks.workbench.patch({ sidebarPinned: false })
  const unpinnedPersonalWrapper = personalMainReg.component({ ...personalProps, useWorkbench: usePersonalWorkbench, t: (k) => k })
  const unpinnedPersonalTree = typeof unpinnedPersonalWrapper.type === 'function'
    ? unpinnedPersonalWrapper.type(unpinnedPersonalWrapper.props)
    : unpinnedPersonalWrapper
  assert.ok(JSON.stringify(unpinnedPersonalTree).includes('wb.pinToSidebar'), 'personal header should render pin button when unpinned')
  console.log('✓ client bundle runtime smoke check passed for unified enterprise and personal panels')
} finally {
  rmSync(tempDir, { recursive: true, force: true })
}
