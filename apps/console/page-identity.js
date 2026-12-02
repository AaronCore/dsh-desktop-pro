// Identity sources (ADR-0008): visual IM directory & SSO setup (Feishu, DingTalk, WeCom, OIDC) + live directory sync.
import { lang, t, tf } from './i18n.js'
import { api } from './api.js'
import { duration, full } from './format.js'
import { absolute, badge, busy, button, callout, confirmAction, copyButton, empty, field, h, openDialog, pageHead, panel, setFieldError, table, tabs, timeCell, toast } from './ui.js'

export const SOURCE_LABEL = { feishu: t('飞书'), dingtalk: t('钉钉'), wecom: t('企业微信'), oidc: 'OIDC' }

const IM_PROVIDERS = [
  {
    id: 'feishu',
    title: () => t('飞书'),
    desc: () => t('同步飞书组织架构与在职成员，支持飞书一键授权登录'),
    consoleUrl: 'https://open.feishu.cn/app',
    consoleLabel: () => t('打开飞书开放平台 ↗'),
    tip: () => t('在飞书开放平台创建企业自建应用，按下面清单配置权限、数据范围与回调地址；修改后需发布应用版本。'),
  },
  {
    id: 'dingtalk',
    title: () => t('钉钉'),
    desc: () => t('同步钉钉部门树与员工信息，支持钉钉扫码/授权登录'),
    consoleUrl: 'https://open-dev.dingtalk.com/',
    consoleLabel: () => t('打开钉钉开放平台 ↗'),
    tip: () => t('在钉钉开放平台创建企业内部应用，按下面清单配置登录与通讯录读取权限、授权范围和回调地址；修改后需发布应用版本。'),
  },
  {
    id: 'wecom',
    title: () => t('企业微信'),
    desc: () => t('同步企微组织架构与在职成员，支持企微扫码登录'),
    consoleUrl: 'https://work.weixin.qq.com/wework_admin/frame#apps',
    consoleLabel: () => t('打开企微管理后台 ↗'),
    tip: () => t('在企业微信管理后台创建自建应用，按下面清单配置可见范围、登录可信域名和服务器可信 IP；请使用自建应用 Secret。'),
  },
]

