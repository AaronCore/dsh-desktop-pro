// Providers and model catalog: official presets, smart paste import, batch model import and reference pricing.
import { t, tf } from './i18n.js'
import { api } from './api.js'
import { compact, price } from './format.js'
import { parsePastedConfig } from './paste.js'
import { findPresetByUrl, guessModelSpec, PRESET_GROUPS, presetText, PROVIDER_PRESETS } from './presets.js'
import { addModelToSpec, addResourceToProfileDialog, createProfileDialog } from './page-profiles.js'
import { badge, busy, button, callout, confirmAction, empty, field, h, openDialog, pageHead, panel, searchBox, select, table, tabs, toast } from './ui.js'

const TAGS = [['reasoning', t('推理')], ['vision', t('看图')], ['code', t('编程')], ['fast', t('快速')], ['long', t('长上下文')]]
const TAG_LABEL = Object.fromEntries(TAGS)

export async function render(ctx) {
  const [catalog, profileList] = await Promise.all([api('GET', '/admin/api/catalog'), api('GET', '/admin/api/profiles')])
  const specs = new Map(profileList.map(profile => [profile.id, profile.spec ?? {}]))
  const referencedBy = new Map()
  for (const profile of profileList) {
    const ids = new Set(Object.values(specs.get(profile.id)?.models?.providers ?? {}).flatMap(route => (route.models ?? []).map(model => model.id)))
    for (const id of ids) {
      if (!referencedBy.has(id)) referencedBy.set(id, [])
      referencedBy.get(id).push(profile)
    }
  }
  const writable = ctx.canWrite()
  const upstreamName = new Map(catalog.upstreams.map(upstream => [upstream.id, upstream.builtin ? t('默认服务商') : upstream.name]))

  const test = async (upstream, node) => busy(node, async () => {
    const result = await api('POST', '/admin/api/catalog/upstreams/' + encodeURIComponent(upstream.id) + '/test')
    if (result.ok) toast(tf('连接正常，用时 {ms} ms，发现 {n} 个模型', { ms: result.ms, n: result.models.length }))
    else toast(tf('连接失败：{reason}', { reason: result.error ?? 'HTTP ' + result.status }), 'bad')
  })
  const removeUpstream = async (upstream) => {
    if (!await confirmAction({ title: tf('删除服务商 {name}', { name: upstream.name }), text: t('删除后其加密保存的 API Key 将一并清除；仍有模型归属该服务商时不可删除。'), confirmLabel: t('删除') })) return
    await busy(null, async () => { await api('DELETE', '/admin/api/catalog/upstreams/' + encodeURIComponent(upstream.id)); toast(t('已删除服务商')); ctx.refresh() })
  }
  const removeModel = async (model) => {
    if (!await confirmAction({ title: tf('删除模型 {name}', { name: model.name }), text: t('删除后，场景包里仍然列着它的员工请求会直接发给默认上游，并且不再计费。想暂时停用，用「停用」更合适。'), confirmLabel: t('删除') })) return
    await busy(null, async () => { await api('DELETE', '/admin/api/catalog/models/' + encodeURIComponent(model.id)); toast(t('已删除模型')); ctx.refresh() })
  }
  const toggle = (model, node) => busy(node, async () => {
    await api('PUT', '/admin/api/catalog/models/' + encodeURIComponent(model.id), { enabled: !model.enabled })
    toast(model.enabled ? tf('已停用 {name}', { name: model.name }) : tf('已启用 {name}', { name: model.name }))
    ctx.refresh()
  })

  const gwKind = ctx.me.gateway
  const enabledModels = catalog.models.filter(model => model.enabled)
  const unlinkedModels = enabledModels.filter(model => (referencedBy.get(model.id)?.length ?? 0) === 0)
  const addModelToProfile = (model) => addResourceToProfileDialog(ctx, {
    title: tf('将「{name}」加入场景包', { name: model.name }),
    summary: t('模型加入场景包并分配给成员后，员工即可通过公司模型网关使用它。'),
    note: 'add model ' + model.id,
    alreadyIn: spec => Object.values(spec.models?.providers ?? {}).some(route => (route.models ?? []).some(item => item.id === model.id)),
    apply: spec => addModelToSpec(ctx, spec, model),
    createExtra: { presetModels: [model.id], summary: tf('已预选模型「{name}」，可在下方调整。', { name: model.name }) },
  })
  const nextStepBanner = writable && gwKind === 'direct' && enabledModels.length > 0 && unlinkedModels.length > 0 && h('div', { class: 'flow-banner' },
    h('div', { class: 'flow-banner-text' },
      h('div', { class: 'flow-banner-title' }, profileList.length === 0
        ? tf('已启用 {n} 个模型，尚未创建场景包', { n: enabledModels.length })
        : tf('有 {n} 个已启用模型尚未加入任何场景包', { n: unlinkedModels.length })),
      h('div', { class: 'flow-banner-sub' }, t('模型目录中的模型不会自动下发——加入场景包并分配给全员或部门后，员工客户端才会收到。'))),
    h('div', { class: 'flow-banner-actions' }, profileList.length === 0
      ? button(t('一键创建并分配场景包'), { kind: 'small primary', iconName: 'layers', onclick: () => createProfileDialog(ctx, false, { initialName: t('通用办公'), presetModels: enabledModels.map(model => model.id) }) })
      : [
        button(t('全部加入场景包'), { kind: 'small primary', iconName: 'layers', onclick: () => addResourceToProfileDialog(ctx, {
          title: tf('将 {n} 个未分配模型加入场景包', { n: unlinkedModels.length }),
          summary: tf('将加入：{names}', { names: unlinkedModels.map(model => model.name).join('、') }),
          note: 'add models: ' + unlinkedModels.map(model => model.id).join(', '),
          alreadyIn: spec => unlinkedModels.every(model => Object.values(spec.models?.providers ?? {}).some(route => (route.models ?? []).some(item => item.id === model.id))),
          apply: spec => { for (const model of unlinkedModels) addModelToSpec(ctx, spec, model) },
          createExtra: { presetModels: unlinkedModels.map(model => model.id) },
        }) }),
        h('a', { class: 'btn small', href: '#/profiles' }, t('管理场景包')),
      ]))
  ctx.render([{ label: t('模型与网关') }], [
    pageHead({
      title: t('模型与网关'),
      description: t('内置主流模型服务商预设，支持粘贴配置一键接入与自动参考计费'),
      badges: [gwKind === 'direct' ? badge(t('内置网关'), 'ok') : gwKind === 'litellm' ? badge(t('已接入 LiteLLM'), 'ok') : badge(t('未接入'), 'warn')],
      actions: writable ? [
        button(t('添加服务商'), { kind: catalog.upstreams.length === 0 ? 'primary' : '', iconName: 'plus', onclick: () => providerPickerDialog(ctx, catalog) }),
        button(t('添加模型'), { kind: catalog.upstreams.length > 0 ? 'primary' : '', iconName: 'plus', disabled: catalog.upstreams.length === 0, onclick: () => modelDialog(ctx, catalog) }),
      ] : [],
    }),
    tabs([
      { id: 'models', label: t('服务商与模型'), href: '#/models', count: catalog.models.length },
      { id: 'gateway', label: t('网关与路由'), href: '#/gateway' },
    ], 'models'),
    ctx.me.gateway !== 'direct' && callout('warn', t('模型目录仅对内置网关生效（DSH_GATEWAY=direct）')),
    nextStepBanner,
    panel({
      title: t('模型服务商'),
      description: t('支持官方厂商预设或粘贴 curl / .env / JSON 自动识别，API Key 加密存储于服务端'),
      actions: writable ? [button(t('添加服务商'), { kind: 'small', iconName: 'plus', onclick: () => providerPickerDialog(ctx, catalog) })] : [],
      flush: true,
      body: table([
        { label: t('服务商'), cell: upstream => h('div', {},
          h('div', { class: 'title-line' }, h('span', { class: 'cell-title' }, upstream.builtin ? t('默认服务商') : upstream.name), upstream.builtin && badge(t('环境变量'), 'plain')),
          h('div', { class: 'cell-sub mono' }, upstream.baseUrl)) },
        { label: 'API Key', cell: upstream => upstream.hasKey ? badge(t('已设置'), 'ok') : badge(t('未设置'), '') },
        { label: t('模型'), className: 'num', cell: upstream => String(upstream.models) },
        { label: '', className: 'right', cell: upstream => h('div', { class: 'row-actions' },
          writable && button(t('导入模型'), { kind: 'small ghost', onclick: () => batchImportDialog(ctx, upstream, catalog.models) }),
          button(t('测试连接'), { kind: 'small ghost', onclick: (event) => test(upstream, event.currentTarget) }),
          writable && !upstream.builtin && button(t('修改'), { kind: 'small ghost', onclick: () => upstreamDialog(ctx, { upstream, catalog }) }),
          writable && !upstream.builtin && button(t('删除'), { kind: 'small ghost', onclick: () => removeUpstream(upstream) })) },
      ], catalog.upstreams, { emptyState: empty({ iconName: 'gateway', title: t('暂无服务商'), text: t('选择 DeepSeek、百炼、Kimi、智谱等官方预设，或直接粘贴 curl / .env 配置一键添加'), action: writable && button(t('添加服务商'), { kind: 'primary', iconName: 'plus', onclick: () => providerPickerDialog(ctx, catalog) }) }) }),
    }),
    panel({
      title: t('模型'),
      flush: true,
      body: table([
        { label: t('模型'), cell: model => h('div', {},
          h('div', { class: 'title-line' }, h('span', { class: 'cell-title' }, model.name), model.recommended && badge(t('推荐'), 'accent'), model.tags.map(tag => badge(TAG_LABEL[tag] ?? tag, 'plain'))),
          h('div', { class: 'cell-sub mono' }, model.id)) },
        { label: t('服务商'), cell: model => h('div', {}, h('div', {}, upstreamName.get(model.upstreamId) ?? model.upstreamId), model.upstreamModel !== model.id && h('div', { class: 'cell-sub mono' }, '→ ' + model.upstreamModel)) },
        { label: t('场景包'), className: 'wrap', cell: model => {
          const used = referencedBy.get(model.id) ?? []
          return used.length === 0 ? h('span', { class: 'faint' }, '—') : used.map((profile, index) => [index > 0 && '、', h('a', { href: '#/profiles/' + profile.id }, profile.name)])
        } },
        { label: t('输入 / 输出（每百万 Token）'), className: 'num', cell: model => model.prices.input === null
          ? (writable
            ? h('button', { type: 'button', class: 'badge-btn', onclick: () => modelDialog(ctx, catalog, model) }, badge(t('未定价 · 去设置'), 'warn'))
            : badge(t('未定价'), 'warn'))
          : h('div', {}, price(model.prices.input) + ' / ' + price(model.prices.output), model.prices.cacheRead !== null && h('div', { class: 'cell-sub' }, tf('缓存命中 {p}', { p: price(model.prices.cacheRead) }))) },
        { label: t('上下文'), className: 'num', cell: model => (model.contextWindow ? compact(model.contextWindow) : '—') },
        { label: t('状态'), cell: model => badge(model.enabled ? t('启用') : t('已停用'), model.enabled ? 'ok' : '') },
        { label: '', className: 'right', cell: model => writable && h('div', { class: 'row-actions' },
          gwKind === 'direct' && model.enabled && button(t('加入场景包'), { kind: 'small ghost', onclick: () => addModelToProfile(model) }),
          button(t('修改'), { kind: 'small ghost', onclick: () => modelDialog(ctx, catalog, model) }),
          button(model.enabled ? t('停用') : t('启用'), { kind: 'small ghost', onclick: (event) => toggle(model, event.currentTarget) }),
          button(t('删除'), { kind: 'small ghost', onclick: () => removeModel(model) })) },
      ], catalog.models, { emptyState: empty({ iconName: 'cpu', title: t('暂无模型'), text: catalog.upstreams.length === 0 ? t('先添加一个模型服务商，再批量导入或手动登记模型') : t('点击服务商右侧「导入模型」即可一键批量导入并自动匹配参考单价'), action: writable && catalog.upstreams.length > 0 && button(t('导入模型'), { kind: 'primary', iconName: 'plus', onclick: () => batchImportDialog(ctx, catalog.upstreams[0], catalog.models) }) }) }),
    }),
  ])
}

