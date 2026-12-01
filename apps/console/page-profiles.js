import { t, tf } from './i18n.js'
import { api } from './api.js'
import { loc } from './page-market.js'
import { parseMcpJson } from './page-mcps.js'
import { parsePastedConfig } from './paste.js'
import { guessModelSpec, presetText, PROVIDER_PRESETS } from './presets.js'
import { rolloutPanel } from './rollout.js'
import {
  badge, busy, button, callout, confirmAction, empty, field, h, icon, lineDiff, openDialog, stableJson, pageHead, panel, select, table,
  tabs, timeCell, toast,
} from './ui.js'

// ---------- vocabulary ----------

const TOOL_GROUPS = [
  { title: t('命令行与代码执行'), tools: [
    { id: ['bash'], label: t('Bash 命令'), desc: t('在电脑上运行任意 shell 命令') },
    { id: ['pwsh'], label: 'PowerShell', desc: t('Windows 上运行 PowerShell 命令') },
    { id: ['run_code'], label: t('运行代码'), desc: t('让模型写一段程序并直接执行') },
    { id: ['terminal_open', 'terminal_send', 'terminal_read', 'terminal_signal', 'terminal_close', 'terminal_list'], label: t('终端会话'), desc: t('打开并操作交互式终端') },
  ] },
  { title: t('修改文件'), tools: [
    { id: ['write'], label: t('写入文件'), desc: t('新建或覆盖文件') },
    { id: ['edit', 'str_replace_editor'], label: t('编辑文件'), desc: t('修改已有文件的内容') },
    { id: ['apply_patch'], label: t('应用补丁'), desc: t('一次修改多个文件') },
  ] },
  { title: t('联网'), tools: [
    { id: ['web_fetch'], label: t('打开网页'), desc: t('读取指定网址的内容') },
    { id: ['web_search'], label: t('网页搜索'), desc: t('用搜索引擎查资料') },
  ] },
  { title: t('多智能体'), tools: [
    { id: ['subagent', 'subagent_fork'], label: t('子智能体'), desc: t('把任务交给另一个智能体') },
    { id: ['workflow'], label: t('工作流'), desc: t('按预设流程连续执行多步任务') },
  ] },
]
const KNOWN_TOOLS = new Set(TOOL_GROUPS.flatMap(group => group.tools.flatMap(tool => tool.id)))

const TEMPLATES = [
  { id: 'blank', label: t('空白'), desc: t('从零开始配置。'), spec: {} },
  { id: 'office', label: t('通用办公'), desc: t('禁用命令行、代码执行和终端，适合非技术岗位。'), spec: { tools: { deny: ['bash', 'pwsh', 'run_code', 'terminal_open', 'terminal_send', 'terminal_read', 'terminal_signal', 'terminal_close', 'terminal_list'], message: t('公司 IT 已禁用命令行和代码执行工具。') } } },
  { id: 'readonly', label: t('只读助理'), desc: t('在通用办公的基础上，再禁用写文件和联网。'), spec: { tools: { deny: ['bash', 'pwsh', 'run_code', 'terminal_open', 'terminal_send', 'terminal_read', 'terminal_signal', 'terminal_close', 'terminal_list', 'write', 'edit', 'str_replace_editor', 'apply_patch', 'web_fetch', 'web_search'], message: t('公司 IT 只允许读取和分析，不允许修改文件或联网。') } } },
]

const API_LABEL = { 'openai-completions': t('OpenAI 兼容（Chat Completions）'), 'openai-responses': 'OpenAI Responses', 'anthropic-messages': 'Anthropic Messages' }

function contentSummary(spec) {
  const parts = []
  const routes = Object.keys(spec.models?.providers ?? {}).length
  if (routes) parts.push(badge(tf('{n} 个模型路由', { n: routes }), 'plain'))
  const plugins = (spec.plugins?.required?.length ?? 0) + (spec.plugins?.indexes?.length ?? 0)
  if (plugins) parts.push(badge(tf('插件 {n}', { n: plugins }), 'plain'))
  if (spec.skills?.length) parts.push(badge('Skill ' + spec.skills.length, 'plain'))
  const mcpCount = (spec.mcp?.length ?? 0) + (spec.mcpLibrary?.length ?? 0)
  if (mcpCount) parts.push(badge('MCP ' + mcpCount, 'plain'))
  if (spec.tools?.deny?.length) parts.push(badge(tf('禁用 {n} 个工具', { n: spec.tools.deny.length }), 'warn plain'))
  return parts.length === 0 ? h('span', { class: 'faint' }, t('空')) : h('div', { class: 'title-line' }, parts)
}

function targetLabel(binding, departments, users) {
  if (binding.target_type === 'tenant') return t('全员')
  if (binding.target_type === 'department') return departments.find(dep => dep.id === binding.target_id)?.name ?? t('已删除的部门')
  return users.find(user => user.id === binding.target_id)?.name ?? t('已删除的成员')
}

function departmentChain(departmentId, departments) {
  const byId = new Map(departments.map(dep => [dep.id, dep]))
  const chain = []
  let current = departmentId
  for (let guard = 0; current && guard < 50; guard += 1) {
    chain.unshift(current)
    current = byId.get(current)?.parent_id ?? null
  }
  return chain
}

/** Profiles that apply to one member, in merge order: tenant → parent depts → dept → personal. */
export function effectiveProfilesForUser(user, profiles, bindings, departments) {
  const profileById = new Map(profiles.map(profile => [profile.id, profile]))
  const deptById = new Map(departments.map(dep => [dep.id, dep]))
  const chain = departmentChain(user.department_id, departments)
  const ordered = [
    ...bindings.filter(binding => binding.target_type === 'tenant').map(binding => ({ binding, sourceType: 'tenant', sourceName: t('全员') })),
    ...chain.flatMap(depId => bindings
      .filter(binding => binding.target_type === 'department' && binding.target_id === depId)
      .map(binding => ({ binding, sourceType: 'department', sourceName: deptById.get(depId)?.name ?? depId }))),
    ...bindings.filter(binding => binding.target_type === 'user' && binding.target_id === user.id)
      .map(binding => ({ binding, sourceType: 'user', sourceName: t('个人') })),
  ]
  const out = []
  const seen = new Set()
  for (const entry of ordered) {
    const profile = profileById.get(entry.binding.profile_id)
    if (!profile || seen.has(profile.id)) continue
    seen.add(profile.id)
    out.push({ profile, ...entry })
  }
  return out
}

function catalogRouteKey() {
  return 'org-gateway-' + Array.from(crypto.getRandomValues(new Uint8Array(12)), byte => byte.toString(16).padStart(2, '0')).join('')
}

/** Add a model without changing the profile's default or shadowing an inherited route. */
export function addModelToSpec(ctx, spec, model) {
  const gatewayCredential = ctx.me.gatewayCredential ?? 'DSH_ORG_GATEWAY_KEY'
  spec.models ??= { providers: {} }
  const providers = spec.models.providers
  const key = Object.keys(providers).find(name => /^org-gateway-[a-f0-9]{24}$/.test(name) && providers[name].credential === gatewayCredential) ?? catalogRouteKey()
  const route = providers[key] ??= { displayName: t('公司模型网关'), api: 'openai-completions', baseURL: ctx.me.gatewayUrl ?? 'https://', credential: gatewayCredential, models: [] }
  if (!route.models.some(item => item.id === model.id)) {
    route.models.push({ id: model.id, name: model.name, ...model.contextWindow && { contextWindow: model.contextWindow } })
  }
}

// ---------- list ----------

export async function renderList(ctx) {
  const [profiles, bindings, departments, users] = await Promise.all([
    api('GET', '/admin/api/profiles'), api('GET', '/admin/api/bindings'), api('GET', '/admin/api/departments'), api('GET', '/admin/api/users'),
  ])
  // The list response carries each profile's current spec — no per-profile round trips.
  const specs = new Map(profiles.map(profile => [profile.id, profile.spec ?? {}]))
  const writable = ctx.canWrite()
  const hasTenantBinding = bindings.some(binding => binding.target_type === 'tenant')
  ctx.render([{ label: t('场景包') }], [
    pageHead({
      title: t('场景包'),
      description: t('按全员、部门或个人组合下发模型、插件、Skill 与工具策略'),
      actions: writable ? [button(t('新建场景包'), { kind: 'primary', iconName: 'plus', onclick: () => createProfileDialog(ctx, hasTenantBinding) })] : [],
    }),
    panel({
      flush: true,
      body: table([
        { label: t('场景包'), cell: profile => h('div', {}, h('div', { class: 'cell-title' }, profile.name), profile.description && h('div', { class: 'cell-sub' }, profile.description)) },
        { label: t('分配给'), cell: profile => {
          const mine = bindings.filter(binding => binding.profile_id === profile.id)
          return mine.length === 0 ? badge(t('未分配'), 'warn') : mine.map(binding => targetLabel(binding, departments, users)).join('、')
        } },
        { label: t('内容'), cell: profile => contentSummary(specs.get(profile.id) ?? {}) },
        { label: t('版本'), cell: profile => h('span', { class: 'num' }, 'v' + profile.current_version) },
        { label: t('更新'), cell: profile => timeCell(profile.updated_at) },
        { label: '', className: 'right', cell: profile => writable && h('div', { class: 'row-actions' },
          button(t('分配'), { kind: 'small ghost', onclick: () => assignDialog(ctx, profile, departments, users, bindings.filter(b => b.profile_id === profile.id)) })) },
      ], profiles, {
        onRow: profile => { location.hash = '#/profiles/' + profile.id },
        emptyState: empty({ iconName: 'layers', title: t('暂无场景包'), text: t('创建场景包并分配给全员或部门后自动下发'), action: writable ? button(t('新建场景包'), { kind: 'primary', onclick: () => createProfileDialog(ctx, hasTenantBinding) }) : null }),
      }),
    }),
  ])
}