function imSetupChecklist(kind, callbackUrl, initiallyOpen) {
  const setup = {
    feishu: {
      summaryTitle: () => t('查看飞书后台配置清单'),
      summaryHint: () => t('权限、数据范围与回调地址'),
      intro: () => t('权限名或权限 ID 都可复制后到飞书后台搜索。'),
      copyTitle: () => t('飞书接入配置清单'),
      steps: [
        { title: () => t('开启「网页应用」'), desc: () => t('应用能力 → 网页应用；记下 App ID 和 App Secret。') },
        {
          title: () => t('开通 API 权限'),
          desc: () => t('在「权限管理 → API 权限」逐个搜索并开通：'),
          items: [
            { name: '获取部门基础信息', id: 'contact:department.base:readonly' },
            { name: '获取通讯录部门组织架构信息', id: 'contact:department.organize:readonly' },
            { name: '获取用户基本信息', id: 'contact:user.base:readonly' },
            { name: '获取用户组织架构信息', id: 'contact:user.department:readonly' },
            { name: '获取用户受雇信息', id: 'contact:user.employee:readonly' },
            { name: '获取用户邮箱信息', id: 'contact:user.email:readonly', optional: true },
          ],
        },
        { title: () => t('设置数据权限'), desc: () => t('在「权限管理 → 数据权限」把通讯录权限范围设为全部成员。当前实现从根部门递归同步，部分范围会报 40004。'), copyLines: [() => t('数据权限：通讯录权限范围 = 全部成员')] },
        { title: () => t('填写重定向 URL'), desc: () => t('在「安全设置 → 重定向 URL」粘贴下方回调地址。') },
        { title: () => t('发布应用版本'), desc: () => t('权限或数据范围修改后必须重新发布，才会生效。'), copyLines: [() => t('修改后需要发布应用版本。')] },
      ],
    },
    dingtalk: {
      summaryTitle: () => t('查看钉钉后台配置清单'),
      summaryHint: () => t('权限、数据范围与回调地址'),
      intro: () => t('权限名或权限 ID 都可复制后到钉钉后台搜索。'),
      copyTitle: () => t('钉钉接入配置清单'),
      steps: [
        { title: () => t('创建企业内部应用'), desc: () => t('在钉钉开放平台创建企业内部应用，记录 Client ID、Client Secret 与 Corp ID。') },
        {
          title: () => t('开通 API 权限'),
          desc: () => t('在「开发配置 → 权限管理」逐个搜索并开通：'),
          items: [
            { name: 'Contact.User.Read', id: 'Contact.User.Read' },
            { name: '通讯录部门信息读权限', id: '通讯录部门信息读权限' },
            { name: '通讯录部门成员读权限', id: '通讯录部门成员读权限' },
          ],
        },
        { title: () => t('设置授权范围'), desc: () => t('在「权限管理 → 通讯录权限 → 授权范围」设为全部员工，同时确认应用可使用范围覆盖全员。只选部分部门或成员会导致 50002 / 50004。'), copyLines: [() => t('数据权限：通讯录授权范围 = 全部员工')] },
        { title: () => t('填写重定向 URL'), desc: () => t('在「开发配置 → 安全设置 → 重定向 URL（回调域名）」粘贴下方回调地址。') },
        { title: () => t('发布应用版本'), desc: () => t('权限或授权范围修改后必须创建并发布新版本，才会生效。'), copyLines: [() => t('修改后需要发布应用版本。')] },
      ],
    },
    wecom: {
      summaryTitle: () => t('查看企微后台配置清单'),
      summaryHint: () => t('可见范围、可信域名与服务器 IP'),
      intro: () => t('复制设置项名称，到企业微信管理后台对照配置。'),
      copyTitle: () => t('企微接入配置清单'),
      steps: [
        { title: () => t('创建自建应用'), desc: () => t('在企业微信管理后台「应用管理 → 自建」创建应用，记录 Corp ID、Agent ID 与 Secret。') },
        { title: () => t('设置可见范围'), desc: () => t('把自建应用「可见范围」设为全部成员，或至少覆盖需要同步的完整组织架构。范围不足会导致 60011 / 50002。'), copyLines: [() => t('应用可见范围 = 全部成员')] },
        { title: () => t('配置登录可信域名'), desc: () => t('开启企业微信授权登录，并把下方回调地址的域名配置到 OAuth 可信域名或 Web 网页授权回调域名。') },
        { title: () => t('配置可信 IP'), desc: () => t('如调用通讯录返回 60020，把 DSH 服务端公网出口 IP 加入企业可信 IP / 可信 IP 配置。') },
        { title: () => t('使用自建应用 Secret'), desc: () => t('这里必须填自建应用 Secret；不要使用「通讯录同步」Secret。') },
      ],
    },
  }[kind]

  const copyAll = button(t('复制配置清单'), { kind: 'small', iconName: 'copy', onclick: async () => {
    const lines = [setup.copyTitle()]
    setup.steps.forEach((item, index) => {
      lines.push(String(index + 1) + '. ' + item.title())
      for (const permission of item.items ?? []) lines.push('- ' + t(permission.name) + (permission.id === permission.name ? '' : ' (' + permission.id + ')') + (permission.optional ? ' [' + t('可选') + ']' : ''))
      for (const line of item.copyLines ?? []) lines.push(line())
    })
    lines.push(t('OAuth 回调地址（复制到应用后台）') + ': ' + callbackUrl)
    await navigator.clipboard.writeText(lines.join('\n'))
    toast(t('已复制'))
  } })
  const step = (item, extra) => h('li', { class: 'feishu-step' },
    h('div', { class: 'feishu-step-title' }, item.title()),
    h('div', { class: 'feishu-step-desc' }, item.desc()),
    extra)
  return h('details', { class: 'permission-setup', open: initiallyOpen ? true : null },
    h('summary', {},
      h('span', { class: 'permission-summary-title' }, setup.summaryTitle()),
      h('span', { class: 'permission-summary-hint' }, setup.summaryHint())),
    h('div', { class: 'permission-body' },
      h('div', { class: 'permission-body-head' },
        h('div', { class: 'section-desc' }, setup.intro()),
        copyAll),
      h('ol', { class: 'feishu-steps' }, setup.steps.map((item) => step(item,
        item.items !== undefined && h('div', { class: 'permission-rows' }, item.items.map(permission => h('div', { class: 'permission-row' },
          h('div', { class: 'permission-main' },
            h('div', { class: 'permission-name' }, t(permission.name), badge(permission.optional ? t('可选') : t('必需'), permission.optional ? 'plain' : 'accent')),
            permission.id !== permission.name && h('code', { class: 'permission-id' }, permission.id)),
          copyButton(permission.id)))))))))

}