/** Preset picker + instant smart-paste entry point (inspired by magpie's Add Provider sheet). */
function providerPickerDialog(ctx, catalog) {
  let query = ''
  const listHost = h('div')
  return openDialog({
    title: t('添加模型服务商'),
    wide: true,
    build: (close) => {
      const openCustom = (pasted) => {
        close()
        void upstreamDialog(ctx, { catalog, pasted })
      }
      const openPreset = (preset) => {
        close()
        void upstreamDialog(ctx, { catalog, preset })
      }
      const search = searchBox(t('搜索厂商，或直接粘贴 curl / .env / JSON / 地址+Key'), (value) => {
        query = value
        draw()
      })
      const searchInput = search.querySelector('input')
      searchInput.addEventListener('paste', (event) => {
        const text = event.clipboardData?.getData('text') ?? ''
        const parsed = parsePastedConfig(text)
        if (!parsed) return
        event.preventDefault()
        openCustom(parsed)
      })
      const draw = () => {
        const q = query.trim().toLowerCase()
        const matched = PROVIDER_PRESETS.filter(preset => {
          if (q === '') return true
          return preset.id.includes(q)
            || presetText(preset.name).toLowerCase().includes(q)
            || presetText(preset.note).toLowerCase().includes(q)
            || preset.baseUrl.toLowerCase().includes(q)
        })
        const groups = PRESET_GROUPS.map(group => {
          const items = matched.filter(preset => preset.kind === group.id)
          if (items.length === 0) return null
          return h('div', { class: 'preset-group' },
            h('div', { class: 'preset-group-title' }, group.label()),
            h('div', { class: 'preset-grid' }, items.map(preset => h('button', { type: 'button', class: 'preset-tile', onclick: () => openPreset(preset) },
              h('span', { class: 'preset-tile-name' }, presetText(preset.name)),
              h('span', { class: 'preset-tile-note' }, presetText(preset.note) || preset.baseUrl)))))
        }).filter(Boolean)
        listHost.replaceChildren(...(groups.length > 0 ? groups : [empty({ iconName: 'search', title: t('没有匹配的预设'), text: t('可直接作为自定义兼容服务添加，或粘贴配置自动识别') })]))
      }
      draw()
      return {
        body: [
          h('div', { class: 'paste-bar' },
            search,
            button(t('粘贴配置识别'), { iconName: 'copy', onclick: () => pasteConfigDialog(ctx, catalog, close) }),
            button(t('自定义服务商'), { iconName: 'plus', onclick: () => openCustom(null) })),
          listHost,
        ],
        actions: [button(t('取消'), { onclick: () => close() })],
      }
    },
  })
}

