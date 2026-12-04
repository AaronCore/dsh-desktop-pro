// Scene-pack templates: one-click starter profiles for common mainland-China departments and roles.
import { t, tf } from './i18n.js'
import { api } from './api.js'
import { companyModelRoute, toolLabel } from './page-profiles.js'
import { orgTreePicker, targetKey } from './org-tree.js'
import { SCENE_CATEGORIES, SCENE_PACKS, SCENE_POLICIES, buildPackSpec, defaultTargets, pickDefaultModel } from './scene-packs.js'
import { badge, busy, button, callout, h, icon, openDialog, orgDisplayName, pageHead, panel, toast } from './ui.js'

function policyBadge(pack) {
  const policy = SCENE_POLICIES[pack.policy] ?? SCENE_POLICIES.standard
  return badge(t(policy.label), pack.policy === 'standard' ? 'plain' : 'warn plain')
}

function skillDescription(item) {
  return /\ndescription: (.*)\n/.exec(item.files['SKILL.md'])?.[1] ?? ''
}

/** Read-only preview of everything a template would create. */
function previewDrawer(pack, { modelRoute, catalogModels = [], useModels = false } = {}) {
  const policy = SCENE_POLICIES[pack.policy] ?? SCENE_POLICIES.standard
  const denied = [...new Set(policy.deny.map(toolLabel))]
  const routeIds = modelRoute ? new Set(modelRoute.route.models.map(model => model.id)) : null
  const defaultModel = useModels && modelRoute
    ? pickDefaultModel(pack, catalogModels.filter(model => routeIds.has(model.id)))
    : undefined
  return openDialog({
    title: t(pack.name),
    drawer: true,
    build: (close) => ({
      body: [
        h('p', { class: 'muted' }, t(pack.description)),
        useModels && modelRoute && [
          h('div', { class: 'section-title' }, t('默认模型')),
          h('p', { class: 'muted' }, defaultModel
            ? tf('默认模型：{model}（共包含 {n} 个可用模型）', { model: defaultModel.name ?? defaultModel.id, n: modelRoute.route.models.length })
            : tf('共包含 {n} 个可用模型', { n: modelRoute.route.models.length })),
        ],
        h('div', { class: 'section-title' }, t('工具权限')),
        h('div', { class: 'title-line' }, policyBadge(pack), h('span', { class: 'muted' }, t(policy.desc))),
        denied.length > 0 && h('div', { class: 'scene-chips' }, denied.map(label => h('span', { class: 'chip' }, tf('禁用{space}{label}', { space: /^[A-Za-z]/.test(label) ? ' ' : '', label })))),
        h('div', { class: 'section-title' }, t('默认分配')),
        h('p', { class: 'muted' }, pack.target === 'tenant'
          ? t('分配给全员')
          : tf('按部门名称自动匹配：{keywords}', { keywords: pack.keywords.join('、') })),
        h('div', { class: 'section-title' }, tf('内置 Skill（{n}）', { n: pack.skills.length })),
        ...pack.skills.map(item => h('details', { class: 'details-box' },
          h('summary', {}, h('span', { class: 'mono' }, item.name), ' · ', skillDescription(item)),
          h('pre', { class: 'code notice-text' }, item.files['SKILL.md']))),
        h('p', { class: 'faint' }, t('创建后会成为普通场景包，可在详情页继续调整模型、工具权限、插件、Skill 与 MCP。')),
      ].flat().filter(Boolean),
      actions: [button(t('关闭'), { onclick: () => close() })],
    }),
  })
}

function adjustTargetsDialog(ctx, pack, departments, users, current) {
  let selected = [...current]
  return openDialog({
    title: tf('分配「{name}」', { name: t(pack.name) }),
    wide: true,
    build: (close) => {
      const picker = orgTreePicker({
        orgName: orgDisplayName(ctx.me.organization.name),
        departments,
        users: users.filter(user => user.status === 'active'),
        mode: 'multi',
        allowTenant: true,
        allowDepartment: true,
        allowUser: true,
        showSelectedPane: true,
        showInheritance: true,
        selected,
        onChange: (items) => { selected = items },
      })
      return {
        body: [h('p', { class: 'muted' }, t('选择创建后立即生效的对象；不选则创建后暂不分配')), picker.element],
        actions: [
          button(t('取消'), { onclick: () => close() }),
          button(t('确定'), { kind: 'primary', onclick: () => close(selected.map(({ type, id }) => ({ type, id: type === 'tenant' ? '' : id }))) }),
        ],
      }
    },
  })
}

