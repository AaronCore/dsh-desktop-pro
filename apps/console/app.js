// Shell, routing and sign-in.
import { lang, setLang, t, tf } from './i18n.js'
import { api, ROLE_LABEL, setUnauthorizedHandler } from './api.js'
import { sameDirtyScope } from './hash-scope.js'
import { badge, button, callout, closeAllDialogs, confirmAction, field, h, icon, initials, openDialog, orgDisplayName, setFieldError, toast } from './ui.js'
import * as overview from './page-overview.js'
import * as members from './page-members.js'
import * as profiles from './page-profiles.js'
import * as scenePacks from './page-scene-packs.js'
import * as devices from './page-devices.js'
import * as updates from './page-updates.js'
import * as audit from './page-audit.js'
import * as settings from './page-settings.js'
import * as models from './page-models.js'
import * as usage from './page-usage.js'
import * as identity from './page-identity.js'
import * as quotas from './page-quotas.js'
import * as market from './page-market.js'
import * as skills from './page-skills.js'
import * as mcps from './page-mcps.js'
import * as branding from './page-branding.js'

const root = document.getElementById('app')
let me = null
let counts = { members: 0, devices: 0, profiles: 0 }
let dirty = false
/** Hash prefix within which unsaved changes survive navigation (a profile's tabs). */
let dirtyScope = ''
let lastHash = location.hash
let routeVersion = 0

const NAV = [
  { group: null, items: [{ href: '#/overview', label: t('概览'), icon: 'overview' }] },
  { group: t('工作区配置'), items: [
    { href: '#/profiles', label: t('场景包'), icon: 'layers', count: () => counts.profiles },
    { href: '#/models', label: t('模型库'), icon: 'cpu' },
    { href: '#/market', label: t('插件市场'), icon: 'store' },
    { href: '#/skills', label: t('Skill 库'), icon: 'book' },
    { href: '#/mcps', label: t('MCP 库'), icon: 'plug' },
  ] },
  { group: t('组织与管控'), items: [
    { href: '#/members', match: ['#/members', '#/departments', '#/identity'], label: t('成员与组织'), icon: 'people', count: () => counts.members },
    { href: '#/devices', match: ['#/devices', '#/distribution', '#/updates'], label: t('设备与接入'), icon: 'device', count: () => counts.devices },
    { href: '#/branding', label: t('品牌与个性化'), icon: 'branding' },
    { href: '#/usage', match: ['#/usage', '#/usage/mcp', '#/quotas'], label: t('用量与额度'), icon: 'chart' },
    { href: '#/audit', label: t('审计日志'), icon: 'shield' },
  ] },
]