/** Dedicated multi-line paste modal for curl / .env / JSON / plain "URL + Key" snippets. */
function pasteConfigDialog(ctx, catalog, closeParent) {
  const input = h('textarea', { class: 'paste-area', rows: 6, placeholder: t('粘贴任意格式：curl 命令、OPENAI_BASE_URL / API_KEY 环境变量、JSON 或「地址 + Key」文本…') })
  const feedback = h('div')
  let parsed = null
  return openDialog({
    title: t('粘贴配置自动识别'),
    build: (close) => {
      const next = button(t('识别并继续'), { kind: 'primary', disabled: true, onclick: () => {
        if (!parsed) return
        close()
        closeParent?.()
        void upstreamDialog(ctx, { catalog, pasted: parsed })
      } })
      const parse = () => {
        parsed = parsePastedConfig(input.value)
        next.disabled = !parsed
        if (input.value.trim() === '') { feedback.replaceChildren(); return }
        if (!parsed) {
          feedback.replaceChildren(callout('warn', t('未识别出接口地址或 API Key，请检查粘贴内容')))
          return
        }
        const found = []
        if (parsed.name) found.push(parsed.name)
        if (parsed.baseUrl) found.push(parsed.baseUrl)
        if (parsed.apiKey) found.push(t('已提取 API Key'))
        else if (parsed.placeholderKey) found.push(tf('示例占位 Key（{k}）需替换', { k: parsed.placeholderKey }))
        if (parsed.models.length > 0) found.push(tf('{n} 个模型', { n: parsed.models.length }))
        feedback.replaceChildren(callout('ok', found.join(' · ')))
      }
      input.addEventListener('input', parse)
      return {
        body: [field(t('配置文本'), input, t('仅在浏览器本地解析，保存前不会上传任何密钥')), feedback],
        actions: [button(t('取消'), { onclick: () => close() }), next],
      }
    },
  })
}

