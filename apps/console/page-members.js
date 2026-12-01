import { imConfigDialog, oidcConfigDialog, SOURCE_LABEL } from './page-identity.js'
import { assignTargetProfilesDialog, createProfileDialog, effectiveProfilesForUser } from './page-profiles.js'
import { t, tf } from './i18n.js'
import { actionLabel, actionTone, api, DEVICE_STATE, deviceState, ROLE_LABEL } from './api.js'
import {
  badge, busy, button, callout, confirmAction, empty, field, h, icon, initials, openDialog, pageHead, panel, relative, searchBox, select,
  table, tabs, timeCell, toast,
} from './ui.js'
import { compact, full, meter, percent, PERIOD_LABEL, quotaAmount, shareBar, shiftDay, yuan } from './format.js'
import { quotaDialog, resetText, scopeName } from './page-quotas.js'

const roleBadge = (role) => badge(ROLE_LABEL[role] ?? role, role === 'admin' ? 'accent plain' : 'plain')
const statusBadge = (status) => (status === 'active' ? badge(t('在职'), 'ok') : badge(t('已停用'), 'bad'))

function departmentPaths(departments) {
  const byId = new Map(departments.map(dep => [dep.id, dep]))
  const path = (id) => {
    const parts = []
    let current = byId.get(id)
    while (current && parts.length < 20) { parts.unshift(current.name); current = byId.get(current.parent_id) }
    return parts.join(' / ')
  }
  return path
}

function departmentOptions(departments, path) {
  return [['', t('不属于任何部门')], ...departments.map(dep => [dep.id, path(dep.id)]).sort((a, b) => a[1].localeCompare(b[1], 'zh'))]
}

export function orgTabs(active) {
  return tabs([
    { id: 'members', label: t('成员'), href: '#/members' },
    { id: 'departments', label: t('部门与权限'), href: '#/departments' },
    { id: 'identity', label: t('企业 IM 与登录'), href: '#/identity' },
  ], active)
}

// ---------- list ----------