export async function createProfileDialog(ctx, hasTenantBinding, options = {}) {
  const [catalog, departments] = await Promise.all([
    ctx.me.gateway === 'direct' ? api('GET', '/admin/api/catalog').catch(() => ({ models: [] })) : Promise.resolve({ models: [] }),
    api('GET', '/admin/api/departments').catch(() => []),
  ])
  const enabledModels = catalog.models.filter(model => model.enabled)
  const name = h('input', { value: options.initialName ?? '', autocomplete: 'off', placeholder: t('例如：通用办公、财务部') })
  const description = h('input', { autocomplete: 'off', placeholder: t('一句话说明给谁用') })
  let template = TEMPLATES[1]
  let assignMode = options.initialTarget?.type ?? (!hasTenantBinding ? 'tenant' : 'none')
  let assignDeptId = options.initialTarget?.type === 'department' ? (options.initialTarget.id ?? departments[0]?.id ?? '') : (departments[0]?.id ?? '')
  const assignUserId = options.initialTarget?.type === 'user' ? options.initialTarget.id : ''
  const pickedModels = new Set(
    options.presetModels !== undefined
      ? options.presetModels.filter(id => enabledModels.some(model => model.id === id))
      : enabledModels.filter(model => model.recommended).map(model => model.id),
  )
  if (options.presetModels === undefined && pickedModels.size === 0 && enabledModels.length > 0 && enabledModels.length <= 4) {
    for (const model of enabledModels) pickedModels.add(model.id)
  }
  const choices = h('div', { class: 'checks' })
  const drawChoices = () => choices.replaceChildren(...TEMPLATES.map(item => h('label', { class: 'check' + (item === template ? ' on' : '') },
    h('input', { type: 'radio', name: 'template', checked: item === template, onchange: () => { template = item; drawChoices() } }),
    h('div', {}, h('div', { class: 'check-title' }, item.label), h('div', { class: 'check-desc' }, item.desc)))))
  drawChoices()
  const modelChoices = enabledModels.length > 0 && h('div', { class: 'field' },
    h('div', { class: 'label' }, t('包含模型')),
    h('div', { class: 'checks inline' }, enabledModels.map(model => h('label', { class: 'check' + (pickedModels.has(model.id) ? ' on' : '') },
      h('input', { type: 'checkbox', checked: pickedModels.has(model.id), onchange: (event) => {
        if (event.target.checked) pickedModels.add(model.id); else pickedModels.delete(model.id)
        event.target.closest('.check').classList.toggle('on', event.target.checked)
      } }), model.name))))
  return openDialog({
    title: t('新建场景包'),
    wide: true,
    isDirty: () => name.value !== (options.initialName ?? '') || description.value !== '' || template !== TEMPLATES[1],
    build: (close) => {
      const save = button(assignMode === 'none' ? t('新建并编辑') : t('创建并分配'), { kind: 'primary', onclick: () => busy(save, async () => {
        const spec = structuredClone(template.spec)
        if (pickedModels.size > 0) {
          const models = enabledModels.filter(model => pickedModels.has(model.id))
          const recommended = models.find(model => model.recommended) ?? models[0]
          for (const model of models) addModelToSpec(ctx, spec, model)
          if (!hasTenantBinding && assignMode === 'tenant') {
            spec.models.default = { provider: Object.keys(spec.models.providers)[0], model: recommended.id }
          }
        }
        if (typeof options.applyExtra === 'function') await options.applyExtra(spec)
        const created = await api('POST', '/admin/api/profiles', { name: name.value, description: description.value, spec })
        if (assignMode === 'tenant') {
          await api('POST', '/admin/api/bindings', { profileId: created.id, targetType: 'tenant', targetId: '' })
          toast(t('已创建并分配给全员'))
        } else if (assignMode === 'department' && assignDeptId !== '') {
          await api('POST', '/admin/api/bindings', { profileId: created.id, targetType: 'department', targetId: assignDeptId })
          toast(t('已创建并分配给所选部门'))
        } else if (assignMode === 'user' && assignUserId !== '') {
          await api('POST', '/admin/api/bindings', { profileId: created.id, targetType: 'user', targetId: assignUserId })
          toast(t('已创建并分配给该成员'))
        }
        close(created)
        if (options.stay) ctx.refresh()
        else location.hash = '#/profiles/' + created.id
      }) })
      const assignHost = h('div')
      const drawAssign = () => {
        const modeOptions = [
          ['tenant', t('全员'), t('组织内所有成员自动生效')],
          ...departments.length > 0 ? [['department', t('指定部门'), t('所选部门及下级部门自动继承')]] : [],
          ...assignUserId !== '' ? [['user', options.initialTarget?.label || t('该成员'), t('仅对该成员个人生效')]] : [],
          ['none', t('暂不分配'), t('创建后在详情页补充配置再分配')],
        ]
        save.textContent = assignMode === 'none' ? t('新建并编辑') : t('创建并分配')
        assignHost.replaceChildren(
          h('div', { class: 'checks' }, modeOptions.map(([value, label, desc]) => h('label', { class: 'check' + (assignMode === value ? ' on' : '') },
            h('input', { type: 'radio', name: 'create-assign', checked: assignMode === value, onchange: () => { assignMode = value; drawAssign() } }),
            h('div', {}, h('div', { class: 'check-title' }, label), h('div', { class: 'check-desc' }, desc))))),
          assignMode === 'department' && departments.length > 0 && field(t('目标部门'), select(departments.map(dep => [dep.id, dep.name]), assignDeptId, (value) => { assignDeptId = value }, t('目标部门'))),
        )
      }
      drawAssign()
      return {
        body: [
          options.extraSummary && callout('info', options.extraSummary),
          h('div', { class: 'field-row' }, field(t('名称'), name), field(t('说明'), description)),
          h('div', { class: 'field' }, h('div', { class: 'label' }, t('权限模板')), choices),
          modelChoices,
          h('div', { class: 'field' }, h('div', { class: 'label' }, t('创建后立即分配')), assignHost),
        ].filter(Boolean),
        actions: [button(t('取消'), { onclick: () => close() }), save],
      }
    },
  })
}