export async function render(ctx) {
  const isDirect = ctx.me.gateway === 'direct'
  const [profiles, departments, users, office, catalog] = await Promise.all([
    api('GET', '/admin/api/profiles'),
    api('GET', '/admin/api/departments').catch(() => []),
    api('GET', '/admin/api/users').catch(() => []),
    api('GET', '/admin/api/office-skills').catch(() => null),
    isDirect ? api('GET', '/admin/api/catalog').catch(() => ({ upstreams: [], models: [] })) : Promise.resolve({ upstreams: [], models: [] }),
  ])
  const writable = ctx.canWrite()
  const deptById = new Map(departments.map(dep => [dep.id, dep]))
  const userById = new Map(users.map(user => [user.id, user]))
  const existingNames = new Set(profiles.map(profile => profile.name))
  const exists = (pack) => existingNames.has(pack.name) || existingNames.has(t(pack.name))
  const modelRoute = companyModelRoute(ctx, catalog, profiles)
  const missingOffice = (office?.skills ?? []).filter(item => item.status === 'missing')

  const targets = new Map(SCENE_PACKS.map(pack => [pack.id, defaultTargets(pack, departments)]))
  const selected = new Set(SCENE_PACKS.filter(pack => !exists(pack) && (pack.target === 'tenant' || targets.get(pack.id).length > 0)).map(pack => pack.id))
  const options = { seedOffice: missingOffice.length > 0, models: modelRoute !== undefined }

  const targetText = (item) => {
    if (item.type === 'tenant') return t('全员')
    if (item.type === 'department') return deptById.get(item.id)?.name ?? t('已删除的部门')
    return userById.get(item.id)?.name ?? t('已删除的成员')
  }

  const summary = h('span')
  const createLabel = h('span', {}, t('创建场景包'))
  const createButton = button(createLabel, { kind: 'primary', iconName: 'plus', onclick: () => void create() })
  const updateSummary = () => {
    const chosen = SCENE_PACKS.filter(pack => selected.has(pack.id))
    const objects = new Set(chosen.flatMap(pack => targets.get(pack.id).map(targetKey)))
    summary.textContent = chosen.length === 0
      ? t('未选择场景模板')
      : tf('已选 {n} 个场景模板，将分配给 {m} 个对象', { n: chosen.length, m: objects.size })
    createLabel.textContent = chosen.length === 0 ? t('创建场景包') : tf('创建 {n} 个场景包', { n: chosen.length })
    createButton.disabled = !writable || chosen.length === 0
  }

  const redrawCard = new Map()
  const categoryToggle = new Map()
  const updateCategoryToggle = (categoryId) => {
    const entry = categoryToggle.get(categoryId)
    if (!entry) return
    const everyOn = entry.selectable.every(pack => selected.has(pack.id))
    entry.button.textContent = everyOn ? t('取消全选') : t('全选')
  }

  const card = (pack) => {
    const host = h('div')
    const draw = () => {
      const done = exists(pack)
      const on = selected.has(pack.id) && !done
      const list = targets.get(pack.id)
      host.replaceChildren(h('div', { class: 'check scene-card' + (on ? ' on' : '') + (done ? ' disabled' : '') },
        h('label', { class: 'scene-card-main' },
          h('input', { type: 'checkbox', checked: on, disabled: done || !writable, onchange: (event) => {
            if (event.target.checked) selected.add(pack.id); else selected.delete(pack.id)
            draw()
            updateCategoryToggle(pack.category)
            updateSummary()
          } }),
          h('div', {},
            h('div', { class: 'check-title title-line' }, t(pack.name), done ? badge(t('已创建'), 'ok') : policyBadge(pack)),
            h('div', { class: 'check-desc' }, t(pack.description)))),
        h('div', { class: 'scene-card-foot' },
          h('div', { class: 'scene-card-targets', title: list.map(targetText).join('、') }, icon(pack.target === 'tenant' ? 'overview' : 'tree'),
            done
              ? h('span', { class: 'faint' }, t('同名场景包已存在'))
              : list.length === 0
                ? h('span', { class: 'faint' }, t('暂不分配'))
                : h('span', {}, list.map(targetText).join('、'))),
          h('div', { class: 'row-actions' },
            writable && !done && button(t('分配'), { kind: 'small ghost', onclick: async () => {
              const next = await adjustTargetsDialog(ctx, pack, departments, users, list)
              if (next === undefined) return
              targets.set(pack.id, next)
              draw()
              updateSummary()
            } }),
            button(t('预览'), { kind: 'small ghost', onclick: () => previewDrawer(pack, { modelRoute, catalogModels: catalog.models, useModels: options.models }) })))))
    }
    redrawCard.set(pack.id, draw)
    draw()
    return host
  }

  const optionCheck = (key, title, desc) => h('label', { class: 'check' + (options[key] ? ' on' : '') },
    h('input', { type: 'checkbox', checked: options[key], disabled: !writable, onchange: (event) => {
      options[key] = event.target.checked
      event.target.closest('.check').classList.toggle('on', event.target.checked)
    } }),
    h('div', {}, h('div', { class: 'check-title' }, title), h('div', { class: 'check-desc' }, desc)))

  const optionItems = [
    missingOffice.length > 0 && optionCheck('seedOffice', t('同时启用内置办公 Skill'),
      tf('将 Word、Excel、PowerPoint、PDF 等 {n} 个内置办公 Skill 以「全员下发」写入 Skill 库，已有同名 Skill 不会被覆盖', { n: missingOffice.length })),
    modelRoute !== undefined && optionCheck('models', t('为场景包配置公司模型'),
      tf('包含模型库中已启用的 {n} 个模型，并按岗位特点选择默认模型', { n: modelRoute.route.models.length })),
  ].filter(Boolean)
  const optionNotes = [
    departments.length === 0 && callout('info', h('span', {}, t('尚未导入组织架构，部门场景包将暂不分配。可先'), ' ', h('a', { href: '#/members' }, t('添加成员或接入企业通讯录')), t('，或在卡片上手动选择分配对象'))),
    isDirect && modelRoute === undefined && callout('info', h('span', {}, t('模型库暂无已启用的模型，创建后员工需自行配置模型。可先'), ' ', h('a', { href: '#/models' }, t('前往模型库')), t('添加模型，再回到此处创建'))),
    !writable && callout('warn', t('当前账号为只读权限，仅可浏览场景模板')),
  ].filter(Boolean)

  async function create() {
    const chosen = SCENE_PACKS.filter(pack => selected.has(pack.id) && !exists(pack))
    if (chosen.length === 0) return
    await busy(createButton, async () => {
      if (options.seedOffice && missingOffice.length > 0) await api('POST', '/admin/api/office-skills/seed')
      const created = []
      const failed = []
      let assigned = 0
      for (const [index, pack] of chosen.entries()) {
        createLabel.textContent = tf('正在创建 {i} / {n}', { i: index + 1, n: chosen.length })
        try {
          const spec = buildPackSpec(pack, options.models ? { modelRoute, catalogModels: catalog.models, translate: t } : { translate: t })
          const profile = await api('POST', '/admin/api/profiles', { name: t(pack.name), description: t(pack.description), spec })
          created.push(profile)
          const list = targets.get(pack.id)
          if (list.length > 0) {
            await api('PUT', '/admin/api/bindings', { profileId: profile.id, targets: list.map(({ type, id }) => ({ type, id: type === 'tenant' ? '' : id })), baseIds: [] })
            assigned += 1
          }
        } catch (error) {
          failed.push(t(pack.name) + (error?.message ? '（' + error.message + '）' : ''))
        }
      }
      if (failed.length > 0) toast(tf('以下场景包未能创建或分配：{names}', { names: failed.join('、') }), 'bad')
      if (created.length > 0) {
        toast(assigned > 0
          ? tf('已创建 {n} 个场景包，其中 {m} 个已分配，在线设备将自动同步', { n: created.length, m: assigned })
          : tf('已创建 {n} 个场景包，分配后将自动同步至客户端', { n: created.length }))
        location.hash = '#/profiles'
      } else {
        ctx.refresh()
      }
    })
  }

  ctx.render([{ label: t('场景包'), href: '#/profiles' }, { label: t('场景模板') }], [
    pageHead({ title: t('场景模板') }),
    callout('info', t('按中国内地企业常见的部门与岗位分工预置，每个模板包含适配岗位的工具权限和中文 Skill，并会按部门名称自动匹配分配对象。勾选后一键创建，之后可在场景包中随时调整。')),
    ...optionNotes,
    optionItems.length > 0 && panel({ title: t('初始化选项'), body: h('div', { class: 'checks two' }, optionItems) }),
    ...SCENE_CATEGORIES.map((category) => {
      const packs = SCENE_PACKS.filter(pack => pack.category === category.id)
      const allSelectable = packs.filter(pack => !exists(pack))
      let toggleBtn = null
      if (writable && allSelectable.length > 1) {
        toggleBtn = button('', { kind: 'small ghost', onclick: () => {
          const everyOn = allSelectable.every(pack => selected.has(pack.id))
          for (const pack of allSelectable) {
            if (everyOn) selected.delete(pack.id)
            else selected.add(pack.id)
            redrawCard.get(pack.id)?.()
          }
          updateCategoryToggle(category.id)
          updateSummary()
        } })
        categoryToggle.set(category.id, { button: toggleBtn, selectable: allSelectable })
        updateCategoryToggle(category.id)
      }
      return panel({
        title: t(category.label),
        description: t(category.desc),
        actions: toggleBtn ? [toggleBtn] : [],
        body: h('div', { class: 'scene-grid' }, packs.map(card)),
      })
    }),
    h('div', { class: 'savebar-spacer' }),
    h('div', { class: 'savebar', role: 'region', 'aria-label': t('创建场景包') },
      summary, h('span', { class: 'spacer' }),
      h('a', { class: 'btn', href: '#/profiles' }, t('取消')),
      createButton),
  ].filter(Boolean))
  updateSummary()
}
