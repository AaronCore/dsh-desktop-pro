import { t, tf } from './i18n.js'
import { actionLabel, actionTone, api, deviceState } from './api.js'
import { rolloutPanel } from './rollout.js'
import { badge, copyButton, empty, h, icon, pageHead, panel, relative } from './ui.js'
import { full, shiftDay, yuan } from './format.js'

export async function render(ctx) {
  const [users, devices, profiles, events, catalog, bindings, joining] = await Promise.all([
    api('GET', '/admin/api/users'), api('GET', '/admin/api/devices'), api('GET', '/admin/api/profiles'), api('GET', '/admin/api/audit?limit=200'),
    api('GET', '/admin/api/catalog'), api('GET', '/admin/api/bindings'), api('GET', '/admin/api/join-address').catch(() => null),
  ])
  const usage = ctx.me.gateway === 'direct' ? await api('GET', '/admin/api/usage/summary?' + new URLSearchParams({ from: shiftDay(ctx.me.today, -29), to: ctx.me.today })).catch(() => null) : null
  const revision = ctx.me.organization.revision
  const activeUsers = users.filter(user => user.status === 'active')
  const disabledUsers = users.length - activeUsers.length
  const activeDevices = devices.filter(device => device.status === 'active')
  const attention = activeDevices.filter(device => deviceState(device) === 'attention')
  const dayAgo = Date.now() - 86_400_000
  const online24h = activeDevices.filter(device => device.last_seen_at > dayAgo).length
  const assignedProfiles = new Set(bindings.map(binding => binding.profile_id)).size
  const people = new Map(users.map(user => [user.id, user.name]))
  const changes = events.filter(event => event.actorType === 'admin').slice(0, 8)

  const kpi = (label, value, sub, href, warn = false) => h('a', { class: 'kpi' + (warn ? ' warn' : ''), href },
    h('div', { class: 'kpi-label' }, label),
    h('div', { class: 'kpi-value' }, value),
    sub && h('div', { class: 'kpi-sub' }, sub))

  const kpis = h('div', { class: 'kpis' },
    kpi(t('在职成员'), full(activeUsers.length), disabledUsers > 0 ? tf('另有 {n} 人已停用', { n: disabledUsers }) : t('管理成员与部门'), '#/members'),
    kpi(t('24 小时活跃设备'), full(online24h), attention.length > 0 ? tf('{n} 台需要处理', { n: attention.length }) : tf('共 {n} 台在用设备', { n: activeDevices.length }), attention.length > 0 ? '#/devices?state=attention' : '#/devices', attention.length > 0),
    kpi(t('场景包'), full(profiles.length), tf('{n} 个已分配', { n: assignedProfiles }), '#/profiles'),
    usage
      ? kpi(t('近 30 天费用'), yuan(usage.totals.costMicros), tf('{n} 位活跃成员', { n: usage.totals.people }), '#/usage')
      : kpi(t('模型网关'), ctx.me.gateway === 'litellm' ? 'LiteLLM' : ctx.me.gateway === 'direct' ? t('内置网关') : t('未接入'), t('查看网关与模型'), '#/models'))

  const steps = [
    { done: catalog.models.length > 0, label: t('配置模型上游与模型'), href: '#/models' },
    { done: profiles.length > 0 && bindings.length > 0, label: t('创建并分配场景包'), href: profiles.length === 1 && bindings.length === 0 ? '#/profiles/' + profiles[0].id + '/assign' : '#/profiles' },
    { done: activeUsers.length > 0 && devices.length > 0, label: t('添加成员并邀请接入'), href: activeUsers.length === 0 ? '#/members' : '#/distribution' },
  ]
  const doneCount = steps.filter(step => step.done).length
  const setup = doneCount < steps.length && panel({
    title: t('快速开始'),
    actions: [badge(tf('已完成 {done} / {total}', { done: doneCount, total: steps.length }), 'plain')],
    flush: true,
    body: h('ul', { class: 'setup-steps' }, steps.map(step => h('li', {},
      h('a', { class: 'setup-step' + (step.done ? ' done' : ''), href: step.href },
        h('span', { class: 'setup-mark' }, step.done && icon('check')),
        h('span', { class: 'setup-label' }, step.label),
        icon('chevron'))))),
  })

  const quickJoin = joining && h('div', { class: 'quick-join' },
    h('span', { class: 'quick-join-label' }, t('员工加入地址')),
    h('code', { title: joining.address }, joining.address),
    copyButton(joining.address),
    h('a', { class: 'btn small ghost', href: '#/distribution' }, t('接入指引')))

  ctx.render([{ label: t('概览') }], [
    pageHead({
      title: t('概览'),
      actions: ctx.canWrite() ? [
        h('a', { class: 'btn', href: '#/distribution' }, icon('download'), t('员工接入')),
        h('a', { class: 'btn primary', href: '#/profiles' }, icon('layers'), t('管理场景包')),
      ] : [],
    }),
    kpis,
    quickJoin,
    setup,
    activeDevices.length > 0 && h('section', { class: 'panel' }, rolloutPanel(activeDevices, revision)),
    attention.length > 0 && panel({
      title: t('需要处理'),
      actions: [h('a', { class: 'btn small ghost', href: '#/devices?state=attention' }, t('全部异常设备'))],
      flush: true,
      body: h('ul', { class: 'feed' }, attention.map(device => h('li', {},
        h('div', { class: 'feed-icon bad' }, icon('alert')),
        h('div', { class: 'feed-text' },
          h('div', {}, h('a', { href: '#/members/' + device.user_id }, device.user_name ?? device.user_id), t(' 的 '), device.hostname || t('设备'), h('span', { class: 'faint' }, ' · r' + (device.applied_revision ?? '—'))),
          h('div', { class: 'cell-sub' }, (device.applied_problems ?? []).join('；') || t('部分配置未生效'))),
        h('div', { class: 'feed-time' }, relative(device.applied_at))))),
    }),
    panel({
      title: t('最近操作'),
      actions: [h('a', { class: 'btn small ghost', href: '#/audit' }, t('全部日志'))],
      flush: true,
      body: changes.length === 0
        ? empty({ iconName: 'history', title: t('暂无操作记录') })
        : h('ul', { class: 'feed' }, changes.map(event => h('li', {},
          h('div', { class: 'feed-icon ' + actionTone(event.action) }, icon('edit')),
          h('div', { class: 'feed-text' }, h('div', {}, (event.actorId === 'bootstrap' ? t('初始管理员') : people.get(event.actorId) ?? event.actorId), ' ', actionLabel(event.action))),
          h('div', { class: 'feed-time' }, relative(event.at))))),
    }),
  ].filter(Boolean))
}