/** Add one resource (model, plugin, skill or MCP) directly into existing or new profiles. */
export async function addResourceToProfileDialog(ctx, { title, summary, note, alreadyIn, apply, createExtra }) {
  const [profiles, bindings, departments, users] = await Promise.all([
    api('GET', '/admin/api/profiles'), api('GET', '/admin/api/bindings'), api('GET', '/admin/api/departments'), api('GET', '/admin/api/users'),
  ])
  const hasTenantBinding = bindings.some(binding => binding.target_type === 'tenant')
  if (profiles.length === 0) {
    return openDialog({
      title,
      compact: true,
      build: (close) => ({
        body: [
          summary && h('p', { class: 'muted' }, summary),
          empty({
            iconName: 'layers',
            title: t('还没有场景包'),
            text: t('创建一个场景包并自动加入此项，分配给全员或指定部门后即可下发到员工客户端。'),
          }),
        ].filter(Boolean),
        actions: [
          button(t('取消'), { onclick: () => close() }),
          button(t('新建场景包并加入'), { kind: 'primary', iconName: 'plus', onclick: () => {
            close()
            void createProfileDialog(ctx, hasTenantBinding, {
              applyExtra: createExtra?.presetModels === undefined ? apply : undefined,
              extraSummary: createExtra?.summary ?? summary,
              presetModels: createExtra?.presetModels,
              stay: true,
            })
          } }),
        ],
      }),
    })
  }
  const existing = new Set(profiles.filter(profile => alreadyIn(profile.spec ?? {})).map(profile => profile.id))
  const chosen = new Set()
  return openDialog({
    title,
    wide: true,
    isDirty: () => chosen.size > 0,
    build: (close) => {
      const save = button(t('加入场景包'), { kind: 'primary', disabled: true, onclick: () => busy(save, async () => {
        const targets = profiles.filter(profile => chosen.has(profile.id))
        let unassigned = 0
        for (const target of targets) {
          const fullProfile = await api('GET', '/admin/api/profiles/' + encodeURIComponent(target.id))
          const spec = structuredClone(fullProfile.versions[0]?.spec ?? {})
          if (!alreadyIn(spec)) {
            await apply(spec)
            await api('PUT', '/admin/api/profiles/' + encodeURIComponent(target.id), { spec, note })
          }
          if (!bindings.some(binding => binding.profile_id === target.id)) unassigned += 1
        }
        toast(unassigned > 0
          ? tf('已加入 {n} 个场景包（其中 {u} 个尚未分配，请前往场景包分配生效）', { n: targets.length, u: unassigned })
          : tf('已加入 {n} 个场景包，在线设备几秒内同步', { n: targets.length }))
        close(true)
        ctx.refresh()
      }) })
      const updateSave = () => {
        save.disabled = chosen.size === 0
        save.textContent = chosen.size > 0 ? tf('加入 {n} 个场景包', { n: chosen.size }) : t('加入场景包')
      }
      return {
        body: [
          summary && h('p', { class: 'muted' }, summary),
          h('div', { class: 'checks' }, profiles.map(profile => {
            const hasIt = existing.has(profile.id)
            const mine = bindings.filter(binding => binding.profile_id === profile.id)
            const targetText = mine.length === 0 ? t('未分配') : mine.map(binding => targetLabel(binding, departments, users)).join('、')
            return h('label', { class: 'check' + (hasIt || chosen.has(profile.id) ? ' on' : '') },
              h('input', { type: 'checkbox', checked: hasIt || chosen.has(profile.id), disabled: hasIt, onchange: (event) => {
                if (event.target.checked) chosen.add(profile.id); else chosen.delete(profile.id)
                event.target.closest('.check').classList.toggle('on', event.target.checked)
                updateSave()
              } }),
              h('div', {},
                h('div', { class: 'check-title title-line' }, profile.name, hasIt && badge(t('已包含'), 'ok plain')),
                h('div', { class: 'check-desc' }, targetText)))
          })),
        ].filter(Boolean),
        actions: [
          button(t('新建场景包'), { kind: 'ghost', iconName: 'plus', onclick: () => {
            close()
            void createProfileDialog(ctx, hasTenantBinding, {
              applyExtra: createExtra?.presetModels === undefined ? apply : undefined,
              extraSummary: createExtra?.summary ?? summary,
              presetModels: createExtra?.presetModels,
              stay: true,
            })
          } }),
          h('span', { class: 'spacer' }),
          button(t('取消'), { onclick: () => close() }),
          save,
        ],
      }
    },
  })
}

/** Directly manage profile assignments for one department or one member from their page. */
export async function assignTargetProfilesDialog(ctx, { targetType, targetId, targetName }) {
  const [profiles, bindings, departments] = await Promise.all([
    api('GET', '/admin/api/profiles'), api('GET', '/admin/api/bindings'), api('GET', '/admin/api/departments'),
  ])
  const hasTenantBinding = bindings.some(binding => binding.target_type === 'tenant')
  if (profiles.length === 0) {
    return openDialog({
      title: tf('为「{name}」分配场景包', { name: targetName }),
      compact: true,
      build: (close) => ({
        body: empty({ iconName: 'layers', title: t('还没有场景包'), text: t('先新建一个场景包，创建时可直接分配给当前对象。') }),
        actions: [
          button(t('取消'), { onclick: () => close() }),
          button(t('新建场景包'), { kind: 'primary', iconName: 'plus', onclick: () => {
            close()
            void createProfileDialog(ctx, hasTenantBinding, {
              initialName: targetType === 'department' ? targetName : '',
              initialTarget: { type: targetType, id: targetId, label: targetName },
              stay: true,
            })
          } }),
        ],
      }),
    })
  }
  const directByProfile = new Map()
  for (const binding of bindings) {
    if (binding.target_type !== targetType || binding.target_id !== targetId) continue
    const direct = directByProfile.get(binding.profile_id) ?? []
    direct.push(binding)
    directByProfile.set(binding.profile_id, direct)
  }
  const deptById = new Map(departments.map(dep => [dep.id, dep]))
  const inheritedFrom = new Map()
  for (const binding of bindings) {
    if (binding.target_type === 'tenant' && !inheritedFrom.has(binding.profile_id)) {
      inheritedFrom.set(binding.profile_id, t('全员'))
    }
  }
  if (targetType === 'department') {
    const ancestors = departmentChain(targetId, departments).slice(0, -1)
    for (const ancId of ancestors) {
      for (const binding of bindings) {
        if (binding.target_type === 'department' && binding.target_id === ancId && !inheritedFrom.has(binding.profile_id)) {
          inheritedFrom.set(binding.profile_id, deptById.get(ancId)?.name ?? ancId)
        }
      }
    }
  }
  const selected = new Set(directByProfile.keys())
  const initial = new Set(selected)
  return openDialog({
    title: tf('为「{name}」分配场景包', { name: targetName }),
    wide: true,
    isDirty: () => !sameMembers(selected, initial),
    build: (close) => {
      const save = button(t('保存分配'), { kind: 'primary', onclick: () => busy(save, async () => {
        for (const profileId of selected) {
          if (!directByProfile.has(profileId)) {
            const binding = await api('POST', '/admin/api/bindings', { profileId, targetType, targetId })
            directByProfile.set(profileId, [binding])
          }
        }
        for (const [profileId, direct] of directByProfile) {
          if (selected.has(profileId)) continue
          while (direct.length > 0) {
            await api('DELETE', '/admin/api/bindings/' + direct[0].id)
            direct.shift()
          }
          directByProfile.delete(profileId)
        }
        toast(t('已更新场景包分配，在线设备几秒内同步'))
        close(true)
        ctx.refresh()
      }) })
      return {
        body: [
          h('p', { class: 'muted' }, targetType === 'department'
            ? t('勾选直接分配给该部门的场景包（下级部门将自动继承）；已继承自全员或上级部门的场景包无需重复勾选。')
            : t('勾选单独分配给该成员的场景包；全员与所属部门的场景包会自动生效。')),
          h('div', { class: 'checks' }, profiles.map(profile => {
            const inh = inheritedFrom.get(profile.id)
            return h('label', { class: 'check' + (selected.has(profile.id) ? ' on' : '') },
              h('input', { type: 'checkbox', checked: selected.has(profile.id), onchange: (event) => {
                if (event.target.checked) selected.add(profile.id); else selected.delete(profile.id)
                event.target.closest('.check').classList.toggle('on', event.target.checked)
              } }),
              h('div', {},
                h('div', { class: 'check-title title-line' }, profile.name, inh && badge(tf('已继承：{src}', { src: inh }), 'plain')),
                h('div', { class: 'check-desc' }, profile.description || t('无说明'))))
          })),
        ],
        actions: [
          button(t('新建场景包'), { kind: 'ghost', iconName: 'plus', onclick: () => {
            close()
            void createProfileDialog(ctx, hasTenantBinding, {
              initialName: targetType === 'department' ? targetName : '',
              initialTarget: { type: targetType, id: targetId, label: targetName },
              stay: true,
            })
          } }),
          h('span', { class: 'spacer' }),
          button(t('取消'), { onclick: () => close() }),
          save,
        ],
      }
    },
  })
}

// ---------- detail ----------

/** Unsaved drafts per profile, kept while switching tabs. */
const drafts = new Map()

