// Shell, routing and sign-in.
import { lang, setLang, t, tf } from './i18n.js'
import { api, ROLE_LABEL } from './api.js'
import { badge, busy, button, callout, field, h, icon, initials, openDialog, toast } from './ui.js'
import * as overview from './page-overview.js'
import * as members from './page-members.js'
import * as profiles from './page-profiles.js'
import * as devices from './page-devices.js'
import * as audit from './page-audit.js'
import * as settings from './page-settings.js'
import * as models from './page-models.js'
import * as usage from './page-usage.js'
import * as identity from './page-identity.js'
import * as quotas from './page-quotas.js'
import * as market from './page-market.js'
import * as skills from './page-skills.js'
import * as mcps from './page-mcps.js'

const root = document.getElementById('app')
let me = null
let counts = { members: 0, devices: 0, profiles: 0 }
let dirty = false
/** Hash prefix within which unsaved changes survive navigation (a profile's tabs). */
let dirtyScope = ''
let lastHash = location.hash

const NAV = [
  { group: null, items: [{ href: '#/overview', label: t('概览'), icon: 'overview' }] },
  { group: t('工作区配置'), items: [
    { href: '#/profiles', label: t('场景包'), icon: 'layers', count: () => counts.profiles },
    { href: '#/models', match: ['#/models', '#/gateway'], label: t('模型与网关'), icon: 'cpu' },
    { href: '#/market', label: t('插件市场'), icon: 'store' },
    { href: '#/skills', label: t('Skill 库'), icon: 'book' },
    { href: '#/mcps', label: t('MCP 库'), icon: 'plug' },
  ] },
  { group: t('组织与管控'), items: [
    { href: '#/members', match: ['#/members', '#/departments', '#/identity'], label: t('成员与组织'), icon: 'people', count: () => counts.members },
    { href: '#/devices', match: ['#/devices', '#/distribution'], label: t('设备与接入'), icon: 'device', count: () => counts.devices },
    { href: '#/usage', match: ['#/usage', '#/quotas'], label: t('用量与额度'), icon: 'chart' },
    { href: '#/audit', label: t('审计日志'), icon: 'shield' },
  ] },
]

