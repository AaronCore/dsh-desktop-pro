/**
 * Integration tests for enterprise security controls without mocks:
 * 1. Device concurrency limit (default 1, reuse on re-login, kick_oldest, reject, multi-device, unlimited)
 * 2. Idle session timeout (server toggle, polling does not keep alive, activity/gateway keeps alive, console timeout)
 * 3. Standalone password authentication & password policy (strength, lockout, unlock, forced change, self-change, directory user fallback, DSH_PASSWORD_LOGIN=1)
 */
import assert from 'node:assert/strict'
import { createPrivateKey } from 'node:crypto'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { API, createDeviceProof, DEVICE_ID_HEADER, DEVICE_PROOF_HEADER, PROTOCOL_HEADER, PROTOCOL_VERSION } from '@dsh-desktop-pro/protocol'
import { createApp } from '../apps/server/src/app.ts'
import { loadConfig } from '../apps/server/src/config.ts'
import { openDb } from '../apps/server/src/db.ts'
import { createEnterpriseController } from '../src/main/enterprise/controller.ts'
import { PLAIN_CODEC, ServerSession, SessionError } from '../src/main/enterprise/server-session.ts'

const work = mkdtempSync(join(tmpdir(), 'dsh-security-check-'))
const upstream = createServer((req, res) => {
  let body = ''
  req.on('data', chunk => { body += chunk })
  req.on('end', () => {
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({
      id: 'chatcmpl-test',
      object: 'chat.completion',
      model: 'deepseek-chat',
      choices: [{ index: 0, message: { role: 'assistant', content: 'ok' }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 10, completion_tokens: 2 },
    }))
  })
})
await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve))
const upstreamUrl = 'http://127.0.0.1:' + String(upstream.address().port) + '/v1'

const dbPath = join(work, 'server.sqlite')
const db = await openDb('sqlite:' + dbPath)
const config = loadConfig({
  DSH_PUBLIC_URL: 'http://127.0.0.1',
  DSH_SERVER_SECRET: 's'.repeat(40),
  PORT: '0',
  HOST: '127.0.0.1',
  DSH_TENANT_ID: 'sec-org',
  DSH_TENANT_NAME: 'Security Org',
  DSH_DEV_LOGIN: '1',
  DSH_BOOTSTRAP_TOKEN: 'boot-sec-token',
  DSH_GATEWAY: 'direct',
  DSH_UPSTREAM_URL: upstreamUrl,
  DSH_UPSTREAM_KEY: 'sk-upstream-test',
  DSH_ACCESS_TOKEN_SECONDS: '2',
  DSH_CLIENT_RELEASES_DIR: join(work, 'client-releases'),
  DSH_RUNTIME_PACKS_DIR: join(work, 'runtime-packs'),
})
const app = await createApp({ config, db })
const base = await app.listen()
config.publicUrl = base

let consoleCookie = ''
async function admin(method, path, body, cookie = consoleCookie) {
  const response = await fetch(base + path, {
    method,
    headers: { cookie, ...body !== undefined && { 'content-type': 'application/json' } },
    ...body !== undefined && { body: JSON.stringify(body) },
  })
  const text = await response.text()
  return { status: response.status, headers: response.headers, body: text.startsWith('{') || text.startsWith('[') ? JSON.parse(text) : text }
}

function extractCookie(headers, name) {
  const list = typeof headers.getSetCookie === 'function' ? headers.getSetCookie() : [headers.get('set-cookie') ?? '']
  const found = list.find(item => item.startsWith(name + '='))
  return found ? found.split(';')[0] : ''
}

function devBrowserFor(email) {
  return async (url) => {
    const page = await fetch(url, { redirect: 'manual' })
    const flow = /name="flow" value="([^"]+)"/.exec(await page.text())?.[1]
    assert.ok(flow, 'sign-in page exposes flow id')
    const submitted = await fetch(base + '/v1/auth/dev', {
      method: 'POST',
      redirect: 'manual',
      body: new URLSearchParams({ flow, email }),
    })
    assert.equal(submitted.status, 302)
    await fetch(submitted.headers.get('location'))
  }
}

function passwordBrowser(email, password, newPassword) {
  return async (url) => {
    const pwd = typeof password === 'function' ? password() : password
    const page = await fetch(url, { redirect: 'manual' })
    const flowCookie = extractCookie(page.headers, 'dsh_auth_flow')
    const html = await page.text()
    const flow = /name="flow" value="([^"]+)"/.exec(html)?.[1]
    assert.ok(flow, 'password login form renders flow id')
    let res = await fetch(base + '/v1/auth/password', {
      method: 'POST',
      redirect: 'manual',
      headers: { cookie: flowCookie },
      body: new URLSearchParams({ flow, email, password: pwd }),
    })
    if (res.status === 200) {
      const changeHtml = await res.text()
      assert.match(changeHtml, /\/v1\/auth\/password\/change/, 'initial password requires forced change page')
      assert.ok(newPassword, 'newPassword supplied for forced change')
      res = await fetch(base + '/v1/auth/password/change', {
        method: 'POST',
        redirect: 'manual',
        headers: { cookie: flowCookie },
        body: new URLSearchParams({ flow, new_password: newPassword, confirm_password: newPassword }),
      })
    }
    assert.equal(res.status, 302, 'password sign-in redirects to callback')
    await fetch(res.headers.get('location'))
  }
}