export async function renderList(ctx) {
  const [users, departments, devices, identityInfo, profiles, bindings] = await Promise.all([
    api('GET', '/admin/api/users'), api('GET', '/admin/api/departments'), api('GET', '/admin/api/devices'),
    api('GET', '/admin/api/identity').catch(() => null), api('GET', '/admin/api/profiles'), api('GET', '/admin/api/bindings'),
  ])
  const path = departmentPaths(departments)
  const filters = { text: '', department: ctx.query.get('department') ?? '', role: '', status: 'active' }
  const deviceCount = new Map()
  const lastSeen = new Map()
  for (const device of devices.filter(item => item.status === 'active')) {
    deviceCount.set(device.user_id, (deviceCount.get(device.user_id) ?? 0) + 1)
    lastSeen.set(device.user_id, Math.max(lastSeen.get(device.user_id) ?? 0, device.last_seen_at))
  }
  const effectiveByUser = new Map(users.map(user => [user.id, effectiveProfilesForUser(user, profiles, bindings, departments)]))
  const unassignedActive = users.filter(user => user.status === 'active' && (effectiveByUser.get(user.id)?.length ?? 0) === 0).length
  const tableHost = h('div')
  const result = h('span', { class: 'result' })
  const draw = () => {
    const text = filters.text.trim().toLowerCase()
    const rows = users.filter(user =>
      (text === '' || user.name.toLowerCase().includes(text) || (user.email ?? '').includes(text))
      && (filters.department === '' || path(user.department_id) === path(filters.department) || path(user.department_id).startsWith(path(filters.department) + ' / '))
      && (filters.role === '' || user.role === filters.role)
      && (filters.status === '' || user.status === filters.status))
    result.textContent = tf('{n} 人', { n: rows.length })
    tableHost.replaceChildren(table([
      { label: t('成员'), cell: user => h('div', { class: 'title-line' }, h('span', { class: 'avatar' }, initials(user.name)),
        h('div', {}, h('div', { class: 'cell-title' }, user.name, user.source && [' ', badge(SOURCE_LABEL[user.source] ?? user.source, 'plain')]), h('div', { class: 'cell-sub' }, user.email ?? '—'))) },
      { label: t('部门'), cell: user => path(user.department_id) || h('span', { class: 'faint' }, '—') },
      { label: t('场景包'), cell: user => {
        const applied = effectiveByUser.get(user.id) ?? []
        if (applied.length === 0) return user.status === 'active' ? badge(t('未分配'), 'warn') : h('span', { class: 'faint' }, '—')
        const shown = applied.slice(0, 2).map(item => badge(item.profile.name, item.sourceType === 'user' ? 'accent plain' : 'plain'))
        if (applied.length > 2) shown.push(badge('+' + (applied.length - 2), 'plain'))
        return h('div', { class: 'title-line', title: applied.map(item => item.profile.name + '（' + item.sourceName + '）').join('、') }, shown)
      } },
      { label: t('角色'), cell: user => roleBadge(user.role) },
      { label: t('状态'), cell: user => statusBadge(user.status) },
      { label: t('设备'), className: 'right', cell: user => h('span', { class: 'num' }, deviceCount.get(user.id) ?? 0) },
      { label: t('最后在线'), cell: user => (lastSeen.has(user.id) ? timeCell(lastSeen.get(user.id)) : h('span', { class: 'faint' }, t('从未'))) },
      { label: '', className: 'right', cell: () => h('span', { class: 'row-chevron' }, icon('chevron')) },
    ], rows, {
      onRow: user => { location.hash = '#/members/' + user.id },
      emptyState: empty({ iconName: 'people', title: t('没有符合条件的成员'), text: t('调整筛选条件或导入成员') }),
    }))
  }
  const writable = ctx.canWrite()
  const hasDirectory = identityInfo?.directory !== null && identityInfo?.directory !== undefined
  const hasTenantBinding = bindings.some(binding => binding.target_type === 'tenant')
  const imQuickBanner = writable && !hasDirectory && h('div', { class: 'im-banner' },
    h('div', { class: 'im-banner-text' },
      h('div', { class: 'im-banner-title' }, t('接入企业 IM，自动同步组织架构与授权登录')),
      h('div', { class: 'im-banner-sub' }, t('推荐优先打通飞书、钉钉或企业微信，部门架构将自动对齐场景包权限；手动添加与 CSV 导入作为补充'))),
    h('div', { class: 'im-banner-actions' },
      button(t('接入飞书'), { kind: 'small primary', onclick: () => imConfigDialog(ctx, 'feishu', identityInfo) }),
      button(t('接入钉钉'), { kind: 'small', onclick: () => imConfigDialog(ctx, 'dingtalk', identityInfo) }),
      button(t('接入企业微信'), { kind: 'small', onclick: () => imConfigDialog(ctx, 'wecom', identityInfo) }),
      button('OIDC', { kind: 'small ghost', onclick: () => oidcConfigDialog(ctx, identityInfo) })))
  const unassignedBanner = writable && unassignedActive > 0 && h('div', { class: 'flow-banner' },
    h('div', { class: 'flow-banner-text' },
      h('div', { class: 'flow-banner-title' }, tf('有 {n} 位在职成员尚未命中任何场景包', { n: unassignedActive })),
      h('div', { class: 'flow-banner-sub' }, t('未分配场景包的成员登录后不会自动获得公司模型与工具策略；可为全员、部门或个人分配场景包。'))),
    h('div', { class: 'flow-banner-actions' }, profiles.length === 0
      ? button(t('新建全员场景包'), { kind: 'small primary', iconName: 'layers', onclick: () => createProfileDialog(ctx, hasTenantBinding, { initialName: t('通用办公'), stay: true }) })
      : h('a', { class: 'btn small primary', href: '#/profiles' }, icon('layers'), t('去分配场景包'))))
  ctx.render([{ label: t('成员与组织') }], [
    pageHead({
      title: t('成员与组织'),
      description: t('优先接入飞书、钉钉或企业微信，自动打通组织架构、成员同步与授权登录'),
      actions: writable ? [
        button(t('组织名称'), { iconName: 'edit', onclick: () => ctx.editOrganization() }),
        button(t('导入 CSV'), { iconName: 'upload', onclick: () => importDialog(ctx) }),
        button(t('添加成员'), { kind: hasDirectory ? 'primary' : '', iconName: 'plus', onclick: () => memberDialog(ctx, departments, path) }),
      ] : [],
    }),
    orgTabs('members'),
    imQuickBanner,
    unassignedBanner,
    panel({
      flush: true,
      body: [
        h('div', { class: 'toolbar' },
          searchBox(t('按姓名或邮箱搜索'), value => { filters.text = value; draw() }),
          select(departmentOptions(departments, path).map(([id, label]) => [id, id === '' ? t('全部部门') : label]), filters.department, value => { filters.department = value; draw() }, t('部门')),
          select([['', t('全部角色')], ['member', t('成员')], ['admin', t('管理员')], ['auditor', t('审计员')]], '', value => { filters.role = value; draw() }, t('角色')),
          select([['active', t('在职')], ['disabled', t('已停用')], ['', t('全部状态')]], 'active', value => { filters.status = value; draw() }, t('状态')),
          h('span', { class: 'spacer' }), result),
        tableHost,
      ],
    }),
  ])
  draw()
}