const RUN_STATE = {
  running: { label: t('进行中'), tone: 'accent' },
  applied: { label: t('已同步'), tone: 'ok' },
  unchanged: { label: t('没有变化'), tone: '' },
  blocked: { label: t('已拦截'), tone: 'warn' },
  failed: { label: t('失败'), tone: 'bad' },
}

const TRIGGER = { schedule: t('定时'), manual: t('手动'), startup: t('启动') }

function runSummary(run) {
  const s = run.summary ?? {}
  const deptChanges = [
    s.departmentsCreated && tf('新增 {n} 个部门', { n: s.departmentsCreated }),
    s.departmentsUpdated && tf('更新 {n} 个部门', { n: s.departmentsUpdated }),
    s.departmentsRemoved && tf('删除 {n} 个部门', { n: s.departmentsRemoved }),
  ].filter(Boolean)
  const parts = [
    s.usersCreated && tf('新增 {n} 人', { n: s.usersCreated }),
    s.usersAdopted && tf('认领 {n} 人', { n: s.usersAdopted }),
    s.usersUpdated && tf('更新 {n} 人', { n: s.usersUpdated }),
    s.usersDisabled && tf('停用 {n} 人', { n: s.usersDisabled }),
    s.usersEnabled && tf('恢复 {n} 人', { n: s.usersEnabled }),
    ...deptChanges,
  ].filter(Boolean)
  if (run.status === 'blocked') return tf('将停用 {n} 人，超过上限 {limit} 人，已拦截', { n: s.usersDisabled ?? 0, limit: s.limit ?? 0 })
  if (run.status === 'failed') return run.error ?? ''
  return parts.length > 0 ? parts.join('，') : tf('{n} 人与通讯录一致', { n: s.unchanged ?? 0 })
}

function planBody(plan) {
  const u = plan.users
  const d = plan.departments
  const list = (title, items, line) => items.length === 0 ? null : h('div', { class: 'plan-group' },
    h('h3', {}, title, ' ', h('span', { class: 'count' }, items.length)),
    h('ul', { class: 'plan-list' }, items.slice(0, 200).map(item => h('li', {}, line(item)))),
    items.length > 200 && h('p', { class: 'faint' }, tf('还有 {n} 项未列出', { n: items.length - 200 })))
  const total = u.create.length + u.adopt.length + u.update.length + u.disable.length + u.enable.length + d.create.length + d.update.length + d.remove.length
  return [
    plan.blocked && callout('bad', tf('这次会停用 {n} 人，超过允许的上限（{limit} 人，受管理在职 {active} 人）。常见原因是应用的通讯录权限范围被改小，或接口暂时返回了空列表。确认无误才强制同步。', { n: plan.blocked.disabling, limit: plan.blocked.limit, active: plan.blocked.managedActive })),
    total === 0 && empty({ iconName: 'check', title: t('与通讯录一致'), text: tf('{n} 人没有变化。', { n: plan.unchanged }) }),
    list(t('新增成员'), u.create, user => [user.name, user.email && h('span', { class: 'faint' }, ' / ' + user.email)]),
    list(t('认领已有成员'), u.adopt, item => [item.name, h('span', { class: 'faint' }, ' → ' + item.user.name + t('（同一邮箱，保留角色和设备）'))]),
    list(t('更新成员'), u.update, item => [item.name, h('span', { class: 'faint' }, ' / ' + item.fields.map(field => ({ name: t('姓名'), email: t('邮箱'), department: t('部门') })[field]).join('、'))]),
    list(t('停用成员'), u.disable, item => [item.name, h('span', { class: 'faint' }, ' / ' + (item.reason === 'missing' ? t('已不在通讯录') : t('已离职或被冻结')))]),
    list(t('恢复成员'), u.enable, item => item.name),
    list(t('新增部门'), d.create, dep => dep.name),
    list(t('更新部门'), d.update, dep => [dep.was.name, dep.was.name !== dep.name ? ' → ' + dep.name : h('span', { class: 'faint' }, t('（上级部门变了）'))]),
    list(t('删除部门'), d.remove, dep => [dep.name, h('span', { class: 'faint' }, t('（成员改为不属于任何部门，这个部门的场景包分配一并删除）'))]),
  ]
}

