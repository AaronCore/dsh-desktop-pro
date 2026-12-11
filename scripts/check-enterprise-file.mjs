/**
 * File mode end to end: IT drops `managed.json` on a machine, the person opens
 * the client and talks to the organisation's model with nothing to configure.
 *
 * A fake OpenAI-compatible gateway stands in for the organisation's LiteLLM.
 * The client must start the bundled runtime in its separate enterprise home,
 * apply the document (route, credential, skill, index, tool policy), lock the
 * connection settings, and the official Web UI's first message must reach the
 * gateway with the organisation credential.
 */
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron as electron } from 'playwright-core'
import { sanitizedElectronEnv } from './lib/electron-env.mjs'
import { makeTreeWritable } from './lib/writable-tree.mjs'
import { initWebProfile } from '../src/main/profile-boot.ts'

const root = fileURLToPath(new URL('..', import.meta.url))
const noModels = process.argv.includes('--no-models')
const home = mkdtempSync(join(tmpdir(), 'dsh-enterprise-file-'))
const enterpriseHome = join(home, 'desktop', 'enterprise', 'dsh')
const requiredName = 'acme-required-fixture'
const requests = []
const gateway = createServer((req, res) => {
  let body = ''
  req.on('data', chunk => { body += chunk })
  req.on('end', () => {
    requests.push({ url: req.url, authorization: req.headers.authorization, body })
    if (req.url?.endsWith('/models')) {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ data: [{ id: 'acme-chat' }] }))
      return
    }
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    const chunk = { id: 'c', object: 'chat.completion.chunk', created: 1, model: 'acme-chat' }
    res.write('data: ' + JSON.stringify({ ...chunk, choices: [{ index: 0, delta: { role: 'assistant', content: 'ACME-GATEWAY-REPLY' }, finish_reason: null }] }) + '\n\n')
    res.write('data: ' + JSON.stringify({ ...chunk, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] }) + '\n\n')
    res.end('data: [DONE]\n\n')
  })
})
await new Promise(resolve => gateway.listen(0, '127.0.0.1', resolve))
const gatewayUrl = 'http://127.0.0.1:' + String(gateway.address().port) + '/v1'

const managedDir = join(home, 'managed')
mkdirSync(managedDir)
writeFileSync(join(managedDir, 'managed.json'), JSON.stringify({
  schema: 'dsh-desktop-pro/desired-state', version: 1, revision: 7, issuedAt: '2026-11-15T00:00:00Z',
  organization: { id: 'acme', name: 'Acme' },
  ...!noModels && {
    models: {
      providers: { 'acme-gateway': { displayName: 'Acme Gateway', api: 'openai-completions', baseURL: gatewayUrl, credential: 'DSH_ORG_GATEWAY_KEY', models: [{ id: 'acme-chat', name: 'Acme Chat', contextWindow: 64000 }] } },
      default: { provider: 'acme-gateway', model: 'acme-chat' },
    },
    credentials: { DSH_ORG_GATEWAY_KEY: 'sk-acme-file-mode' },
  },
  plugins: {
    indexes: ['https://bruc3van.com/dsh-plugins/index.json'],
    blocked: ['acme-blocked-fixture'],
    ...noModels && { required: [{ name: requiredName, spec: requiredName + '@1.0.0' }] },
  },
  skills: [{ name: 'acme-invoice', files: { 'SKILL.md': '---\nname: acme-invoice\ndescription: Acme invoice helper\n---\nUse the Acme template.\n' } }],
  tools: { deny: ['bash', 'pwsh'], message: 'Disabled by Acme IT' },
  agentRuntime: { python: 'bundled' },
}))
// A personal setting that enterprise mode must not honour.
mkdirSync(join(home, 'desktop'))
writeFileSync(join(home, 'desktop', 'settings.json'), JSON.stringify({ connectionMode: 'connect', serverUrl: 'http://127.0.0.1:9', smartRuntimes: ['installed'] }))