const ROUTES = [
  [/^#\/overview$/, overview.render],
  [/^#\/members$/, members.renderList],
  [/^#\/members\/([^/]+)$/, members.renderDetail],
  [/^#\/departments$/, members.renderDepartments],
  [/^#\/identity$/, identity.render],
  [/^#\/profiles$/, profiles.renderList],
  [/^#\/profiles\/([^/]+)(?:\/([a-z-]+))?$/, profiles.renderDetail],
  [/^#\/gateway$/, settings.renderGateway],
  [/^#\/models$/, models.render],
  [/^#\/usage$/, usage.render],
  [/^#\/quotas$/, quotas.render],
  [/^#\/market$/, (ctx) => market.render(ctx, 'approved')],
  [/^#\/market\/(blocked|sources)$/, market.render],
  [/^#\/skills$/, skills.renderList],
  [/^#\/skills\/([^/]+)$/, skills.renderDetail],
  [/^#\/mcps$/, mcps.render],
  [/^#\/devices$/, devices.render],
  [/^#\/audit$/, audit.render],
  [/^#\/distribution$/, settings.renderDistribution],
]

const RETURN_HASH_KEY = 'dsh-console-return-hash'

function rememberReturnHash() {
  try {
    if (location.hash.startsWith('#/') && location.hash !== '#/overview') sessionStorage.setItem(RETURN_HASH_KEY, location.hash)
  } catch { /* storage unavailable */ }
}

function consumeReturnHash() {
  try {
    const saved = sessionStorage.getItem(RETURN_HASH_KEY)
    sessionStorage.removeItem(RETURN_HASH_KEY)
    return saved && saved.startsWith('#/') ? saved : ''
  } catch { return '' }
}

function clearReturnHash() {
  try { sessionStorage.removeItem(RETURN_HASH_KEY) } catch { /* storage unavailable */ }
}

function orgDisplayName(name) {
  return lang === 'zh' && name === 'My Organisation' ? '我的组织' : name
}

function editOrganizationDialog() {
  const current = me.organization.name
  const input = h('input', { value: orgDisplayName(current), autocomplete: 'off', placeholder: t('例如：星辰科技') })
  return openDialog({
    title: t('修改组织名称'),
    compact: true,
    isDirty: () => input.value.trim() !== orgDisplayName(current),
    build: (close) => {
      const save = button(t('保存'), { kind: 'primary', onclick: () => busy(save, async () => {
        const next = await api('PATCH', '/admin/api/organization', { name: input.value.trim() })
        me.organization.name = next.name
        me.organization.revision = next.revision
        toast(t('已更新组织名称，在线设备将自动同步'))
        close(true)
        ctx.refresh()
      }) })
      input.addEventListener('keydown', (event) => { if (event.key === 'Enter') { event.preventDefault(); save.click() } })
      return {
        body: [field(t('组织名称'), input, t('展示在管理控制台、员工登录页与客户端设置中'))],
        actions: [button(t('取消'), { onclick: () => close() }), save],
      }
    },
  })
}

function shell(crumbs, content) {
  const hash = (location.hash || '#/overview').split('?')[0]
  const shownOrg = orgDisplayName(me.organization.name)
  const menuHost = h('div')
  const toggleMenu = (event) => {
    event.stopPropagation()
    if (menuHost.firstChild) { menuHost.replaceChildren(); return }
    const menu = h('div', { class: 'menu', role: 'menu' },
      h('div', { class: 'menu-head' }, h('div', { class: 'cell-title' }, displayName()), h('div', { class: 'cell-sub' }, ROLE_LABEL[me.role] ?? me.role)),
      ctx.canWrite() && h('button', { role: 'menuitem', onclick: () => { menuHost.replaceChildren(); void editOrganizationDialog() } }, icon('edit'), t('修改组织名称')),
      h('a', { href: '#/distribution', role: 'menuitem', onclick: () => menuHost.replaceChildren() }, icon('download'), t('员工接入')),
      h('a', { href: 'https://github.com/bruc3van/dsh-desktop-pro/blob/main/docs/enterprise' + (lang === 'zh' ? '.zh' : '') + '.md', target: '_blank', rel: 'noreferrer', role: 'menuitem', onclick: () => menuHost.replaceChildren() }, icon('book'), t('部署指南')),
      h('button', { role: 'menuitem', onclick: async () => { clearReturnHash(); await api('POST', '/admin/api/logout'); history.replaceState(null, '', location.pathname); location.reload() } }, icon('logout'), t('退出登录')))
    menuHost.replaceChildren(menu)
    document.addEventListener('click', function away(click) {
      if (!menu.contains(click.target)) { menuHost.replaceChildren(); document.removeEventListener('click', away) }
    })
  }
  root.replaceChildren(h('div', { class: 'shell' },
    h('aside', { class: 'sidebar' },
      h('a', { class: 'workspace-head', href: '#/overview', title: shownOrg },
        h('img', { class: 'brand-mark', src: '/console/logo.svg', alt: '' }),
        h('div', { class: 'workspace-meta' },
          h('div', { class: 'workspace-name' }, shownOrg),
          h('div', { class: 'workspace-sub' }, t('管理控制台')))),
      h('nav', { class: 'nav', 'aria-label': t('主导航') }, NAV.map(group => h('div', { class: 'nav-group' },
        group.group && h('div', { class: 'nav-group-label' }, group.group),
        group.items.map(item => {
          const prefixes = item.match ?? [item.href]
          const active = prefixes.some(prefix => hash === prefix || hash.startsWith(prefix + '/'))
          return h('a', { href: item.href, class: active ? 'active' : null, 'aria-current': active ? 'page' : null },
            icon(item.icon), item.label, item.count && h('span', { class: 'count' }, item.count()))
        }))))),
    h('header', { class: 'topbar' },
      h('nav', { class: 'crumbs', 'aria-label': t('位置') }, crumbs.map((crumb, index) => [
        index > 0 && h('span', { class: 'sep' }, '/'),
        crumb.href && index < crumbs.length - 1 ? h('a', { href: crumb.href }, crumb.label) : h('span', { class: 'here' }, crumb.label),
      ])),
      h('div', { class: 'spacer' }),
      languageSwitch(),
      h('button', { class: 'menu-trigger', onclick: toggleMenu, 'aria-haspopup': 'menu' }, h('span', { class: 'avatar' }, initials(displayName())), h('span', {}, displayName()), icon('down')),
      menuHost),
    h('main', { class: 'content' }, content)))
}

/** The bootstrap session has no person behind it; name it in the console's language. */
function displayName() {
  return me.role === 'bootstrap' ? t('初始管理员') : me.name
}

/** 中文 / English, remembered in this browser. Unsaved edits are guarded like any navigation. */
function languageSwitch() {
  return h('div', { class: 'lang-switch', role: 'group', 'aria-label': 'Language' },
    [['zh', '中文'], ['en', 'EN']].map(([code, label]) => h('button', {
      type: 'button', class: code === lang ? 'active' : null, 'aria-pressed': code === lang ? 'true' : 'false', lang: code === 'zh' ? 'zh-CN' : 'en',
      onclick: () => {
        if (code === lang) return
        if (dirty && !confirm(t('有未保存的修改，离开会丢失。确定离开吗？'))) return
        dirty = false
        setLang(code)
      },
    }, label)))
}

/** What every page receives. */
const ctx = {
  get me() { return me },
  query: new URLSearchParams(),
  canWrite: () => me?.role === 'admin' || me?.role === 'bootstrap',
  render: (crumbs, content) => shell(crumbs, content),
  setDirty: (value, scope = '') => { dirty = value; dirtyScope = scope },
  refresh: () => route(),
  editOrganization: () => editOrganizationDialog(),
  async signOut(nextHref = location.pathname) {
    clearReturnHash()
    await api('POST', '/admin/api/logout')
    if (nextHref === location.pathname) {
      history.replaceState(null, '', location.pathname)
      location.reload()
    } else {
      location.assign(nextHref)
    }
  },
  async refreshCounts() {
    const [users, deviceList, profileList, current] = await Promise.all([
      api('GET', '/admin/api/users'), api('GET', '/admin/api/devices'), api('GET', '/admin/api/profiles'), api('GET', '/admin/api/me'),
    ])
    me = current
    counts = {
      members: users.filter(user => user.status === 'active').length,
      devices: deviceList.filter(device => device.status === 'active').length,
      profiles: profileList.length,
    }
  },
}

async function route() {
  const [hash, query = ''] = (location.hash || '#/overview').split('?')
  ctx.query = new URLSearchParams(query)
  for (const [pattern, handler] of ROUTES) {
    const match = pattern.exec(hash)
    if (match === null) continue
    try {
      await ctx.refreshCounts()
      await handler(ctx, ...match.slice(1))
    } catch (error) {
      if (error.status === 401) { login(); return }
      shell([{ label: t('出错了') }], h('div', { class: 'callout bad' }, icon('alert'), h('div', {}, error.message)))
    }
    return
  }
  location.replace('#/overview')
}

window.addEventListener('hashchange', () => {
  if (me === null) { rememberReturnHash(); return }
  const staying = dirtyScope !== '' && location.hash.startsWith(dirtyScope)
  if (dirty && !staying && !confirm(t('有未保存的修改，离开会丢失。确定离开吗？'))) {
    history.replaceState(null, '', lastHash)
    return
  }
  const samePage = location.hash.split('/').slice(0, 3).join('/') === lastHash.split('/').slice(0, 3).join('/')
  if (!staying) { dirty = false; dirtyScope = '' }
  lastHash = location.hash
  void route().then(() => { if (!samePage) window.scrollTo(0, 0) })
})
window.addEventListener('beforeunload', (event) => { if (dirty) event.preventDefault() })

async function login() {
  rememberReturnHash()
  // Ask the server for first-run setup state and configured sign-in methods
  // (never the token). An older server without the endpoint answers 404.
  let info = null
  try { info = await api('GET', '/admin/api/bootstrap') } catch { info = null }
  const setupOpen = info?.open === true
  const hasAdmin = info?.hasAdmin ?? !setupOpen
  const needsInitialSetup = setupOpen && !hasAdmin
  const missingBootstrap = !setupOpen && info?.hasAdmin === false
  const orgName = info?.organization?.name ? orgDisplayName(info.organization.name) : ''
  const methods = Array.isArray(info?.signIn) ? info.signIn : []
  const ssoMethods = methods.filter(method => method.id !== 'dev')
  const hasDevLogin = methods.some(method => method.id === 'dev')

  const buildSignInMethods = (primary) => {
    const items = []
    for (const method of ssoMethods) {
      const name = method.labels?.[lang] ?? method.label
      items.push(h('a', {
        class: 'btn wide' + (primary ? ' primary' : ''),
        href: '/admin/login?idp=' + encodeURIComponent(method.id),
      }, tf('使用{name}登录', { name })))
    }
    if (hasDevLogin) {
      items.push(h('a', {
        class: 'btn wide' + (primary && ssoMethods.length === 0 ? ' primary' : ''),
        href: ssoMethods.length > 0 ? '/admin/login?idp=dev' : '/admin/login',
      }, t('使用评估邮箱登录'), badge(t('仅限试用'), 'warn plain')))
    } else if (info === null) {
      items.push(h('a', { class: 'btn wide' + (primary ? ' primary' : ''), href: '/admin/login' }, t('使用企业账号登录')))
    } else if (ssoMethods.length === 0) {
      items.push(h('div', { class: 'login-note' }, t('暂未配置企业登录方式，请先初始化后在「企业 IM 与登录」中接入飞书、钉钉、企业微信或 OIDC。')))
    }
    return h('div', { class: 'login-methods' }, items)
  }

  const buildTokenForm = (primary) => {
    const token = h('input', {
      type: 'password', autocomplete: 'off', id: 'bootstrap-token',
      placeholder: t('粘贴 DSH_BOOTSTRAP_TOKEN 的值'),
      oninput: () => { error.textContent = '' },
    })
    const error = h('div', { class: 'error', role: 'alert' })
    const submitBtn = button(primary ? t('登录并开始初始化') : t('用令牌登录'), { type: 'submit', kind: primary ? 'primary wide' : 'wide' })
    const submit = async (event) => {
      event.preventDefault()
      const value = token.value.trim()
      if (value === '') {
        error.textContent = t('请输入初始管理员令牌。')
        token.focus()
        return
      }
      error.textContent = ''
      submitBtn.disabled = true
      submitBtn.classList.add('busy')
      try {
        await api('POST', '/admin/api/session', { token: value })
        location.reload()
      } catch (failure) {
        error.textContent = failure.code === 'bootstrap_closed'
          ? t('已有管理员通过企业账号登录，初始令牌已失效，请改用企业账号登录。')
          : failure.status === 401
            ? t('令牌不正确，请核对服务端环境变量 DSH_BOOTSTRAP_TOKEN。')
            : failure.message
        token.focus()
      } finally {
        submitBtn.disabled = false
        submitBtn.classList.remove('busy')
      }
    }
    const help = primary
      ? t('取自服务端环境变量 DSH_BOOTSTRAP_TOKEN；登录后创建管理员账号并用企业账号登录一次，初始令牌将自动失效。')
      : t('见服务端环境变量 DSH_BOOTSTRAP_TOKEN；管理员首次通过企业账号登录后将自动失效。')
    return {
      input: token,
      node: h('form', { onsubmit: submit },
        h('div', { class: 'field' }, h('label', { for: 'bootstrap-token' }, t('初始管理员令牌')), token,
          h('div', { class: 'help' }, help), error),
        submitBtn),
    }
  }

  const subtitle = needsInitialSetup
    ? t('首次初始化 · 使用初始管理员令牌登录控制台')
    : orgName !== ''
      ? t('DSH Desktop Pro 控制台 · 管理员与审计员登录')
      : t('管理员与审计员登录')

  const body = []
  let focusTarget = null
  if (needsInitialSetup) {
    const form = buildTokenForm(true)
    focusTarget = form.input
    body.push(
      form.node,
      h('details', {},
        h('summary', {}, t('已有管理员账号？使用其他方式登录')),
        buildSignInMethods(false)),
    )
  } else {
    if (missingBootstrap) {
      body.push(callout('warn', t('尚未创建管理员账号，且服务端未配置 DSH_BOOTSTRAP_TOKEN。请在服务端环境变量中设置初始管理员令牌并重启。')))
    }
    body.push(buildSignInMethods(!missingBootstrap))
    if (setupOpen) {
      const form = buildTokenForm(false)
      body.push(
        h('p', { class: 'login-hint' }, t('管理员首次通过上方方式登录后，初始管理员令牌将自动失效。')),
        h('details', {},
          h('summary', {}, t('使用初始管理员令牌（应急）')),
          form.node),
      )
    }
  }

  root.replaceChildren(h('main', { class: 'login' }, h('div', { class: 'login-card' },
    h('div', { class: 'login-top' }, h('img', { class: 'brand-mark', src: '/console/logo.svg', alt: '' }), languageSwitch()),
    h('h1', {}, orgName || t('DSH Desktop Pro 控制台')),
    h('p', {}, subtitle),
    ...body)))
  focusTarget?.focus()
}

document.title = t('DSH Desktop Pro 控制台')
try {
  me = await api('GET', '/admin/api/me')
  const savedHash = consumeReturnHash()
  if (!location.hash) history.replaceState(null, '', savedHash || '#/overview')
  lastHash = location.hash
  await route()
} catch (error) {
  if (error.status === 401) login()
  else toast(error.message, 'bad')
}