async function syncNow(ctx, force) {
  const run = await api('POST', '/admin/api/identity/directory/sync', { force })
  const state = RUN_STATE[run.status] ?? RUN_STATE.failed
  toast(state.label + (run.status === 'applied' || run.status === 'blocked' || run.status === 'failed' ? '：' + runSummary(run) : ''), run.status === 'failed' || run.status === 'blocked' ? 'bad' : '')
  ctx.refresh()
}

function previewDialog(ctx, source) {
  const host = h('div', {}, h('p', { class: 'muted' }, t('正在读取通讯录…')))
  let plan
  return openDialog({
    title: tf('预览{source}同步', { source: SOURCE_LABEL[source] ?? source }),
    wide: true,
    build: (close) => {
      const apply = button(t('按预览同步'), { kind: 'primary', disabled: true, onclick: () => busy(apply, async () => {
        if (plan.blocked && !await confirmAction({ title: t('强制同步'), text: tf('将停用 {n} 人，他们的登录、网关 Key 和设备会立即失效。', { n: plan.blocked.disabling }), confirmLabel: t('强制同步'), typeToConfirm: String(plan.blocked.disabling) })) return
        await syncNow(ctx, plan.blocked !== null)
        close(true)
      }) })
      api('POST', '/admin/api/identity/directory/preview').then((result) => {
        plan = result
        host.replaceChildren(...planBody(result).filter(Boolean))
        apply.disabled = !ctx.canWrite()
        if (result.blocked) apply.textContent = t('确认后强制同步')
      }, (error) => { host.replaceChildren(callout('bad', error.message)) })
      return { body: host, actions: [button(t('关闭'), { onclick: () => close() }), apply] }
    },
  })
}