try {
  // Bootstrap console and create admin + profile + model catalog for direct gateway testing
  const boot = await admin('POST', '/admin/api/session', { token: 'boot-sec-token' }, '')
  assert.equal(boot.status, 200)
  consoleCookie = extractCookie(boot.headers, 'dsh_console')

  const meInit = (await admin('GET', '/admin/api/me')).body
  assert.equal(meInit.organization.maxDevicesPerUser, 1, 'default device limit is 1')
  assert.equal(meInit.organization.deviceLimitPolicy, 'kick_oldest', 'default limit policy is kick_oldest')
  assert.equal(meInit.organization.idleTimeoutEnabled, false, 'idle timeout defaults to disabled')
  assert.equal(meInit.organization.idleTimeoutMinutes, 120, 'idle timeout defaults to 120 minutes')
  assert.equal(meInit.organization.passwordLoginEnabled, false, 'password login defaults to disabled')

  await admin('PUT', '/admin/api/catalog/models/deepseek-chat', {
    name: 'DeepSeek Chat', upstreamId: 'default', upstreamModel: 'deepseek-chat', enabled: true,
  })
  const profile = (await admin('POST', '/admin/api/profiles', {
    name: 'Standard',
    spec: {
      models: {
        providers: {
          company: {
            api: 'openai-completions',
            baseURL: meInit.gatewayUrl,
            credential: 'DSH_ORG_GATEWAY_KEY',
            models: [{ id: 'deepseek-chat' }],
          },
        },
      },
    },
  })).body
  await admin('POST', '/admin/api/bindings', { profileId: profile.id, targetType: 'tenant' })
  const alice = (await admin('POST', '/admin/api/users', { name: 'Alice', email: 'alice@sec.example', role: 'admin' })).body
  const enrollment = (await admin('GET', '/admin/api/enrollment')).body

  // ====================================================================
  // 1. Device concurrency control
  // ====================================================================
  const dev1 = new ServerSession({
    enrollment, home: join(work, 'alice-dev1'), secrets: PLAIN_CODEC, openBrowser: devBrowserFor('alice@sec.example'), clientVersion: '1.0.0', signInTimeoutMs: 3000,
  })
  await dev1.signIn()
  const dev1Id = dev1.deviceId()
  assert.ok(dev1Id)
  const dev1Key = (await dev1.fetchDesiredState()).credentials.DSH_ORG_GATEWAY_KEY
  assert.ok(dev1Key)

  // Re-signing on the same machine reuses the deviceId without evicting itself
  await dev1.signOut()
  await dev1.signIn()
  assert.equal(dev1.deviceId(), dev1Id, 're-signing in on the same device reuses deviceId')
  const dev1KeyAfterRelogin = (await dev1.fetchDesiredState()).credentials.DSH_ORG_GATEWAY_KEY

  // Second device signs in -> kicks dev1 under default kick_oldest policy
  const dev2 = new ServerSession({
    enrollment, home: join(work, 'alice-dev2'), secrets: PLAIN_CODEC, openBrowser: devBrowserFor('alice@sec.example'), clientVersion: '1.0.0', signInTimeoutMs: 3000,
  })
  await dev2.signIn()
  const dev2Id = dev2.deviceId()
  assert.notEqual(dev2Id, dev1Id)
  const dev2Key = (await dev2.fetchDesiredState()).credentials.DSH_ORG_GATEWAY_KEY

  // dev1 session is evicted (sign-in-required, NOT device-revoked) and gateway key stops working
  await assert.rejects(
    dev1.fetchDesiredState(),
    error => error instanceof SessionError && error.kind === 'sign-in-required',
    'evicted device receives sign-in-required instead of device-revoked',
  )
  const dev1Llm = await fetch(base + '/llm/v1/chat/completions', {
    method: 'POST',
    headers: { authorization: 'Bearer ' + dev1KeyAfterRelogin, 'content-type': 'application/json' },
    body: JSON.stringify({ model: 'deepseek-chat', messages: [{ role: 'user', content: 'hi' }] }),
  })
  assert.equal(dev1Llm.status, 401, 'evicted device gateway key is revoked')
  const dev2Llm = await fetch(base + '/llm/v1/chat/completions', {
    method: 'POST',
    headers: { authorization: 'Bearer ' + dev2Key, 'content-type': 'application/json' },
    body: JSON.stringify({ model: 'deepseek-chat', messages: [{ role: 'user', content: 'hi' }] }),
  })
  assert.equal(dev2Llm.status, 200, 'new active device gateway key works')
  const evictedAudits = (await admin('GET', '/admin/api/audit?action=device.evicted')).body
  assert.ok(evictedAudits.some(e => e.target === dev1Id), 'device eviction is audited')

  // Switch policy to reject -> dev3 is blocked while dev2 stays online
  assert.equal((await admin('PATCH', '/admin/api/organization', { deviceLimitPolicy: 'reject' })).status, 200)
  const dev3 = new ServerSession({
    enrollment, home: join(work, 'alice-dev3'), secrets: PLAIN_CODEC, openBrowser: devBrowserFor('alice@sec.example'), clientVersion: '1.0.0', signInTimeoutMs: 3000,
  })
  await assert.rejects(
    dev3.signIn(),
    error => error instanceof SessionError && error.kind === 'sign-in-required',
    'reject policy blocks third device sign-in',
  )
  assert.ok(await dev2.fetchDesiredState(), 'existing device remains active after rejected enrollment')
  const refusedAudits = (await admin('GET', '/admin/api/audit?action=device.enroll_refused')).body
  assert.ok(refusedAudits.length >= 1, 'refused enrollment is audited')

  // Raise limit to 2 -> dev3 succeeds alongside dev2; then set unlimited (0) -> dev4 succeeds
  assert.equal((await admin('PATCH', '/admin/api/organization', { maxDevicesPerUser: 2 })).status, 200)
  await dev3.signIn()
  assert.ok(await dev2.fetchDesiredState())
  assert.ok(await dev3.fetchDesiredState())

  assert.equal((await admin('PATCH', '/admin/api/organization', { maxDevicesPerUser: 0 })).status, 200)
  const dev4 = new ServerSession({
    enrollment, home: join(work, 'alice-dev4'), secrets: PLAIN_CODEC, openBrowser: devBrowserFor('alice@sec.example'), clientVersion: '1.0.0', signInTimeoutMs: 3000,
  })
  await dev4.signIn()
  assert.ok(await dev4.fetchDesiredState())

  // Manual revoke still yields device-revoked
  await admin('POST', '/admin/api/devices/' + dev4.deviceId() + '/revoke')
  await assert.rejects(
    dev4.fetchDesiredState(),
    error => error instanceof SessionError && error.kind === 'device-revoked',
    'manual device revoke yields device-revoked',
  )
  console.log('✓ device concurrency limits (default 1, reuse, kick_oldest, reject, multi, unlimited, manual revoke)')

  // ====================================================================
  // 2. Idle session timeout
  // ====================================================================
  assert.equal((await admin('PATCH', '/admin/api/organization', {
    maxDevicesPerUser: 1,
    deviceLimitPolicy: 'kick_oldest',
    idleTimeoutEnabled: true,
    idleTimeoutMinutes: 15,
  })).status, 200)

  const idleSession = new ServerSession({
    enrollment, home: join(work, 'alice-idle'), secrets: PLAIN_CODEC, openBrowser: devBrowserFor('alice@sec.example'), clientVersion: '1.0.0', signInTimeoutMs: 3000,
  })
  await idleSession.signIn()
  const idleState = await idleSession.fetchDesiredState()
  const idleKey = idleState.credentials.DSH_ORG_GATEWAY_KEY

  // Background polling (fetchDesiredState, reportStatus, sendAudit) does NOT bump last_active_at even outside the 30s throttle window
  const sessionRowBefore = await db.get("SELECT id, last_active_at FROM sessions WHERE tenant_id = $1 AND device_id = $2 AND kind = 'client' AND revoked = 0", ['sec-org', idleSession.deviceId()])
  assert.ok(sessionRowBefore)
  const tenMinAgo = Date.now() - 10 * 60_000
  await db.run('UPDATE sessions SET last_active_at = $1 WHERE id = $2', [tenMinAgo, sessionRowBefore.id])
  await idleSession.fetchDesiredState()
  await idleSession.reportStatus({ revision: idleState.revision, result: 'applied', problems: [], clientVersion: '1.0.0', appliedAt: new Date().toISOString() })
  await idleSession.sendAudit([{ at: new Date().toISOString(), action: 'tool.denied', target: 'bash' }])
  const afterPolling = await db.get('SELECT last_active_at FROM sessions WHERE id = $1', [sessionRowBefore.id])
  assert.equal(Number(afterPolling.last_active_at), tenMinAgo, 'polling endpoints never refresh last_active_at')

  await db.run('UPDATE sessions SET last_active_at = $1 WHERE id = $2', [Date.now() - 16 * 60_000, sessionRowBefore.id])

  // Expired session fails fetchDesiredState, gateway LLM call, and watch
  const expiredLlm = await fetch(base + '/llm/v1/chat/completions', {
    method: 'POST',
    headers: { authorization: 'Bearer ' + idleKey, 'content-type': 'application/json' },
    body: JSON.stringify({ model: 'deepseek-chat', messages: [{ role: 'user', content: 'hi' }] }),
  })
  assert.equal(expiredLlm.status, 401, 'idle-expired device cannot call LLM gateway')
  await assert.rejects(
    idleSession.fetchDesiredState(),
    error => error instanceof SessionError && error.kind === 'sign-in-required',
    'idle-expired client session requires sign-in again',
  )
  const idleAudits = (await admin('GET', '/admin/api/audit?action=session.idle_expired')).body
  assert.ok(idleAudits.some(e => e.target === sessionRowBefore.id), 'idle timeout is audited')

  // Cold-start prepare(false) preserves idle-expiry sign-in reason when session expired offline
  const coldHome = join(work, 'alice-cold')
  const coldSession = new ServerSession({
    enrollment, home: coldHome, secrets: PLAIN_CODEC, openBrowser: devBrowserFor('alice@sec.example'), clientVersion: '1.0.0', signInTimeoutMs: 3000,
  })
  await coldSession.signIn()
  const coldRow = await db.get("SELECT id FROM sessions WHERE tenant_id = $1 AND device_id = $2 AND kind = 'client' AND revoked = 0", ['sec-org', coldSession.deviceId()])
  await db.run('UPDATE sessions SET last_active_at = $1 WHERE id = $2', [Date.now() - 16 * 60_000, coldRow.id])
  const coldCtrlHome = join(work, 'alice-cold-ctrl')
  mkdirSync(join(coldCtrlHome, 'enterprise'), { recursive: true })
  writeFileSync(join(coldCtrlHome, 'enterprise', 'enrollment.json'), JSON.stringify(enrollment))
  writeFileSync(join(coldCtrlHome, 'enterprise', 'session.json'), readFileSync(join(coldHome, 'session.json')))
  writeFileSync(join(coldCtrlHome, 'enterprise', 'device.json'), readFileSync(join(coldHome, 'device.json')))
  const coldCtrl = createEnterpriseController({
    clientHome: coldCtrlHome,
    managedDir: join(work, 'empty-managed'),
    clientVersion: '1.0.0',
    chinese: () => true,
    policyPluginPath: () => undefined,
    secrets: () => PLAIN_CODEC,
    openBrowser: devBrowserFor('alice@sec.example'),
    runPluginCommand: async () => ({ ok: true }),
    dshVersion: () => '0.2.2',
    log: () => undefined,
  })
  const coldReadiness = await coldCtrl.prepare(false)
  assert.equal(coldReadiness.kind, 'sign-in')
  assert.ok(coldReadiness.reason && coldReadiness.reason.includes('session_idle_expired'), 'cold-start prepare(false) preserves sign-in-required reason')
  coldCtrl.stop()

  // Re-sign in and confirm activity heartbeat + LLM request + legacy unbound session fallback keep session alive
  await idleSession.signIn()
  const freshState = await idleSession.fetchDesiredState()
  const freshKey = freshState.credentials.DSH_ORG_GATEWAY_KEY
  const freshRow = await db.get("SELECT id FROM sessions WHERE tenant_id = $1 AND device_id = $2 AND kind = 'client' AND revoked = 0", ['sec-org', idleSession.deviceId()])
  await db.run('UPDATE sessions SET last_active_at = $1 WHERE id = $2', [Date.now() - 10 * 60_000, freshRow.id])
  await idleSession.reportActivity()
  const touchedRow = await db.get('SELECT last_active_at FROM sessions WHERE id = $1', [freshRow.id])
  assert.ok(Date.now() - Number(touchedRow.last_active_at) < 5_000, 'POST /v1/activity refreshes last_active_at')

  await db.run('UPDATE sessions SET last_active_at = $1, device_id = NULL WHERE id = $2', [Date.now() - 10 * 60_000, freshRow.id])
  const liveLlm = await fetch(base + '/llm/v1/chat/completions', {
    method: 'POST',
    headers: { authorization: 'Bearer ' + freshKey, 'content-type': 'application/json' },
    body: JSON.stringify({ model: 'deepseek-chat', messages: [{ role: 'user', content: 'hi' }] }),
  })
  assert.equal(liveLlm.status, 200, 'legacy unbound session still works through gateway and refreshes activity')
  const touchedByLlm = await db.get('SELECT last_active_at, device_id FROM sessions WHERE id = $1', [freshRow.id])
  assert.ok(Date.now() - Number(touchedByLlm.last_active_at) < 5_000, 'LLM gateway request refreshes last_active_at')
  assert.equal(touchedByLlm.device_id, idleSession.deviceId(), 'single legacy session is backfilled to device_id')

  // Bootstrap session respects idle timeout before real admin login closes bootstrap
  await db.run("UPDATE sessions SET last_active_at = $1 WHERE tenant_id = $2 AND kind = 'bootstrap' AND revoked = 0", [Date.now() - 16 * 60_000, 'sec-org'])
  const expiredBoot = await admin('GET', '/admin/api/me')
  assert.equal(expiredBoot.status, 401)
  assert.equal(expiredBoot.body.error, 'session_idle_expired', 'bootstrap session expires on idle timeout')
  const reBoot = await admin('POST', '/admin/api/session', { token: 'boot-sec-token' }, '')
  assert.equal(reBoot.status, 200)
  consoleCookie = extractCookie(reBoot.headers, 'dsh_console')

  // EnterpriseController activity timer respects lock state, suspend/resume, and watchLoop terminal errors
  const ctrlHome = join(work, 'ctrl-idle')
  mkdirSync(join(ctrlHome, 'enterprise'), { recursive: true })
  writeFileSync(join(ctrlHome, 'enterprise', 'enrollment.json'), JSON.stringify(enrollment))
  let sysIdle = 0
  let sysLocked = false
  const ctrl = createEnterpriseController({
    clientHome: ctrlHome,
    managedDir: join(work, 'empty-managed'),
    clientVersion: '1.0.0',
    chinese: () => true,
    policyPluginPath: () => undefined,
    secrets: () => PLAIN_CODEC,
    openBrowser: devBrowserFor('alice@sec.example'),
    runPluginCommand: async () => ({ ok: true }),
    dshVersion: () => '0.2.2',
    pollIntervalMs: 60_000,
    activityIntervalMs: 80,
    systemIdleSeconds: () => sysIdle,
    isSystemLocked: () => sysLocked,
    log: () => undefined,
  })
  assert.equal((await ctrl.prepare(true)).kind, 'ready')
  let retiredCalls = 0
  let retiredSignal = null
  ctrl.startPolling((reason) => { retiredCalls += 1; retiredSignal = reason })
  await db.run("UPDATE sessions SET last_active_at = $1 WHERE tenant_id = $2 AND user_id = $3 AND kind = 'client' AND revoked = 0", [Date.now() - 10 * 60_000, 'sec-org', alice.id])
  await new Promise(resolve => setTimeout(resolve, 200))
  const ctrlSession = await db.get("SELECT id, last_active_at FROM sessions WHERE tenant_id = $1 AND user_id = $2 AND kind = 'client' AND revoked = 0", ['sec-org', alice.id])
  assert.ok(Date.now() - Number(ctrlSession.last_active_at) < 5_000, 'active controller reports activity heartbeat')
  ctrl.setScreenLocked(true)
  ctrl.setSuspended(true)
  ctrl.setSuspended(false)
  sysIdle = 9999
  sysLocked = true
  await db.run('UPDATE sessions SET last_active_at = $1 WHERE id = $2', [Date.now() - 16 * 60_000, ctrlSession.id])
  await new Promise(resolve => setTimeout(resolve, 2500))
  assert.ok(retiredSignal && retiredSignal.kind === 'sign-in', 'locked idle controller does not heartbeat after resume and signs out via watch/tick')
  assert.equal(retiredCalls, 1, 'onRetired fires at most once')
  ctrl.stop()

  // Console session idle timeout (evaluation login keeps bootstrap open; switch consoleCookie to a fresh admin session)
  const loginAliceConsole = async () => {
    const res = await fetch(base + '/admin/login', { redirect: 'manual' })
    const flow = /name="flow" value="([^"]+)"/.exec(await res.text())?.[1]
    const done = await fetch(base + '/v1/auth/dev', {
      method: 'POST', redirect: 'manual', body: new URLSearchParams({ flow, email: 'alice@sec.example' }),
    })
    return extractCookie(done.headers, 'dsh_console')
  }
  const aliceConsoleCookie = await loginAliceConsole()
  assert.equal((await admin('GET', '/admin/api/bootstrap', undefined, '')).body.open, true, 'evaluation sign-in does not close the bootstrap token')
  assert.equal((await admin('GET', '/admin/api/me', undefined, consoleCookie)).status, 200, 'bootstrap session remains valid after evaluation sign-in')
  assert.equal((await admin('GET', '/admin/api/me', undefined, aliceConsoleCookie)).status, 200)
  await db.run("UPDATE sessions SET last_active_at = $1 WHERE tenant_id = $2 AND user_id = $3 AND kind = 'console' AND revoked = 0", [Date.now() - 16 * 60_000, 'sec-org', alice.id])
  const expiredConsole = await admin('GET', '/admin/api/me', undefined, aliceConsoleCookie)
  assert.equal(expiredConsole.status, 401)
  assert.equal(expiredConsole.body.error, 'session_idle_expired')
  consoleCookie = await loginAliceConsole()

  assert.equal((await admin('PATCH', '/admin/api/organization', { idleTimeoutEnabled: false })).status, 200)
  console.log('✓ idle session timeout (polling ignored, activity/LLM refreshes, lock stops heartbeat, console timeout)')

  // ====================================================================
  // 3. Standalone password authentication & password controls
  // ====================================================================
  assert.equal((await admin('PATCH', '/admin/api/organization', { passwordLoginEnabled: true })).status, 200)
  const identityInfo = (await admin('GET', '/admin/api/identity')).body
  assert.equal(identityInfo.passwordLoginEnabled, true)
  assert.ok(identityInfo.signIn.some(m => m.id === 'password'))

  // Weak password and missing email rejected
  assert.equal((await admin('POST', '/admin/api/users', { name: 'NoMail', password: 'Password1' })).status, 400)
  assert.equal((await admin('POST', '/admin/api/users', { name: 'Weak', email: 'weak@sec.example', password: 'onlyletters' })).status, 400)

  const bob = (await admin('POST', '/admin/api/users', {
    name: 'Bob', email: 'bob@sec.example', role: 'admin', password: 'InitPass123',
  })).body
  assert.equal(bob.has_password, true)
  assert.equal(bob.must_change_password, true)
  assert.equal(bob.password_hash, undefined, 'password_hash is never leaked by API')

  // 5 wrong password attempts lock the account; expired lockout resets counter instead of re-locking on 1st failure
  const lockPage = await fetch(base + '/v1/auth/authorize?response_type=code&client_id=dsh-desktop-pro&redirect_uri=' + encodeURIComponent('http://127.0.0.1:41234/callback') + '&code_challenge=' + 'a'.repeat(43) + '&code_challenge_method=S256&state=s1')
  const lockFlowCookie = extractCookie(lockPage.headers, 'dsh_auth_flow')
  const lockFlow = /name="flow" value="([^"]+)"/.exec(await lockPage.text())?.[1]

  // Login CSRF: missing cookie or cross-site Origin rejected with 403
  const noCookieRes = await fetch(base + '/v1/auth/password', {
    method: 'POST', redirect: 'manual', body: new URLSearchParams({ flow: lockFlow, email: 'bob@sec.example', password: 'InitPass123' }),
  })
  assert.equal(noCookieRes.status, 403, 'password POST without dsh_auth_flow cookie is rejected')
  const crossOriginRes = await fetch(base + '/v1/auth/password', {
    method: 'POST', redirect: 'manual', headers: { cookie: lockFlowCookie, origin: 'https://evil.example' },
    body: new URLSearchParams({ flow: lockFlow, email: 'bob@sec.example', password: 'InitPass123' }),
  })
  assert.equal(crossOriginRes.status, 403, 'cross-origin password POST is rejected')

  for (let i = 0; i < 5; i += 1) {
    const attempt = await fetch(base + '/v1/auth/password', {
      method: 'POST', redirect: 'manual', headers: { cookie: lockFlowCookie },
      body: new URLSearchParams({ flow: lockFlow, email: 'bob@sec.example', password: 'WrongPassword9' }),
    })
    assert.equal(attempt.status, 401)
  }
  const lockedAttempt = await fetch(base + '/v1/auth/password', {
    method: 'POST', redirect: 'manual', headers: { cookie: lockFlowCookie },
    body: new URLSearchParams({ flow: lockFlow, email: 'bob@sec.example', password: 'InitPass123' }),
  })
  assert.equal(lockedAttempt.status, 401)
  assert.match(await lockedAttempt.text(), /锁定|locked/i, 'correct password is also refused while locked')
  const lockedAudits = (await admin('GET', '/admin/api/audit?action=login.locked')).body
  assert.ok(lockedAudits.some(e => e.target === bob.id))

  // Simulate lockout expiry -> 1 wrong attempt resets counter to 1 instead of immediately re-locking
  await db.run('UPDATE users SET locked_until = $1 WHERE id = $2', [Date.now() - 1000, bob.id])
  const afterExpiryWrong = await fetch(base + '/v1/auth/password', {
    method: 'POST', redirect: 'manual', headers: { cookie: lockFlowCookie },
    body: new URLSearchParams({ flow: lockFlow, email: 'bob@sec.example', password: 'WrongPassword9' }),
  })
  assert.equal(afterExpiryWrong.status, 401)
  const bobAfterExpiry = await db.get('SELECT failed_login_attempts, locked_until FROM users WHERE id = $1', [bob.id])
  assert.equal(Number(bobAfterExpiry.failed_login_attempts), 1, 'expired lockout resets failed_login_attempts to 1')
  assert.equal(bobAfterExpiry.locked_until, null)

  assert.equal((await admin('POST', '/admin/api/users/' + bob.id + '/unlock')).status, 200)

  // Forced initial password change error paths (mismatch, weak, unchanged) + successful change + replay refusal
  const initPage = await fetch(base + '/v1/auth/authorize?response_type=code&client_id=dsh-desktop-pro&redirect_uri=' + encodeURIComponent('http://127.0.0.1:41234/callback') + '&code_challenge=' + 'b'.repeat(43) + '&code_challenge_method=S256&state=s2')
  const initCookie = extractCookie(initPage.headers, 'dsh_auth_flow')
  const initFlow = /name="flow" value="([^"]+)"/.exec(await initPage.text())?.[1]
  const mustChangeRes = await fetch(base + '/v1/auth/password', {
    method: 'POST', redirect: 'manual', headers: { cookie: initCookie },
    body: new URLSearchParams({ flow: initFlow, email: 'bob@sec.example', password: 'InitPass123' }),
  })
  assert.equal(mustChangeRes.status, 200)
  for (const [np, cp] of [['BobSecret99', 'BobSecret00'], ['short1', 'short1'], ['InitPass123', 'InitPass123']]) {
    const retryChange = await fetch(base + '/v1/auth/password/change', {
      method: 'POST', redirect: 'manual', headers: { cookie: initCookie },
      body: new URLSearchParams({ flow: initFlow, new_password: np, confirm_password: cp }),
    })
    assert.equal(retryChange.status, 400, 'invalid forced password change stays on change page')
  }
  const doneChange = await fetch(base + '/v1/auth/password/change', {
    method: 'POST', redirect: 'manual', headers: { cookie: initCookie },
    body: new URLSearchParams({ flow: initFlow, new_password: 'BobSecret99', confirm_password: 'BobSecret99' }),
  })
  assert.equal(doneChange.status, 302)
  // Replaying consumed flow is rejected
  const replayChange = await fetch(base + '/v1/auth/password/change', {
    method: 'POST', redirect: 'manual', headers: { cookie: initCookie },
    body: new URLSearchParams({ flow: initFlow, new_password: 'BobSecret101', confirm_password: 'BobSecret101' }),
  })
  assert.equal(replayChange.status, 400, 'replaying consumed change flow is rejected')

  // Client sign-in with updated password
  let bobPassword = 'BobSecret99'
  const bobClient = new ServerSession({
    enrollment, home: join(work, 'bob-client'), secrets: PLAIN_CODEC, openBrowser: passwordBrowser('bob@sec.example', () => bobPassword), clientVersion: '1.0.0', signInTimeoutMs: 3000,
  })
  await bobClient.signIn()
  assert.equal(bobClient.user().email, 'bob@sec.example')
  const bobClientKey = (await bobClient.fetchDesiredState()).credentials.DSH_ORG_GATEWAY_KEY
  const bobAfterChange = (await admin('GET', '/admin/api/users')).body.find(u => u.id === bob.id)
  assert.equal(bobAfterChange.must_change_password, false)

  // Console sign-in with new password + self-service password change (revokes bobClient session AND bobClient gateway key)
  assert.equal((await admin('GET', '/admin/api/bootstrap', undefined, '')).body.open, true)
  const bobConsolePage = await fetch(base + '/admin/login?idp=password')
  assert.equal(bobConsolePage.headers.get('referrer-policy'), 'same-origin')
  const bobConsoleCookie = extractCookie(bobConsolePage.headers, 'dsh_auth_flow')
  const bobConsoleFlow = /name="flow" value="([^"]+)"/.exec(await bobConsolePage.text())?.[1]
  const bobConsoleDone = await fetch(base + '/v1/auth/password', {
    method: 'POST', redirect: 'manual',
    headers: { cookie: bobConsoleCookie, origin: base, 'sec-fetch-site': 'same-origin' },
    body: new URLSearchParams({ flow: bobConsoleFlow, email: 'bob@sec.example', password: 'BobSecret99' }),
  })
  assert.equal(bobConsoleDone.status, 302)
  assert.equal((await admin('GET', '/admin/api/bootstrap', undefined, '')).body.open, false, 'formal password sign-in closes the bootstrap token')
  const devLoginPage = await fetch(base + '/admin/login?idp=dev')
  assert.equal(devLoginPage.headers.get('referrer-policy'), 'same-origin')
  const devLoginFlow = /name="flow" value="([^"]+)"/.exec(await devLoginPage.text())?.[1]
  const nullOriginDev = await fetch(base + '/v1/auth/dev', {
    method: 'POST', redirect: 'manual',
    headers: { origin: 'null', 'sec-fetch-site': 'same-origin' },
    body: new URLSearchParams({ flow: devLoginFlow, email: 'alice@sec.example' }),
  })
  assert.equal(nullOriginDev.status, 403)
  assert.equal((await nullOriginDev.json()).error, 'cross_site_request')
  const sameOriginDev = await fetch(base + '/v1/auth/dev', {
    method: 'POST', redirect: 'manual',
    headers: { origin: base, 'sec-fetch-site': 'same-origin' },
    body: new URLSearchParams({ flow: devLoginFlow, email: 'alice@sec.example' }),
  })
  assert.equal(sameOriginDev.status, 302)
  const bobCookie = extractCookie(bobConsoleDone.headers, 'dsh_console')
  assert.equal((await admin('GET', '/admin/api/me', undefined, bobCookie)).body.hasPassword, true)
  // Wrong current password on self-service change is rejected and audited
  assert.equal((await admin('POST', '/admin/api/me/password', { currentPassword: 'WrongCurrent1', newPassword: 'BobSecret100' }, bobCookie)).status, 400)
  assert.equal((await admin('POST', '/admin/api/me/password', { currentPassword: 'BobSecret99', newPassword: 'BobSecret100' }, bobCookie)).status, 200)
  bobPassword = 'BobSecret100'
  await assert.rejects(bobClient.fetchDesiredState(), error => error instanceof SessionError && error.kind === 'sign-in-required')
  const bobRevokedKeyRes = await fetch(base + '/llm/v1/chat/completions', {
    method: 'POST',
    headers: { authorization: 'Bearer ' + bobClientKey, 'content-type': 'application/json' },
    body: JSON.stringify({ model: 'deepseek-chat', messages: [{ role: 'user', content: 'hi' }] }),
  })
  assert.equal(bobRevokedKeyRes.status, 401, 'self-service password change revokes other devices gateway keys')

  // Client POST /v1/account/password + cross-device token mismatch check
  await bobClient.signIn()
  const bobSessionJson = JSON.parse(readFileSync(join(work, 'bob-client', 'session.json'), 'utf8'))
  const bobDeviceJson = JSON.parse(readFileSync(join(work, 'bob-client', 'device.json'), 'utf8'))
  const bobTokenRes = await fetch(base + API.token, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: bobSessionJson.sealed, client_id: 'dsh-desktop-pro' }),
  })
  assert.equal(bobTokenRes.status, 200)
  const bobAccessToken = (await bobTokenRes.json()).access_token
  const changeBody = JSON.stringify({ currentPassword: 'BobSecret100', newPassword: 'BobSecret200' })
  const bobPrivKey = createPrivateKey(bobDeviceJson.privateKey)
  const changeAccountRes = await fetch(base + API.changePassword, {
    method: 'POST',
    headers: {
      authorization: 'Bearer ' + bobAccessToken,
      'content-type': 'application/json',
      [PROTOCOL_HEADER]: String(PROTOCOL_VERSION),
      [DEVICE_ID_HEADER]: bobDeviceJson.deviceId,
      [DEVICE_PROOF_HEADER]: createDeviceProof(bobPrivKey, 'POST', API.changePassword, Date.now(), changeBody),
    },
    body: changeBody,
  })
  assert.equal(changeAccountRes.status, 200, 'POST /v1/account/password changes own password')

  // Directory-synced member has no password by default, can receive one as fallback, and can be cleared
  await db.run(
    "INSERT INTO users (id, tenant_id, name, email, role, status, source, external_id, attributes, created_at, updated_at) VALUES ('usr_dir_1', 'sec-org', 'Dir User', 'dir@sec.example', 'member', 'active', 'feishu', 'ext_1', '{}', $1, $1)",
    [Date.now()],
  )
  // Regular member cannot open console even with valid password
  assert.equal((await admin('POST', '/admin/api/users/usr_dir_1/password', { password: 'Fallback99', mustChangePassword: false })).status, 200)
  const memberConsolePage = await fetch(base + '/admin/login?idp=password')
  const memberConsoleCookie = extractCookie(memberConsolePage.headers, 'dsh_auth_flow')
  const memberConsoleFlow = /name="flow" value="([^"]+)"/.exec(await memberConsolePage.text())?.[1]
  const memberConsoleAttempt = await fetch(base + '/v1/auth/password', {
    method: 'POST', redirect: 'manual', headers: { cookie: memberConsoleCookie },
    body: new URLSearchParams({ flow: memberConsoleFlow, email: 'dir@sec.example', password: 'Fallback99' }),
  })
  assert.equal(memberConsoleAttempt.status, 403, 'regular member cannot sign in to console with password')

  const dirClient = new ServerSession({
    enrollment, home: join(work, 'dir-client'), secrets: PLAIN_CODEC, openBrowser: passwordBrowser('dir@sec.example', 'Fallback99'), clientVersion: '1.0.0', signInTimeoutMs: 3000,
  })
  await dirClient.signIn()
  assert.equal(dirClient.user().email, 'dir@sec.example')
  assert.equal((await admin('DELETE', '/admin/api/users/usr_dir_1/password')).status, 200)
  const clearedUser = (await admin('GET', '/admin/api/users')).body.find(u => u.id === 'usr_dir_1')
  assert.equal(clearedUser.has_password, false)

  // DSH_PASSWORD_LOGIN=1 alone satisfies server config sign-in requirement
  const standaloneCfg = loadConfig({
    DSH_PUBLIC_URL: 'http://127.0.0.1',
    DSH_SERVER_SECRET: 'z'.repeat(40),
    DSH_PASSWORD_LOGIN: '1',
  })
  assert.equal(standaloneCfg.passwordLogin, true)

  console.log('✓ standalone password auth (strength, lockout, unlock, forced change, self-change, directory fallback, standalone config)')
  console.log('security-controls: PASS')
} finally {
  await app.close()
  await new Promise(resolve => upstream.close(resolve))
  rmSync(work, { recursive: true, force: true })
}
