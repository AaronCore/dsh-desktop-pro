import { imConfigDialog, oidcConfigDialog, SOURCE_LABEL } from './page-identity.js'
import { assignTargetProfilesDialog, createProfileDialog, effectiveProfilesForUser, toolLabel } from './page-profiles.js'
import { t, tf } from './i18n.js'
import { actionLabel, actionTone, api, DEVICE_STATE, deviceState, ROLE_LABEL } from './api.js'
import {
  badge, busy, button, callout, confirmAction, copyButton, empty, field, h, icon, initials, openDialog, orgDisplayName, pageHead, panel, relative, searchBox, select, setFieldError,
  table, tabs, timeCell, toast,
} from './ui.js'
import { buildOrgTree, openFloatingMenu, orgTreePicker } from './org-tree.js'
import { compact, full, meter, percent, PERIOD_LABEL, quotaAmount, shareBar, shiftDay, yuan } from './format.js'
import { quotaDialog, quotaTargetLabel, resetText, scopeName } from './page-quotas.js'

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/
const roleBadge = (role) => badge(ROLE_LABEL[role] ?? role, 'plain')
const statusBadge = (status) => (status === 'active' ? badge(t('在职'), 'ok') : badge(t('已停用'), 'bad'))

function departmentPaths(departments) {
  return buildOrgTree(departments, []).deptPath
}

export function orgTabs(active) {
  return tabs([
    { id: 'members', label: t('成员'), href: '#/members' },
    { id: 'departments', label: t('部门与权限'), href: '#/departments' },
    { id: 'identity', label: t('登录与通讯录'), href: '#/identity' },
  ], active)
}

// ---------- list ----------

const UNASSIGNED_NODE = '__unassigned__'
const MAX_INLINE_LEAVES = 50