// ---------- add / edit ----------

function memberDialog(ctx, departments, path, person) {
  // Someone an upstream directory manages: name and department come from it (ADR-0008).
  const managed = person?.source ? SOURCE_LABEL[person.source] ?? person.source : null
  const name = h('input', { value: person?.name ?? '', autocomplete: 'off', disabled: managed !== null })
  const email = h('input', { type: 'email', value: person?.email ?? '', autocomplete: 'off', disabled: person !== undefined })
  const department = select(departmentOptions(departments, path), person?.department_id ?? '', () => {}, t('部门'))
  if (managed !== null) department.disabled = true
  const role = select([['member', t('成员')], ['admin', t('管理员')], ['auditor', t('审计员（只读）')]], person?.role ?? 'member', () => {}, t('角色'))
  return openDialog({
    title: person ? tf('修改 {name}', { name: person.name }) : t('添加成员'),
    drawer: true,
    isDirty: () => name.value !== (person?.name ?? '') || email.value !== (person?.email ?? '') || department.value !== (person?.department_id ?? '') || role.value !== (person?.role ?? 'member'),
    build: (close) => {
      const save = button(person ? t('保存修改') : t('添加成员'), { kind: 'primary', onclick: () => busy(save, async () => {
        const body = managed !== null ? { role: role.value } : { name: name.value, role: role.value, departmentId: department.value }
        if (person) await api('PATCH', '/admin/api/users/' + person.id, body)
        else await api('POST', '/admin/api/users', { ...body, email: email.value })
        toast(person ? t('已保存') : tf('已添加 {name}', { name: name.value }))
        close(true)
        ctx.refresh()
      }) })
      return {
        body: [
          managed !== null && callout('info', tf('姓名、邮箱与部门由{source}通讯录同步，此处仅可调整角色', { source: managed })),
          field(t('姓名'), name),
          field(t('邮箱'), email, managed !== null ? null : person ? t('创建后不可修改') : t('需与企业 SSO 邮箱一致')),
          field(t('部门'), department, t('决定适用的部门场景包')),
          field(t('角色'), role, t('管理员可修改配置，审计员仅可查看')),
        ],
        actions: [button(t('取消'), { onclick: () => close() }), save],
      }
    },
  })
}

// ---------- import ----------

function parseCsv(text) {
  const rows = []
  let row = []
  let cell = ''
  let quoted = false
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]
    if (quoted) {
      if (char === '"' && text[index + 1] === '"') { cell += '"'; index += 1 }
      else if (char === '"') quoted = false
      else cell += char
    } else if (char === '"') quoted = true
    else if (char === ',') { row.push(cell); cell = '' }
    else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[index + 1] === '\n') index += 1
      row.push(cell); cell = ''
      if (row.some(value => value.trim() !== '')) rows.push(row)
      row = []
    } else cell += char
  }
  row.push(cell)
  if (row.some(value => value.trim() !== '')) rows.push(row)
  return rows
}

