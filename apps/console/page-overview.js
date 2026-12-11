import { t, tf } from './i18n.js'
import { actionLabel, actionTone, api, deviceState } from './api.js'
import { effectiveProfilesForUser } from './page-profiles.js'
import { rolloutPanel, tally } from './rollout.js'
import { absolute, badge, busy, button, empty, field, h, icon, openDialog, pageHead, panel, relative, setFieldError, toast } from './ui.js'
import { compact, full, percent, shiftDay, yuan } from './format.js'

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/

/** Audit actions that do not change organisation configuration or membership. */
const NOISE_ACTIONS = new Set([
  'console.login',
  'logout',
  'login.succeeded',
  'login.refused',
  'desired-state.served',
  'desired-state.applied',
  'usage.exported',
])

function createFirstAdminDialog(ctx) {
  const nameError = h('div', { class: 'error', role: 'alert' })
  const emailError = h('div', { class: 'error', role: 'alert' })
  const name = h('input', { autocomplete: 'off', placeholder: t('例如：张明'), oninput: () => setFieldError(name, nameError, '') })
  const email = h('input', { type: 'email', autocomplete: 'off', placeholder: 'admin@example.com', oninput: () => setFieldError(email, emailError, '') })
  return openDialog({
    title: t('新建首位管理员'),
    compact: true,
    isDirty: () => name.value.trim() !== '' || email.value.trim() !== '',
    build: (close) => {
      const save = button(t('新建管理员'), { kind: 'primary', onclick: () => busy(save, async () => {
        const trimmedName = name.value.trim()
        const trimmedEmail = email.value.trim()
        let firstInvalid = null
        if (setFieldError(name, nameError, trimmedName === '' ? t('请填写姓名') : '')) firstInvalid ??= name
        if (setFieldError(email, emailError, !EMAIL_RE.test(trimmedEmail) ? t('请填写正确的邮箱地址，例如 name@example.com') : '')) firstInvalid ??= email
        if (firstInvalid) { firstInvalid.focus(); return }
        await api('POST', '/admin/api/users', { name: trimmedName, email: trimmedEmail, role: 'admin' })
        toast(tf('已新建管理员「{name}」，请退出并改用企业账号登录', { name: trimmedName }))
        close(true)
        ctx.refresh()
      }) })
      for (const input of [name, email]) {
        input.addEventListener('keydown', (event) => { if (event.key === 'Enter') { event.preventDefault(); save.click() } })
      }
      return {
        body: [
          field(t('姓名'), name, null, nameError),
          field(t('邮箱'), email, t('须与后续登录控制台的企业邮箱一致'), emailError),
        ],
        actions: [button(t('取消'), { onclick: () => close() }), save],
      }
    },
  })
}

function eventIcon(action) {
  if (action.startsWith('profile.') || action.startsWith('binding.')) return 'layers'
  if (action.startsWith('catalog.')) return 'cpu'
  if (action.startsWith('user.') || action.startsWith('users.') || action.startsWith('department.')) return 'people'
  if (action.startsWith('device.') || action.startsWith('client-update.') || action.startsWith('client-release.')) return 'device'
  if (action.startsWith('market.')) return 'store'
  if (action.startsWith('skill.')) return 'book'
  if (action.startsWith('mcp.')) return 'plug'
  if (action.startsWith('quota.')) return 'gauge'
  if (action.startsWith('identity.') || action.startsWith('directory.')) return 'key'
  if (action.startsWith('organization.')) return 'building'
  return 'edit'
}

export function eventTargetText(event, lookup) {
  const detail = event.detail && typeof event.detail === 'object' ? event.detail : null
  const target = event.target ?? ''
  if (event.action.startsWith('profile.')) return lookup.profiles?.get(target) ?? detail?.name ?? target
  if (event.action === 'binding.created' || event.action === 'binding.deleted') {
    const profileId = detail?.profile ?? detail?.profileId ?? detail?.profile_id ?? lookup.bindingProfile?.get(target)
    const profileName = profileId ? lookup.profiles?.get(profileId) : ''
    return profileName || ''
  }
  if (event.action === 'users.imported' && detail !== null) {
    return tf('新增 {c} 人，更新 {u} 人', { c: detail.created ?? 0, u: detail.updated ?? 0 })
  }
  if (event.action.startsWith('catalog.model.')) return lookup.models?.get(target) ?? detail?.name ?? target
  if (event.action.startsWith('catalog.upstream.')) return lookup.upstreams?.get(target) ?? detail?.name ?? target
  if (event.action.startsWith('user.') || event.action.startsWith('directory.user.')) return lookup.users?.get(target) ?? detail?.name ?? target
  if (event.action.startsWith('department.') || event.action.startsWith('directory.department.')) return lookup.departments?.get(target) ?? detail?.name ?? target
  if (event.action.startsWith('skill.')) return lookup.skills?.get(target) ?? detail?.title ?? target
  if (event.action.startsWith('mcp.')) return lookup.mcps?.get(target) ?? detail?.title ?? target
  if (event.action.startsWith('market.source.')) return lookup.sources?.get(target) ?? detail?.name ?? detail?.url ?? target
  if (event.action.startsWith('market.plugin.')) return target
  if (event.action === 'organization.updated') return detail?.name ?? ''
  return target
}