function upstreamDialog(ctx, { upstream, preset, pasted, catalog } = {}) {
  const matchedFromUrl = !preset && (pasted?.baseUrl || upstream?.baseUrl) ? findPresetByUrl(pasted?.baseUrl || upstream?.baseUrl) : null
  const activePreset = preset ?? matchedFromUrl?.preset ?? null
  const regions = activePreset?.regions ?? []
  let activeRegion = matchedFromUrl?.region ?? regions[0] ?? null

  const draft = {
    name: upstream?.name ?? pasted?.name ?? (activePreset ? presetText(activePreset.name) : ''),
    baseUrl: upstream?.baseUrl ?? pasted?.baseUrl ?? activeRegion?.baseUrl ?? activePreset?.baseUrl ?? '',
    apiKey: pasted?.apiKey ?? '',
  }
  const pastedModels = pasted?.models ?? []
  const pristine = JSON.stringify(draft)

  return openDialog({
    title: upstream ? tf('修改服务商 {name}', { name: upstream.name }) : (activePreset ? tf('添加 {name}', { name: presetText(activePreset.name) }) : t('添加自定义服务商')),
    isDirty: () => JSON.stringify(draft) !== pristine,
    build: (close) => {
      const nameInput = h('input', { value: draft.name, placeholder: t('例如：DeepSeek 官方'), oninput: (event) => { draft.name = event.target.value } })
      const urlInput = h('input', { value: draft.baseUrl, class: 'mono', placeholder: 'https://api.deepseek.com/v1', oninput: (event) => { draft.baseUrl = event.target.value } })
      const keyInput = h('input', { type: 'password', autocomplete: 'off', value: draft.apiKey, placeholder: upstream?.hasKey ? t('已设置，留空则不修改') : (activePreset?.noKey ? t('本地服务可留空') : 'sk-…'), oninput: (event) => { draft.apiKey = event.target.value } })
      const noticeHost = h('div')
      const regionHost = h('div')
      const keysLinkHost = h('span')

      const paintNotice = (text, tone = 'ok') => {
        noticeHost.replaceChildren(text ? callout(tone, text) : '')
      }
      if (pasted) {
        const items = []
        if (pasted.baseUrl) items.push(t('接口地址'))
        if (pasted.apiKey) items.push('API Key')
        if (pasted.models.length > 0) items.push(tf('{n} 个模型', { n: pasted.models.length }))
        const msg = items.length > 0 ? tf('已从粘贴配置自动填充：{items}', { items: items.join(' · ') }) : ''
        if (pasted.placeholderKey) paintNotice(tf('粘贴内容中的「{k}」为占位符，请填写你的真实 API Key', { k: pasted.placeholderKey }), 'warn')
        else if (pasted.urlHole) paintNotice(tf('请替换接口地址中的占位符：{part}', { part: pasted.urlHole }), 'warn')
        else if (msg) paintNotice(msg, 'ok')
      }

      const paintKeysLink = () => {
        const url = activeRegion?.keysUrl ?? activePreset?.keysUrl ?? ''
        keysLinkHost.replaceChildren(url ? h('a', { href: url, target: '_blank', rel: 'noreferrer' }, t('获取 API Key ↗')) : '')
      }
      const paintRegions = () => {
        if (regions.length <= 1) { regionHost.replaceChildren(); return }
        regionHost.replaceChildren(h('div', { class: 'field' },
          h('div', { class: 'label' }, t('线路 / 套餐')),
          h('div', { class: 'preset-regions' }, regions.map(region => h('button', {
            type: 'button',
            class: 'preset-region' + (region === activeRegion ? ' on' : ''),
            onclick: () => {
              activeRegion = region
              draft.baseUrl = region.baseUrl
              urlInput.value = region.baseUrl
              paintRegions()
              paintKeysLink()
            },
          }, presetText(region.label))))))
      }
      paintRegions()
      paintKeysLink()

      // Pasting a curl / .env / JSON snippet straight into the URL input fills the whole form.
      urlInput.addEventListener('paste', (event) => {
        const text = event.clipboardData?.getData('text') ?? ''
        const hit = parsePastedConfig(text)
        if (!hit || (!hit.apiKey && hit.source === 'text' && !/\n/.test(text))) return
        event.preventDefault()
        if (hit.baseUrl) { draft.baseUrl = hit.baseUrl; urlInput.value = hit.baseUrl }
        if (hit.name && draft.name.trim() === '') { draft.name = hit.name; nameInput.value = hit.name }
        if (hit.apiKey && draft.apiKey === '') { draft.apiKey = hit.apiKey; keyInput.value = hit.apiKey }
        paintNotice(hit.placeholderKey
          ? tf('已提取地址；「{k}」为占位符，请粘贴真实 API Key', { k: hit.placeholderKey })
          : t('已从粘贴配置自动填充接口地址与密钥'), hit.placeholderKey ? 'warn' : 'ok')
      })

      const persist = async (andImport) => {
        const body = { name: draft.name, baseUrl: draft.baseUrl, ...draft.apiKey && { apiKey: draft.apiKey } }
        const saved = upstream
          ? await api('PATCH', '/admin/api/catalog/upstreams/' + encodeURIComponent(upstream.id), body)
          : await api('POST', '/admin/api/catalog/upstreams', body)
        toast(t('已保存服务商'))
        close(true)
        if (andImport && !upstream) {
          const fresh = await api('GET', '/admin/api/catalog').catch(() => catalog ?? { models: [] })
          await batchImportDialog(ctx, saved, fresh.models, pastedModels)
        }
        ctx.refresh()
      }

      const saveOnly = button(t('保存'), { kind: upstream ? 'primary' : '', onclick: () => busy(saveOnly, () => persist(false)) })
      const saveAndImport = !upstream && button(t('保存并导入模型'), { kind: 'primary', onclick: () => busy(saveAndImport, () => persist(true)) })

      return {
        body: [
          noticeHost,
          regionHost,
          field(t('名称'), nameInput),
          field(t('接口地址'), urlInput, t('OpenAI 兼容地址（通常以 /v1 结尾），可直接粘贴 curl 或 .env 自动填充')),
          h('div', { class: 'field' },
            h('div', { class: 'label-row' }, h('label', {}, 'API Key'), keysLinkHost),
            keyInput,
            h('div', { class: 'help' }, t('加密保存在服务端，保存后不再显示'))),
        ],
        actions: [button(t('取消'), { onclick: () => close() }), saveOnly, saveAndImport].filter(Boolean),
      }
    },
  })
}