export async function renderList(ctx) {
  const [users, departments, devices, identityInfo, profiles, bindings, quotas, catalog, mcps] = await Promise.all([
    api('GET', '/admin/api/users'), api('GET', '/admin/api/departments'), api('GET', '/admin/api/devices'),
    api('GET', '/admin/api/identity').catch(() => null), api('GET', '/admin/api/profiles'), api('GET', '/admin/api/bindings'),
    ctx.me.gateway === 'direct' ? api('GET', '/admin/api/quotas').catch(() => []) : Promise.resolve([]),
    ctx.me.gateway === 'direct' ? api('GET', '/admin/api/catalog').catch(() => ({ models: [] })) : Promise.resolve({ models: [] }),
    ctx.me.gateway === 'direct' ? api('GET', '/admin/api/mcps').catch(() => []) : Promise.resolve([]),
  ])
  const mcpName = new Map(mcps.map(item => [item.id, item.title]))
  const tree = buildOrgTree(departments, users, { onlyActive: false })
  const activeTree = buildOrgTree(departments, users, { onlyActive: true })
  const path = tree.deptPath
  const writable = ctx.canWrite()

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

  const initialDept = ctx.query.get('department') ?? ''
  let selectedNode = initialDept === UNASSIGNED_NODE
    ? { type: 'unassigned' }
    : initialDept !== '' && tree.deptById.has(initialDept)
      ? { type: 'department', id: initialDept }
      : { type: 'all' }

  const expanded = new Set()
  if (selectedNode.type === 'department') {
    for (const ancId of tree.ancestorIds(selectedNode.id)) expanded.add(ancId)
  }

  const filters = { text: '', role: '', status: 'active' }
  let treeQuery = ''
  const deviceCount = new Map()
  const lastSeen = new Map()
  for (const device of devices.filter(item => item.status === 'active')) {
    deviceCount.set(device.user_id, (deviceCount.get(device.user_id) ?? 0) + 1)
    lastSeen.set(device.user_id, Math.max(lastSeen.get(device.user_id) ?? 0, device.last_seen_at))
  }
  const effectiveByUser = new Map(users.map(user => [user.id, effectiveProfilesForUser(user, profiles, bindings, departments)]))
  const unassignedActive = users.filter(user => user.status === 'active' && (effectiveByUser.get(user.id)?.length ?? 0) === 0).length

  const treeHost = h('div', {
    class: 'org-nav-tree',
    role: 'tree',
    onkeydown: (event) => {
      if (!['ArrowDown', 'ArrowUp', 'ArrowRight', 'ArrowLeft'].includes(event.key)) return
      const items = [...treeHost.querySelectorAll('[role="treeitem"]')]
      const current = document.activeElement?.closest?.('[role="treeitem"]')
      const index = items.indexOf(current)
      if (index < 0) return
      event.preventDefault()
      if (event.key === 'ArrowDown' && index < items.length - 1) items[index + 1].focus()
      else if (event.key === 'ArrowUp' && index > 0) items[index - 1].focus()
      else if (event.key === 'ArrowRight') {
        if (current.getAttribute('aria-expanded') === 'false') current.querySelector('.org-nav-toggle')?.click()
        else if (index < items.length - 1) items[index + 1].focus()
      } else if (event.key === 'ArrowLeft') {
        if (current.getAttribute('aria-expanded') === 'true') current.querySelector('.org-nav-toggle')?.click()
      }
    },
  })
  const contextHost = h('div')
  const tableHost = h('div')
  const result = h('span', { class: 'result' })

  const selectNode = (next) => {
    selectedNode = next
    if (next.type === 'department') {
      for (const ancId of tree.ancestorIds(next.id)) expanded.add(ancId)
    } else if (next.type === 'user') {
      const person = tree.userById.get(next.id)
      if (person?.department_id && tree.deptById.has(person.department_id)) {
        expanded.add(person.department_id)
        for (const ancId of tree.ancestorIds(person.department_id)) expanded.add(ancId)
      } else {
        expanded.add(UNASSIGNED_NODE)
      }
    }
    drawTree()
    drawMain()
  }

  const buildSidebarFilter = (q) => {
    if (q === '') return null
    const visibleDepts = new Set()
    const visibleUsers = new Set()
    const expandForMatch = new Set()
    const visit = (dep, ancestors) => {
      const matchSelf = dep.name.toLowerCase().includes(q)
      let childMatch = false
      for (const child of activeTree.childrenByParent.get(dep.id) ?? []) {
        if (visit(child, [...ancestors, dep.id])) childMatch = true
      }
      let userMatch = false
      for (const user of activeTree.directUsersByDept.get(dep.id) ?? []) {
        if (user.name.toLowerCase().includes(q) || (user.email ?? '').toLowerCase().includes(q)) {
          visibleUsers.add(user.id)
          userMatch = true
        }
      }
      if (matchSelf || childMatch || userMatch) {
        visibleDepts.add(dep.id)
        for (const anc of ancestors) expandForMatch.add(anc)
        if (childMatch || userMatch) expandForMatch.add(dep.id)
        return true
      }
      return false
    }
    for (const rootDep of activeTree.childrenByParent.get('') ?? []) visit(rootDep, [])
    let showUnassigned = false
    for (const user of activeTree.unassignedUsers) {
      if (user.name.toLowerCase().includes(q) || (user.email ?? '').toLowerCase().includes(q)) {
        visibleUsers.add(user.id)
        showUnassigned = true
        expandForMatch.add(UNASSIGNED_NODE)
      }
    }
    return { visibleDepts, visibleUsers, expandForMatch, showUnassigned }
  }

  const openDeptMenu = (anchor, dep) => {
    const depLimits = deptQuotas.get(dep.id) ?? []
    const items = [
      {
        label: t('新建子部门'),
        iconName: 'plus',
        onclick: () => departmentDialog(ctx, dep),
      },
      {
        label: t('分配场景包'),
        iconName: 'layers',
        onclick: () => assignTargetProfilesDialog(ctx, { targetType: 'department', targetId: dep.id, targetName: dep.name }),
      },
    ]
    if (ctx.me.gateway === 'direct') {
      items.push({
        label: depLimits.length > 0 ? t('编辑额度') : t('设置额度'),
        iconName: 'gauge',
        onclick: () => quotaDialog(ctx, { users, departments, catalog, mcps }, depLimits[0], { scopeType: 'department', scopeId: dep.id }),
      })
    }
    openFloatingMenu(anchor, items)
  }

  const drawTree = () => {
    const q = treeQuery.trim().toLowerCase()
    const filter = buildSidebarFilter(q)
    const activeExpanded = filter ? filter.expandForMatch : expanded
    const rows = []

    const makeIndent = (depth) => {
      const span = h('span', { class: 'org-nav-indent' })
      span.style.width = String(depth * 14) + 'px'
      return span
    }

    const makeToggle = (key, hasChildren, isExpanded) => {
      if (!hasChildren) return h('span', { class: 'org-nav-toggle-gap' })
      return h('button', {
        type: 'button',
        class: 'org-nav-toggle' + (isExpanded ? ' expanded' : ''),
        'aria-label': isExpanded ? t('收起') : t('展开'),
        onclick: (event) => {
          event.stopPropagation()
          if (expanded.has(key)) expanded.delete(key); else expanded.add(key)
          drawTree()
        },
      }, icon('chevron'))
    }

    if (q === '' || t('全员').toLowerCase().includes(q)) {
      const isActive = selectedNode.type === 'all'
      rows.push(h('div', {
        class: 'org-nav-row' + (isActive ? ' active' : ''),
        role: 'treeitem',
        'aria-selected': isActive ? 'true' : 'false',
        tabindex: '0',
        onclick: () => selectNode({ type: 'all' }),
        onkeydown: (event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); selectNode({ type: 'all' }) } },
      },
      h('span', { class: 'org-nav-toggle-gap' }),
      icon('people'),
      h('span', { class: 'org-nav-label' }, t('全员')),
      h('span', { class: 'org-nav-count' }, activeTree.allUsers.length)))
    }

    const renderLeaf = (user, depth) => {
      if (filter && !filter.visibleUsers.has(user.id)) return
      const isActive = selectedNode.type === 'user' && selectedNode.id === user.id
      rows.push(h('div', {
        class: 'org-nav-row org-nav-leaf' + (isActive ? ' active' : ''),
        role: 'treeitem',
        'aria-selected': isActive ? 'true' : 'false',
        tabindex: '0',
        onclick: () => selectNode({ type: 'user', id: user.id }),
        ondblclick: () => { location.hash = '#/members/' + user.id },
        onkeydown: (event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); selectNode({ type: 'user', id: user.id }) } },
      },
      makeIndent(depth),
      h('span', { class: 'org-nav-toggle-gap' }),
      h('span', { class: 'avatar org-nav-avatar' }, initials(user.name)),
      h('span', { class: 'org-nav-label' }, user.name)))
    }

    const renderDept = (dep, depth) => {
      if (filter && !filter.visibleDepts.has(dep.id)) return
      const childDepts = (activeTree.childrenByParent.get(dep.id) ?? []).filter(child => !filter || filter.visibleDepts.has(child.id))
      const directUsers = (activeTree.directUsersByDept.get(dep.id) ?? []).filter(user => !filter || filter.visibleUsers.has(user.id))
      const hasChildren = childDepts.length > 0 || directUsers.length > 0
      const isExpanded = activeExpanded.has(dep.id)
      const isActive = selectedNode.type === 'department' && selectedNode.id === dep.id

      rows.push(h('div', {
        class: 'org-nav-row' + (isActive ? ' active' : ''),
        role: 'treeitem',
        'aria-expanded': hasChildren ? (isExpanded ? 'true' : 'false') : null,
        'aria-selected': isActive ? 'true' : 'false',
        tabindex: '0',
        onclick: () => selectNode({ type: 'department', id: dep.id }),
        onkeydown: (event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); selectNode({ type: 'department', id: dep.id }) } },
      },
      makeIndent(depth),
      makeToggle(dep.id, hasChildren, isExpanded),
      icon('folder'),
      h('span', { class: 'org-nav-label', title: dep.name }, dep.name),
      h('span', { class: 'org-nav-count' }, activeTree.totalUserCount(dep.id)),
      writable && button('', {
        kind: 'ghost icon-only small org-nav-more',
        iconName: 'more',
        title: tf('「{name}」操作', { name: dep.name }),
        onclick: (event) => {
          event.stopPropagation()
          openDeptMenu(event.currentTarget, dep)
        },
      })))

      if (hasChildren && isExpanded) {
        for (const child of childDepts) renderDept(child, depth + 1)
        const shownUsers = directUsers.slice(0, MAX_INLINE_LEAVES)
        for (const user of shownUsers) renderLeaf(user, depth + 1)
        if (directUsers.length > MAX_INLINE_LEAVES) {
          rows.push(h('div', { class: 'org-nav-more-hint' },
            makeIndent(depth + 1),
            h('span', { class: 'org-nav-toggle-gap' }),
            tf('其余 {n} 人请在右侧列表查看', { n: directUsers.length - MAX_INLINE_LEAVES })))
        }
      }
    }

    for (const rootDep of activeTree.childrenByParent.get('') ?? []) renderDept(rootDep, 0)

    const unassignedVisible = activeTree.unassignedUsers.filter(user => !filter || filter.visibleUsers.has(user.id))
    if (unassignedVisible.length > 0 && (!filter || filter.showUnassigned)) {
      const isExpanded = activeExpanded.has(UNASSIGNED_NODE)
      const isActive = selectedNode.type === 'unassigned'
      rows.push(h('div', {
        class: 'org-nav-row' + (isActive ? ' active' : ''),
        role: 'treeitem',
        'aria-expanded': isExpanded ? 'true' : 'false',
        'aria-selected': isActive ? 'true' : 'false',
        tabindex: '0',
        onclick: () => selectNode({ type: 'unassigned' }),
        onkeydown: (event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); selectNode({ type: 'unassigned' }) } },
      },
      makeToggle(UNASSIGNED_NODE, true, isExpanded),
      icon('user'),
      h('span', { class: 'org-nav-label muted' }, t('未分配部门')),
      h('span', { class: 'org-nav-count' }, unassignedVisible.length)))

      if (isExpanded) {
        const shownUsers = unassignedVisible.slice(0, MAX_INLINE_LEAVES)
        for (const user of shownUsers) renderLeaf(user, 1)
        if (unassignedVisible.length > MAX_INLINE_LEAVES) {
          rows.push(h('div', { class: 'org-nav-more-hint' },
            makeIndent(1),
            h('span', { class: 'org-nav-toggle-gap' }),
            tf('其余 {n} 人请在右侧列表查看', { n: unassignedVisible.length - MAX_INLINE_LEAVES })))
        }
      }
    }

    treeHost.replaceChildren(...(rows.length > 0 ? rows : [h('div', { class: 'org-picker-empty' }, t('没有匹配的部门或成员'))]))
  }

  const drawContextBar = () => {
    if (selectedNode.type === 'all') {
      contextHost.replaceChildren()
      return
    }
    if (selectedNode.type === 'unassigned') {
      contextHost.replaceChildren(h('div', { class: 'org-context-bar' },
        h('span', { class: 'org-context-title' }, icon('user'), t('未分配部门')),
        h('span', { class: 'muted' }, t('以下成员尚未归属部门，点击成员可设置所属部门'))))
      return
    }
    if (selectedNode.type === 'user') {
      const person = tree.userById.get(selectedNode.id)
      if (!person) { contextHost.replaceChildren(); return }
      const deptText = tree.deptPath(person.department_id) || t('未分配部门')
      contextHost.replaceChildren(h('div', { class: 'org-context-bar' },
        h('div', { class: 'org-context-info' },
          h('span', { class: 'org-context-title' }, h('span', { class: 'avatar org-nav-avatar' }, initials(person.name)), person.name),
          h('span', { class: 'muted' }, deptText)),
        h('div', { class: 'org-context-actions' },
          person.department_id && tree.deptById.has(person.department_id) && button(t('查看所属部门'), {
            kind: 'small ghost',
            onclick: () => selectNode({ type: 'department', id: person.department_id }),
          }),
          button(t('查看全员'), { kind: 'small ghost', onclick: () => selectNode({ type: 'all' }) }),
          h('a', { class: 'btn small', href: '#/members/' + person.id }, t('成员详情')))))
      return
    }
    const dep = tree.deptById.get(selectedNode.id)
    if (!dep) { contextHost.replaceChildren(); return }
    const directProfiles = deptProfiles.get(dep.id) ?? []
    const inheritedProfiles = [
      ...tenantProfiles.map(p => ({ profile: p, from: t('全员') })),
      ...tree.ancestorIds(dep.id).flatMap(ancId => (deptProfiles.get(ancId) ?? []).map(p => ({ profile: p, from: tree.deptById.get(ancId)?.name ?? ancId }))),
    ]
    const depLimits = deptQuotas.get(dep.id) ?? []
    contextHost.replaceChildren(h('div', { class: 'org-context-bar' },
      h('div', { class: 'org-context-info' },
        h('span', { class: 'org-context-title' }, icon('folder'), tree.deptPath(dep.id)),
        directProfiles.map(p => h('a', { class: 'badge plain', href: '#/profiles/' + p.id }, p.name)),
        inheritedProfiles.map(({ profile, from }) => h('a', { class: 'badge plain', href: '#/profiles/' + profile.id, title: tf('继承自：{src}', { src: from }) }, profile.name)),
        depLimits.map(q => h('button', {
          type: 'button',
          class: 'badge-btn',
          title: t('编辑部门额度'),
          onclick: () => writable && quotaDialog(ctx, { users, departments, catalog, mcps }, q, { scopeType: 'department', scopeId: dep.id }),
        }, badge((q.targetType === 'mcp' ? quotaTargetLabel(q, mcpName) + ' · ' : '') + PERIOD_LABEL[q.period] + ' ' + quotaAmount(q.metric, q.amount), 'plain')))),
      writable && h('div', { class: 'org-context-actions' },
        button(t('分配场景包'), { kind: 'small', iconName: 'layers', onclick: () => assignTargetProfilesDialog(ctx, { targetType: 'department', targetId: dep.id, targetName: dep.name }) }),
        ctx.me.gateway === 'direct' && button(depLimits.length > 0 ? t('编辑额度') : t('设置额度'), { kind: 'small', iconName: 'gauge', onclick: () => quotaDialog(ctx, { users, departments, catalog, mcps }, depLimits[0], { scopeType: 'department', scopeId: dep.id }) }),
        button(t('新建子部门'), { kind: 'small', iconName: 'plus', onclick: () => departmentDialog(ctx, dep) }))))
  }

  const drawMain = () => {
    drawContextBar()
    const text = filters.text.trim().toLowerCase()
    const scopedDepts = selectedNode.type === 'department' ? tree.descendantIds(selectedNode.id) : null
    const rows = users.filter(user => {
      if (selectedNode.type === 'department' && (!user.department_id || !scopedDepts.has(user.department_id))) return false
      if (selectedNode.type === 'unassigned' && user.department_id && tree.deptById.has(user.department_id)) return false
      if (selectedNode.type === 'user' && user.id !== selectedNode.id) return false
      return (text === '' || user.name.toLowerCase().includes(text) || (user.email ?? '').toLowerCase().includes(text))
        && (filters.role === '' || user.role === filters.role)
        && (filters.status === '' || user.status === filters.status)
    })
    result.textContent = tf('{n} 人', { n: rows.length })
    tableHost.replaceChildren(table([
      { label: t('成员'), className: 'cell-member', cell: user => h('div', { class: 'title-line' }, h('span', { class: 'avatar' }, initials(user.name)),
        h('div', {}, h('div', { class: 'cell-title', title: user.name }, user.name, user.source && [' ', badge(SOURCE_LABEL[user.source] ?? user.source, 'plain')]), h('div', { class: 'cell-sub', title: user.email ?? '' }, user.email ?? '—'))) },
      { label: t('部门'), className: 'cell-clip', cell: user => {
        const deptFull = path(user.department_id)
        return deptFull ? h('span', { title: deptFull }, deptFull) : h('span', { class: 'faint' }, '—')
      } },
      { label: t('场景包'), cell: user => {
        const applied = effectiveByUser.get(user.id) ?? []
        if (applied.length === 0) return user.status === 'active' ? badge(t('未分配'), 'warn') : h('span', { class: 'faint' }, '—')
        const shown = applied.slice(0, 2).map(item => badge(item.profile.name, 'plain'))
        if (applied.length > 2) shown.push(badge('+' + (applied.length - 2), 'plain'))
        return h('div', { class: 'title-line', title: applied.map(item => item.profile.name + '（' + item.sourceName + '）').join('、') }, shown)
      } },
      { label: t('角色'), cell: user => roleBadge(user.role) },
      { label: t('状态'), cell: user => statusBadge(user.status) },
      { label: t('设备'), className: 'right', cell: user => h('span', { class: 'num' }, tf('{n} 台', { n: deviceCount.get(user.id) ?? 0 })) },
      { label: t('最后在线'), cell: user => (lastSeen.has(user.id) ? timeCell(lastSeen.get(user.id)) : h('span', { class: 'faint' }, t('从未'))) },
      { label: '', className: 'right', cell: () => h('span', { class: 'row-chevron' }, icon('chevron')) },
    ], rows, {
      onRow: user => { location.hash = '#/members/' + user.id },
      emptyState: empty({ iconName: 'people', title: t('没有符合条件的成员'), text: t('调整筛选条件或导入成员') }),
    }))
  }

  const hasDirectory = identityInfo?.directory !== null && identityInfo?.directory !== undefined
  const imQuickBanner = writable && !hasDirectory && h('div', { class: 'im-banner' },
    h('div', { class: 'im-banner-text' },
      h('div', { class: 'im-banner-title' }, t('接入企业通讯录，自动同步组织架构与员工登录'))),
    h('div', { class: 'im-banner-actions' },
      button(t('接入飞书'), { kind: 'small', onclick: () => imConfigDialog(ctx, 'feishu', identityInfo) }),
      button(t('接入钉钉'), { kind: 'small', onclick: () => imConfigDialog(ctx, 'dingtalk', identityInfo) }),
      button(t('接入企业微信'), { kind: 'small', onclick: () => imConfigDialog(ctx, 'wecom', identityInfo) }),
      button('OIDC', { kind: 'small ghost', onclick: () => oidcConfigDialog(ctx, identityInfo) })))
  const unassignedBanner = writable && unassignedActive > 0 && h('div', { class: 'flow-banner' },
    h('div', { class: 'flow-banner-text' },
      h('div', { class: 'flow-banner-title' }, tf('有 {n} 位在职成员尚未分配场景包', { n: unassignedActive })),
      h('div', { class: 'flow-banner-sub' }, t('分配场景包后，员工登录即自动获得公司模型与工具策略'))),
    h('div', { class: 'flow-banner-actions' }, profiles.length === 0
      ? button(t('新建全员场景包'), { kind: 'small', iconName: 'layers', onclick: () => createProfileDialog(ctx, { initialName: t('通用办公'), initialTarget: { type: 'tenant' }, stay: true }) })
      : h('a', { class: 'btn small', href: '#/profiles' }, icon('layers'), t('去分配场景包'))))

  const sidebar = h('aside', { class: 'org-sidebar' },
    h('div', { class: 'org-sidebar-head' },
      icon('building'),
      h('span', { class: 'org-sidebar-title', title: orgDisplayName(ctx.me.organization.name) }, orgDisplayName(ctx.me.organization.name)),
      writable && h('div', { class: 'org-sidebar-actions' },
        button('', { kind: 'ghost icon-only small', iconName: 'edit', title: t('编辑组织名称'), onclick: () => ctx.editOrganization() }),
        button('', { kind: 'ghost icon-only small', iconName: 'plus', title: t('新建部门'), onclick: () => departmentDialog(ctx) }))),
    departments.length > 6 && h('div', { class: 'org-sidebar-search' },
      searchBox(t('搜索部门或成员'), value => { treeQuery = value; drawTree() })),
    treeHost)

  const mainPane = h('div', { class: 'org-main' },
    contextHost,
    h('div', { class: 'toolbar' },
      searchBox(t('按姓名或邮箱搜索'), value => { filters.text = value; drawMain() }),
      select([['', t('全部角色')], ['member', t('成员')], ['admin', t('管理员')], ['auditor', t('审计员')]], '', value => { filters.role = value; drawMain() }, t('角色')),
      select([['active', t('在职')], ['disabled', t('已停用')], ['', t('全部状态')]], 'active', value => { filters.status = value; drawMain() }, t('状态')),
      h('span', { class: 'spacer' }), result),
    tableHost)

  ctx.render([{ label: t('成员与组织') }], [
    pageHead({
      title: t('成员与组织'),
      actions: writable ? [
        button(t('导入 CSV'), { iconName: 'upload', onclick: () => importDialog(ctx, users, path) }),
        button(t('添加成员'), { kind: 'primary', iconName: 'plus', onclick: () => memberDialog(ctx, departments, path, undefined, selectedNode.type === 'department' ? selectedNode.id : '') }),
      ] : [],
    }),
    orgTabs('members'),
    imQuickBanner,
    unassignedBanner,
    panel({
      flush: true,
      body: h('div', { class: 'org-browser' }, sidebar, mainPane),
    }),
  ])
  drawTree()
  drawMain()
}