const ROUTES = [
  [/^#\/overview$/, overview.render],
  [/^#\/members$/, members.renderList],
  [/^#\/members\/([^/]+)(?:\/([a-z-]+))?$/, members.renderDetail],
  [/^#\/identity$/, identity.render],
  [/^#\/profiles$/, profiles.renderList],
  [/^#\/profiles\/templates$/, scenePacks.render],
  [/^#\/profiles\/([^/]+)(?:\/([a-z-]+))?$/, profiles.renderDetail],
  [/^#\/models$/, models.render],
  [/^#\/usage$/, usage.render],
  [/^#\/usage\/mcp$/, usage.renderMcp],
  [/^#\/quotas$/, quotas.render],
  [/^#\/market$/, (ctx) => market.render(ctx, 'approved')],
  [/^#\/market\/(blocked|sources|settings)$/, market.render],
  [/^#\/skills$/, skills.renderList],
  [/^#\/skills\/([^/]+)$/, skills.renderDetail],
  [/^#\/mcps$/, mcps.render],
  [/^#\/devices$/, devices.render],
  [/^#\/updates$/, updates.render],
  [/^#\/audit$/, audit.render],
  [/^#\/distribution$/, settings.renderDistribution],
  [/^#\/branding$/, branding.render],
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

const DOCS_ENTERPRISE_URL = () => 'https://github.com/bruc3van/dsh-desktop-pro/blob/main/docs/enterprise' + (lang === 'zh' ? '.zh' : '') + '.md'

function shell(crumbs, content) {
  const baseTitle = t('DSH Desktop Pro 控制台')
  const crumbTitles = crumbs.map(crumb => crumb.label).filter(Boolean).reverse()
  document.title = crumbTitles.length > 0 ? crumbTitles.join(' · ') + ' · ' + baseTitle : baseTitle
  const hash = (location.hash || '#/overview').split('?')[0]
  const shownOrg = orgDisplayName(me.organization.name)
  const menuHost = h('div')
  let closeMenu = null
  let triggerBtn = null
  const dismissMenu = (restoreFocus = false) => {
    if (closeMenu) { closeMenu(); closeMenu = null }
    menuHost.replaceChildren()
    triggerBtn?.setAttribute('aria-expanded', 'false')
    if (restoreFocus) triggerBtn?.focus()
  }
  const toggleMenu = (event) => {
    event.stopPropagation()
    if (menuHost.firstChild) { dismissMenu(false); return }
    const menu = h('div', { class: 'menu', role: 'menu' },
      h('div', { class: 'menu-head' },
        h('div', { class: 'cell-title' }, displayName()),
        h('div', { class: 'cell-sub' }, ROLE_LABEL[me.role] ?? me.role),
        me.serverVersion && h('div', { class: 'cell-sub mono' }, 'Console v' + me.serverVersion)),
      ctx.canWrite() && h('button', { role: 'menuitem', onclick: () => { dismissMenu(false); location.hash = '#/branding' } }, icon('branding'), t('品牌与个性化')),
      me.hasPassword === true && h('button', { role: 'menuitem', onclick: () => { dismissMenu(false); changeOwnPasswordDialog() } }, icon('key'), t('修改密码')),
      h('a', { href: DOCS_ENTERPRISE_URL(), target: '_blank', rel: 'noreferrer', role: 'menuitem', onclick: () => dismissMenu(false) }, icon('book'), t('部署指南')),
      h('button', { role: 'menuitem', onclick: async () => { clearReturnHash(); await api('POST', '/admin/api/logout'); history.replaceState(null, '', location.pathname); location.reload() } }, icon('logout'), t('退出登录')))
    menuHost.replaceChildren(menu)
    triggerBtn?.setAttribute('aria-expanded', 'true')
    const onAway = (click) => {
      if (!menu.contains(click.target) && !triggerBtn?.contains(click.target)) dismissMenu(false)
    }
    const onKey = (keyEvent) => {
      if (keyEvent.key === 'Escape') { keyEvent.preventDefault(); dismissMenu(true) }
    }
    document.addEventListener('click', onAway)
    document.addEventListener('keydown', onKey)
    closeMenu = () => {
      document.removeEventListener('click', onAway)
      document.removeEventListener('keydown', onKey)
    }
    if (event.detail === 0) menu.querySelector('[role="menuitem"]')?.focus()
  }
  triggerBtn = h('button', { class: 'menu-trigger', onclick: toggleMenu, 'aria-haspopup': 'menu', 'aria-expanded': 'false' }, h('span', { class: 'avatar' }, initials(displayName())), h('span', {}, displayName()))
  const topbarNav = crumbs.length > 1
    ? h('nav', { class: 'crumbs', 'aria-label': t('页面路径') }, crumbs.flatMap((crumb, index) => [
      index > 0 && h('span', { class: 'sep', 'aria-hidden': 'true' }, '/'),
      index < crumbs.length - 1 && crumb.href
        ? h('a', { href: crumb.href }, crumb.label)
        : h('span', { class: 'here', 'aria-current': 'page' }, crumb.label),
    ]))
    : null
  root.replaceChildren(h('div', { class: 'shell' },
    h('aside', { class: 'sidebar' },
      h('a', { class: 'workspace-head', href: '#/overview', title: shownOrg },
        h('img', { class: 'brand-mark', src: '/console/logo.svg', alt: '' }),
        h('div', { class: 'workspace-meta' },
          h('div', { class: 'workspace-name' }, shownOrg))),
      h('nav', { class: 'nav', 'aria-label': t('主导航') }, NAV.map(group => h('div', { class: 'nav-group' },
        group.group && h('div', { class: 'nav-group-label' }, group.group),
        group.items.map(item => {
          const prefixes = item.match ?? [item.href]
          const active = prefixes.some(prefix => hash === prefix || hash.startsWith(prefix + '/'))
          return h('a', { href: item.href, class: active ? 'active' : null, 'aria-current': active ? 'page' : null },
            icon(item.icon), item.label, item.count && h('span', { class: 'count' }, item.count()))
        }))))),
    h('header', { class: 'topbar' },
      topbarNav,
      h('div', { class: 'spacer' }),
      languageSwitch(),
      triggerBtn,
      menuHost),
    h('main', { class: 'content' }, content)))
}

/** The bootstrap session has no person behind it; name it in the console's language. */
function displayName() {
  return me.role === 'bootstrap' ? t('初始管理员') : me.name
}

function changeOwnPasswordDialog() {
  const currentError = h('div', { class: 'error', role: 'alert' })
  const newError = h('div', { class: 'error', role: 'alert' })
  const confirmError = h('div', { class: 'error', role: 'alert' })
  const currentInput = h('input', { type: 'password', autocomplete: 'current-password', oninput: () => setFieldError(currentInput, currentError, '') })
  const newInput = h('input', { type: 'password', autocomplete: 'new-password', oninput: () => setFieldError(newInput, newError, '') })
  const confirmInput = h('input', { type: 'password', autocomplete: 'new-password', oninput: () => setFieldError(confirmInput, confirmError, '') })
  return openDialog({
    title: t('修改密码'),
    isDirty: () => currentInput.value !== '' || newInput.value !== '' || confirmInput.value !== '',
    build: (close) => {
      const save = button(t('保存'), {
        kind: 'primary',
        onclick: async () => {
          let firstInvalid = null
          if (setFieldError(currentInput, currentError, currentInput.value === '' ? t('请输入当前密码') : '')) firstInvalid ??= currentInput
          const next = newInput.value
          const weak = next.length < 8 || next.length > 128 || !/[A-Za-z]/.test(next) || !/[0-9]/.test(next)
          if (setFieldError(newInput, newError, weak ? t('密码须为 8–128 位，且同时包含英文字母与数字') : '')) firstInvalid ??= newInput
          if (setFieldError(confirmInput, confirmError, confirmInput.value !== next ? t('两次输入的新密码不一致') : '')) firstInvalid ??= confirmInput
          if (firstInvalid) { firstInvalid.focus(); return }
          save.disabled = true
          save.classList.add('busy')
          try {
            await api('POST', '/admin/api/me/password', { currentPassword: currentInput.value, newPassword: next })
            toast(t('密码已更新'))
            close(true)
          } catch (error) {
            if (error.code === 'invalid_current_password') {
              setFieldError(currentInput, currentError, error.message)
              currentInput.focus()
            } else {
              setFieldError(newInput, newError, error.message)
              newInput.focus()
            }
          } finally {
            save.disabled = false
            save.classList.remove('busy')
          }
        },
      })
      return {
        body: [
          field(t('当前密码'), currentInput, null, currentError),
          field(t('新密码'), newInput, t('密码须为 8–128 位，且同时包含英文字母与数字'), newError),
          field(t('确认新密码'), confirmInput, null, confirmError),
        ],
        actions: [button(t('取消'), { onclick: () => close() }), save],
      }
    },
  })
}

/** 中文 / English, remembered in this browser. Unsaved edits are guarded like any navigation. */
function languageSwitch() {
  return h('div', { class: 'lang-switch', role: 'group', 'aria-label': 'Language' },
    [['zh', '中文'], ['en', 'EN']].map(([code, label]) => h('button', {
      type: 'button', class: code === lang ? 'active' : null, 'aria-pressed': code === lang ? 'true' : 'false', lang: code === 'zh' ? 'zh-CN' : 'en',
      onclick: async () => {
        if (code === lang) return
        if (dirty && !await confirmAction({ title: t('离开当前页面？'), text: t('未保存的修改将会丢失'), confirmLabel: t('离开') })) return
        dirty = false
        setLang(code)
      },
    }, label)))
}

/** What every page receives. */
const ctx = {
  canWrite: () => me?.role === 'admin' || me?.role === 'bootstrap',
  editOrganization: () => { location.hash = '#/branding' },
  changeOwnPassword: () => changeOwnPasswordDialog(),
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
}

async function route() {
  const version = ++routeVersion
  const bareHash = location.hash.split('?')[0]
  if (bareHash === '#/gateway') {
    lastHash = '#/models?section=gateway'
    history.replaceState(null, '', lastHash)
  } else if (bareHash === '#/departments') {
    lastHash = '#/members'
    history.replaceState(null, '', lastHash)
  }
  const [hash, query = ''] = (location.hash || '#/overview').split('?')
  const currentHash = location.hash
  const isCurrent = () => version === routeVersion && location.hash === currentHash
  for (const [pattern, handler] of ROUTES) {
    const match = pattern.exec(hash)
    if (match === null) continue
    try {
      const navigation = await api('GET', '/admin/api/navigation')
      if (!isCurrent()) return
      me = navigation.me
      counts = navigation.counts
      await handler({
        ...ctx,
        me: navigation.me,
        query: new URLSearchParams(query),
        canWrite: () => navigation.me.role === 'admin' || navigation.me.role === 'bootstrap',
        render: (crumbs, content) => { if (isCurrent()) shell(crumbs, content) },
        setDirty: (value, scope = '') => { if (isCurrent()) { dirty = value; dirtyScope = scope } },
        refresh: () => { if (isCurrent()) return route() },
      }, ...match.slice(1))
    } catch (error) {
      if (!isCurrent() || error.status === 401) return
      shell([{ label: t('出错了') }], h('div', { class: 'callout bad' }, icon('alert'), h('div', {}, error.message)))
    }
    return
  }
  location.replace('#/overview')
}

window.addEventListener('hashchange', () => {
  if (me === null) { rememberReturnHash(); return }
  const nextHash = location.hash
  const staying = sameDirtyScope(dirtyScope, nextHash)
  const proceed = () => {
    closeAllDialogs()
    const samePage = nextHash.split('/').slice(0, 3).join('/') === lastHash.split('/').slice(0, 3).join('/')
    if (!staying) { dirty = false; dirtyScope = '' }
    lastHash = nextHash
    if (!samePage) window.scrollTo(0, 0)
    void route()
  }
  if (dirty && !staying) {
    history.replaceState(null, '', lastHash)
    void confirmAction({ title: t('离开当前页面？'), text: t('未保存的修改将会丢失'), confirmLabel: t('离开'), keepOnRoute: true }).then((confirmed) => {
      if (!confirmed) return
      history.replaceState(null, '', nextHash)
      proceed()
    })
    return
  }
  proceed()
})
window.addEventListener('beforeunload', (event) => { if (dirty) event.preventDefault() })

async function login(prefetchedInfo) {
  dirty = false
  dirtyScope = ''
  document.title = t('DSH Desktop Pro 控制台')
  closeAllDialogs({ includeLeaveGuard: true })
  rememberReturnHash()
  // Ask the server for first-run setup state and configured sign-in methods
  // (never the token). An older server without the endpoint answers 404.
  let info = prefetchedInfo ?? null
  if (info === null) {
    try { info = await api('GET', '/admin/api/bootstrap') } catch { info = null }
  }
  const setupOpen = info?.open === true
  const hasAdmin = info?.hasAdmin ?? !setupOpen
  const needsInitialSetup = setupOpen && !hasAdmin
  const missingBootstrap = !setupOpen && info?.hasAdmin === false
  const orgName = info?.organization?.name ? orgDisplayName(info.organization.name) : ''
  const methods = Array.isArray(info?.signIn) ? info.signIn : []
  const ssoMethods = methods.filter(method => method.id !== 'dev' && method.id !== 'password')
  const hasPasswordLogin = methods.some(method => method.id === 'password')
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
    if (hasPasswordLogin) {
      items.push(h('a', {
        class: 'btn wide' + (primary && ssoMethods.length === 0 ? ' primary' : ''),
        href: '/admin/login?idp=password',
      }, t('使用账号密码登录')))
    }
    if (hasDevLogin) {
      items.push(h('a', {
        class: 'btn wide' + (primary && ssoMethods.length === 0 && !hasPasswordLogin ? ' primary' : ''),
        href: ssoMethods.length > 0 || hasPasswordLogin ? '/admin/login?idp=dev' : '/admin/login',
      }, t('使用评估邮箱登录'), badge(t('仅限试用'), 'warn plain')))
      if (ssoMethods.length === 0 && !hasPasswordLogin) {
        items.push(h('div', { class: 'login-note' }, t('尚未启用正式登录方式。登录后可在「成员与组织 → 登录与通讯录」中接入企业 SSO 或启用账号密码登录')))
      }
    } else if (info === null) {
      items.push(h('a', { class: 'btn wide' + (primary ? ' primary' : ''), href: '/admin/login' }, t('使用企业账号登录')))
    } else if (ssoMethods.length === 0 && !hasPasswordLogin) {
      items.push(h('div', { class: 'login-note' }, t('尚未配置企业登录方式。完成初始化后，可在「成员与组织 → 登录与通讯录」中接入飞书、钉钉、企业微信或 OIDC')))
    }
    return h('div', { class: 'login-methods' }, items)
  }

  const buildTokenForm = (primary) => {
    const error = h('div', { class: 'error', role: 'alert' })
    const token = h('input', {
      type: 'password', autocomplete: 'off', id: 'bootstrap-token',
      placeholder: t('粘贴部署时配置的初始令牌'),
      oninput: () => { setFieldError(token, error, '') },
    })
    const submitBtn = button(primary ? t('登录并开始初始化') : t('使用令牌登录'), { type: 'submit', kind: primary ? 'primary wide' : 'wide' })
    const submit = async (event) => {
      event.preventDefault()
      const value = token.value.trim()
      if (value === '') {
        setFieldError(token, error, t('请输入初始管理员令牌'))
        token.focus()
        return
      }
      setFieldError(token, error, '')
      submitBtn.disabled = true
      submitBtn.classList.add('busy')
      try {
        await api('POST', '/admin/api/session', { token: value })
        location.reload()
      } catch (failure) {
        setFieldError(token, error, failure.code === 'bootstrap_closed'
          ? t('已有管理员使用企业账号登录，初始令牌已失效，请改用企业账号登录')
          : failure.status === 401
            ? t('初始令牌不正确，请核对服务端环境变量 DSH_BOOTSTRAP_TOKEN')
            : failure.message)
        token.focus()
      } finally {
        submitBtn.disabled = false
        submitBtn.classList.remove('busy')
      }
    }
    const help = h('span', {},
      primary
        ? t('取自服务端环境变量 DSH_BOOTSTRAP_TOKEN，正式管理员首次登录后自动失效')
        : t('取自服务端环境变量 DSH_BOOTSTRAP_TOKEN'),
      ' ',
      h('a', { href: DOCS_ENTERPRISE_URL(), target: '_blank', rel: 'noreferrer' }, t('如何获取 ↗')))
    return {
      input: token,
      node: h('form', { onsubmit: submit },
        h('div', { class: 'field' }, h('label', { for: 'bootstrap-token' }, t('初始管理员令牌')), token,
          h('div', { class: 'help' }, help), error),
        submitBtn),
    }
  }

  const subtitle = needsInitialSetup
    ? t('使用初始令牌完成控制台初始化')
    : t('管理员与审计员登录')

  const body = []
  let focusTarget = null
  if (needsInitialSetup) {
    const form = buildTokenForm(true)
    focusTarget = form.input
    body.push(
      form.node,
      h('details', {},
        h('summary', {}, t('已有管理员账号？切换登录方式')),
        buildSignInMethods(false)),
    )
  } else {
    if (missingBootstrap) {
      body.push(callout('warn', t('当前没有活跃管理员。首次部署请配置 DSH_BOOTSTRAP_TOKEN。已完成初始化的组织请由服务端运维人员恢复管理权限。')))
    }
    body.push(buildSignInMethods(!missingBootstrap))
    if (setupOpen) {
      const form = buildTokenForm(false)
      body.push(
        h('p', { class: 'login-hint' }, t('管理员首次通过正式方式登录后，初始令牌将自动失效')),
        h('details', {},
          h('summary', {}, t('使用初始令牌登录')),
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
setUnauthorizedHandler((_, code) => {
  if (me === null) return
  me = null
  dirty = false
  dirtyScope = ''
  routeVersion += 1
  toast(code === 'session_idle_expired' ? t('长时间未活跃，登录状态已自动退出，请重新登录') : t('登录状态已过期，请重新登录'), 'bad')
  void login()
})
let initialBootstrap = null
try { initialBootstrap = await api('GET', '/admin/api/bootstrap') } catch { initialBootstrap = null }
if (initialBootstrap?.authenticated === false) {
  await login(initialBootstrap)
} else {
  try {
    me = await api('GET', '/admin/api/me')
    const savedHash = consumeReturnHash()
    if (!location.hash) history.replaceState(null, '', savedHash || '#/overview')
    lastHash = location.hash
    await route()
  } catch (error) {
    if (error.status === 401) await login(initialBootstrap)
    else toast(error.message, 'bad')
  }
}