/** Visual configuration dialog for Feishu, DingTalk or WeCom — saves encrypted credentials and activates live without restart. */
export function imConfigDialog(ctx, kind, info) {
  const provider = IM_PROVIDERS.find(item => item.id === kind) ?? IM_PROVIDERS[0]
  const current = info?.configured?.directory?.kind === kind ? info.configured.directory : null
  const callbackUrl = info?.callbacks?.[kind] ?? (location.origin + '/v1/auth/' + kind + '/callback')
  const draft = {
    appId: current?.appId ?? '',
    appSecret: '',
    lark: current?.lark === true,
    clientId: current?.clientId ?? '',
    clientSecret: '',
    corpId: current?.corpId ?? '',
    agentId: current?.agentId ?? '',
    secret: '',
  }
  const pristine = JSON.stringify(draft)

  return openDialog({
    title: tf('接入{source}', { source: provider.title() }),
    wide: true,
    isDirty: () => JSON.stringify(draft) !== pristine,
    build: (close) => {
      const errors = {}
      const inputs = {}
      const reqErr = (key) => (errors[key] ??= h('div', { class: 'error', role: 'alert' }))
      const makeInput = (key, attrs) => {
        const el = h('input', { ...attrs, oninput: (e) => { draft[key] = e.target.value; setFieldError(el, reqErr(key), '') } })
        inputs[key] = el
        return el
      }
      const validate = () => {
        const requiredKeys = kind === 'feishu'
          ? ['appId', ...current?.hasSecret ? [] : ['appSecret']]
          : kind === 'dingtalk'
            ? ['clientId', ...current?.hasSecret ? [] : ['clientSecret'], 'corpId']
            : ['corpId', 'agentId', ...current?.hasSecret ? [] : ['secret']]
        let firstInvalid = null
        for (const key of requiredKeys) {
          if (setFieldError(inputs[key], reqErr(key), draft[key].trim() === '' ? t('请填写此项') : '')) firstInvalid ??= inputs[key]
        }
        if (firstInvalid) { firstInvalid.focus(); return false }
        return true
      }
      const persist = async (andSync) => {
        if (!validate()) return
        const body = kind === 'feishu'
          ? { kind, appId: draft.appId.trim(), appSecret: draft.appSecret.trim(), lark: draft.lark }
          : kind === 'dingtalk'
            ? { kind, clientId: draft.clientId.trim(), clientSecret: draft.clientSecret.trim(), corpId: draft.corpId.trim() }
            : { kind, corpId: draft.corpId.trim(), agentId: draft.agentId.trim(), secret: draft.secret.trim() }
        await api('PUT', '/admin/api/identity/directory', body)
        toast(tf('已接入{source}，授权登录与通讯录同步已生效', { source: provider.title() }))
        close(true)
        if (andSync) await syncNow(ctx, false)
        else ctx.refresh()
      }
      const saveOnly = button(t('仅保存'), { onclick: () => busy(saveOnly, () => persist(false)) })
      const saveAndSync = button(t('保存并同步'), { kind: 'primary', onclick: () => busy(saveAndSync, () => persist(true)) })

      const secretPlaceholder = current?.hasSecret ? t('已加密保存，留空则不修改') : t('粘贴应用 Secret')
      const fields = kind === 'feishu'
        ? [
          h('div', { class: 'field-row' },
            field('App ID', makeInput('appId', { class: 'mono', value: draft.appId, placeholder: 'cli_a1b2c3d4e5' }), null, reqErr('appId')),
            field('App Secret', makeInput('appSecret', { type: 'password', autocomplete: 'off', placeholder: secretPlaceholder }), null, reqErr('appSecret'))),
          h('label', { class: 'check' + (draft.lark ? ' on' : '') },
            h('input', { type: 'checkbox', checked: draft.lark, onchange: (e) => { draft.lark = e.target.checked; e.target.closest('.check').classList.toggle('on', draft.lark) } }),
            h('div', {}, h('div', { class: 'check-title' }, t('使用国际版 Lark')), h('div', { class: 'check-desc' }, t('使用 open.larksuite.com 接口')))),
        ]
        : kind === 'dingtalk'
          ? [
            h('div', { class: 'field-row' },
              field('Client ID (AppKey)', makeInput('clientId', { class: 'mono', value: draft.clientId, placeholder: 'dingxxxxxxxx' }), null, reqErr('clientId')),
              field('Client Secret (AppSecret)', makeInput('clientSecret', { type: 'password', autocomplete: 'off', placeholder: secretPlaceholder }), null, reqErr('clientSecret'))),
            field('Corp ID', makeInput('corpId', { class: 'mono', value: draft.corpId, placeholder: 'dingxxxxxxxx' }), t('在钉钉管理后台首页「企业信息」中查看'), reqErr('corpId')),
          ]
          : [
            h('div', { class: 'field-row' },
              field('Corp ID', makeInput('corpId', { class: 'mono', value: draft.corpId, placeholder: 'wwxxxxxxxx' }), null, reqErr('corpId')),
              field('Agent ID', makeInput('agentId', { class: 'mono', value: draft.agentId, placeholder: '1000002' }), null, reqErr('agentId'))),
            field('Secret', makeInput('secret', { type: 'password', autocomplete: 'off', placeholder: secretPlaceholder }), t('应用 Secret，加密存储于服务端'), reqErr('secret')),
          ]

      return {
        body: [
          callout('info', h('span', {}, provider.tip(), ' ', h('a', { href: provider.consoleUrl, target: '_blank', rel: 'noreferrer' }, provider.consoleLabel()))),
          imSetupChecklist(kind, callbackUrl, current === null),
          h('div', { class: 'field' },
            h('div', { class: 'label' }, t('OAuth 回调地址（复制到应用后台）')),
            h('div', { class: 'callback-box' }, h('code', {}, callbackUrl), copyButton(callbackUrl))),
          ...fields,
        ],
        actions: [button(t('取消'), { onclick: () => close() }), saveOnly, saveAndSync],
      }
    },
  })
}