/** One-click batch model import from an upstream's /models endpoint or preset defaults, with auto-filled reference prices. */
function batchImportDialog(ctx, upstream, existingModels = [], hintModels = []) {
  const existingIds = new Set(existingModels.map(model => model.id))
  const presetMatch = findPresetByUrl(upstream.baseUrl)
  const fallbackIds = [...new Set([...hintModels, ...(presetMatch?.preset.models ?? [])])]
  const selected = new Set()
  let available = []
  let query = ''
  let loading = true
  let fetchError = ''

  return openDialog({
    title: tf('导入模型 · {name}', { name: upstream.builtin ? t('默认服务商') : upstream.name }),
    wide: true,
    isDirty: () => selected.size > 0,
    build: (close) => {
      const statusHost = h('div')
      const listHost = h('div')
      const importBtn = button(t('导入选中模型'), { kind: 'primary', disabled: true, onclick: () => busy(importBtn, async () => {
        const ids = [...selected]
        for (const id of ids) {
          const spec = guessModelSpec(id)
          await api('PUT', '/admin/api/catalog/models/' + encodeURIComponent(id), {
            name: spec.name || id,
            upstreamId: upstream.id,
            upstreamModel: id,
            prices: spec.prices,
            contextWindow: spec.contextWindow,
            tags: spec.tags,
            recommended: spec.recommended,
            enabled: true,
          })
        }
        toast(tf('已导入 {n} 个模型', { n: ids.length }))
        close(true)
        ctx.refresh()
      }) })

      const updateBtn = () => {
        importBtn.disabled = selected.size === 0
        importBtn.textContent = selected.size > 0 ? tf('导入 {n} 个模型', { n: selected.size }) : t('导入选中模型')
      }

      const draw = () => {
        if (loading) {
          statusHost.replaceChildren(h('p', { class: 'muted' }, t('正在拉取服务商可用模型列表…')))
          listHost.replaceChildren()
          return
        }
        if (fetchError) {
          statusHost.replaceChildren(callout('warn', fallbackIds.length > 0
            ? tf('在线拉取失败（{reason}），已展示预设常见模型', { reason: fetchError })
            : tf('无法拉取模型列表（{reason}），可手动添加模型', { reason: fetchError })))
        } else {
          statusHost.replaceChildren(h('p', { class: 'muted' }, tf('共 {n} 个模型，导入时将自动填充主流模型的参考单价、上下文与标签', { n: available.length })))
        }
        const q = query.trim().toLowerCase()
        const filtered = available.filter(id => q === '' || id.toLowerCase().includes(q))
        if (filtered.length === 0) {
          listHost.replaceChildren(empty({ iconName: 'cpu', title: t('没有可导入的模型') }))
          return
        }
        listHost.replaceChildren(h('div', { class: 'import-list' }, filtered.slice(0, 120).map(id => {
          const added = existingIds.has(id)
          const spec = guessModelSpec(id)
          const checked = selected.has(id)
          const priceText = spec.prices.input !== null ? price(spec.prices.input) + ' / ' + price(spec.prices.output) : t('未定价')
          return h('label', { class: 'import-item' + (checked ? ' on' : '') },
            h('input', { type: 'checkbox', checked: added || checked, disabled: added, onchange: (event) => {
              if (event.target.checked) selected.add(id); else selected.delete(id)
              event.target.closest('.import-item').classList.toggle('on', event.target.checked)
              updateBtn()
            } }),
            h('div', { class: 'import-item-main' },
              h('div', { class: 'title-line' }, h('span', { class: 'cell-title' }, spec.name || id), added && badge(t('已添加'), 'plain'), spec.recommended && !added && badge(t('推荐'), 'accent')),
              h('div', { class: 'cell-sub mono' }, id)),
            h('div', { class: 'import-item-meta' }, priceText + (spec.contextWindow ? ' · ' + compact(spec.contextWindow) : '')))
        })))
      }

      const search = searchBox(t('筛选模型 ID'), (value) => { query = value; draw() })
      const selectRecommended = button(t('选推荐'), { kind: 'small', onclick: () => {
        for (const id of available) {
          if (!existingIds.has(id) && guessModelSpec(id).recommended) selected.add(id)
        }
        updateBtn()
        draw()
      } })
      const clearAll = button(t('清空'), { kind: 'small ghost', onclick: () => { selected.clear(); updateBtn(); draw() } })

      draw()
      api('POST', '/admin/api/catalog/upstreams/' + encodeURIComponent(upstream.id) + '/test').then((result) => {
        loading = false
        if (result.ok && result.models.length > 0) {
          available = [...new Set([...hintModels, ...result.models])]
        } else {
          fetchError = result.ok ? t('服务商未返回列表') : (result.error ?? 'HTTP ' + String(result.status))
          available = fallbackIds
        }
        // Pre-select pasted hint models or up to 2 recommended models for immediate 1-click import.
        for (const id of hintModels) if (!existingIds.has(id) && available.includes(id)) selected.add(id)
        if (selected.size === 0) {
          const rec = available.filter(id => !existingIds.has(id) && guessModelSpec(id).recommended)
          for (const id of rec.slice(0, 3)) selected.add(id)
        }
        updateBtn()
        draw()
      }, (error) => {
        loading = false
        fetchError = error instanceof Error ? error.message : String(error)
        available = fallbackIds
        updateBtn()
        draw()
      })

      return {
        body: [
          h('div', { class: 'filters' }, search, selectRecommended, clearAll),
          statusHost,
          listHost,
        ],
        actions: [button(t('跳过'), { onclick: () => close() }), importBtn],
      }
    },
  })
}