function eventDetailDrawer(event, actor, targetLabel) {
  return openDialog({
    title: actionLabel(event.action),
    drawer: true,
    build: (close) => ({
      body: [
        h('dl', { class: 'props' },
          h('dt', {}, t('时间')), h('dd', {}, absolute(event.at)),
          h('dt', {}, t('操作人')), h('dd', {}, actor),
          targetLabel && [h('dt', {}, t('对象')), h('dd', {}, targetLabel)],
          h('dt', {}, t('序号')), h('dd', { class: 'num' }, '#' + event.seq)),
        event.detail !== undefined && h('details', { class: 'details-box', open: true },
          h('summary', {}, t('变更详情')),
          h('pre', { class: 'code' }, JSON.stringify(event.detail, null, 2))),
      ].filter(Boolean),
      actions: [
        h('a', { class: 'btn ghost', href: '#/audit', onclick: () => close() }, t('查看审计日志')),
        button(t('关闭'), { onclick: () => close() }),
      ],
    }),
  })
}

function miniTrendChart(summary, today) {
  const from = shiftDay(today, -13)
  const byDay = new Map((summary.series ?? []).map(row => [row.key, row]))
  const days = []
  for (let day = from; day <= today; day = shiftDay(day, 1)) days.push(day)
  const values = days.map(day => byDay.get(day)?.costMicros ?? 0)
  const totalCost = values.reduce((sum, v) => sum + v, 0)
  const totalReqs = days.reduce((sum, day) => sum + (byDay.get(day)?.requests ?? 0), 0)
  if (totalReqs === 0) {
    return empty({ iconName: 'chart', title: t('近 14 天暂无请求'), text: t('员工开始使用模型后，每日趋势将显示在此') })
  }
  const useCost = totalCost > 0
  const pick = (row) => (row === undefined ? 0 : useCost ? row.costMicros : row.requests)
  const max = Math.max(1, ...days.map(day => pick(byDay.get(day))))
  const formatAxis = (v) => (useCost ? yuan(v) : full(Math.round(v)) + ' ' + t('次'))
  const columns = days.map(day => {
    const row = byDay.get(day)
    const bar = h('span', { class: 'chart-bar' })
    bar.style.height = (pick(row) / max * 100) + '%'
    return h('div', {
      class: 'chart-col',
      title: day + '\n' + t('请求') + ' ' + full(row?.requests ?? 0) + '\nToken ' + full(row?.tokens ?? 0) + '\n' + t('费用') + ' ' + yuan(row?.costMicros ?? 0),
    }, bar)
  })
  const ticks = [days[0], days[Math.floor((days.length - 1) / 2)], days[days.length - 1]]
  return h('div', { class: 'chart compact', role: 'img', 'aria-label': t('近 14 天用量趋势') },
    h('div', { class: 'chart-scale' }, h('span', {}, formatAxis(max)), h('span', {}, formatAxis(max / 2)), h('span', {}, useCost ? yuan(0) : '0')),
    h('div', { class: 'chart-plot' }, h('div', { class: 'chart-grid' }, h('i'), h('i'), h('i')), h('div', { class: 'chart-cols' }, columns)),
    h('div', { class: 'chart-axis' }, ticks.map(day => h('span', {}, day.slice(5)))))
}