export function oidcConfigDialog(ctx, info) {
  const current = info?.configured?.oidc ?? null
  const callbackUrl = info?.callbacks?.oidc ?? (location.origin + '/v1/auth/oidc/callback')
  const draft = {
    issuer: current?.issuer ?? '',
    clientId: current?.clientId ?? '',
    clientSecret: '',
    label: current?.label ?? t('企业 SSO'),
    trustEmail: current?.trustEmail === true,
  }
  const pristine = JSON.stringify(draft)

  return openDialog({
    title: t('配置 OIDC 单点登录'),
    wide: true,
    isDirty: () => JSON.stringify(draft) !== pristine,
    build: (close) => {
      const issuerError = h('div', { class: 'error', role: 'alert' })
      const clientIdError = h('div', { class: 'error', role: 'alert' })
      const issuerInput = h('input', { class: 'mono', value: draft.issuer, placeholder: 'https://login.example.com', oninput: (e) => { draft.issuer = e.target.value; setFieldError(issuerInput, issuerError, '') } })
      const clientIdInput = h('input', { class: 'mono', value: draft.clientId, oninput: (e) => { draft.clientId = e.target.value; setFieldError(clientIdInput, clientIdError, '') } })
      const save = button(t('保存'), { kind: 'primary', onclick: () => busy(save, async () => {
        let firstInvalid = null
        if (setFieldError(issuerInput, issuerError, !/^https?:\/\/[^\s#?]+$/i.test(draft.issuer.trim()) ? t('请填写正确的 Issuer 地址（生产环境须使用 https://）') : '')) firstInvalid ??= issuerInput
        if (setFieldError(clientIdInput, clientIdError, draft.clientId.trim() === '' ? t('请填写 Client ID') : '')) firstInvalid ??= clientIdInput
        if (firstInvalid) { firstInvalid.focus(); return }
        await api('PUT', '/admin/api/identity/oidc', { ...draft, issuer: draft.issuer.trim(), clientId: draft.clientId.trim() })
        toast(t('已保存 OIDC 登录配置'))
        close(true)
        ctx.refresh()
      }) })
      return {
        body: [
          h('div', { class: 'field' },
            h('div', { class: 'label' }, t('OAuth 回调地址（Redirect URI）')),
            h('div', { class: 'callback-box' }, h('code', {}, callbackUrl), copyButton(callbackUrl))),
          h('div', { class: 'field-row' },
            field('Issuer URL', issuerInput, t('生产环境须使用 https://；仅本机开发可使用 http:// 回环地址'), issuerError),
            field(t('按钮显示名'), h('input', { value: draft.label, placeholder: t('企业 SSO'), oninput: (e) => { draft.label = e.target.value } }))),
          h('div', { class: 'field-row' },
            field('Client ID', clientIdInput, null, clientIdError),
            field('Client Secret', h('input', { type: 'password', autocomplete: 'off', placeholder: current?.hasSecret ? t('已加密保存，留空则不修改') : t('可选（公开客户端可留空）'), oninput: (e) => { draft.clientSecret = e.target.value } }))),
          h('label', { class: 'check' + (draft.trustEmail ? ' on' : '') },
            h('input', { type: 'checkbox', checked: draft.trustEmail, onchange: (e) => { draft.trustEmail = e.target.checked; e.target.closest('.check').classList.toggle('on', draft.trustEmail) } }),
            h('div', {}, h('div', { class: 'check-title' }, t('信任未标记 email_verified 的邮箱')), h('div', { class: 'check-desc' }, t('仅当 IdP 不返回 email_verified 且由管理员统一管控邮箱时开启')))),
        ],
        actions: [button(t('取消'), { onclick: () => close() }), save],
      }
    },
  })
}

export async function render(ctx) {
  const info = await api('GET', '/admin/api/identity')
  const writable = ctx.canWrite()
  const directory = info.directory
  const configuredDir = info.configured?.directory ?? null
  const configuredOidc = info.configured?.oidc ?? null
  const sourceName = directory ? SOURCE_LABEL[directory.source] ?? directory.source : ''

  const disconnectDirectory = async () => {
    if (!await confirmAction({ title: tf('断开{source}接入', { source: sourceName }), text: t('断开后将停止通讯录自动同步并关闭该登录方式，已同步的成员与部门记录保留'), confirmLabel: t('断开') })) return
    await busy(null, async () => { await api('DELETE', '/admin/api/identity/directory'); toast(t('已断开 IM 接入')); ctx.refresh() })
  }
  const disconnectOidc = async () => {
    if (!await confirmAction({ title: t('断开 OIDC 登录'), text: t('断开后员工将无法通过该 OIDC 入口登录'), confirmLabel: t('断开') })) return
    await busy(null, async () => { await api('DELETE', '/admin/api/identity/oidc'); toast(t('已断开 OIDC 登录')); ctx.refresh() })
  }

  const imCards = h('div', { class: 'im-grid' },
    ...IM_PROVIDERS.map(provider => {
      const connected = configuredDir?.kind === provider.id
      const meta = connected
        ? (provider.id === 'feishu' ? configuredDir.appId : provider.id === 'dingtalk' ? configuredDir.clientId : configuredDir.corpId)
        : ''
      return h('div', { class: 'im-card' + (connected ? ' active' : '') },
        h('div', { class: 'im-card-head' },
          h('span', { class: 'im-card-title' }, provider.title()),
          connected ? badge(t('已接入'), 'ok') : badge(t('未接入'), 'plain')),
        h('div', { class: 'im-card-desc' }, provider.desc()),
        meta && h('div', { class: 'im-card-meta mono' }, meta),
        writable && h('div', { class: 'im-card-foot' },
          button(connected ? t('编辑配置') : t('接入'), { kind: 'small', onclick: () => imConfigDialog(ctx, provider.id, info) }),
          connected && !configuredDir.fromEnv && button(t('断开'), { kind: 'small ghost', onclick: disconnectDirectory })))
    }),
    h('div', { class: 'im-card' + (configuredOidc ? ' active' : '') },
      h('div', { class: 'im-card-head' },
        h('span', { class: 'im-card-title' }, 'OIDC SSO'),
        configuredOidc ? badge(t('已接入'), 'ok') : badge(t('未接入'), 'plain')),
      h('div', { class: 'im-card-desc' }, t('对接 Azure AD / Entra ID、Okta、Keycloak、Authing 等标准单点登录')),
      configuredOidc && h('div', { class: 'im-card-meta mono' }, configuredOidc.issuer),
      writable && h('div', { class: 'im-card-foot' },
        button(configuredOidc ? t('编辑配置') : t('接入'), { kind: 'small', onclick: () => oidcConfigDialog(ctx, info) }),
        configuredOidc && !configuredOidc.fromEnv && button(t('断开'), { kind: 'small ghost', onclick: disconnectOidc }))))

  const last = directory?.runs[0]
  const syncPanel = directory && panel({
    title: tf('{source}通讯录同步', { source: sourceName }),
    description: tf('每 {n} 分钟自动全量同步组织架构与成员，单次停用超 {p}% 时自动拦截', { n: directory.intervalMinutes, p: directory.maxDisablePercent }),
    actions: [
      h('a', { class: 'btn small ghost', href: '#/departments' }, t('按部门分配场景包')),
      button(t('预览变更'), { kind: 'small', iconName: 'search', onclick: () => previewDialog(ctx, directory.source) }),
      writable && button(t('同步'), { kind: 'small primary', iconName: 'refresh', onclick: (event) => busy(event.currentTarget, () => syncNow(ctx, false)) }),
    ],
    body: [
      h('dl', { class: 'props' },
        h('dt', {}, t('受管在职成员')), h('dd', { class: 'num' }, tf('{n} 人', { n: full(directory.managed) })),
        h('dt', {}, t('上次同步')), h('dd', {}, last ? [timeCell(last.startedAt), ' ', badge((RUN_STATE[last.status] ?? RUN_STATE.failed).label, (RUN_STATE[last.status] ?? RUN_STATE.failed).tone)] : t('尚未同步')),
        last && last.status !== 'unchanged' && [h('dt', {}, t('结果')), h('dd', { class: 'wrap' }, runSummary(last))]),
      last?.status === 'blocked' && callout('bad', t('上次同步因停用人数超限被拦截，请点击「预览变更」确认后再强制同步')),
    ],
  })

  const signIn = panel({
    title: t('当前生效的登录方式'),
    flush: true,
    body: table([
      { label: t('方式'), cell: method => h('div', {}, h('div', { class: 'cell-title' }, method.labels?.[lang] ?? method.label), method.id === 'dev' && h('div', { class: 'cell-sub' }, t('免密评估登录，仅限内网试用'))) },
      { label: t('回调地址'), cell: method => method.callbackUrl ? h('div', { class: 'title-line' }, h('code', { class: 'mono' }, method.callbackUrl), copyButton(method.callbackUrl)) : h('span', { class: 'faint' }, '—') },
      { label: t('适用范围'), className: 'wrap', cell: method => method.id === 'dev' ? t('成员列表里的任何邮箱')
        : method.id === 'oidc' ? t('已关联账号或 IdP 已验证邮箱的成员')
          : tf('来自{source}通讯录的成员', { source: SOURCE_LABEL[method.id] ?? method.id }) },
    ], info.signIn, { emptyState: empty({ iconName: 'key', title: t('未配置登录方式'), text: t('请在上方接入飞书、钉钉、企业微信或 OIDC') }) }),
  })

  const history = directory && panel({
    title: t('同步记录'),
    flush: true,
    body: table([
      { label: t('时间'), cell: run => h('span', { title: absolute(run.startedAt) }, timeCell(run.startedAt)) },
      { label: t('触发'), cell: run => TRIGGER[run.trigger] ?? run.trigger },
      { label: t('结果'), cell: run => { const state = RUN_STATE[run.status] ?? RUN_STATE.failed; return badge(state.label, state.tone) } },
      { label: t('变化'), className: 'wrap', cell: run => runSummary(run) },
      { label: t('耗时'), className: 'right', cell: run => run.finishedAt ? h('span', { class: 'num' }, duration(Math.max(0, run.finishedAt - run.startedAt))) : '—' },
    ], directory.runs, { emptyState: empty({ iconName: 'history', title: t('暂无同步记录') }) }),
  })

  ctx.render([{ label: t('成员与组织'), href: '#/members' }, { label: t('企业 IM 与登录') }], [
    pageHead({ title: t('成员与组织') }),
    tabs([
      { id: 'members', label: t('成员'), href: '#/members' },
      { id: 'departments', label: t('部门与权限'), href: '#/departments' },
      { id: 'identity', label: t('企业 IM 与登录'), href: '#/identity' },
    ], 'identity'),
    imCards,
    syncPanel,
    signIn,
    history,
  ].filter(Boolean))
}