export async function renderDetail(ctx, id, tab = 'config') {
  const [profile, bindings, departments, users, devices] = await Promise.all([
    api('GET', '/admin/api/profiles/' + id), api('GET', '/admin/api/bindings'), api('GET', '/admin/api/departments'), api('GET', '/admin/api/users'), api('GET', '/admin/api/devices'),
  ])
  const saved = profile.versions[0]?.spec ?? {}
  let draft = drafts.get(id)
  if (draft === undefined || draft.base !== profile.current_version) {
    draft = { base: profile.current_version, spec: structuredClone(saved), name: profile.name, description: profile.description ?? '' }
    drafts.set(id, draft)
  }
  const writable = ctx.canWrite()
  const mine = bindings.filter(binding => binding.profile_id === id)
  const scope = '#/profiles/' + id
  const isDirty = () => JSON.stringify(draft.spec) !== JSON.stringify(saved) || draft.name !== profile.name || draft.description !== (profile.description ?? '')

  const saveNote = h('input', { placeholder: t('这次改了什么（会记在版本历史里）'), autocomplete: 'off' })
  const validity = h('span', { class: 'muted' })
  let validateTimer
  const savebar = h('div', { class: 'savebar hidden', role: 'region', 'aria-label': t('未保存的修改') },
    h('span', { class: 'savebar-dot', 'aria-hidden': 'true' }), h('span', {}, t('有未保存的修改')), validity, h('span', { class: 'spacer' }), saveNote,
    button(t('放弃修改'), { onclick: () => { drafts.delete(id); ctx.setDirty(false); ctx.refresh() } }),
    button(tf('保存为 v{n}', { n: profile.current_version + 1 }), { kind: 'primary', onclick: (event) => busy(event.currentTarget, async () => {
      await api('PUT', '/admin/api/profiles/' + id, { spec: draft.spec, note: saveNote.value, name: draft.name, description: draft.description })
      drafts.delete(id)
      ctx.setDirty(false)
      toast(tf('已保存为 v{n}，在线设备几秒内就会用上', { n: profile.current_version + 1 }))
      ctx.refresh()
      // A profile nobody is assigned to delivers nothing: offer the next step.
      if (mine.length === 0) {
        void confirmAction({ title: t('已保存。现在分配给成员？'), text: t('场景包只有分配给全员、部门或个人后，员工客户端才会收到配置。'), confirmLabel: t('去分配'), danger: false })
          .then((yes) => { if (yes && location.hash !== scope + '/assign') location.hash = scope + '/assign' })
      }
    }) }))
  const changed = () => {
    const value = isDirty()
    savebar.classList.toggle('hidden', !value || !writable)
    ctx.setDirty(value, scope)
    clearTimeout(validateTimer)
    validateTimer = setTimeout(async () => {
      const result = await api('POST', '/admin/api/profiles/validate', draft.spec).catch(error => ({ ok: false, path: '', reason: error.message }))
      validity.textContent = result.ok ? '' : tf('有问题：{path} {reason}', { path: result.path, reason: result.reason })
      validity.className = result.ok ? 'muted' : 'error'
    }, 300)
  }

  const reach = mine.reduce((set, binding) => {
    for (const user of users.filter(item => item.status === 'active')) {
      if (binding.target_type === 'tenant' || (binding.target_type === 'user' && user.id === binding.target_id)
        || (binding.target_type === 'department' && inDepartment(user.department_id, binding.target_id, departments))) set.add(user.id)
    }
    return set
  }, new Set())

  const normalizedTab = tab === 'config' ? 'core' : tab === 'history' || tab === 'json' ? 'advanced' : tab
  const tabItems = [
    { id: 'core', label: t('模型与工具'), href: scope + '/core', dirty: isDirty() },
    { id: 'extensions', label: t('插件、Skill 与 MCP'), href: scope + '/extensions', dirty: isDirty() },
    { id: 'assign', label: t('分配与生效'), href: scope + '/assign', count: mine.length },
    { id: 'advanced', label: t('高级与历史'), href: scope + '/advanced', count: profile.versions.length },
  ]
  let body
  if (normalizedTab === 'assign') body = assignTab(ctx, profile, mine, departments, users, devices, reach)
  else if (normalizedTab === 'extensions') body = extensionsTab(draft, changed, writable)
  else if (normalizedTab === 'advanced') body = advancedTab(ctx, profile, users, draft, changed, writable, tab === 'json')
  else body = coreTab(ctx, draft, changed, writable)

  ctx.render([{ label: t('场景包'), href: '#/profiles' }, { label: profile.name }], [
    pageHead({
      title: profile.name,
      badges: [badge('v' + profile.current_version, 'plain'), mine.length === 0 ? badge(t('未分配'), 'warn') : badge(tf('影响 {n} 人', { n: reach.size }), 'accent plain')],
      description: profile.description || undefined,
      actions: writable ? [button(t('重命名'), { iconName: 'edit', onclick: () => renameDialog(draft, changed) })] : [],
    }),
    tabs(tabItems, normalizedTab),
    body,
    savebar,
  ])
  changed()
}

function inDepartment(userDepartment, target, departments) {
  const byId = new Map(departments.map(dep => [dep.id, dep]))
  let current = userDepartment
  for (let guard = 0; current && guard < 50; guard += 1) {
    if (current === target) return true
    current = byId.get(current)?.parent_id ?? null
  }
  return false
}

function renameDialog(draft, changed) {
  const name = h('input', { value: draft.name })
  const description = h('input', { value: draft.description })
  return openDialog({
    title: t('重命名场景包'),
    isDirty: () => name.value !== draft.name || description.value !== draft.description,
    build: (close) => ({
      body: [field(t('名称'), name), field(t('说明'), description)],
      actions: [button(t('取消'), { onclick: () => close() }), button(t('完成'), { kind: 'primary', onclick: () => {
        draft.name = name.value.trim() || draft.name
        draft.description = description.value
        changed()
        close(true)
        toast(t('保存场景包后生效'))
      } })],
    }),
  })
}

// ---------- config tab ----------

function chips(values, onRemove, writable) {
  return h('div', {}, values.map(value => h('span', { class: 'chip' }, value, writable && h('button', { type: 'button', title: tf('移除 {name}', { name: value }), onclick: () => onRemove(value) }, icon('x')))))
}

function addRow(placeholder, onAdd, writable, validate) {
  if (!writable) return null
  const input = h('input', { placeholder, autocomplete: 'off' })
  const error = h('div', { class: 'error' })
  const add = () => {
    const value = input.value.trim()
    if (value === '') return
    const problem = validate?.(value)
    if (problem) { error.textContent = problem; return }
    error.textContent = ''
    onAdd(value)
    input.value = ''
  }
  input.addEventListener('keydown', (event) => { if (event.key === 'Enter') { event.preventDefault(); add() } })
  return h('div', {}, h('div', { class: 'inline-add' }, input, button(t('添加'), { onclick: add })), error)
}

function coreTab(ctx, draft, changed, writable) {
  const spec = draft.spec
  const host = h('div')
  const redraw = () => { changed(); host.replaceChildren(...sections()) }
  const gatewayCredential = ctx.me.gatewayCredential ?? 'DSH_ORG_GATEWAY_KEY'

  const sections = () => [
    // models
    panel({
      title: t('模型'),
      description: t('配置可选模型与默认模型，启用后关闭个人账号入口'),
      actions: writable ? [ctx.me.gateway === 'direct' && button(t('从模型目录选择'), { kind: 'small primary', iconName: 'cpu', onclick: () => pickFromCatalog(ctx, spec, gatewayCredential, redraw) }), button(t('添加模型路由'), { kind: 'small', iconName: 'plus', onclick: () => {
        spec.models ??= { providers: {} }
        let key = 'org-gateway'
        for (let n = 2; spec.models.providers[key]; n += 1) key = 'org-gateway-' + n
        spec.models.providers[key] = { displayName: t('公司模型网关'), api: 'openai-completions', baseURL: ctx.me.gatewayUrl ?? 'https://', credential: gatewayCredential, models: [{ id: 'deepseek-chat', name: 'DeepSeek Chat' }] }
        redraw()
      } })] : [],
      body: Object.keys(spec.models?.providers ?? {}).length === 0
        ? h('p', { class: 'muted' }, t('未指定模型，员工需自行配置'))
        : [
          ...Object.entries(spec.models.providers).map(([key, route]) => routeEditor(key, route, spec, redraw, writable, gatewayCredential)),
          field(t('新会话默认模型'), select(
            [['', t('不指定')], ...Object.entries(spec.models.providers).flatMap(([key, route]) => route.models.map(model => [key + '\u0000' + model.id, (route.displayName ?? key) + '：' + (model.name ?? model.id)]))],
            spec.models.default ? spec.models.default.provider + '\u0000' + spec.models.default.model : '',
            (value) => { if (value === '') delete spec.models.default; else { const [provider, model] = value.split('\u0000'); spec.models.default = { provider, model } } changed() },
            t('默认模型'))),
        ],
    }),
    // tools
    panel({
      title: t('工具权限'),
      description: t('勾选即禁止模型调用'),
      body: [
        ...TOOL_GROUPS.map(group => h('div', {}, h('div', { class: 'section-title' }, group.title), h('div', { class: 'checks' }, group.tools.map(tool => {
          const on = tool.id.every(name => spec.tools?.deny?.includes(name))
          return h('label', { class: 'check' + (on ? ' on' : '') },
            h('input', { type: 'checkbox', checked: on, disabled: !writable, onchange: (event) => {
              spec.tools ??= {}
              const deny = new Set(spec.tools.deny ?? [])
              for (const name of tool.id) {
                if (event.target.checked) deny.add(name)
                else deny.delete(name)
              }
              spec.tools.deny = [...deny]
              if (spec.tools.deny.length === 0) delete spec.tools.deny
              redraw()
            } }),
            h('div', {}, h('div', { class: 'check-title' }, tf('禁用{space}{label}', { space: /^[A-Za-z]/.test(tool.label) ? ' ' : '', label: tool.label })), h('div', { class: 'check-desc' }, tool.desc)))
        })))),
        h('div', { class: 'field' }, h('div', { class: 'label' }, t('其他禁用的工具')),
          chips((spec.tools?.deny ?? []).filter(name => !KNOWN_TOOLS.has(name)), (name) => { spec.tools.deny = spec.tools.deny.filter(item => item !== name); redraw() }, writable),
          addRow(t('工具名，比如 job_kill'), (name) => { spec.tools ??= {}; spec.tools.deny = [...new Set([...(spec.tools.deny ?? []), name])]; redraw() }, writable,
            value => (/^[a-z][a-z0-9_]*$/.test(value) ? undefined : t('工具名只能是小写字母、数字和下划线')))),
        field(t('拦截提示'), h('input', { value: spec.tools?.message ?? '', disabled: !writable, placeholder: t('这个工具已被组织的策略禁用。'), oninput: (event) => {
          spec.tools ??= {}
          if (event.target.value === '') delete spec.tools.message; else spec.tools.message = event.target.value
          changed()
        } }), t('工具被拦截时返回给模型的说明')),
      ],
    }),
  ]
  host.replaceChildren(...sections())
  return host
}