export async function render(ctx) {
  const isDirect = ctx.me.gateway === 'direct'
  const [users, departments, devices, profiles, events, catalog, bindings, joining, identity, market, skills, mcps, usage, quotas] = await Promise.all([
    api('GET', '/admin/api/users'),
    api('GET', '/admin/api/departments').catch(() => []),
    api('GET', '/admin/api/devices'),
    api('GET', '/admin/api/profiles'),
    api('GET', '/admin/api/audit?limit=120'),
    api('GET', '/admin/api/catalog').catch(() => ({ upstreams: [], models: [] })),
    api('GET', '/admin/api/bindings'),
    api('GET', '/admin/api/join-address').catch(() => null),
    api('GET', '/admin/api/identity').catch(() => null),
    api('GET', '/admin/api/market').catch(() => ({ plugins: [], sources: [] })),
    api('GET', '/admin/api/skills').catch(() => []),
    api('GET', '/admin/api/mcps').catch(() => []),
    isDirect ? api('GET', '/admin/api/usage/summary?' + new URLSearchParams({ from: shiftDay(ctx.me.today, -29), to: ctx.me.today })).catch(() => null) : Promise.resolve(null),
    isDirect ? api('GET', '/admin/api/quotas').catch(() => []) : Promise.resolve([]),
  ])

  const revision = ctx.me.organization.revision
  const activeUsers = users.filter(user => user.status === 'active')
  const activeAdmins = activeUsers.filter(user => user.role === 'admin')
  const activeDevices = devices.filter(device => device.status === 'active')
  const deviceCounts = tally(activeDevices)
  const enterpriseTotal = deviceCounts.current + deviceCounts.pending + deviceCounts.attention + deviceCounts.offline
  const attentionDevices = activeDevices.filter(device => deviceState(device) === 'attention')
  const dayAgo = Date.now() - 86_400_000
  const online24h = activeDevices.filter(device => device.last_seen_at > dayAgo).length

  const enabledModels = (catalog.models ?? []).filter(model => model.enabled)
  const unpricedEnabled = enabledModels.filter(model => model.prices.input === null || model.prices.output === null)
  const approvedPlugins = (market.plugins ?? []).filter(plugin => plugin.status === 'approved')

  let coveredActive = 0
  for (const user of activeUsers) {
    if (effectiveProfilesForUser(user, profiles, bindings, departments).length > 0) coveredActive += 1
  }
  const unassignedActive = activeUsers.length - coveredActive

  const quotaAlerts = []
  for (const item of quotas ?? []) {
    if (item.quota.scopeType === 'member_default') {
      for (const person of item.people ?? []) quotaAlerts.push(person)
    } else if (item.used !== null && item.quota.amount > 0 && item.used >= item.quota.amount * 0.8) {
      quotaAlerts.push(item)
    }
  }
  const hasCostQuota = (quotas ?? []).some(item => item.quota.metric === 'cost')

  const hasRealSso = (identity?.signIn ?? []).some(method => method.id !== 'dev')
  const lastSync = identity?.directory?.runs?.[0] ?? null

  const lookup = {
    users: new Map(users.map(user => [user.id, user.name])),
    departments: new Map(departments.map(dep => [dep.id, dep.name])),
    profiles: new Map(profiles.map(profile => [profile.id, profile.name])),
    bindingProfile: new Map(bindings.map(binding => [binding.id, binding.profile_id])),
    models: new Map((catalog.models ?? []).map(model => [model.id, model.name])),
    upstreams: new Map((catalog.upstreams ?? []).map(up => [up.id, up.builtin ? t('默认服务商') : up.name])),
    skills: new Map((skills ?? []).map(skill => [skill.id, skill.title])),
    mcps: new Map((mcps ?? []).map(item => [item.id, item.title])),
    sources: new Map((market.sources ?? []).map(source => [source.id, source.name || source.url])),
  }

  const bootstrapBanner = ctx.me.role === 'bootstrap' && (activeAdmins.length === 0
    ? h('div', { class: 'bootstrap-banner' },
      h('div', { class: 'bootstrap-banner-text' },
        h('div', { class: 'bootstrap-banner-title' }, t('当前使用初始令牌登录'), badge(t('临时会话'), 'warn plain')),
        h('div', { class: 'bootstrap-banner-sub' }, hasRealSso
          ? t('新建正式管理员并改用企业账号登录后，初始令牌将自动失效')
          : t('新建正式管理员或接入企业通讯录后，改用正式账号登录即可停用初始令牌'))),
      h('div', { class: 'bootstrap-banner-actions' },
        button(t('新建管理员'), { kind: 'small primary', iconName: 'plus', onclick: () => createFirstAdminDialog(ctx) }),
        !hasRealSso && h('a', { class: 'btn small', href: '#/identity' }, t('配置登录与通讯录'))))
    : h('div', { class: 'bootstrap-banner' },
      h('div', { class: 'bootstrap-banner-text' },
        h('div', { class: 'bootstrap-banner-title' }, activeAdmins.length === 1
          ? tf('已新建管理员「{name}」，请切换正式账号登录', { name: activeAdmins[0].name })
          : tf('已有 {n} 位管理员，请切换正式账号登录', { n: activeAdmins.length }), badge(t('待切换'), 'plain')),
        h('div', { class: 'bootstrap-banner-sub' }, t('使用正式管理员账号登录后，初始令牌将永久失效'))),
      h('div', { class: 'bootstrap-banner-actions' },
        button(t('退出并切换账号'), { kind: 'small primary', iconName: 'logout', onclick: (event) => busy(event.currentTarget, () => ctx.signOut()) }))))

  const steps = [
    ...isDirect ? [{ done: catalog.models.length > 0, label: t('添加模型服务商与模型'), href: '#/models' }] : [],
    { done: activeUsers.length > 0, label: t('添加成员或接入企业通讯录'), href: '#/members' },
    { done: profiles.length > 0 && bindings.length > 0, label: t('新建并分配场景包'), href: profiles.length === 0 ? '#/profiles/templates' : profiles.length === 1 && bindings.length === 0 ? '#/profiles/' + profiles[0].id + '/assign' : '#/profiles' },
    { done: devices.length > 0, label: t('邀请员工接入设备'), href: '#/distribution' },
  ]
  const doneCount = steps.filter(step => step.done).length
  const setup = ctx.canWrite() && doneCount < steps.length && panel({
    title: t('快速开始'),
    actions: [
      profiles.length === 0 && h('a', { class: 'btn small primary', href: '#/profiles/templates' }, icon('layers'), t('使用场景模板')),
      badge(tf('已完成 {done} / {total}', { done: doneCount, total: steps.length }), 'plain'),
    ].filter(Boolean),
    flush: true,
    body: h('ul', { class: 'setup-steps' }, steps.map(step => h('li', {},
      h('a', { class: 'setup-step' + (step.done ? ' done' : ''), href: step.href },
        h('span', { class: 'setup-mark' }, step.done && icon('check')),
        h('span', { class: 'setup-label' }, step.label),
        icon('chevron'))))),
  })

  // ---------- Actionable health issues (shown only when something needs attention) ----------
  const issues = []
  for (const device of attentionDevices.slice(0, 3)) {
    issues.push({
      tone: 'bad',
      title: tf('{user} 的「{host}」配置应用失败', { user: device.user_name ?? device.user_id, host: device.hostname || t('设备') }),
      sub: (device.applied_problems ?? []).join('；') || t('部分配置未生效'),
      href: '#/devices?state=attention',
      actionLabel: t('查看设备'),
      time: relative(device.applied_at),
    })
  }
  if (attentionDevices.length > 3) {
    issues.push({
      tone: 'bad',
      title: tf('另有 {n} 台设备配置异常', { n: attentionDevices.length - 3 }),
      href: '#/devices?state=attention',
      actionLabel: t('查看全部'),
    })
  }
  if (lastSync && (lastSync.status === 'blocked' || lastSync.status === 'failed')) {
    issues.push({
      tone: lastSync.status === 'failed' ? 'bad' : 'warn',
      title: lastSync.status === 'blocked' ? t('通讯录同步已暂停') : t('通讯录同步失败'),
      sub: lastSync.status === 'blocked' ? t('本次将停用过多成员，请预览变更后确认') : (lastSync.error || t('请检查应用权限与网络连接')),
      href: '#/identity',
      actionLabel: t('前往处理'),
      time: relative(lastSync.startedAt),
    })
  }
  if (quotaAlerts.length > 0) {
    issues.push({
      tone: 'warn',
      title: tf('{n} 项额度接近或达到上限', { n: quotaAlerts.length }),
      sub: t('用量已达 80% 及以上，超限后将按规则拦截或切换备用模型'),
      href: '#/quotas',
      actionLabel: t('查看额度'),
    })
  }
  if (!setup && unassignedActive > 0 && profiles.length > 0) {
    issues.push({
      tone: 'warn',
      title: tf('{n} 位在职成员未分配场景包', { n: unassignedActive }),
      sub: t('登录后将无法自动获取公司模型与工具策略'),
      href: '#/profiles',
      actionLabel: t('去分配'),
    })
  }
  if (isDirect && unpricedEnabled.length > 0 && (hasCostQuota || (usage?.totals?.unpriced ?? 0) > 0)) {
    issues.push({
      tone: 'warn',
      title: tf('{n} 个已启用模型未设置单价', { n: unpricedEnabled.length }),
      sub: t('这些模型的调用不会计入费用统计与费用额度'),
      href: '#/models',
      actionLabel: t('设置单价'),
    })
  }
  if (deviceCounts.personal > 0) {
    issues.push({
      tone: '',
      title: tf('{n} 台设备正处于个人模式', { n: deviceCounts.personal }),
      sub: t('个人模式下不会应用组织配置的模型与策略'),
      href: '#/devices?state=personal',
      actionLabel: t('查看设备'),
    })
  }

  const actionCenter = issues.length > 0 && panel({
    title: t('待处理事项'),
    actions: [badge(tf('{n} 项', { n: issues.length }), 'warn')],
    flush: true,
    body: h('ul', { class: 'feed' }, issues.map(item => h('li', {},
      h('div', { class: 'feed-icon ' + item.tone }, icon(item.tone === '' ? 'info' : 'alert')),
      h('div', { class: 'feed-text' },
        h('div', { class: 'cell-title' }, item.title),
        item.sub && h('div', { class: 'cell-sub' }, item.sub)),
      item.time && h('div', { class: 'feed-time' }, item.time),
      h('a', { class: 'btn small ghost', href: item.href }, item.actionLabel)))),
  })

  // ---------- Core operational KPIs (non-duplicative business signals) ----------
  const kpi = (label, value, sub, href, warn = false) => h('a', { class: 'kpi' + (warn ? ' warn' : ''), href },
    h('div', { class: 'kpi-label' }, label),
    h('div', { class: 'kpi-value' }, value),
    sub && h('div', { class: 'kpi-sub' }, sub))

  const deliveryKpi = enterpriseTotal > 0
    ? kpi(
      t('配置同步率'),
      percent(deviceCounts.current, enterpriseTotal),
      tf('{n} / {total} 台设备已同步', { n: deviceCounts.current, total: enterpriseTotal }) + (deviceCounts.personal > 0 ? tf('，另有 {p} 台处于个人模式', { p: deviceCounts.personal }) : ''),
      deviceCounts.attention > 0 ? '#/devices?state=attention' : '#/devices',
      deviceCounts.attention > 0,
    )
    : deviceCounts.personal > 0
      ? kpi(t('配置同步率'), t('仅个人模式'), tf('{n} 台设备处于个人模式', { n: deviceCounts.personal }), '#/devices?state=personal')
      : kpi(t('配置同步率'), '—', t('尚未接入企业设备'), '#/distribution')

  const adoptionKpi = usage
    ? kpi(
      t('30 天活跃成员'),
      activeUsers.length > 0 ? tf('{active} / {total} 人', { active: full(usage.totals.people), total: full(activeUsers.length) }) : tf('{n} 人', { n: full(usage.totals.people) }),
      tf('24 小时活跃设备 {n} 台', { n: full(online24h) }),
      '#/usage',
    )
    : kpi(
      t('24 小时活跃设备'),
      tf('{n} 台', { n: full(online24h) }),
      tf('在职成员 {n} 人', { n: full(activeUsers.length) }),
      '#/devices',
    )

  const costKpi = usage
    ? kpi(
      t('近 30 天费用'),
      yuan(usage.totals.costMicros),
      usage.totals.requests > 0
        ? tf('{req} 次请求，{tok} Token', { req: full(usage.totals.requests), tok: compact(usage.totals.tokens) })
        : t('近 30 天暂无请求'),
      '#/usage',
    )
    : kpi(
      t('模型托管'),
      ctx.me.gateway === 'litellm' ? 'LiteLLM' : ctx.me.gateway === 'direct' ? t('内置托管') : t('未接入'),
      t('查看模型配置'),
      '#/models',
    )

  const usageIssues = (usage?.totals?.errors ?? 0) + (usage?.totals?.refused ?? 0)
  const safetyKpi = usage
    ? kpi(
      t('30 天异常与拦截'),
      usageIssues > 0 ? tf('{n} 次', { n: full(usageIssues) }) : t('无异常'),
      usageIssues > 0
        ? tf('失败 {e} 次，拦截 {r} 次', { e: full(usage.totals.errors), r: full(usage.totals.refused) })
        : t('无请求失败或拦截'),
      usageIssues > 0 ? '#/usage?status=error' : '#/usage',
      usageIssues > 0,
    )
    : kpi(
      t('场景包覆盖'),
      activeUsers.length > 0 ? tf('{n} / {total} 人', { n: full(coveredActive), total: full(activeUsers.length) }) : '—',
      unassignedActive > 0 ? tf('{n} 人尚未分配', { n: full(unassignedActive) }) : t('已覆盖全部在职成员'),
      '#/profiles',
      unassignedActive > 0,
    )

  const kpis = h('div', { class: 'kpis' }, adoptionKpi, deliveryKpi, costKpi, safetyKpi)

  // ---------- Two-column operational pulse ----------
  const statRow = (label, value, href) => h('li', {}, h('a', { href },
    h('span', {}, label),
    h('span', { class: 'stat-end' }, h('span', { class: 'value' }, value), icon('chevron'))))

  const capabilityPanel = panel({
    title: t('工作区资源'),
    flush: true,
    body: h('ul', { class: 'stat-list' }, [
      usage
        ? statRow(t('场景包覆盖'), activeUsers.length > 0 ? tf('{n} / {total} 人', { n: full(coveredActive), total: full(activeUsers.length) }) : tf('{n} 个', { n: full(profiles.length) }), '#/profiles')
        : statRow(t('场景包'), tf('{n} 个', { n: full(profiles.length) }), '#/profiles'),
      isDirect && statRow(t('可用模型'), tf('{n} 个已启用', { n: full(enabledModels.length) }), '#/models'),
      statRow(t('插件市场'), tf('{n} 个已上架', { n: full(approvedPlugins.length) }), '#/market'),
      statRow(t('Skill 库'), tf('{n} 个', { n: full((skills ?? []).length) }), '#/skills'),
      statRow(t('MCP 库'), tf('{n} 个', { n: full((mcps ?? []).length) }), '#/mcps'),
    ].filter(Boolean)),
  })

  const leftPulse = usage
    ? panel({
      title: t('近 14 天用量趋势'),
      actions: [h('a', { class: 'btn small ghost', href: '#/usage' }, t('用量分析'))],
      body: miniTrendChart(usage, ctx.me.today),
    })
    : panel({
      title: t('配置下发进度'),
      actions: [h('a', { class: 'btn small ghost', href: '#/devices' }, t('全部设备'))],
      body: rolloutPanel(activeDevices, revision),
    })

  const pulseGrid = h('div', { class: 'grid-2' }, leftPulse, capabilityPanel)

  // ---------- Recent meaningful changes (filtered & contextualized) ----------
  const changes = events
    .filter(event => event.actorType === 'admin' && !NOISE_ACTIONS.has(event.action))
    .slice(0, 6)

  const recentChanges = panel({
    title: t('最近变更'),
    actions: [h('a', { class: 'btn small ghost', href: '#/audit' }, t('全部日志'))],
    flush: true,
    body: changes.length === 0
      ? empty({ iconName: 'history', title: t('暂无配置变更记录') })
      : h('ul', { class: 'feed' }, changes.map(event => {
        const actor = event.actorId === 'bootstrap' ? t('初始管理员') : lookup.users.get(event.actorId) ?? event.actorId
        const targetText = eventTargetText(event, lookup)
        return h('li', {
          class: 'clickable',
          tabindex: '0',
          onclick: () => eventDetailDrawer(event, actor, targetText),
          onkeydown: (keyEvent) => { if (keyEvent.key === 'Enter' || keyEvent.key === ' ') { keyEvent.preventDefault(); eventDetailDrawer(event, actor, targetText) } },
        },
        h('div', { class: 'feed-icon ' + actionTone(event.action) }, icon(eventIcon(event.action))),
        h('div', { class: 'feed-text' },
          h('div', {}, actor, ' ', actionLabel(event.action), targetText && [' ', h('b', {}, targetText)])),
        h('div', { class: 'feed-time' }, relative(event.at)))
      })),
  })

  const headerActions = []
  if (joining) {
    headerActions.push(button(t('复制加入地址'), {
      iconName: 'copy',
      onclick: async () => {
        await navigator.clipboard.writeText(joining.address)
        toast(t('已复制员工加入地址'))
      },
    }))
  } else if (ctx.canWrite()) {
    headerActions.push(h('a', { class: bootstrapBanner ? 'btn' : 'btn primary', href: '#/distribution' }, icon('download'), t('员工接入')))
  }

  ctx.render([{ label: t('概览') }], [
    pageHead({ title: t('概览'), actions: headerActions }),
    bootstrapBanner,
    setup,
    actionCenter,
    kpis,
    pulseGrid,
    recentChanges,
  ].filter(Boolean))
}