function importDialog(ctx) {
  const text = h('textarea', { class: 'code', rows: 8, placeholder: t('name,email,department,role\n张三,zhangsan@example.com,财务部/应付组,member') })
  text.style.minHeight = '140px'
  const preview = h('div')
  const file = h('input', { type: 'file', accept: '.csv,text/csv', class: 'hidden' })
  return openDialog({
    title: t('导入成员'),
    wide: true,
    isDirty: () => text.value !== '',
    build: (close) => {
      const run = button(t('导入'), { kind: 'primary', disabled: true, onclick: () => busy(run, async () => {
        const result = await api('POST', '/admin/api/users/import', text.value)
        toast(tf('新增 {created} 人，更新 {updated} 人', { created: result.created, updated: result.updated }) + (result.errors.length ? tf('，{n} 行没有导入', { n: result.errors.length }) : ''), result.errors.length ? 'bad' : '')
        close(true)
        ctx.refresh()
      }) })
      const check = () => {
        const rows = parseCsv(text.value.replace(/^﻿/, ''))
        const header = (rows[0] ?? []).map(cell => cell.trim().toLowerCase())
        const col = (name) => header.indexOf(name)
        if (rows.length === 0) { preview.replaceChildren(); run.disabled = true; return }
        if (col('name') < 0 || col('email') < 0) {
          preview.replaceChildren(callout('bad', t('第一行必须是列名，至少包含 name 和 email。')))
          run.disabled = true
          return
        }
        const body = rows.slice(1)
        const valid = (row) => (row[col('name')] ?? '').trim() !== '' && /^[^@\s]+@[^@\s]+$/.test((row[col('email')] ?? '').trim())
          && ['', 'member', 'admin', 'auditor'].includes((row[col('role')] ?? '').trim())
        const bad = body.filter(row => !valid(row)).length
        run.disabled = body.length === bad
        run.textContent = tf('导入 {n} 人', { n: body.length - bad })
        preview.replaceChildren(
          bad > 0 ? callout('warn', tf('{n} 行格式不对，不会导入（姓名为空、邮箱无效或角色不认识）。', { n: bad })) : callout('info', tf('共 {n} 行。已存在的邮箱会更新姓名、部门和角色。', { n: body.length })),
          table([
            { label: t('姓名'), cell: row => row[col('name')] ?? '' },
            { label: t('邮箱'), cell: row => row[col('email')] ?? '' },
            { label: t('部门'), cell: row => (col('department') >= 0 ? row[col('department')] : '') || '—' },
            { label: t('角色'), cell: row => ROLE_LABEL[(row[col('role')] ?? '').trim() || 'member'] ?? row[col('role')] },
            { label: '', cell: row => (valid(row) ? '' : badge(t('跳过'), 'bad')) },
          ], body.slice(0, 50)))
      }
      text.addEventListener('input', check)
      file.addEventListener('change', async () => { text.value = await file.files[0].text(); check() })
      return {
        body: [
          h('p', { class: 'muted' }, t('首行为列名（name, email, department, role），部门以 / 分级并自动创建，role 默认 member')),
          h('div', { class: 'inline-add' }, button(t('选择 CSV 文件'), { iconName: 'upload', onclick: () => file.click() }), file),
          text, preview,
        ],
        actions: [button(t('取消'), { onclick: () => close() }), run],
      }
    },
  })
}

// ---------- detail ----------