function modelDialog(ctx, catalog, model) {
  const draft = model
    ? { ...model, prices: { ...model.prices }, tags: [...model.tags] }
    : { id: '', name: '', upstreamId: catalog.upstreams[0]?.id ?? '', upstreamModel: '', prices: { input: null, output: null, cacheRead: null }, contextWindow: null, tags: [], recommended: false, enabled: true }
  const offered = h('datalist', { id: 'upstream-models' })
  const idInput = h('input', { value: draft.id, class: 'mono', disabled: Boolean(model), placeholder: 'deepseek-chat' })
  const nameInput = h('input', { value: draft.name, placeholder: t('比如 DeepSeek Chat') })
  const upstreamModelInput = h('input', { value: draft.upstreamModel, class: 'mono', list: 'upstream-models', placeholder: t('留空则与模型 ID 相同') })
  const inputPriceEl = h('input', { type: 'number', min: '0', step: '0.01', value: draft.prices.input ?? '', placeholder: '—' })
  const outputPriceEl = h('input', { type: 'number', min: '0', step: '0.01', value: draft.prices.output ?? '', placeholder: '—' })
  const cachePriceEl = h('input', { type: 'number', min: '0', step: '0.01', value: draft.prices.cacheRead ?? '', placeholder: '—' })
  const ctxInput = h('input', { type: 'number', min: '0', value: draft.contextWindow ?? '', placeholder: t('可选') })
  const num = (value) => (value === '' || value === null || value === undefined ? null : Number(value))

  let manualName = Boolean(model)
  let manualPrice = Boolean(model && model.prices.input !== null)
  const applyGuessed = (modelId, force = false) => {
    const spec = guessModelSpec(modelId)
    if (!manualName || force) { draft.name = spec.name; nameInput.value = spec.name }
    if ((!manualPrice || force) && spec.prices.input !== null) {
      draft.prices = { ...spec.prices }
      inputPriceEl.value = String(spec.prices.input)
      outputPriceEl.value = String(spec.prices.output)
      cachePriceEl.value = spec.prices.cacheRead === null ? '' : String(spec.prices.cacheRead)
    }
    if ((draft.contextWindow === null || force) && spec.contextWindow !== null) {
      draft.contextWindow = spec.contextWindow
      ctxInput.value = String(spec.contextWindow)
    }
    if ((draft.tags.length === 0 || force) && spec.tags.length > 0) {
      draft.tags = [...spec.tags]
      for (const cb of tagCheckboxes) cb.checked = draft.tags.includes(cb.value)
    }
    if (!model && spec.recommended) { draft.recommended = true; recCheckbox.checked = true }
  }
  const fillReferencePrice = () => {
    const modelId = draft.upstreamModel || draft.id
    if (guessModelSpec(modelId).prices.input === null) {
      toast(t('暂时没有该模型的内置参考价，请按服务商价格手动填写。'), 'bad')
      return
    }
    applyGuessed(modelId, true)
  }

  idInput.addEventListener('input', (event) => {
    draft.id = event.target.value
    if (!model) applyGuessed(draft.id)
  })
  nameInput.addEventListener('input', (event) => { manualName = true; draft.name = event.target.value })
  upstreamModelInput.addEventListener('input', (event) => { draft.upstreamModel = event.target.value })
  inputPriceEl.addEventListener('input', (event) => { manualPrice = true; draft.prices.input = num(event.target.value) })
  outputPriceEl.addEventListener('input', (event) => { manualPrice = true; draft.prices.output = num(event.target.value) })
  cachePriceEl.addEventListener('input', (event) => { manualPrice = true; draft.prices.cacheRead = num(event.target.value) })
  ctxInput.addEventListener('input', (event) => { draft.contextWindow = num(event.target.value) })

  const picker = h('select', { 'aria-label': t('从服务商选择'), disabled: true, onchange: (event) => {
    const picked = event.target.value
    if (picked === '') return
    if (!model) { draft.id = picked; idInput.value = picked }
    draft.upstreamModel = picked
    upstreamModelInput.value = picked
    applyGuessed(picked)
  } })
  const pickerHelp = document.createTextNode(t('正在获取服务商模型列表…'))
  let offeredGeneration = 0
  const loadOffered = async () => {
    const generation = ++offeredGeneration
    picker.disabled = true
    picker.replaceChildren(h('option', { value: '' }, t('正在获取服务商模型列表…')))
    pickerHelp.data = t('正在获取服务商模型列表…')
    let result
    try {
      result = await api('POST', '/admin/api/catalog/upstreams/' + encodeURIComponent(draft.upstreamId) + '/test')
    } catch (error) {
      if (generation !== offeredGeneration) return
      picker.replaceChildren(h('option', { value: '' }, t('获取失败，可手动填写')))
      pickerHelp.data = error instanceof Error ? error.message : String(error)
      return
    }
    if (generation !== offeredGeneration) return
    offered.replaceChildren(...result.models.map(id => h('option', { value: id })))
    if (result.models.length > 0) {
      picker.replaceChildren(h('option', { value: '' }, t('从服务商提供的模型里选择…')), ...result.models.map(id => h('option', { value: id }, id)))
      picker.disabled = false
      pickerHelp.data = tf('提供 {n} 个模型，选择后自动填充名称与参考单价', { n: result.models.length })
    } else {
      picker.replaceChildren(h('option', { value: '' }, t('获取失败，可手动填写')))
      pickerHelp.data = result.ok ? t('服务商未返回模型列表，请手动填写') : tf('无法连接服务商（{reason}），请手动填写', { reason: result.error ?? 'HTTP ' + String(result.status) })
    }
  }
  if (draft.upstreamId) void loadOffered()

  const tagCheckboxes = TAGS.map(([value]) => h('input', { type: 'checkbox', value, checked: draft.tags.includes(value), onchange: (event) => { draft.tags = event.target.checked ? [...draft.tags, value] : draft.tags.filter(tag => tag !== value) } }))
  const recCheckbox = h('input', { type: 'checkbox', checked: draft.recommended, onchange: (event) => { draft.recommended = event.target.checked } })
  const pristine = JSON.stringify(draft)

  return openDialog({
    title: model ? tf('修改模型 {name}', { name: model.name }) : t('添加模型'),
    wide: true,
    isDirty: () => JSON.stringify(draft) !== pristine,
    build: (close) => {
      const save = button(t('保存'), { kind: 'primary', onclick: () => busy(save, async () => {
        const id = (model ? model.id : draft.id).trim()
        if (!id) throw new Error(t('请填写模型 ID。'))
        if ((draft.prices.input === null) !== (draft.prices.output === null)) throw new Error(t('输入和输出价格要么都填，要么都不填。'))
        await api('PUT', '/admin/api/catalog/models/' + encodeURIComponent(id), {
          name: draft.name || id, upstreamId: draft.upstreamId, upstreamModel: draft.upstreamModel || id, prices: draft.prices,
          contextWindow: draft.contextWindow, tags: draft.tags, recommended: draft.recommended, enabled: draft.enabled,
        })
        toast(t('已保存模型'))
        close(true)
        ctx.refresh()
      }) })
      return {
        body: [
          h('div', { class: 'field-row' },
            field(t('服务商'), select(catalog.upstreams.map(upstream => [upstream.id, upstream.builtin ? t('默认服务商') : upstream.name]), draft.upstreamId, (value) => { draft.upstreamId = value; void loadOffered() }, t('服务商'))),
            field(t('从服务商选择'), picker, pickerHelp)),
          h('div', { class: 'field-row' },
            field(t('模型 ID'), idInput, t('对外暴露与场景包引用的模型名，保存后不可修改')),
            field(t('显示名'), nameInput)),
          h('div', { class: 'field-row' },
            field(t('服务商实际模型名'), upstreamModelInput, t('转发给服务商的模型 ID，留空同模型 ID'))),
          offered,
          h('div', { class: 'section-title split' }, t('计费单价（元 / 百万 Token）'),
            button(t('填充参考价'), { kind: 'small ghost', onclick: fillReferencePrice })),
          h('div', { class: 'field-row' }, field(t('输入'), inputPriceEl), field(t('输出'), outputPriceEl), field(t('缓存命中'), cachePriceEl)),
          h('p', { class: 'help' }, t('缓存命中留空则按输入价计算；留空表示未定价（统计用量但不计费用）')),
          h('div', { class: 'field-row' },
            field(t('上下文长度'), ctxInput),
            field(t('能力标签'), h('div', { class: 'checks inline' }, TAGS.map(([, label], idx) => h('label', { class: 'check' }, tagCheckboxes[idx], label))))),
          h('div', { class: 'checks inline' },
            h('label', { class: 'check' }, recCheckbox, t('推荐给员工')),
            h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: draft.enabled, onchange: (event) => { draft.enabled = event.target.checked } }), t('启用'))),
        ],
        actions: [button(t('取消'), { onclick: () => close() }), save],
      }
    },
  })
}