let app
let log = ''
try {
  if (noModels) {
    // Seed an already-installed required bundle to exercise real management UI without a registry.
    const deployed = join(root, '.runtime/node_modules/@deepseek-ai/dsh/lib/bin.js')
    const entry = existsSync(deployed) ? deployed
      : createRequire(join(root, 'dsh-runtime/package.json')).resolve('@deepseek-ai/dsh/lib/bin.js')
    await initWebProfile(entry, enterpriseHome)
    const profileDir = join(enterpriseHome, 'profiles', 'web')
    // Simulate an old editable profile still enabling its personal model editor.
    writeFileSync(join(profileDir, 'cordis.patch.yml'), '- id: ui-settings-models\n  disabled: false\n')
    const pkgDir = join(profileDir, 'node_modules', requiredName)
    mkdirSync(pkgDir, { recursive: true })
    writeFileSync(join(pkgDir, 'package.json'), JSON.stringify({
      name: requiredName, version: '1.0.0', dsh: { bundle: { patch: './cordis.patch.yml' } },
    }))
    writeFileSync(join(pkgDir, 'cordis.patch.yml'), '[]\n')
    const manifestPath = join(profileDir, 'package.json')
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
    manifest.dependencies = { ...manifest.dependencies, [requiredName]: '1.0.0' }
    manifest.dsh.profile.bundles.push(requiredName)
    writeFileSync(manifestPath, JSON.stringify(manifest))
  }
  app = await electron.launch({
    args: [join(root, '.build/main.mjs'), '--user-data-dir=' + join(home, 'chromium')],
    env: {
      ...sanitizedElectronEnv(), HOME: home, USERPROFILE: home,
      DSH_DESKTOP_HOME: join(home, 'desktop'), DSH_DESKTOP_MANAGED_DIR: managedDir,
      DSH_DESKTOP_SKIP_PROBE: '1', DSH_DESKTOP_SKIP_INSTALLED_DSH: '1', DSH_DESKTOP_SKIP_UPDATE_PROMPT: '1',
      COREPACK_ENABLE_NETWORK: '0', npm_config_registry: gatewayUrl,
    },
  })
  app.process().stdout?.on('data', chunk => { log += chunk })
  app.process().stderr?.on('data', chunk => { log += chunk })
  const page = await app.firstWindow()
  await page.waitForFunction(() => document.querySelector('#root')?.children.length > 0, null, { timeout: 90_000 })
    .catch(error => { throw new Error(String(error) + '\n' + log) })

  const homePatch = readFileSync(join(enterpriseHome, 'cordis.patch.yml'), 'utf8')
  assert.match(homePatch, /dsh-desktop-pro managed/, 'the managed block is in the enterprise home patch')
  if (!noModels) {
    assert.match(homePatch, /apiKeyEnv: DSH_ORG_GATEWAY_KEY/)
    assert.match(readFileSync(join(enterpriseHome, '.credentials.yaml'), 'utf8'), /DSH_ORG_GATEWAY_KEY: sk-acme-file-mode/)
  }
  assert.match(homePatch, /policy-plugin\.mjs/)
  assert.ok(existsSync(join(enterpriseHome, 'skills', 'acme-invoice', 'SKILL.md')))
  assert.equal(existsSync(join(home, '.dsh')), false, 'the personal ~/.dsh is never touched')
  assert.match(log, /managed profile: revision 7 applied/)
  console.log('✓ the bundled runtime starts in the enterprise home with the document applied')

  const status = await page.evaluate(() => window.desktop.connection.getStatus())
  assert.equal(status.enterprise.mode, 'file')
  assert.equal(status.enterprise.organization, 'Acme')
  assert.equal(status.enterprise.revision, 7)
  assert.equal(status.runtimeSource, 'bundled', 'the personal runtime choice is overridden')
  assert.equal(status.dshDataHome, enterpriseHome)
  assert.equal(status.enterprise.policy?.agentRuntimePython, 'bundled')
  assert.equal(status.agentRuntime?.enterpriseEnforced, true)
  const save = await page.evaluate(() => window.desktop.connection.saveServerUrl('http://127.0.0.1:3080'))
  assert.equal(save.saved, false)
  assert.match(save.error, /Acme/)
  console.log('✓ connection settings are fixed and say who manages them')

  // The managed profile hides the account menu. Settings has its own sidebar launcher.
  if (!noModels) await page.getByText('Acme Chat').first().waitFor({ timeout: 30_000 })
  await page.getByRole('button', { name: /^(设置|Settings)$/ }).click({ timeout: 15_000 })
  const settings = page.getByRole('dialog').filter({ has: page.getByRole('button', { name: /^(通用设置|General(?: Settings)?)$/ }) })
  await settings.waitFor({ state: 'visible', timeout: 15_000 })
  assert.equal(await settings.getByRole('button', { name: /^(模型|Models)$/ }).count(), 0)
  const openFile = settings.getByText(/^(打开配置文件|Open configuration file)$/)
  await openFile.waitFor({ state: 'attached' })
  assert.equal(await openFile.isHidden(), true)
  assert.equal(await page.getByRole('dialog').filter({ hasText: /添加一个 API Key 开始使用|Add an API key to get started/i }).count(), 0)
  await settings.getByRole('button', { name: /^(关闭|Close)$/ }).click()
  if (noModels) {
    await page.getByRole('button', { name: /^(插件|Plugins)$/ }).first().click()
    const addPlugin = page.getByRole('button', { name: /^(添加插件|Add plugin)$/ })
    await addPlugin.waitFor({ timeout: 15_000 })
    assert.equal(await page.getByText(/^(网页搜索与获取|Web search and fetch)$/).count(), 0)
    await addPlugin.click()
    const spec = page.getByRole('textbox', { name: /包名或地址|Package name or address/ })
    await spec.fill('acme-blocked-fixture@1.0.0')
    await spec.press('Enter')
    await page.getByText(/企业禁止安装此插件/).first().waitFor({ timeout: 30_000 })
      .catch(async error => { throw new Error(String(error) + '\n' + await page.getByRole('dialog').last().innerText() + '\n' + log.slice(-5000)) })
    await page.keyboard.press('Escape')
    const cache = join(home, 'desktop', 'enterprise', 'state.json')
    renameSync(cache, cache + '.saved')
    try {
      await page.reload()
      await page.getByRole('button', { name: /^(插件|Plugins)$/ }).first().click()
      await page.getByText(requiredName, { exact: true }).first().waitFor()
      await addPlugin.click()
      await spec.fill('acme-unlisted-fixture@1.0.0')
      await spec.press('Enter')
      await page.getByText(/无法读取企业插件策略|Organisation plugin policy is unavailable/).first().waitFor()
      await page.keyboard.press('Escape')
    } finally {
      renameSync(cache + '.saved', cache)
    }
    await page.getByText(requiredName, { exact: true }).first().click()
    const uninstall = page.getByRole('button', { name: /卸载|Uninstall/i })
    await uninstall.waitFor({ timeout: 15_000 })
    assert.equal(await uninstall.isDisabled(), true)
    assert.equal(await page.getByText(/^(版本|Versions)$/).count(), 0)
    // Simulate an installed bundle whose selection was lost before a resync.
    const manifestPath = join(enterpriseHome, 'profiles', 'web', 'package.json')
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
    manifest.dsh.profile.bundles = manifest.dsh.profile.bundles.filter(name => name !== requiredName)
    writeFileSync(manifestPath + '.next', JSON.stringify(manifest))
    renameSync(manifestPath + '.next', manifestPath)
    await page.reload()
    await page.getByRole('button', { name: /^(插件|Plugins)$/ }).first().click()
    const enable = page.getByRole('switch', { name: new RegExp(requiredName) }).first()
    await enable.and(page.getByRole('switch', { checked: false })).waitFor({ timeout: 15_000 })
    await enable.click()
    await enable.and(page.getByRole('switch', { checked: true })).waitFor({ timeout: 15_000 })
    assert.ok(JSON.parse(readFileSync(manifestPath, 'utf8')).dsh.profile.bundles.includes(requiredName))
    console.log('✓ blocked plugins are refused, required plugins are locked, and cache loss leaves the list readable')
    await page.getByRole('button', { name: /^(企业工作台|Enterprise Workbench)$/ }).first().click()
    await page.getByText(/组织暂未分配模型|Your organisation has not assigned any models/).first().waitFor()
    await page.getByText(/企业模式下未开通|Unavailable in enterprise mode/).first().waitFor()
    assert.deepEqual(status.enterprise.policy.models, [])
    console.log('✓ without assigned models, the workbench shows an empty state and personal model setup is absent')
  } else {
    // The composer is a textarea in older Web UIs and a rich editor in newer ones.
    const composer = page.locator('textarea, [contenteditable="true"]').first()
    await composer.waitFor({ state: 'visible', timeout: 30_000 })
    await composer.click()
    await page.keyboard.type('hello from acme')
    await page.keyboard.press('Enter')
    await page.getByText('ACME-GATEWAY-REPLY').first().waitFor({ timeout: 60_000 })
      .catch(error => { throw new Error(String(error) + '\nrequests: ' + JSON.stringify(requests.map(r => r.url)) + '\n' + log.slice(-3000)) })
    const chat = requests.find(request => request.url?.endsWith('/chat/completions'))
    assert.equal(chat?.authorization, 'Bearer sk-acme-file-mode')
    assert.equal(JSON.parse(chat.body).model, 'acme-chat')
    console.log('✓ the first message reaches the organisation gateway with the managed credential')
  }
} finally {
  await app?.close().catch(() => {})
  gateway.close()
  await makeTreeWritable(join(home, 'desktop', 'runtimes'))
  rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 250 })
}