export async function renderDetail(ctx, id) {
  const [users, departments, devices, events, profiles, bindings] = await Promise.all([
    api('GET', '/admin/api/users'), api('GET', '/admin/api/departments'), api('GET', '/admin/api/devices'),
    api('GET', '/admin/api/audit?limit=50&actor=' + encodeURIComponent(id)), api('GET', '/admin/api/profiles'), api('GET', '/admin/api/bindings'),
  ])
  const person = users.find(user => user.id === id)
  if (!person) throw new Error(t('这个成员不存在。'))
  const path = departmentPaths(departments)
  const mine = devices.filter(device => device.user_id === id)
  const effectiveProfiles = effectiveProfilesForUser(person, profiles, bindings, departments)
  const writable = ctx.canWrite()
  const preview = h('div', {}, h('p', { class: 'muted' }, t('正在计算…')))
  const usageHost = h('div', {}, h('p', { class: 'muted' }, t('正在读取…')))
  const assignPersonal = () => assignTargetProfilesDialog(ctx, { targetType: 'user', targetId: person.id, targetName: person.name })

  const toggleStatus = async () => {
    const disabling = person.status === 'active'
    const ok = disabling
      ? await confirmAction({ title: tf('停用 {name}', { name: person.name }), text: tf('会立即结束 {name} 的所有登录、吊销他的网关 Key 和全部设备。设备几秒内就会删除组织下发的凭据、插件配置和 Skill（离线的设备在下次联网时删除）。他的会话记录会保留。', { name: person.name }), confirmLabel: t('停用'), typeToConfirm: person.name })
      : await confirmAction({ title: tf('恢复 {name}', { name: person.name }), text: t('恢复后，他需要重新用企业账号登录；之前吊销的设备会重新注册。'), confirmLabel: t('恢复'), danger: false })
    if (!ok) return
    await busy(null, async () => {
      await api('PATCH', '/admin/api/users/' + id, { status: disabling ? 'disabled' : 'active' })
      toast(disabling ? tf('已停用 {name}', { name: person.name }) : tf('已恢复 {name}', { name: person.name }))
      ctx.refresh()
    })
  }

  ctx.render([{ label: t('成员'), href: '#/members' }, { label: person.name }], [
    pageHead({
      title: person.name,
      badges: [roleBadge(person.role), statusBadge(person.status)],
      description: person.email ?? undefined,
      actions: writable ? [
        button(t('修改'), { iconName: 'edit', onclick: () => memberDialog(ctx, departments, path, person) }),
        person.status === 'active'
          ? button(t('停用'), { kind: 'danger-outline', iconName: 'ban', onclick: toggleStatus })
          : button(t('恢复'), { iconName: 'refresh', onclick: toggleStatus }),
      ] : [],
    }),
    person.status !== 'active' ? callout('warn', t('该成员已停用，无法登录且网关 Key 已吊销')) : null,
    h('div', { class: 'grid-2' },
      h('div', {},
        panel({
          title: t('命中的场景包'),
          description: t('按「全员 → 上级部门 → 所属部门 → 个人专属」顺序合并生效'),
          actions: writable ? [button(t('分配个人场景包'), { kind: 'small', iconName: 'layers', onclick: assignPersonal })] : [],
          flush: true,
          body: table([
            { label: t('场景包'), cell: item => h('a', { class: 'cell-title', href: '#/profiles/' + item.profile.id }, item.profile.name) },
            { label: t('来源'), cell: item => badge(
              item.sourceType === 'tenant' ? t('全员') : item.sourceType === 'user' ? t('个人专属') : tf('部门：{name}', { name: item.sourceName }),
              item.sourceType === 'user' ? 'accent plain' : 'plain') },
            { label: '', className: 'right', cell: item => item.sourceType === 'user' && writable
              ? button(t('取消分配'), { kind: 'small ghost', onclick: async () => {
                if (!await confirmAction({ title: t('取消分配'), text: tf('将取消「{name}」的个人场景包「{profile}」。', { name: person.name, profile: item.profile.name }), confirmLabel: t('取消分配') })) return
                await busy(null, async () => {
                  try {
                    for (const binding of bindings) {
                      if (binding.profile_id === item.profile.id && binding.target_type === 'user' && binding.target_id === id) {
                        await api('DELETE', '/admin/api/bindings/' + binding.id)
                      }
                    }
                    toast(t('已取消分配'))
                  } finally {
                    ctx.refresh()
                  }
                })
              } })
              : h('a', { class: 'btn small ghost', href: '#/profiles/' + item.profile.id + '/assign' }, t('查看分配')) },
          ], effectiveProfiles, {
            emptyState: empty({
              iconName: 'layers',
              title: t('暂未命中任何场景包'),
              text: t('该成员目前没有生效的场景包，可为其分配个人场景包，或为全员/所属部门配置场景包。'),
              action: writable && button(t('分配个人场景包'), { kind: 'primary small', iconName: 'layers', onclick: assignPersonal }),
            }),
          }),
        }),
        panel({ title: t('生效配置'), description: t('按部门与个人分配合并后的结果，密钥已隐藏'), body: preview }),
        panel({
          title: t('设备'),
          flush: true,
          body: table([
            { label: t('设备'), cell: device => h('div', {}, h('div', { class: 'cell-title' }, device.hostname || t('未命名设备')), h('div', { class: 'cell-sub' }, platformLabel(device))) },
            { label: t('配置'), cell: device => { const state = DEVICE_STATE[deviceState(device)]; return badge(state.label, state.tone) } },
            { label: t('版本'), cell: device => h('span', { class: 'num' }, device.applied_revision === null ? '—' : 'r' + device.applied_revision) },
            { label: t('最后在线'), cell: device => timeCell(device.last_seen_at) },
          ], mine, { onRow: () => { location.hash = '#/devices?user=' + id }, emptyState: empty({ iconName: 'device', title: t('暂无设备') }) }),
        }),
        ctx.me.gateway === 'direct' && panel({
          title: t('用量与额度'),
          description: t('近 30 天网关用量与生效额度'),
          actions: [h('a', { class: 'btn small ghost', href: '#/usage?user=' + encodeURIComponent(id) }, t('查看明细'))],
          body: usageHost,
        }),
        panel({
          title: t('最近活动'),
          flush: true,
          body: events.length === 0 ? empty({ iconName: 'history', title: t('暂无活动记录') }) : h('ul', { class: 'feed' }, events.slice(0, 12).map(event => h('li', {},
            h('div', { class: 'feed-icon ' + actionTone(event.action) }, icon('history')),
            h('div', { class: 'feed-text' }, actionLabel(event.action)),
            h('div', { class: 'feed-time' }, relative(event.at))))),
        })),
      panel({
        title: t('基本信息'),
        body: h('dl', { class: 'props' },
          h('dt', {}, t('部门')), h('dd', {}, path(person.department_id) || '—'),
          h('dt', {}, t('角色')), h('dd', {}, ROLE_LABEL[person.role]),
          h('dt', {}, t('邮箱')), h('dd', {}, person.email ?? '—'),
          h('dt', {}, t('成员 ID')), h('dd', { class: 'mono' }, person.id)),
      })),
  ])
  if (ctx.me.gateway === 'direct') void memberUsage(ctx, person, departments).then(nodes => usageHost.replaceChildren(...nodes.filter(Boolean)), error => usageHost.replaceChildren(callout('bad', error.message)))
  try {
    const state = await api('GET', '/admin/api/users/' + id + '/desired-state')
    preview.replaceChildren(summarizeState(state))
  } catch (error) {
    preview.replaceChildren(callout('bad', error.message))
  }
}