// ---------- add / edit ----------

function memberDialog(ctx, departments, path, person, initialDepartmentId = '', options = {}) {
  // Someone an upstream directory manages: name and department come from it (ADR-0008).
  const managed = person?.source ? SOURCE_LABEL[person.source] ?? person.source : null
  const isSelf = person !== undefined && person.id === ctx.me.id
  const roleLocked = person !== undefined && person.role === 'admin' && (isSelf || options.isLastActiveAdmin === true)
  const roleLockReason = isSelf ? t('不能取消自己的管理员角色') : t('组织至少需要保留一位在职管理员')
  const nameError = h('div', { class: 'error', role: 'alert' })
  const emailError = h('div', { class: 'error', role: 'alert' })
  const name = h('input', { value: person?.name ?? '', autocomplete: 'off', disabled: managed !== null, oninput: () => setFieldError(name, nameError, '') })
  const email = h('input', { type: 'email', value: person?.email ?? '', autocomplete: 'off', disabled: managed !== null, oninput: () => setFieldError(email, emailError, '') })
  const initialDept = person?.department_id ?? initialDepartmentId ?? ''
  let selectedDepartmentId = initialDept
  const departmentControl = managed !== null
    ? h('input', { value: path(person?.department_id) || t('未分配部门'), disabled: true })
    : orgTreePicker({
      orgName: orgDisplayName(ctx.me.organization.name),
      departments,
      users: [],
      mode: 'single',
      allowTenant: false,
      allowDepartment: true,
      allowUser: false,
      allowNone: true,
      noneLabel: t('未分配部门'),
      selected: selectedDepartmentId ? [{ type: 'department', id: selectedDepartmentId }] : [],
      compact: true,
      onChange: (items) => { selectedDepartmentId = items[0]?.id ?? '' },
    }).element
  const role = select([['member', t('成员')], ['admin', t('管理员')], ['auditor', t('审计员（只读）')]], person?.role ?? 'member', () => {}, t('角色'))
  if (roleLocked) {
    role.disabled = true
    role.title = roleLockReason
  }
  return openDialog({
    title: person ? tf('编辑 {name}', { name: person.name }) : t('添加成员'),
    drawer: true,
    isDirty: () => name.value !== (person?.name ?? '') || email.value !== (person?.email ?? '') || selectedDepartmentId !== initialDept || role.value !== (person?.role ?? 'member'),
    build: (close) => {
      const save = button(person ? t('保存') : t('添加'), { kind: 'primary', onclick: () => busy(save, async () => {
        if (managed === null) {
          let firstInvalid = null
          if (setFieldError(name, nameError, name.value.trim() === '' ? t('请填写姓名') : '')) firstInvalid ??= name
          if (setFieldError(email, emailError, !EMAIL_RE.test(email.value.trim()) ? t('请填写正确的邮箱地址，例如 name@example.com') : '')) firstInvalid ??= email
          if (firstInvalid) { firstInvalid.focus(); return }
        }
        const trimmedEmail = email.value.trim().toLowerCase()
        const emailChanged = person !== undefined && managed === null && trimmedEmail !== (person.email ?? '').toLowerCase()
        const body = managed !== null
          ? { role: role.value }
          : { name: name.value.trim(), role: role.value, departmentId: selectedDepartmentId, ...(emailChanged ? { email: trimmedEmail } : {}) }
        if (person) await api('PATCH', '/admin/api/users/' + person.id, body)
        else await api('POST', '/admin/api/users', { ...body, email: email.value.trim() })
        toast(person ? (emailChanged ? t('已保存，该成员需使用新邮箱重新登录') : t('已保存')) : tf('已添加 {name}', { name: name.value.trim() }))
        close(true)
        ctx.refresh()
      }) })
      return {
        body: [
          managed !== null && callout('info', tf('姓名、邮箱与部门由{source}通讯录同步，此处仅可调整角色', { source: managed })),
          field(t('姓名'), name, null, nameError),
          field(t('邮箱'), email, managed !== null ? null : person ? t('修改邮箱后，该成员需使用新邮箱重新登录客户端与控制台') : t('需与企业登录邮箱一致'), emailError),
          field(t('部门'), departmentControl, t('决定适用的部门场景包')),
          field(t('角色'), role, roleLocked ? roleLockReason : t('管理员可编辑配置，审计员仅可查看')),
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

function importDialog(ctx, users = [], deptPath = () => '') {
  const text = h('textarea', { class: 'code', rows: 8, placeholder: t('name,email,department,role\n张三,zhangsan@example.com,财务部/应付组,member') })
  text.style.minHeight = '140px'
  const preview = h('div')
  const file = h('input', { type: 'file', accept: '.csv,text/csv', class: 'hidden' })
  const existingMap = new Map()
  for (const user of users) {
    if (user.email) {
      existingMap.set(user.email.toLowerCase(), {
        name: user.name,
        role: user.role,
        department: deptPath(user.department_id) || '',
        source: user.source,
      })
    }
  }
  let pendingDemotions = []
  return openDialog({
    title: t('导入成员'),
    wide: true,
    isDirty: () => text.value !== '',
    build: (close) => {
      const run = button(t('导入'), { kind: 'primary', disabled: true, onclick: async () => {
        if (pendingDemotions.length > 0) {
          const names = pendingDemotions.map(item => item.name).join('、')
          const confirmed = await confirmAction({
            title: t('调整管理员角色？'),
            text: tf('本次导入将把 {names} 从管理员调整为其他角色，是否继续？', { names }),
            confirmLabel: t('确认导入'),
          })
          if (!confirmed) return
        }
        await busy(run, async () => {
          const result = await api('POST', '/admin/api/users/import', text.value)
          toast(tf('新增 {created} 人，更新 {updated} 人', { created: result.created, updated: result.updated }) + (result.errors.length ? tf('，{n} 行没有导入', { n: result.errors.length }) : ''), result.errors.length ? 'bad' : '')
          close(true)
          ctx.refresh()
        })
      } })
      const downloadTemplate = () => {
        const csv = '\uFEFF' + t('name,email,department,role\n张三,zhangsan@example.com,财务部/应付组,member') + '\n'
        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
        const url = URL.createObjectURL(blob)
        const a = h('a', { href: url, download: 'members-template.csv' })
        a.click()
        setTimeout(() => URL.revokeObjectURL(url), 1000)
      }
      const check = () => {
        const rows = parseCsv(text.value.replace(/^\uFEFF/, ''))
        const header = (rows[0] ?? []).map(cell => cell.trim().toLowerCase())
        const col = (name) => header.indexOf(name)
        if (rows.length === 0) { preview.replaceChildren(); run.disabled = true; run.textContent = t('导入'); pendingDemotions = []; return }
        if (col('name') < 0 || col('email') < 0) {
          preview.replaceChildren(callout('bad', t('第一行必须是列名，至少包含 name 和 email')))
          run.disabled = true
          run.textContent = t('导入')
          pendingDemotions = []
          return
        }
        const body = rows.slice(1)
        const simulated = new Map(Array.from(existingMap.entries(), ([email, info]) => [email, { ...info }]))
        const badRows = []
        const addRows = []
        const updateRows = []
        const unchangedRows = []
        for (const [index, row] of body.entries()) {
          const rowNum = index + 2
          const name = (row[col('name')] ?? '').trim()
          const rawEmail = (row[col('email')] ?? '').trim()
          const email = rawEmail.toLowerCase()
          const rawDept = col('department') >= 0 ? (row[col('department')] ?? '').trim() : ''
          const rawRole = col('role') >= 0 ? (row[col('role')] ?? '').trim().toLowerCase() : ''
          let issue = ''
          if (!EMAIL_RE.test(email)) issue = t('邮箱无效')
          else if (rawRole !== '' && !['member', 'admin', 'auditor'].includes(rawRole)) issue = t('角色无效')
          else if (!simulated.has(email) && name === '') issue = t('缺少姓名')
          if (issue !== '') {
            badRows.push({ rowNum, name, email: rawEmail, department: rawDept, role: rawRole, issue })
            continue
          }
          const existing = simulated.get(email)
          if (existing === undefined) {
            const role = rawRole || 'member'
            simulated.set(email, { name, role, department: rawDept, source: null })
            addRows.push({ rowNum, name, email: rawEmail, department: rawDept, role })
            continue
          }
          const changes = []
          if (existing.source === null) {
            if (name !== '' && name !== existing.name) {
              changes.push(tf('姓名：{from} → {to}', { from: existing.name, to: name }))
              existing.name = name
            }
            if (rawDept !== '' && rawDept !== existing.department) {
              changes.push(tf('部门：{from} → {to}', { from: existing.department || '—', to: rawDept }))
              existing.department = rawDept
            }
          }
          let demotesAdmin = false
          if (rawRole !== '' && rawRole !== existing.role) {
            if (existing.role === 'admin' && rawRole !== 'admin') demotesAdmin = true
            changes.push(tf('角色：{from} → {to}', { from: ROLE_LABEL[existing.role] ?? existing.role, to: ROLE_LABEL[rawRole] ?? rawRole }))
            existing.role = rawRole
          }
          if (changes.length > 0) {
            updateRows.push({ rowNum, name: existing.name, email: rawEmail, changes, demotesAdmin })
          } else {
            unchangedRows.push({ rowNum, name: existing.name, email: rawEmail })
          }
        }
        pendingDemotions = updateRows.filter(item => item.demotesAdmin)
        const actionTotal = addRows.length + updateRows.length
        run.disabled = actionTotal === 0
        if (addRows.length > 0 && updateRows.length > 0) run.textContent = tf('新增 {add} 人，更新 {update} 人', { add: addRows.length, update: updateRows.length })
        else if (addRows.length > 0) run.textContent = tf('新增 {n} 人', { n: addRows.length })
        else if (updateRows.length > 0) run.textContent = tf('更新 {n} 人', { n: updateRows.length })
        else run.textContent = t('导入')

        const children = []
        if (badRows.length > 0) children.push(callout('warn', tf('{n} 行格式有误，将自动跳过', { n: badRows.length })))
        if (pendingDemotions.length > 0) {
          children.push(callout('warn', tf('以下 {n} 位管理员将被调整为非管理员角色：{names}（导入前需确认）', {
            n: pendingDemotions.length,
            names: pendingDemotions.map(item => item.name).join('、'),
          })))
        }
        children.push(callout('info', tf('共 {total} 行：新增 {add} 人，更新 {update} 人，无变化 {same} 人（已有成员的空字段保持不变）', {
          total: body.length, add: addRows.length, update: updateRows.length, same: unchangedRows.length,
        })))

        if (badRows.length > 0) {
          children.push(h('h4', {}, tf('以下 {n} 行格式有误（将跳过）', { n: badRows.length })))
          children.push(table([
            { label: t('行号'), className: 'num', cell: item => String(item.rowNum) },
            { label: t('姓名'), cell: item => item.name || '—' },
            { label: t('邮箱'), cell: item => item.email || '—' },
            { label: t('问题'), cell: item => badge(item.issue, 'bad') },
          ], badRows))
        }
        if (updateRows.length > 0) {
          children.push(h('h4', {}, tf('将更新 {n} 位已有成员', { n: updateRows.length })))
          children.push(table([
            { label: t('行号'), className: 'num', cell: item => String(item.rowNum) },
            { label: t('成员'), cell: item => h('div', {}, h('div', { class: 'cell-title' }, item.name), h('div', { class: 'cell-sub' }, item.email)) },
            { label: t('变更内容'), className: 'wrap', cell: item => h('div', { class: 'title-line' }, item.changes.join('；'), item.demotesAdmin && badge(t('降级管理员'), 'warn')) },
          ], updateRows))
        }
        if (addRows.length > 0) {
          children.push(h('h4', {}, tf('将新增 {n} 位成员', { n: addRows.length })))
          children.push(table([
            { label: t('行号'), className: 'num', cell: item => String(item.rowNum) },
            { label: t('姓名'), cell: item => item.name },
            { label: t('邮箱'), cell: item => item.email },
            { label: t('部门'), cell: item => item.department || '—' },
            { label: t('角色'), cell: item => ROLE_LABEL[item.role] ?? item.role },
          ], addRows.slice(0, 50)))
          if (addRows.length > 50) {
            children.push(h('p', { class: 'muted' }, tf('另有 {n} 行新增未展开', { n: addRows.length - 50 })))
          }
        }
        preview.replaceChildren(...children)
      }
      text.addEventListener('input', check)
      file.addEventListener('change', async () => { text.value = await file.files[0].text(); check() })
      return {
        body: [
          h('p', { class: 'muted' }, t('首行需为列名（name、email、department、role）。部门支持用「/」表示多级并自动创建；已有成员仅更新非空字段，留空保持不变，新成员默认角色为 member')),
          h('div', { class: 'inline-add' },
            button(t('选择 CSV 文件'), { iconName: 'upload', onclick: () => file.click() }),
            button(t('下载 CSV 模板'), { kind: 'ghost', iconName: 'download', onclick: downloadTemplate }),
            file),
          text, preview,
        ],
        actions: [button(t('取消'), { onclick: () => close() }), run],
      }
    },
  })
}

// ---------- detail ----------

export async function renderDetail(ctx, id, tab = 'config') {
  const [users, departments, devices, events, profiles, bindings] = await Promise.all([
    api('GET', '/admin/api/users'), api('GET', '/admin/api/departments'), api('GET', '/admin/api/devices'),
    api('GET', '/admin/api/audit?limit=50&actor=' + encodeURIComponent(id)), api('GET', '/admin/api/profiles'), api('GET', '/admin/api/bindings'),
  ])
  const person = users.find(user => user.id === id)
  if (!person) throw new Error(t('未找到该成员'))
  const path = departmentPaths(departments)
  const mine = devices.filter(device => device.user_id === id)
  const activeDevices = mine.filter(device => device.status === 'active')
  const latestSeen = mine.reduce((max, device) => Math.max(max, device.last_seen_at || 0), 0)
  const effectiveProfiles = effectiveProfilesForUser(person, profiles, bindings, departments)
  const writable = ctx.canWrite()
  const isSelf = person.id === ctx.me.id
  const activeAdminCount = users.filter(user => user.role === 'admin' && user.status === 'active').length
  const isLastActiveAdmin = person.role === 'admin' && person.status === 'active' && activeAdminCount <= 1
  const disableBlocked = isSelf || isLastActiveAdmin
  const disableReason = isSelf ? t('不能停用自己的账号') : t('组织至少需要保留一位在职管理员')
  const isDirect = ctx.me.gateway === 'direct'
  const validTabs = ['config', 'devices', ...(isDirect ? ['usage'] : []), 'activity']
  const activeTab = validTabs.includes(tab) ? tab : 'config'
  const scope = '#/members/' + encodeURIComponent(id)

  const preview = h('div', {}, h('p', { class: 'muted' }, t('正在计算…')))
  const usageHost = h('div', {}, h('p', { class: 'muted' }, t('正在读取…')))
  const usageStatValue = h('span', {}, '…')
  const usageStatSub = h('span', {}, t('正在读取…'))
  const assignPersonal = () => assignTargetProfilesDialog(ctx, { targetType: 'user', targetId: person.id, targetName: person.name })

  const toggleStatus = async (node) => {
    const disabling = person.status === 'active'
    if (disabling) {
      const ok = await confirmAction({
        title: tf('停用「{name}」？', { name: person.name }),
        text: tf('将立即退出 {name} 的所有登录会话，并吊销其网关 Key 与全部设备；在线设备将自动清除组织配置，个人会话记录会保留', { name: person.name }),
        confirmLabel: t('停用'),
      })
      if (!ok) return
    }
    await busy(node, async () => {
      await api('PATCH', '/admin/api/users/' + id, { status: disabling ? 'disabled' : 'active' })
      toast(disabling ? tf('已停用 {name}', { name: person.name }) : tf('已恢复 {name}，成员可重新登录', { name: person.name }))
      ctx.refresh()
    })
  }

  const deptPathText = path(person.department_id)
  const hero = h('section', { class: 'member-hero' },
    h('div', { class: 'member-hero-top' },
      h('span', { class: 'avatar member-hero-avatar' }, initials(person.name)),
      h('div', { class: 'member-hero-info' },
        h('div', { class: 'title-line' },
          h('h1', {}, person.name),
          roleBadge(person.role),
          statusBadge(person.status),
          person.source && badge(SOURCE_LABEL[person.source] ?? person.source, 'plain')),
        h('div', { class: 'member-hero-meta' },
          h('span', { class: 'member-hero-meta-item' },
            icon('folder'),
            deptPathText
              ? h('a', { href: '#/members?department=' + encodeURIComponent(person.department_id) }, deptPathText)
              : h('span', { class: 'faint' }, t('未分配部门'))),
          h('span', { class: 'member-hero-meta-item' },
            icon('user'),
            person.email ? person.email : h('span', { class: 'faint' }, t('未设置邮箱'))))),
      writable && h('div', { class: 'member-hero-actions' },
        button(t('编辑'), { iconName: 'edit', onclick: () => memberDialog(ctx, departments, path, person, '', { isLastActiveAdmin }) }),
        person.status === 'active'
          ? disableBlocked
            ? button(t('停用'), { kind: 'danger-outline', iconName: 'ban', disabled: true, title: disableReason })
            : button(t('停用'), { kind: 'danger-outline', iconName: 'ban', onclick: (event) => toggleStatus(event.currentTarget) })
          : button(t('恢复'), { iconName: 'refresh', onclick: (event) => toggleStatus(event.currentTarget) }))),
    h('div', { class: 'member-hero-stats' },
      h('div', { class: 'member-stat' },
        h('div', { class: 'member-stat-label' }, t('生效场景包')),
        h('div', { class: 'member-stat-value' },
          effectiveProfiles.length === 0 && person.status === 'active'
            ? badge(t('未分配'), 'warn')
            : tf('{n} 个', { n: effectiveProfiles.length })),
        h('div', { class: 'member-stat-sub' },
          effectiveProfiles.length > 0
            ? effectiveProfiles.map(item => item.profile.name).slice(0, 2).join('、')
            : t('暂无生效策略'))),
      h('div', { class: 'member-stat' },
        h('div', { class: 'member-stat-label' }, t('已接入设备')),
        h('div', { class: 'member-stat-value num' }, tf('{n} 台', { n: activeDevices.length })),
        h('div', { class: 'member-stat-sub' },
          activeDevices.length > 0 ? tf('含历史记录共 {n} 台', { n: mine.length }) : t('暂无在用设备'))),
      h('div', { class: 'member-stat' },
        h('div', { class: 'member-stat-label' }, t('最后在线')),
        h('div', { class: 'member-stat-value' }, latestSeen ? timeCell(latestSeen) : t('从未')),
        h('div', { class: 'member-stat-sub' }, latestSeen ? t('最近一次设备活跃') : t('尚未登录客户端'))),
      isDirect
        ? h('div', { class: 'member-stat' },
          h('div', { class: 'member-stat-label' }, t('近 30 天费用')),
          h('div', { class: 'member-stat-value num' }, usageStatValue),
          h('div', { class: 'member-stat-sub' }, usageStatSub))
        : h('div', { class: 'member-stat' },
          h('div', { class: 'member-stat-label' }, t('最近活动')),
          h('div', { class: 'member-stat-value' }, events.length > 0 ? relative(events[0].at) : t('暂无')),
          h('div', { class: 'member-stat-sub' }, events.length > 0 ? actionLabel(events[0].action) : t('暂无活动记录')))))

  const tabItems = [
    { id: 'config', label: t('策略与配置'), href: scope },
    { id: 'devices', label: t('设备'), href: scope + '/devices', count: mine.length },
    ...(isDirect ? [{ id: 'usage', label: t('用量与额度'), href: scope + '/usage' }] : []),
    { id: 'activity', label: t('最近活动'), href: scope + '/activity', count: events.length },
  ]

  let body
  if (activeTab === 'devices') {
    body = panel({
      title: t('设备'),
      description: t('该成员名下已接入的客户端设备与配置同步状态'),
      actions: mine.length > 0 ? [h('a', { class: 'btn small ghost', href: '#/devices?user=' + encodeURIComponent(id) }, t('在设备页查看'))] : [],
      flush: true,
      body: table([
        { label: t('设备'), cell: device => h('div', {}, h('div', { class: 'cell-title' }, device.hostname || t('未命名设备')), h('div', { class: 'cell-sub' }, platformLabel(device))) },
        { label: t('同步状态'), cell: device => { const state = DEVICE_STATE[deviceState(device)]; return badge(state.label, state.tone) } },
        { label: t('配置版本'), cell: device => h('span', { class: 'num', title: device.applied_revision === null ? '' : 'r' + device.applied_revision }, device.applied_revision === null ? '—' : 'r' + device.applied_revision) },
        { label: t('最后在线'), cell: device => timeCell(device.last_seen_at) },
      ], mine, { onRow: () => { location.hash = '#/devices?user=' + encodeURIComponent(id) }, emptyState: empty({ iconName: 'device', title: t('暂无设备') }) }),
    })
  } else if (activeTab === 'usage') {
    body = usageHost
  } else if (activeTab === 'activity') {
    body = panel({
      title: t('最近活动'),
      flush: true,
      body: events.length === 0
        ? empty({ iconName: 'history', title: t('暂无活动记录') })
        : h('ul', { class: 'feed' }, events.slice(0, 30).map(event => h('li', {},
          h('div', { class: 'feed-icon ' + actionTone(event.action) }, icon('history')),
          h('div', { class: 'feed-text' }, actionLabel(event.action)),
          h('div', { class: 'feed-time' }, relative(event.at))))),
    })
  } else {
    body = [
      panel({
        title: t('已生效的场景包'),
        description: t('按「全员 → 上级部门 → 所属部门 → 个人」顺序合并，越具体越优先'),
        actions: writable && effectiveProfiles.length > 0 ? [button(t('分配个人场景包'), { kind: 'small', iconName: 'layers', onclick: assignPersonal })] : [],
        flush: true,
        body: table([
          { label: t('场景包'), cell: item => h('a', { class: 'cell-title', href: '#/profiles/' + item.profile.id }, item.profile.name) },
          { label: t('来源'), cell: item => badge(
            item.sourceType === 'tenant' ? t('全员') : item.sourceType === 'user' ? t('个人分配') : tf('部门：{name}', { name: item.sourceName }),
            'plain') },
          { label: '', className: 'right', cell: item => item.sourceType === 'user' && writable
            ? button(t('移除'), { kind: 'small ghost', onclick: (event) => busy(event.currentTarget, async () => {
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
            }) })
            : h('a', { class: 'btn small ghost', href: '#/profiles/' + item.profile.id + '/assign' }, t('查看分配')) },
        ], effectiveProfiles, {
          emptyState: empty({
            iconName: 'layers',
            title: t('暂未分配场景包'),
            text: t('可分配个人场景包，或为全员、所属部门配置'),
            action: writable && button(t('分配个人场景包'), { kind: 'primary small', iconName: 'layers', onclick: assignPersonal }),
          }),
        }),
      }),
      panel({
        title: t('生效配置'),
        body: preview,
      }),
    ]
  }

  ctx.render([{ label: t('成员与组织'), href: '#/members' }, { label: person.name }], [
    person.status !== 'active' ? callout('warn', t('该成员已停用，无法登录且网关 Key 已吊销')) : null,
    hero,
    tabs(tabItems, activeTab),
    body,
  ])

  if (isDirect) {
    void loadMemberUsage(ctx, person, departments).then(({ summary, node }) => {
      usageStatValue.textContent = yuan(summary.totals.costMicros)
      usageStatSub.textContent = tf('{req} 次请求 / {tok} Token', { req: full(summary.totals.requests), tok: compact(summary.totals.tokens) })
      if (activeTab === 'usage') usageHost.replaceChildren(node)
    }, (error) => {
      usageStatValue.textContent = '—'
      usageStatSub.textContent = error.message
      if (activeTab === 'usage') usageHost.replaceChildren(callout('bad', error.message))
    })
  }

  if (activeTab === 'config') {
    try {
      const state = await api('GET', '/admin/api/users/' + id + '/desired-state')
      preview.replaceChildren(summarizeState(state, person.id))
    } catch (error) {
      preview.replaceChildren(callout('bad', error.message))
    }
  }
}

/** Thirty days of one person's usage, their top models, and every limit that covers them. */
async function loadMemberUsage(ctx, person, departments) {
  const to = ctx.me.today
  const [summary, status, catalog, users, mcps] = await Promise.all([
    api('GET', '/admin/api/usage/summary?' + new URLSearchParams({ from: shiftDay(to, -29), to, user: person.id })),
    api('GET', '/admin/api/users/' + person.id + '/quotas'), api('GET', '/admin/api/catalog'), api('GET', '/admin/api/users'), api('GET', '/admin/api/mcps'),
  ])
  const modelName = new Map(catalog.models.map(model => [model.id, model.name]))
  const mcpName = new Map(mcps.map(item => [item.id, item.title]))
  const people = new Map(users.map(user => [user.id, user]))
  const deptName = new Map(departments.map(dep => [dep.id, dep.name]))
  const totals = summary.totals
  const figure = (label, value) => h('div', { class: 'kpi' }, h('div', { class: 'kpi-label' }, label), h('div', { class: 'kpi-value' }, value))

  const usagePanel = panel({
    title: t('近 30 天用量'),
    actions: [h('a', { class: 'btn small ghost', href: '#/usage?user=' + encodeURIComponent(person.id) }, t('查看明细'))],
    body: [
      h('div', { class: 'usage-figures' }, figure(t('请求'), full(totals.requests)), figure('Token', compact(totals.tokens)), figure(t('费用'), yuan(totals.costMicros))),
      summary.byModel.length > 0
        ? [
          h('div', { class: 'section-title' }, t('常用模型')),
          table([
            { label: t('模型'), cell: row => modelName.get(row.key) ?? row.key },
            { label: t('请求'), className: 'num', cell: row => full(row.requests) },
            { label: t('费用'), className: 'num', cell: row => yuan(row.costMicros) },
            { label: t('占比'), cell: row => shareBar(row.tokens, totals.tokens, percent(row.tokens, totals.tokens)) },
          ], summary.byModel.slice(0, 5)),
        ]
        : h('p', { class: 'muted' }, t('近 30 天暂无网关请求记录')),
    ],
  })

  const quotaPanel = panel({
    title: t('生效的额度'),
    actions: ctx.canWrite()
      ? [button(t('设置个人额度'), { kind: 'small', iconName: 'plus', onclick: () => quotaDialog(ctx, { users, departments, catalog, mcps }, undefined, { scopeType: 'user', scopeId: person.id }) })]
      : [],
    body: status.length === 0
      ? h('p', { class: 'muted' }, t('当前没有针对该成员的额度限制'))
      : h('ul', { class: 'quota-lines' }, status.map(item => h('li', {},
        h('div', { class: 'quota-head' }, h('span', { class: 'title-line' }, badge(quotaTargetLabel(item.quota, mcpName), item.quota.targetType === 'mcp' ? 'ok' : 'plain'), h('span', {}, scopeName(item.quota, people, deptName) + ' / ' + PERIOD_LABEL[item.quota.period] + ' ' + quotaAmount(item.quota.metric, item.quota.amount))),
          h('span', { class: 'title-line' },
            h('span', { class: item.spent ? 'bad-text' : 'faint' }, item.spent ? (item.quota.action === 'fallback' ? tf('已达上限，切换至 {m}', { m: modelName.get(item.quota.fallbackModel) ?? item.quota.fallbackModel }) : t('已达上限')) : quotaAmount(item.quota.metric, item.used)),
            ctx.canWrite() && item.quota.scopeType === 'user' && button(t('编辑'), { kind: 'small ghost', onclick: () => quotaDialog(ctx, { users, departments, catalog, mcps }, item.quota, { scopeType: 'user', scopeId: person.id }) }))),
        meter(item.used, item.quota.amount),
        h('div', { class: 'cell-sub' }, resetText(item.reset))))),
  })

  return {
    summary,
    node: h('div', { class: 'grid-halves' }, usagePanel, quotaPanel),
  }
}

function platformLabel(device) {
  const os = { darwin: 'macOS', win32: 'Windows', linux: 'Linux' }[device.platform] ?? device.platform
  return [os, device.arch, device.client_version && tf('客户端 {version}', { version: device.client_version })].filter(Boolean).join('，')
}

/** A readable summary of a desired state, with technical details and raw JSON tucked away. */
export function summarizeState(state, memberId = '') {
  const routes = Object.entries(state.models?.providers ?? {})
  const defaultModel = state.models?.default?.model
  const deniedTools = state.tools?.deny ?? []
  const requiredPlugins = (state.plugins?.required ?? []).map(plugin => plugin.spec)
  const blockedPlugins = state.plugins?.blocked ?? []
  const skillNames = (state.skills ?? []).map(skill => skill.name)
  const mcpNames = (state.mcp ?? []).map(server => server.name)

  const extGroups = [
    [t('必装插件'), requiredPlugins, false],
    [t('禁止的插件'), blockedPlugins, true],
    ['Skill', skillNames, false],
    ['MCP', mcpNames, false],
  ].filter(([, items]) => items.length > 0)

  const credentialKeys = Object.keys(state.credentials ?? {})
  const pluginIndexes = state.plugins?.indexes ?? []
  const rawJson = JSON.stringify(state, null, 2)

  return h('div', {},
    h('div', { class: 'state-grid' },
      h('section', { class: 'state-card' },
        h('div', { class: 'state-card-head' },
          icon('cpu'),
          h('span', {}, t('可用模型')),
          defaultModel && badge(tf('默认：{m}', { m: defaultModel }), 'plain')),
        routes.length === 0
          ? h('p', { class: 'muted' }, t('未指定（由员工自行配置）'))
          : h('div', { class: 'state-ext-rows' }, routes.map(([key, route]) => h('div', { class: 'state-group' },
            h('div', { class: 'state-group-label' }, route.displayName ?? key),
            h('div', { class: 'state-chips' }, route.models.map(model => h('span', { class: 'state-chip' }, model.name ?? model.id))))))),
      h('section', { class: 'state-card' },
        h('div', { class: 'state-card-head' },
          icon('shield'),
          h('span', {}, t('工具权限')),
          deniedTools.length === 0
            ? badge(t('全部允许'), 'ok')
            : badge(tf('禁用 {n} 项', { n: deniedTools.length }), 'warn')),
        deniedTools.length === 0
          ? h('p', { class: 'muted' }, t('未限制工具调用'))
          : h('div', { class: 'state-chips' }, deniedTools.map(name => h('span', { class: 'state-chip warn', title: name }, toolLabel(name))))),
      h('section', { class: 'state-card wide' },
        h('div', { class: 'state-card-head' },
          icon('plug'),
          h('span', {}, t('扩展与能力'))),
        extGroups.length === 0
          ? h('p', { class: 'muted' }, t('未配置额外插件、Skill 或 MCP'))
          : h('div', { class: 'state-ext-rows' }, extGroups.map(([label, items, warn]) => h('div', { class: 'state-group' },
            h('div', { class: 'state-group-label' }, label),
            h('div', { class: 'state-chips' }, items.map(item => h('span', { class: 'state-chip mono' + (warn ? ' warn' : '') }, item)))))))),
    h('details', { class: 'details-box state-tech' },
      h('summary', {},
        h('span', {}, t('技术明细与原始 JSON')),
        h('span', { class: 'faint' }, t('成员 ID、凭据、插件索引与完整配置'))),
      (memberId || credentialKeys.length > 0 || pluginIndexes.length > 0) && h('dl', { class: 'props state-tech-props' },
        memberId && [h('dt', {}, t('成员 ID')), h('dd', {}, h('div', { class: 'title-line' }, h('code', { class: 'mono' }, memberId), copyButton(memberId)))],
        credentialKeys.length > 0 && [h('dt', {}, t('凭据')), h('dd', { class: 'mono' }, credentialKeys.join('、'))],
        pluginIndexes.length > 0 && [h('dt', {}, t('插件索引')), h('dd', { class: 'mono' }, pluginIndexes.join('\n'))]),
      h('div', { class: 'state-tech-head' },
        h('span', { class: 'faint' }, 'JSON'),
        copyButton(rawJson)),
      h('pre', { class: 'code' }, rawJson)))
}

// ---------- departments ----------

export async function renderDepartments(ctx) {
  const [departments, users, bindings, profiles, quotas, catalog, mcps] = await Promise.all([
    api('GET', '/admin/api/departments'), api('GET', '/admin/api/users'), api('GET', '/admin/api/bindings'), api('GET', '/admin/api/profiles'),
    ctx.me.gateway === 'direct' ? api('GET', '/admin/api/quotas').catch(() => []) : Promise.resolve([]),
    ctx.me.gateway === 'direct' ? api('GET', '/admin/api/catalog').catch(() => ({ models: [] })) : Promise.resolve({ models: [] }),
    ctx.me.gateway === 'direct' ? api('GET', '/admin/api/mcps').catch(() => []) : Promise.resolve([]),
  ])
  const mcpName = new Map(mcps.map(item => [item.id, item.title]))
  const tree = buildOrgTree(departments, users, { onlyActive: true })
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

  const expanded = new Set(departments.filter(dep => (tree.childrenByParent.get(dep.id) ?? []).length > 0).map(dep => dep.id))
  const writable = ctx.canWrite()
  const listHost = h('div')

  const drawTree = () => {
    const rows = []
    const makeIndent = (depth) => {
      const indent = h('span', { class: 'org-nav-indent' })
      indent.style.width = String(depth * 20) + 'px'
      return indent
    }
    const walk = (parent, depth) => {
      for (const dep of tree.childrenByParent.get(parent) ?? []) {
        const childDepts = tree.childrenByParent.get(dep.id) ?? []
        const directUsers = tree.directUsersByDept.get(dep.id) ?? []
        const hasChildren = childDepts.length > 0 || directUsers.length > 0
        const isExpanded = expanded.has(dep.id)
        const bound = deptProfiles.get(dep.id) ?? []
        const depLimits = deptQuotas.get(dep.id) ?? []

        rows.push(h('li', { class: 'tree-row' },
          makeIndent(depth),
          hasChildren
            ? h('button', {
              type: 'button',
              class: 'org-nav-toggle' + (isExpanded ? ' expanded' : ''),
              'aria-label': isExpanded ? t('收起') : t('展开'),
              onclick: () => { if (expanded.has(dep.id)) expanded.delete(dep.id); else expanded.add(dep.id); drawTree() },
            }, icon('chevron'))
            : h('span', { class: 'org-nav-toggle-gap' }),
          icon('folder'),
          h('a', { href: '#/members?department=' + dep.id }, dep.name),
          bound.length > 0 && h('span', { class: 'tree-badges' }, bound.map(profile => h('a', { class: 'badge plain', href: '#/profiles/' + profile.id }, profile.name))),
          depLimits.length > 0 && h('span', { class: 'tree-badges' }, depLimits.map(q => h('button', {
            type: 'button', class: 'badge-btn', title: t('编辑部门额度'),
            onclick: () => writable && quotaDialog(ctx, { users, departments, catalog, mcps }, q, { scopeType: 'department', scopeId: dep.id }),
          }, badge((q.targetType === 'mcp' ? quotaTargetLabel(q, mcpName) + ' · ' : '') + PERIOD_LABEL[q.period] + ' ' + quotaAmount(q.metric, q.amount), 'plain')))),
          h('span', { class: 'count' }, tf('{n} 人', { n: tree.totalUserCount(dep.id) })),
          writable && h('span', { class: 'tree-actions' },
            button(t('场景包'), { kind: 'ghost small', iconName: 'layers', title: tf('为「{name}」分配场景包', { name: dep.name }), onclick: () => assignTargetProfilesDialog(ctx, { targetType: 'department', targetId: dep.id, targetName: dep.name }) }),
            ctx.me.gateway === 'direct' && button(depLimits.length > 0 ? t('编辑额度') : t('设置额度'), { kind: 'ghost small', iconName: 'gauge', title: tf('为「{name}」设置部门额度', { name: dep.name }), onclick: () => quotaDialog(ctx, { users, departments, catalog, mcps }, depLimits[0], { scopeType: 'department', scopeId: dep.id }) }),
            button('', { kind: 'ghost icon-only small', iconName: 'plus', title: tf('在「{name}」下新建部门', { name: dep.name }), onclick: () => departmentDialog(ctx, dep) }))))

        if (hasChildren && isExpanded) {
          walk(dep.id, depth + 1)
          for (const user of directUsers) {
            rows.push(h('li', { class: 'tree-row tree-leaf' },
              makeIndent(depth + 1),
              h('span', { class: 'org-nav-toggle-gap' }),
              h('span', { class: 'avatar org-nav-avatar' }, initials(user.name)),
              h('a', { href: '#/members/' + user.id }, user.name),
              user.email && h('span', { class: 'faint' }, user.email),
              h('span', { class: 'tree-badges' }, roleBadge(user.role)),
              h('span', { class: 'count' }, h('a', { class: 'faint', href: '#/members/' + user.id }, t('详情')))))
          }
        }
      }
    }
    walk('', 0)
    listHost.replaceChildren(rows.length === 0
      ? empty({ iconName: 'tree', title: t('暂无部门'), text: t('新建部门或在导入成员 CSV 时自动创建'), action: writable ? button(t('新建部门'), { kind: 'primary', onclick: () => departmentDialog(ctx) }) : null })
      : h('ul', { class: 'tree' }, rows))
  }
  drawTree()

  ctx.render([{ label: t('成员与组织'), href: '#/members' }, { label: t('部门与权限') }], [
    pageHead({
      title: t('成员与组织'),
      actions: writable && departments.length > 0 ? [button(t('新建部门'), { kind: 'primary', iconName: 'plus', onclick: () => departmentDialog(ctx) })] : [],
    }),
    orgTabs('departments'),
    tenantProfiles.length > 0 && callout('info', h('span', {},
      t('全员默认场景包：'),
      ...tenantProfiles.flatMap((profile, index) => [index > 0 && '、', h('a', { href: '#/profiles/' + profile.id }, profile.name)]),
      t('。下方可为各部门叠加专属场景包与部门额度'))),
    panel({
      flush: true,
      body: listHost,
    }),
  ].filter(Boolean))
}

function departmentDialog(ctx, parent) {
  const nameError = h('div', { class: 'error', role: 'alert' })
  const name = h('input', { autocomplete: 'off', oninput: () => setFieldError(name, nameError, '') })
  return openDialog({
    title: parent ? tf('在「{name}」下新建部门', { name: parent.name }) : t('新建部门'),
    compact: true,
    isDirty: () => name.value.trim() !== '',
    build: (close) => {
      const save = button(t('新建'), { kind: 'primary', onclick: () => busy(save, async () => {
        const trimmed = name.value.trim()
        if (setFieldError(name, nameError, trimmed === '' ? t('请填写部门名称') : '')) {
          name.focus()
          return
        }
        await api('POST', '/admin/api/departments', { name: trimmed, parentId: parent?.id ?? '' })
        toast(tf('已新建「{name}」', { name: trimmed }))
        close(true)
        ctx.refresh()
      }) })
      name.addEventListener('keydown', (event) => { if (event.key === 'Enter') { event.preventDefault(); save.click() } })
      return { body: [field(t('部门名称'), name, null, nameError)], actions: [button(t('取消'), { onclick: () => close() }), save] }
    },
  })
}