function extensionsTab(draft, changed, writable) {
  const spec = draft.spec
  const host = h('div')
  const redraw = () => { changed(); host.replaceChildren(...sections()) }
  const sections = () => [
    // plugins
    panel({
      title: t('插件'),
      body: [
        h('div', { class: 'section-title' }, t('插件索引')),
        h('p', { class: 'section-desc' }, t('员工「发现」页可见的额外索引，公司插件市场已自动置顶')),
        chips(spec.plugins?.indexes ?? [], (url) => { spec.plugins.indexes = spec.plugins.indexes.filter(item => item !== url); redraw() }, writable),
        addRow('https://example.com/index.json', (url) => { spec.plugins ??= {}; spec.plugins.indexes = [...new Set([...(spec.plugins.indexes ?? []), url])]; redraw() }, writable,
          value => (/^https?:\/\/[^\s#]+$/.test(value) ? undefined : t('需要 http(s) 开头的完整地址'))),
        h('div', { class: 'section-title split' }, t('必装插件'), writable && button(t('从插件市场选择'), { kind: 'small', iconName: 'store', onclick: () => pickFromMarket(spec, redraw) })),
        h('p', { class: 'section-desc' }, t('固定精确版本（如 dsh-im@1.2.3），自动安装')),
        table([
          { label: t('插件'), cell: plugin => h('span', { class: 'mono' }, plugin.name) },
          { label: t('版本'), cell: plugin => h('span', { class: 'mono' }, plugin.spec.slice(plugin.name.length + 1) || plugin.spec) },
          { label: '', className: 'right', cell: plugin => writable && button('', { kind: 'ghost icon-only small', iconName: 'x', title: tf('移除 {name}', { name: plugin.name }), onclick: () => { spec.plugins.required = spec.plugins.required.filter(item => item !== plugin); redraw() } }) },
        ], spec.plugins?.required ?? [], { emptyState: h('p', { class: 'faint' }, t('暂无必装插件')) }),
        addRow(t('插件名@版本，比如 dsh-im@1.2.3'), (value) => {
          const at = value.lastIndexOf('@')
          spec.plugins ??= {}
          spec.plugins.required = [...(spec.plugins.required ?? []).filter(item => item.name !== value.slice(0, at)), { name: value.slice(0, at), spec: value }]
          redraw()
        }, writable, value => (/^(@[a-z0-9._-]+\/)?[a-z0-9._-]+@\d+\.\d+\.\d+(-[\w.-]+)?$/i.test(value) ? undefined : t('写成 插件名@完整版本号，比如 dsh-im@1.2.3（Git 地址请在 JSON 里写）'))),
        h('div', { class: 'section-title' }, t('禁止的插件')),
        h('p', { class: 'section-desc' }, t('自动卸载并禁止再次安装')),
        chips(spec.plugins?.blocked ?? [], (name) => { spec.plugins.blocked = spec.plugins.blocked.filter(item => item !== name); redraw() }, writable),
        addRow(t('插件名'), (name) => { spec.plugins ??= {}; spec.plugins.blocked = [...new Set([...(spec.plugins.blocked ?? []), name])]; redraw() }, writable),
        h('div', { class: 'section-title' }, t('npm 源')),
        h('p', { class: 'section-desc' }, t('留空使用客户端默认源')),
        h('input', { value: spec.plugins?.registry ?? '', disabled: !writable, placeholder: 'https://npm.example.com/', oninput: (event) => {
          spec.plugins ??= {}
          if (event.target.value === '') delete spec.plugins.registry; else spec.plugins.registry = event.target.value
          changed()
        } }),
      ],
    }),
    // skills
    panel({
      title: 'Skill',
      description: t('随场景包自动下发，不覆盖同名个人 Skill'),
      actions: writable ? [
        button(t('从 Skill 库选择'), { kind: 'small primary', iconName: 'book', onclick: () => pickSkillFromLibrary(spec, redraw) }),
        button(t('新建内嵌 Skill'), { kind: 'small', iconName: 'plus', onclick: () => {
          spec.skills ??= []
          let name = 'new-skill'
          for (let n = 2; spec.skills.some(skill => skill.name === name); n += 1) name = 'new-skill-' + n
          spec.skills.push({ name, files: { 'SKILL.md': tf('---\nname: {name}\ndescription: 一句话说明什么时候用它\n---\n\n', { name }) } })
          redraw()
        } }),
      ] : [],
      body: (spec.skills ?? []).length === 0 ? h('p', { class: 'muted' }, t('暂无下发 Skill')) : spec.skills.map(skill => h('div', { class: 'subsection' },
        h('div', { class: 'subsection-head' }, icon('book'),
          h('input', { value: skill.name, disabled: !writable, 'aria-label': t('Skill 名称'), class: 'mono', oninput: (event) => { skill.name = event.target.value; changed() } }),
          Object.keys(skill.files).length > 1 && h('span', { class: 'faint' }, tf('另有 {n} 个附带文件，在 JSON 里编辑', { n: Object.keys(skill.files).length - 1 })),
          writable && button(t('移除'), { kind: 'small ghost', onclick: () => { spec.skills = spec.skills.filter(item => item !== skill); if (spec.skills.length === 0) delete spec.skills; redraw() } })),
        h('textarea', { class: 'skill', disabled: !writable, 'aria-label': tf('{name} 的 SKILL.md', { name: skill.name }), value: skill.files['SKILL.md'] ?? '', oninput: (event) => { skill.files['SKILL.md'] = event.target.value; changed() } }))),
    }),
    // mcp
    panel({
      title: 'MCP',
      description: t('随场景包自动挂载至员工端 DSH MCP 管理器，同名覆盖 MCP 库'),
      actions: writable ? [
        button(t('从 MCP 库选择'), { kind: 'small', iconName: 'plug', onclick: () => pickMcpFromLibrary(spec, redraw) }),
        button(t('粘贴 JSON'), { kind: 'small', iconName: 'copy', onclick: () => pasteMcpToProfile(spec, redraw) }),
      ] : [],
      body: table([
        { label: 'MCP', cell: server => h('span', { class: 'mono cell-title' }, server.name) },
        { label: t('协议'), cell: server => badge(server.library ? t('MCP 库') : server.transport === 'streamable-http' ? 'Streamable HTTP' : 'Stdio', 'plain') },
        { label: t('接入配置'), className: 'wrap', cell: server => server.library
          ? h('a', { href: '#/mcps' }, t('使用库中的配置'))
          : h('span', { class: 'mono' }, server.transport === 'streamable-http' ? server.url : [server.command, ...(server.args ?? [])].join(' ')) },
        { label: '', className: 'right', cell: server => writable && button('', { kind: 'ghost icon-only small', iconName: 'x', title: tf('移除 {name}', { name: server.name }), onclick: () => {
          if (server.library) {
            spec.mcpLibrary = spec.mcpLibrary.filter(id => id !== server.name)
            if (spec.mcpLibrary.length === 0) delete spec.mcpLibrary
          } else {
            spec.mcp = spec.mcp.filter(item => item !== server)
            if (spec.mcp.length === 0) delete spec.mcp
          }
          redraw()
        } }) },
      ], [...(spec.mcpLibrary ?? []).map(name => ({ name, library: true })), ...(spec.mcp ?? [])], { emptyState: h('p', { class: 'faint' }, t('暂无场景包专属 MCP')) }),
    }),
  ]
  host.replaceChildren(...sections())
  return host
}

async function pickSkillFromLibrary(spec, redraw) {
  const list = await api('GET', '/admin/api/skills')
  const chosen = new Set((spec.skills ?? []).map(item => item.name))
  const initial = new Set(chosen)
  const picked = await openDialog({
    title: t('从 Skill 库选择'),
    wide: true,
    isDirty: () => !sameMembers(chosen, initial),
    build: (close) => ({
      body: list.length === 0
        ? empty({ iconName: 'book', title: t('Skill 库还是空的'), text: t('先在 Skill 库创建或导入 Skill，再在这里按场景包下发。'), action: h('a', { class: 'btn', href: '#/skills', onclick: () => close() }, t('去 Skill 库')) })
        : [
          h('p', { class: 'muted' }, t('勾选的 Skill（含附带参考文件）将随此场景包自动下发到对应成员设备。')),
          h('div', { class: 'checks' }, list.map(item => h('label', { class: 'check' + (chosen.has(item.id) ? ' on' : '') },
            h('input', { type: 'checkbox', checked: chosen.has(item.id), onchange: (event) => {
              if (event.target.checked) chosen.add(item.id); else chosen.delete(item.id)
              event.target.closest('.check').classList.toggle('on', event.target.checked)
            } }),
            h('div', {},
              h('div', { class: 'check-title title-line' }, item.title, item.distribution === 'everyone' && badge(t('已全员下发'), 'plain')),
              h('div', { class: 'check-desc mono' }, item.id + ' · ' + tf('{n} 个文件', { n: item.files.length })))))),
        ],
      actions: list.length === 0 ? [] : [button(t('取消'), { onclick: () => close() }), button(t('确定'), { kind: 'primary', onclick: () => close(true) })],
    }),
  })
  if (!picked) return
  const fromLib = new Set(list.map(item => item.id))
  const kept = (spec.skills ?? []).filter(item => !fromLib.has(item.name) || chosen.has(item.name))
  const byName = new Map(kept.map(item => [item.name, item]))
  const toFetch = list.filter(item => chosen.has(item.id) && !byName.has(item.id))
  const details = await Promise.all(toFetch.map(item => api('GET', '/admin/api/skills/' + encodeURIComponent(item.id))))
  for (const detail of details) byName.set(detail.id, { name: detail.id, files: detail.files })
  spec.skills = [...byName.values()]
  if (spec.skills.length === 0) delete spec.skills
  redraw()
}

async function pickMcpFromLibrary(spec, redraw) {
  const list = await api('GET', '/admin/api/mcps')
  const inline = new Set((spec.mcp ?? []).map(item => item.name))
  const chosen = new Set(spec.mcpLibrary ?? [])
  const initial = new Set(chosen)
  const picked = await openDialog({
    title: t('从 MCP 库选择'),
    wide: true,
    isDirty: () => !sameMembers(chosen, initial),
    build: (close) => ({
      body: list.length === 0
        ? empty({ iconName: 'plug', title: t('MCP 库还是空的'), text: t('先在 MCP 库添加服务，或直接粘贴 mcpServers JSON。'), action: h('a', { class: 'btn', href: '#/mcps', onclick: () => close() }, t('去 MCP 库')) })
        : [
          h('p', { class: 'muted' }, t('勾选的 MCP 服务将随此场景包自动下发到对应成员设备')),
          h('div', { class: 'checks' }, list.map(item => h('label', { class: 'check' + (chosen.has(item.id) ? ' on' : '') },
              h('input', { type: 'checkbox', checked: chosen.has(item.id) || inline.has(item.id), disabled: inline.has(item.id), onchange: (event) => {
              if (event.target.checked) chosen.add(item.id); else chosen.delete(item.id)
              event.target.closest('.check').classList.toggle('on', event.target.checked)
            } }),
            h('div', {}, h('div', { class: 'check-title' }, item.title), h('div', { class: 'check-desc mono' }, item.id + ' · ' + item.config.transport))))),
        ],
      actions: list.length === 0 ? [] : [button(t('取消'), { onclick: () => close() }), button(t('确定'), { kind: 'primary', onclick: () => close(true) })],
    }),
  })
  if (!picked) return
  if (chosen.size > 0) spec.mcpLibrary = [...chosen]
  else delete spec.mcpLibrary
  redraw()
}

function pasteMcpToProfile(spec, redraw) {
  const input = h('textarea', { class: 'paste-area', rows: 6, placeholder: '{\n  "mcpServers": {\n    "context7": { "url": "https://mcp.context7.com/mcp" }\n  }\n}' })
  const error = h('div', { class: 'error' })
  return openDialog({
    title: t('粘贴 MCP JSON 到场景包'),
    wide: true,
    isDirty: () => input.value.trim() !== '',
    build: (close) => {
      const apply = button(t('添加到场景包'), { kind: 'primary', onclick: () => {
        const parsed = parseMcpJson(input.value)
        if (!parsed) { error.textContent = t('未识别出有效的 mcpServers JSON，请检查格式'); return }
        const byName = new Map((spec.mcp ?? []).map(item => [item.name, item]))
        for (const entry of parsed) byName.set(entry.name, entry.config)
        spec.mcp = [...byName.values()]
        close(true)
        redraw()
        toast(tf('已添加 {n} 个 MCP 服务，保存场景包后生效', { n: parsed.length }))
      } })
      return { body: [field(t('MCP 配置 JSON'), input, t('兼容标准 mcpServers 格式'), error)], actions: [button(t('取消'), { onclick: () => close() }), apply] }
    },
  })
}

function advancedTab(ctx, profile, users, draft, changed, writable, openJson = false) {
  return h('div', {},
    panel({
      title: t('更新与离线'),
      body: h('div', { class: 'field-row' },
        field(t('客户端更新源'), h('input', { value: draft.spec.updates?.feedUrl ?? '', disabled: !writable, placeholder: t('留空用公开发布页'), oninput: (event) => {
          const current = draft.spec
          current.updates ??= {}
          if (event.target.value === '') delete current.updates.feedUrl; else current.updates.feedUrl = event.target.value
          if (Object.keys(current.updates).length === 0) delete current.updates
          changed()
        } }), t('内网镜像的 latest.json 地址。')),
        field(t('自动检查更新'), select([['', t('跟随客户端默认')], ['on', t('开启')], ['off', t('关闭')]], draft.spec.updates?.autoCheck === undefined ? '' : draft.spec.updates.autoCheck ? 'on' : 'off', (value) => {
          const current = draft.spec
          current.updates ??= {}
          if (value === '') delete current.updates.autoCheck; else current.updates.autoCheck = value === 'on'
          if (Object.keys(current.updates).length === 0) delete current.updates
          changed()
        }, t('自动检查更新')), t('关闭后由 IT 统一推送新版本。')),
        field(t('离线宽限（天）'), h('input', { type: 'number', min: '0', max: '365', value: draft.spec.offline?.graceDays ?? '', placeholder: '7', disabled: !writable, oninput: (event) => {
          const current = draft.spec
          if (event.target.value === '') delete current.offline; else current.offline = { graceDays: Number(event.target.value) }
          changed()
        } }), t('连不上服务端时，继续用上次配置的天数。'))),
    }),
    historyTab(ctx, profile, users),
    panel({
      title: 'JSON',
      body: h('details', { class: 'details-box', open: openJson ? true : null },
        h('summary', {}, t('展开编辑原始 JSON')),
        jsonTab(draft, changed, writable)),
    }),
  )
}

/**
 * Choose models from the catalog for the organisation gateway route: the route
 * is created when missing and its model list replaced with the chosen ones.
 */
/** The install target the client runs for an approved market version. */
export function installSpec(plugin) {
  const source = plugin.version.source
  if (source.type === 'npm') return plugin.name + '@' + plugin.version.version
  return 'git+' + source.url + '.git#' + source.commit + (source.path ? '&path:/' + source.path : '')
}

/** Same members, order aside — for the dirty check on checkbox pickers. */
function sameMembers(a, b) {
  return a.size === b.size && [...a].every(value => b.has(value))
}

async function pickFromMarket(spec, redraw) {
  const market = await api('GET', '/admin/api/market')
  const approved = market.plugins.filter(plugin => plugin.status === 'approved' && plugin.version)
  const chosen = new Set((spec.plugins?.required ?? []).map(plugin => plugin.name))
  const initial = new Set(chosen)
  const picked = await openDialog({
    title: t('从插件市场选择必装插件'),
    wide: true,
    isDirty: () => !sameMembers(chosen, initial),
    build: (close) => ({
      body: approved.length === 0
        ? empty({ iconName: 'store', title: t('插件市场还没有上架插件'), text: t('先在插件市场审核并上架插件。'), action: h('a', { class: 'btn', href: '#/market', onclick: () => close() }, t('去插件市场')) })
        : [
          h('p', { class: 'muted' }, t('勾选的插件会按市场里审核过的版本，自动装到分配了这个场景包的员工电脑上。')),
          h('div', { class: 'checks' }, approved.map(plugin => h('label', { class: 'check' + (chosen.has(plugin.name) ? ' on' : '') },
            h('input', { type: 'checkbox', checked: chosen.has(plugin.name), onchange: (event) => {
              if (event.target.checked) chosen.add(plugin.name); else chosen.delete(plugin.name)
              event.target.closest('.check').classList.toggle('on', event.target.checked)
            } }),
            h('div', {}, h('div', { class: 'check-title' }, loc(plugin.title) || plugin.name), h('div', { class: 'check-desc mono' }, plugin.name + ' ' + plugin.version.version))))),
        ],
      actions: approved.length === 0 ? [] : [button(t('取消'), { onclick: () => close() }), button(t('设为必装'), { kind: 'primary', onclick: () => close(true) })],
    }),
  })
  if (!picked) return
  const fromMarket = new Set(approved.map(plugin => plugin.name))
  // Required plugins that are not in the market stay as they are.
  const kept = (spec.plugins?.required ?? []).filter(plugin => !fromMarket.has(plugin.name) || chosen.has(plugin.name))
  const byName = new Map(kept.map(plugin => [plugin.name, plugin]))
  for (const plugin of approved) if (chosen.has(plugin.name)) byName.set(plugin.name, { name: plugin.name, spec: installSpec(plugin) })
  spec.plugins ??= {}
  spec.plugins.required = [...byName.values()]
  if (spec.plugins.required.length === 0) delete spec.plugins.required
  if (Object.keys(spec.plugins).length === 0) delete spec.plugins
  redraw()
}

async function pickFromCatalog(ctx, spec, gatewayCredential, redraw) {
  const catalog = await api('GET', '/admin/api/catalog')
  const routes = Object.entries(spec.models?.providers ?? {})
  const existing = routes.find(([, route]) => route.credential === gatewayCredential)
  const chosen = new Set(existing ? existing[1].models.map(model => model.id) : [])
  const initial = new Set(chosen)
  const picked = await openDialog({
    title: t('从模型目录选择'),
    wide: true,
    isDirty: () => !sameMembers(chosen, initial),
    build: (close) => ({
      body: catalog.models.length === 0
        ? empty({ iconName: 'cpu', title: t('模型目录是空的'), text: t('先在模型目录里登记模型和价格。'), action: h('a', { class: 'btn', href: '#/models', onclick: () => close() }, t('去模型目录')) })
        : [
          h('p', { class: 'muted' }, t('勾选的模型会出现在员工的模型列表里，请求经公司网关转发并按目录价格计费。')),
          h('div', { class: 'checks' }, catalog.models.map(model => h('label', { class: 'check' + (chosen.has(model.id) ? ' on' : '') + (model.enabled ? '' : ' faint') },
            h('input', { type: 'checkbox', checked: chosen.has(model.id), disabled: !model.enabled, onchange: (event) => {
              if (event.target.checked) chosen.add(model.id); else chosen.delete(model.id)
              event.target.closest('.check').classList.toggle('on', event.target.checked)
            } }),
            h('div', {}, h('div', { class: 'check-title' }, model.name, model.recommended ? ' · ' + t('推荐') : ''), h('div', { class: 'check-desc mono' }, model.id + (model.enabled ? '' : ' · ' + t('已停用'))))))),
        ],
      actions: catalog.models.length === 0 ? [] : [button(t('取消'), { onclick: () => close() }), button(t('使用这些模型'), { kind: 'primary', onclick: () => close(true) })],
    }),
  })
  if (!picked) return
  const models = catalog.models.filter(model => chosen.has(model.id)).map(model => ({ id: model.id, name: model.name, ...model.contextWindow && { contextWindow: model.contextWindow } }))
  spec.models ??= { providers: {} }
  let key = existing?.[0]
  if (key === undefined) {
    key = 'org-gateway'
    for (let n = 2; spec.models.providers[key]; n += 1) key = 'org-gateway-' + n
    spec.models.providers[key] = { displayName: t('公司模型网关'), api: 'openai-completions', baseURL: ctx.me.gatewayUrl ?? 'https://', credential: gatewayCredential, models }
  }
  if (models.length === 0) {
    spec.models.providers = Object.fromEntries(Object.entries(spec.models.providers).filter(([name]) => name !== key))
    if (spec.models.default?.provider === key) delete spec.models.default
    if (Object.keys(spec.models.providers).length === 0) delete spec.models
  } else {
    spec.models.providers[key].models = models
    if (spec.models.default?.provider === key && !models.some(model => model.id === spec.models.default.model)) delete spec.models.default
    const recommended = catalog.models.find(model => model.recommended && chosen.has(model.id))
    if (spec.models.default === undefined && recommended) spec.models.default = { provider: key, model: recommended.id }
  }
  redraw()
}

function routeEditor(key, route, spec, redraw, writable, gatewayCredential) {
  const changeKey = (event) => {
    const next = event.target.value.trim()
    if (next === key || next === '' || spec.models.providers[next]) return
    spec.models.providers = Object.fromEntries(Object.entries(spec.models.providers).map(([name, value]) => [name === key ? next : name, value]))
    if (spec.models.default?.provider === key) spec.models.default.provider = next
    redraw()
  }
  const update = (mutate) => (event) => { mutate(event.target.value); redraw() }
  const urlInput = h('input', { value: route.baseURL, class: 'mono', disabled: !writable, onchange: update(value => { route.baseURL = value }) })
  if (writable) {
    urlInput.addEventListener('paste', (event) => {
      const text = event.clipboardData?.getData('text') ?? ''
      const hit = parsePastedConfig(text)
      if (!hit || !hit.baseUrl || (hit.source === 'text' && !/\n/.test(text) && !hit.apiKey)) return
      event.preventDefault()
      route.baseURL = hit.baseUrl
      if (hit.name) route.displayName = hit.name
      if (hit.models.length > 0) {
        route.models = hit.models.map(id => {
          const guessed = guessModelSpec(id)
          return { id, name: guessed.name || id, ...guessed.contextWindow && { contextWindow: guessed.contextWindow } }
        })
      }
      toast(t('已从粘贴配置自动填充路由信息'))
      redraw()
    })
  }
  const quickPresets = ['deepseek', 'qwen', 'moonshot', 'zhipu', 'openai', 'openrouter']
    .map(id => PROVIDER_PRESETS.find(item => item.id === id))
    .filter(Boolean)
  return h('div', { class: 'subsection' },
    h('div', { class: 'subsection-head' }, icon('gateway'), h('strong', {}, route.displayName ?? key),
      writable && button(t('移除'), { kind: 'small ghost', onclick: () => {
        spec.models.providers = Object.fromEntries(Object.entries(spec.models.providers).filter(([name]) => name !== key))
        if (spec.models.default?.provider === key) delete spec.models.default
        if (Object.keys(spec.models.providers).length === 0) delete spec.models
        redraw()
      } })),
    writable && h('div', { class: 'suggest' },
      h('span', { class: 'faint' }, t('快捷填入：')),
      ...quickPresets.map(preset => button(presetText(preset.name), { kind: 'small ghost', onclick: () => {
        route.displayName = presetText(preset.name)
        route.baseURL = preset.baseUrl
        if (preset.models?.length) {
          route.models = preset.models.slice(0, 2).map(id => {
            const guessed = guessModelSpec(id)
            return { id, name: guessed.name || id, ...guessed.contextWindow && { contextWindow: guessed.contextWindow } }
          })
        }
        redraw()
      } }))),
    h('div', { class: 'field-row' },
      field(t('显示名'), h('input', { value: route.displayName ?? '', disabled: !writable, onchange: update(value => { route.displayName = value || undefined }) })),
      field(t('标识'), h('input', { value: key, class: 'mono', disabled: !writable, onchange: changeKey }), t('小写字母和连字符')),
      field(t('协议'), select(Object.entries(API_LABEL), route.api, (value) => { route.api = value; redraw() }, t('协议')))),
    field(t('网关地址'), urlInput, t('支持直接粘贴 curl / .env / JSON 自动识别地址与模型')),
    field(t('凭据'), select([[gatewayCredential, tf('服务端为每个人签发的网关 Key（{name}）', { name: gatewayCredential })], ...(route.credential && route.credential !== gatewayCredential ? [[route.credential, route.credential]] : []), ['', t('不需要凭据')]],
      route.credential ?? '', (value) => { route.credential = value || undefined; redraw() }, t('凭据'))),
    h('div', { class: 'label section-title' }, t('模型')),
    table([
      { label: t('模型 ID'), cell: model => h('input', { value: model.id, class: 'mono', disabled: !writable, 'aria-label': t('模型 ID'), onchange: (event) => { const old = model.id; model.id = event.target.value; if (spec.models.default?.provider === key && spec.models.default.model === old) spec.models.default.model = model.id; redraw() } }) },
      { label: t('显示名'), cell: model => h('input', { value: model.name ?? '', disabled: !writable, 'aria-label': t('显示名'), onchange: (event) => { model.name = event.target.value || undefined; redraw() } }) },
      { label: t('上下文长度'), cell: model => h('input', { type: 'number', value: model.contextWindow ?? '', placeholder: t('自动'), disabled: !writable, 'aria-label': t('上下文长度'), onchange: (event) => { model.contextWindow = event.target.value === '' ? undefined : Number(event.target.value); redraw() } }) },
      { label: '', className: 'right', cell: model => writable && route.models.length > 1 && button('', { kind: 'ghost icon-only small', iconName: 'x', title: tf('移除 {name}', { name: model.id }), onclick: () => { route.models = route.models.filter(item => item !== model); redraw() } }) },
    ], route.models),
    writable && h('div', { class: 'inline-add' }, button(t('添加模型'), { kind: 'small', iconName: 'plus', onclick: () => { route.models.push({ id: 'model-' + (route.models.length + 1) }); redraw() } })))
}

// ---------- assign tab ----------

function assignTab(ctx, profile, mine, departments, users, devices, reach) {
  const writable = ctx.canWrite()
  const activeUsers = users.filter(user => user.status === 'active')
  const scoped = devices.filter(device => device.status === 'active' && reach.has(device.user_id))
  const renderTarget = (binding) => {
    const label = targetLabel(binding, departments, users)
    if (binding.target_type === 'department') return h('a', { href: '#/members?department=' + encodeURIComponent(binding.target_id) }, label)
    if (binding.target_type === 'user') return h('a', { href: '#/members/' + encodeURIComponent(binding.target_id) }, label)
    return label
  }
  return h('div', {},
    activeUsers.length === 0 && callout('info', h('span', {}, t('当前还没有在职成员，分配后需先'), ' ', h('a', { href: '#/members' }, t('添加成员或接入企业通讯录')), t('才会实际下发。'))),
    panel({
      title: t('分配给'),
      description: t('下级部门自动继承上级分配'),
      actions: writable ? [button(t('添加分配'), { kind: 'primary small', iconName: 'plus', onclick: () => assignDialog(ctx, profile, departments, users, mine) })] : [],
      flush: true,
      body: table([
        { label: t('对象'), cell: binding => h('div', { class: 'title-line' }, icon(binding.target_type === 'tenant' ? 'overview' : binding.target_type === 'department' ? 'tree' : 'user'), renderTarget(binding)) },
        { label: t('类型'), cell: binding => ({ tenant: t('全员'), department: t('部门'), user: t('个人') })[binding.target_type] },
        { label: '', className: 'right', cell: binding => writable && button(t('取消分配'), { kind: 'small ghost', onclick: async () => {
          if (!await confirmAction({ title: t('取消分配'), text: tf('「{target}」将不再收到「{profile}」，在线设备几秒内就会移除对应配置。', { target: targetLabel(binding, departments, users), profile: profile.name }), confirmLabel: t('取消分配') })) return
          await busy(null, async () => { await api('DELETE', '/admin/api/bindings/' + binding.id); toast(t('已取消分配')); ctx.refresh() })
        } }) },
      ], mine, { emptyState: empty({ iconName: 'layers', title: t('暂未分配'), text: t('分配给全员、部门或个人后生效') }) }),
    }),
    panel({
      title: t('生效情况'),
      description: tf('影响 {n} 人名下的设备', { n: reach.size }),
      actions: reach.size > 0 && scoped.length === 0 ? [h('a', { class: 'btn small ghost', href: '#/distribution' }, t('邀请员工接入'))] : [],
      flush: true,
      body: rolloutPanel(scoped, ctx.me.organization.revision, { compact: true }),
    }),
  )
}

function assignDialog(ctx, profile, departments, users, existingBindings = []) {
  // Everyone is the safe default unless already bound to everyone.
  const hasTenant = existingBindings.some(binding => binding.target_type === 'tenant')
  const boundDepts = new Set(existingBindings.filter(binding => binding.target_type === 'department').map(binding => binding.target_id))
  const boundUsers = new Set(existingBindings.filter(binding => binding.target_type === 'user').map(binding => binding.target_id))
  const availDepts = departments.filter(dep => !boundDepts.has(dep.id))
  const activeUsers = users.filter(user => user.status === 'active')
  const availUsers = activeUsers.filter(user => !boundUsers.has(user.id))
  let kind = !hasTenant ? 'tenant' : availDepts.length > 0 ? 'department' : 'user'
  let closeDialog = () => {}
  const target = h('div')
  const save = button(t('分配'), { kind: 'primary', onclick: () => busy(save, async () => {
    const chosen = target.querySelector('select')?.value ?? ''
    await api('POST', '/admin/api/bindings', { profileId: profile.id, targetType: kind, targetId: chosen })
    toast(t('已分配，在线设备几秒内就会用上'))
    closeDialog(true)
    ctx.refresh()
  }) })
  // Links out of the dialog close it first, or the modal stays above the page it sent you to.
  const linkOut = (href, label) => h('a', { href, onclick: () => closeDialog() }, label)
  const drawTarget = () => {
    const missingTenant = kind === 'tenant' && hasTenant
    const missingDepartment = kind === 'department' && availDepts.length === 0
    const missingMember = kind === 'user' && availUsers.length === 0
    save.disabled = missingTenant || missingDepartment || missingMember
    target.replaceChildren(kind === 'tenant'
      ? (hasTenant ? h('p', { class: 'muted' }, t('已分配给全员，无需重复分配。')) : h('p', { class: 'muted' }, t('组织里的所有人都会收到。')))
      : kind === 'department' ? (departments.length === 0
        ? h('p', { class: 'muted' }, t('还没有部门。'), ' ', linkOut('#/departments', t('去新建部门')))
        : availDepts.length === 0
          ? h('p', { class: 'muted' }, t('所有部门均已分配此场景包。'))
          : field(t('部门'), select(availDepts.map(dep => [dep.id, dep.name]), availDepts[0].id, () => {}, t('部门')), t('下级部门也会收到。')))
      : (activeUsers.length === 0
        ? h('p', { class: 'muted' }, t('还没有在职成员。'), ' ', linkOut('#/members', t('去添加成员')))
        : availUsers.length === 0
          ? h('p', { class: 'muted' }, t('所有在职成员均已分配此场景包。'))
          : field(t('成员'), select(availUsers.map(user => [user.id, user.name + (user.email ? '（' + user.email + '）' : '')]), availUsers[0].id, () => {}, t('成员')))))
  }
  const kinds = h('div', { class: 'checks' })
  const drawKinds = () => kinds.replaceChildren(...[['tenant', t('全员')], ['department', t('部门')], ['user', t('个人')]].map(([value, label]) => h('label', { class: 'check' + (kind === value ? ' on' : '') },
    h('input', { type: 'radio', name: 'kind', checked: kind === value, onchange: () => { kind = value; drawKinds(); drawTarget() } }), h('div', { class: 'check-title' }, label))))
  drawKinds()
  drawTarget()
  return openDialog({
    title: tf('分配「{name}」', { name: profile.name }),
    isDirty: () => false,
    build: (close) => {
      closeDialog = close
      return { body: [h('div', { class: 'field' }, h('div', { class: 'label' }, t('分配给')), kinds), target], actions: [button(t('取消'), { onclick: () => close() }), save] }
    },
  })
}

// ---------- history tab ----------

function historyTab(ctx, profile, users) {
  const writable = ctx.canWrite()
  const names = new Map(users.map(user => [user.id, user.name]))
  const versions = profile.versions
  return panel({
    title: t('版本历史'),
    description: t('回滚将基于历史版本生成新版本'),
    flush: true,
    body: table([
      { label: t('版本'), cell: version => h('div', { class: 'title-line' }, h('span', { class: 'num cell-title' }, 'v' + version.version), version.version === profile.current_version && badge(t('当前'), 'ok')) },
      { label: t('说明'), className: 'wrap', cell: version => version.note || h('span', { class: 'faint' }, '—') },
      { label: t('保存人'), cell: version => (version.created_by === 'bootstrap' ? t('初始管理员') : names.get(version.created_by) ?? version.created_by ?? '—') },
      { label: t('时间'), cell: version => timeCell(version.created_at) },
      { label: '', className: 'right', cell: version => h('div', { class: 'row-actions' },
        button(t('对比'), { kind: 'small', onclick: () => compareDialog(versions, version) }),
        writable && version.version !== profile.current_version && button(t('回滚到此版本'), { kind: 'small', onclick: async () => {
          if (!await confirmAction({ title: tf('回滚到 v{n}', { n: version.version }), text: tf('会把 v{from} 的内容保存成 v{to}，在线设备几秒内就会用上。', { from: version.version, to: profile.current_version + 1 }), confirmLabel: t('回滚'), danger: false })) return
          await busy(null, async () => { await api('POST', '/admin/api/profiles/' + profile.id + '/rollback', { version: version.version }); toast(t('已回滚')); ctx.refresh() })
        } })) },
    ], versions),
  })
}

function compareDialog(versions, version) {
  const index = versions.indexOf(version)
  const previous = versions[index + 1]
  return openDialog({
    title: previous ? tf('v{from} 到 v{to} 的变化', { from: previous.version, to: version.version }) : tf('v{n}（第一个版本）', { n: version.version }),
    wide: true,
    build: (close) => ({
      body: lineDiff(stableJson(previous?.spec ?? {}), stableJson(version.spec)),
      actions: [button(t('关闭'), { onclick: () => close() })],
    }),
  })
}

// ---------- json tab ----------

function jsonTab(draft, changed, writable) {
  const editor = h('textarea', { class: 'code', spellcheck: 'false', disabled: !writable, 'aria-label': t('场景包 JSON') })
  editor.value = JSON.stringify(draft.spec, null, 2)
  const status = h('div', { class: 'help' }, t('支持编辑完整配置字段（如 Git 必装插件与 Skill 附带文件）'))
  editor.addEventListener('input', () => {
    try {
      const next = JSON.parse(editor.value)
      if (next === null || typeof next !== 'object' || Array.isArray(next)) throw new Error(t('JSON 顶层必须是对象。'))
      draft.spec = next
      status.className = 'help'
      status.textContent = t('JSON 格式正确。')
      changed()
    } catch (error) {
      status.className = 'error'
      status.textContent = tf('JSON 格式错误：{message}', { message: error.message })
    }
  })
  return h('div', { class: 'field' }, editor, status)
}