/** Thirty days of one person's usage, their top models, and every limit that covers them. */
async function memberUsage(ctx, person, departments) {
  const to = ctx.me.today
  const [summary, status, catalog, users] = await Promise.all([
    api('GET', '/admin/api/usage/summary?' + new URLSearchParams({ from: shiftDay(to, -29), to, user: person.id })),
    api('GET', '/admin/api/users/' + person.id + '/quotas'), api('GET', '/admin/api/catalog'), api('GET', '/admin/api/users'),
  ])
  const modelName = new Map(catalog.models.map(model => [model.id, model.name]))
  const people = new Map(users.map(user => [user.id, user]))
  const deptName = new Map(departments.map(dep => [dep.id, dep.name]))
  const totals = summary.totals
  const figure = (label, value) => h('div', { class: 'kpi' }, h('div', { class: 'kpi-label' }, label), h('div', { class: 'kpi-value' }, value))
  return [
    h('div', { class: 'usage-figures' }, figure(t('请求'), full(totals.requests)), figure('Token', compact(totals.tokens)), figure(t('费用'), yuan(totals.costMicros))),
    summary.byModel.length > 0 && h('div', { class: 'section-title' }, t('常用模型')),
    summary.byModel.length > 0 && table([
      { label: t('模型'), cell: row => modelName.get(row.key) ?? row.key },
      { label: t('请求'), className: 'num', cell: row => full(row.requests) },
      { label: t('费用'), className: 'num', cell: row => yuan(row.costMicros) },
      { label: t('占比'), cell: row => shareBar(row.tokens, totals.tokens, percent(row.tokens, totals.tokens)) },
    ], summary.byModel.slice(0, 5)),
    h('div', { class: 'section-title' }, t('生效的额度')),
    status.length === 0
      ? h('p', { class: 'muted' }, t('没有额度限制他的用量。'))
      : h('ul', { class: 'quota-lines' }, status.map(item => h('li', {},
        h('div', { class: 'quota-head' }, h('span', {}, scopeName(item.quota, people, deptName) + ' · ' + PERIOD_LABEL[item.quota.period] + ' ' + quotaAmount(item.quota.metric, item.quota.amount)),
          h('span', { class: 'title-line' },
            h('span', { class: item.spent ? 'bad-text' : 'faint' }, item.spent ? (item.quota.action === 'fallback' ? tf('已用完，改用 {m}', { m: modelName.get(item.quota.fallbackModel) ?? item.quota.fallbackModel }) : t('已用完')) : quotaAmount(item.quota.metric, item.used)),
            ctx.canWrite() && item.quota.scopeType === 'user' && button(t('修改'), { kind: 'small ghost', onclick: () => quotaDialog(ctx, { users, departments, catalog }, item.quota, { scopeType: 'user', scopeId: person.id }) }))),
        meter(item.used, item.quota.amount),
        h('div', { class: 'cell-sub' }, resetText(item.reset))))),
    ctx.canWrite() && h('div', { class: 'inline-add' }, button(t('给他单独设额度'), { kind: 'small', iconName: 'plus', onclick: () => {
      quotaDialog(ctx, { users, departments, catalog }, undefined, { scopeType: 'user', scopeId: person.id })
    } })),
  ]
}

