import { t, tf } from './i18n.js'
import { ACTION_GROUPS, actionLabel, actionTone, api } from './api.js'
import { eventTargetText } from './page-overview.js'
import { absolute, badge, busy, button, callout, empty, h, icon, openDialog, pageHead, panel, select, table, timeCell } from './ui.js'

const PAGE = 100

export async function render(ctx) {
  const [users, departments, profiles, bindings, catalog, market, skills, mcps] = await Promise.all([
    api('GET', '/admin/api/users'),
    api('GET', '/admin/api/departments').catch(() => []),
    api('GET', '/admin/api/profiles').catch(() => []),
    api('GET', '/admin/api/bindings').catch(() => []),
    api('GET', '/admin/api/catalog').catch(() => ({ upstreams: [], models: [] })),
    api('GET', '/admin/api/market').catch(() => ({ sources: [] })),
    api('GET', '/admin/api/skills').catch(() => []),
    api('GET', '/admin/api/mcps').catch(() => []),
  ])
  const names = new Map(users.map(user => [user.id, user.name]))
  const lookup = {
    users: names,
    departments: new Map(departments.map(dep => [dep.id, dep.name])),
    profiles: new Map(profiles.map(profile => [profile.id, profile.name])),
    bindingProfile: new Map(bindings.map(binding => [binding.id, binding.profile_id])),
    models: new Map((catalog.models ?? []).map(model => [model.id, model.name])),
    upstreams: new Map((catalog.upstreams ?? []).map(up => [up.id, up.builtin ? t('默认服务商') : up.name])),
    skills: new Map((skills ?? []).map(skill => [skill.id, skill.title])),
    mcps: new Map((mcps ?? []).map(item => [item.id, item.title])),
    sources: new Map((market.sources ?? []).map(source => [source.id, source.name || source.url])),
  }
  const filters = { action: '', actor: '', days: '30' }
  let events = []
  let filterVersion = 0
  let hasMore = false
  let since
  const tableHost = h('div')
  const result = h('span', { class: 'result' })
  const more = button(t('加载更早的记录'), { kind: 'small' })
  const integrity = h('div', { class: 'title-line integrity' })

  const actorName = (event) => (event.actorId === 'bootstrap' ? t('初始管理员') : event.actorId ? names.get(event.actorId) ?? event.actorId : event.actorType === 'system' ? t('系统') : '—')
  const query = (before) => {
    const params = new URLSearchParams({ limit: String(PAGE) })
    if (filters.action) params.set('action', filters.action)
    if (filters.actor) params.set('actor', filters.actor)
    if (since !== undefined) params.set('since', String(since))
    if (before) params.set('before', String(before))
    return '/admin/api/audit?' + params.toString()
  }
  const draw = () => {
    result.textContent = tf('{n} 条', { n: events.length })
    tableHost.replaceChildren(table([
      { label: t('时间'), cell: event => timeCell(event.at) },
      { label: t('操作人'), cell: event => event.actorId && names.has(event.actorId) ? h('a', { href: '#/members/' + event.actorId }, actorName(event)) : actorName(event) },
      { label: t('事件'), cell: event => h('div', { class: 'title-line' }, actionTone(event.action) && h('span', { class: 'badge plain ' + actionTone(event.action) }, actionTone(event.action) === 'bad' ? t('异常') : actionTone(event.action) === 'warn' ? t('警告') : t('成功')), actionLabel(event.action)) },
      { label: t('对象'), className: 'cell-clip', cell: event => {
        const text = eventTargetText(event, lookup)
        return text ? h('span', { title: text }, text) : h('span', { class: 'faint' }, '—')
      } },
      { label: t('来源'), cell: event => (event.source === 'client' ? badge(t('客户端'), 'plain') : badge(t('服务端'), 'plain')) },
      { label: t('序号'), className: 'right', cell: event => h('span', { class: 'num faint' }, '#' + event.seq) },
      { label: '', className: 'right', cell: () => h('span', { class: 'row-chevron' }, icon('chevron')) },
    ], events, {
      onRow: event => detail(event, actorName(event), eventTargetText(event, lookup)),
      emptyState: empty({ iconName: 'shield', title: t('没有符合条件的记录'), text: t('尝试放宽时间范围或调整筛选条件') }),
    }))
    more.classList.toggle('hidden', !hasMore)
  }
  const load = async () => {
    const version = ++filterVersion
    since = filters.days ? Date.now() - Number(filters.days) * 86_400_000 : undefined
    events = []
    hasMore = false
    more.classList.add('hidden')
    result.textContent = ''
    tableHost.replaceChildren(h('p', { class: 'muted' }, t('正在读取…')))
    try {
      const rows = await api('GET', query())
      if (version !== filterVersion) return
      events = rows
      hasMore = rows.length === PAGE
      draw()
    } catch (error) {
      if (version === filterVersion && error.status !== 401) tableHost.replaceChildren(callout('bad', error.message))
    }
  }
  more.addEventListener('click', () => busy(more, async () => {
    if (!hasMore) return
    const version = filterVersion
    const older = await api('GET', query(events.at(-1)?.seq))
    if (version !== filterVersion) return
    events = [...events, ...older]
    hasMore = older.length === PAGE
    draw()
  }))
  const verify = button(t('校验日志完整性'), { iconName: 'shield', onclick: () => busy(verify, async () => {
    const res = await api('GET', '/admin/api/audit/verify')
    integrity.replaceChildren(res.ok
      ? badge(tf('校验通过：共 {n} 条记录，链路完整', { n: res.events }), 'ok')
      : badge(tf('校验失败：第 {n} 条起哈希链异常', { n: res.brokenAt }), 'bad'))
  }) })

  ctx.render([{ label: t('审计日志') }], [
    pageHead({
      title: t('审计日志'),
      actions: [verify],
    }),
    integrity,
    panel({
      flush: true,
      body: [
        h('div', { class: 'toolbar' },
          select(ACTION_GROUPS, '', value => { filters.action = value; void load() }, t('事件类型')),
          select([['', t('全部人员')], ...users.map(user => [user.id, user.name])], '', value => { filters.actor = value; void load() }, t('操作人')),
          select([['1', t('最近 24 小时')], ['7', t('最近 7 天')], ['30', t('最近 30 天')], ['', t('全部时间')]], '30', value => { filters.days = value; void load() }, t('时间范围')),
          h('span', { class: 'spacer' }),
          result),
        tableHost,
      ],
      foot: more,
    }),
  ])
  await load()
}

function detail(event, actor, targetText = '') {
  return openDialog({
    title: actionLabel(event.action),
    drawer: true,
    build: (close) => ({
      body: [
        h('dl', { class: 'props' },
          h('dt', {}, t('时间')), h('dd', {}, absolute(event.at)),
          h('dt', {}, t('操作人')), h('dd', {}, actor),
          h('dt', {}, t('对象')), h('dd', { title: event.target ?? '' }, targetText || event.target || '—'),
          h('dt', {}, t('来源')), h('dd', {}, event.source === 'client' ? t('客户端上报') : t('服务端记录')),
          h('dt', {}, t('序号')), h('dd', { class: 'num' }, '#' + event.seq)),
        h('details', { class: 'details-box' },
          h('summary', {}, t('技术明细')),
          h('dl', { class: 'props state-tech-props' },
            h('dt', {}, t('动作标识')), h('dd', { class: 'mono' }, event.action),
            h('dt', {}, t('链式哈希')), h('dd', { class: 'mono faint' }, event.hash)),
          event.detail !== undefined && h('pre', { class: 'code' }, JSON.stringify(event.detail, null, 2))),
      ],
      actions: [button(t('关闭'), { onclick: () => close() })],
    }),
  })
}