function platformLabel(device) {
  const os = { darwin: 'macOS', win32: 'Windows', linux: 'Linux' }[device.platform] ?? device.platform
  return [os, device.arch, device.client_version && tf('客户端 {version}', { version: device.client_version })].filter(Boolean).join('，')
}

/** A readable summary of a desired state, with the raw JSON one click away. */
export function summarizeState(state) {
  const routes = Object.entries(state.models?.providers ?? {})
  const rows = [
    [t('模型'), routes.length === 0 ? t('未指定（员工自己配置）') : routes.map(([key, route]) => (route.displayName ?? key) + '：' + route.models.map(model => model.name ?? model.id).join('、')).join('；')],
    [t('默认模型'), state.models?.default ? state.models.default.model : '—'],
    [t('凭据'), Object.keys(state.credentials ?? {}).join('、') || '—'],
    [t('插件索引'), (state.plugins?.indexes ?? []).join('\n') || '—'],
    [t('必装插件'), (state.plugins?.required ?? []).map(plugin => plugin.spec).join('、') || '—'],
    [t('禁止的插件'), (state.plugins?.blocked ?? []).join('、') || '—'],
    ['Skill', (state.skills ?? []).map(skill => skill.name).join('、') || '—'],
    ['MCP', (state.mcp ?? []).map(server => server.name).join('、') || '—'],
    [t('禁用的工具'), (state.tools?.deny ?? []).join('、') || '—'],
  ]
  const raw = h('pre', { class: 'code hidden' }, JSON.stringify(state, null, 2))
  return h('div', {},
    h('dl', { class: 'props' }, rows.flatMap(([label, value]) => [h('dt', {}, label), h('dd', {}, value)])),
    h('div', { class: 'inline-add' }, button(t('查看 JSON'), { kind: 'small ghost', onclick: (event) => { raw.classList.toggle('hidden'); event.currentTarget.textContent = raw.classList.contains('hidden') ? t('查看 JSON') : t('收起 JSON') } })),
    raw)
}

// ---------- departments ----------

export async function renderDepartments(ctx) {
  const [departments, users, bindings, profiles, quotas, catalog] = await Promise.all([
    api('GET', '/admin/api/departments'), api('GET', '/admin/api/users'), api('GET', '/admin/api/bindings'), api('GET', '/admin/api/profiles'),
    ctx.me.gateway === 'direct' ? api('GET', '/admin/api/quotas').catch(() => []) : Promise.resolve([]),
    ctx.me.gateway === 'direct' ? api('GET', '/admin/api/catalog').catch(() => ({ models: [] })) : Promise.resolve({ models: [] }),
  ])
  const profileById = new Map(profiles.map(profile => [profile.id, profile]))
  const deptProfiles = new Map()
  const tenantProfiles = []
  for (const binding of bindings) {
    const profile = profileById.get(binding.profile_id)
    if (!profile) continue
    if (binding.target_type === 'tenant') tenantProfiles.push(profile)
    else if (binding.target_type === 'department') deptProfiles.set(binding.target_id, [...(deptProfiles.get(binding.target_id) ?? []), profile])
  }
  const deptQuotas = new Map()
  for (const item of quotas) {
    if (item.quota.scopeType !== 'department' || !item.quota.scopeId) continue
    deptQuotas.set(item.quota.scopeId, [...(deptQuotas.get(item.quota.scopeId) ?? []), item.quota])
  }
  const children = new Map()
  for (const dep of departments) {
    const parent = dep.parent_id ?? ''
    children.set(parent, [...(children.get(parent) ?? []), dep])
  }
  const direct = new Map()
  for (const user of users.filter(item => item.status === 'active')) direct.set(user.department_id, (direct.get(user.department_id) ?? 0) + 1)
  const total = (id) => (direct.get(id) ?? 0) + (children.get(id) ?? []).reduce((sum, child) => sum + total(child.id), 0)
  const writable = ctx.canWrite()
  const rows = []
  const walk = (parent, depth) => {
    for (const dep of (children.get(parent) ?? []).sort((a, b) => a.name.localeCompare(b.name, 'zh'))) {
      const indent = h('span', {})
      indent.style.width = String(depth * 20) + 'px'
      indent.style.flex = 'none'
      const bound = deptProfiles.get(dep.id) ?? []
      const depLimits = deptQuotas.get(dep.id) ?? []
      rows.push(h('li', { class: 'tree-row' }, indent, icon(children.has(dep.id) ? 'tree' : 'people'),
        h('a', { href: '#/members?department=' + dep.id }, dep.name),
        bound.length > 0 && h('span', { class: 'tree-badges' }, bound.map(profile => h('a', { class: 'badge accent plain', href: '#/profiles/' + profile.id }, profile.name))),
        depLimits.length > 0 && h('span', { class: 'tree-badges' }, depLimits.map(q => h('button', {
          type: 'button', class: 'badge-btn', title: t('修改部门额度'),
          onclick: () => writable && quotaDialog(ctx, { users, departments, catalog }, q, { scopeType: 'department', scopeId: dep.id }),
        }, badge(PERIOD_LABEL[q.period] + ' ' + quotaAmount(q.metric, q.amount), 'plain')))),
        h('span', { class: 'count' }, tf('{n} 人', { n: total(dep.id) })),
        writable && h('span', { class: 'tree-actions' },
          button(t('场景包'), { kind: 'ghost small', iconName: 'layers', title: tf('为「{name}」分配场景包', { name: dep.name }), onclick: () => assignTargetProfilesDialog(ctx, { targetType: 'department', targetId: dep.id, targetName: dep.name }) }),
          ctx.me.gateway === 'direct' && button(depLimits.length > 0 ? t('改额度') : t('设额度'), { kind: 'ghost small', iconName: 'gauge', title: tf('为「{name}」设置部门额度', { name: dep.name }), onclick: () => quotaDialog(ctx, { users, departments, catalog }, depLimits[0], { scopeType: 'department', scopeId: dep.id }) }),
          button('', { kind: 'ghost icon-only small', iconName: 'plus', title: tf('在「{name}」下新建部门', { name: dep.name }), onclick: () => departmentDialog(ctx, dep) }))))
      walk(dep.id, depth + 1)
    }
  }
  walk('', 0)
  ctx.render([{ label: t('成员与组织'), href: '#/members' }, { label: t('部门与权限') }], [
    pageHead({
      title: t('成员与组织'),
      description: t('按部门直接分配场景包与预算额度，下级部门自动继承上级配置'),
      actions: writable ? [button(t('新建部门'), { kind: 'primary', iconName: 'plus', onclick: () => departmentDialog(ctx) })] : [],
    }),
    orgTabs('departments'),
    tenantProfiles.length > 0 && callout('info', h('span', {},
      t('全员默认生效场景包：'),
      ...tenantProfiles.flatMap((profile, index) => [index > 0 && '、', h('a', { href: '#/profiles/' + profile.id }, profile.name)]),
      t('。下方部门可叠加专属场景包与部门额度。'))),
    panel({
      flush: true,
      body: rows.length === 0
        ? empty({ iconName: 'tree', title: t('暂无部门'), text: t('新建部门或在导入成员 CSV 时自动创建'), action: writable ? button(t('新建部门'), { kind: 'primary', onclick: () => departmentDialog(ctx) }) : null })
        : h('ul', { class: 'tree' }, rows),
    }),
  ].filter(Boolean))
}

function departmentDialog(ctx, parent) {
  const name = h('input', { autocomplete: 'off' })
  return openDialog({
    title: parent ? tf('在「{name}」下新建部门', { name: parent.name }) : t('新建部门'),
    isDirty: () => name.value.trim() !== '',
    build: (close) => {
      const save = button(t('新建'), { kind: 'primary', onclick: () => busy(save, async () => {
        await api('POST', '/admin/api/departments', { name: name.value, parentId: parent?.id ?? '' })
        toast(tf('已新建「{name}」', { name: name.value }))
        close(true)
        ctx.refresh()
      }) })
      return { body: [field(t('部门名称'), name)], actions: [button(t('取消'), { onclick: () => close() }), save] }
    },
  })
}
