// MCP library: company MCP servers synced to employees' DSH mcp-manager (official presets + mcpServers JSON smart paste).
import { lang, t, tf } from './i18n.js'
import { api } from './api.js'
import { addResourceToProfileDialog } from './page-profiles.js'
import { full } from './format.js'
import { badge, busy, button, callout, cardGrid, confirmAction, empty, field, h, icon, openDialog, pageHead, panel, resourceCard, searchBox, select, setFieldError, timeCell, toast } from './ui.js'

const MCP_ID = /^[A-Za-z0-9_-]{1,32}$/

const DISTRIBUTION = {
  everyone: { label: t('所有人'), help: t('全员自动同步至 DSH 运行时，立即生效') },
  optional: { label: t('员工自选'), help: t('在企业 MCP 库展示，员工按需开启') },
}

const TRANSPORT_LABEL = { 'streamable-http': 'Streamable HTTP', stdio: 'Stdio' }

export const MCP_PRESETS = [
  {
    id: 'context7',
    title: 'Context7',
    description: { zh: '实时获取最新开源库与框架官方文档', en: 'Fetch up-to-date library and framework documentation' },
    config: { transport: 'streamable-http', url: 'https://mcp.context7.com/mcp' },
  },
  {
    id: 'github',
    title: 'GitHub MCP',
    description: { zh: '查询仓库、Issue、PR 与代码评审', en: 'Access GitHub repositories, issues, and pull requests' },
    config: { transport: 'streamable-http', url: 'https://api.githubcopilot.com/mcp/', headers: { Authorization: 'Bearer <YOUR_GITHUB_PAT>' } },
  },
  {
    id: 'playwright',
    title: 'Playwright',
    description: { zh: '浏览器自动化、页面调试与截图验证', en: 'Browser automation, inspection, and screenshots' },
    config: { transport: 'stdio', command: 'npx', args: ['-y', '@playwright/mcp@0.0.86'] },
  },
  {
    id: 'filesystem',
    title: 'Filesystem',
    description: { zh: '安全读写指定本地目录的文件', en: 'Read and edit files inside allowed local directories' },
    config: { transport: 'stdio', command: 'npx', args: ['-y', '@modelcontextprotocol/server-filesystem@2.4.1', '.'] },
  },
  {
    id: 'fetch',
    title: 'Fetch',
    description: { zh: '抓取网页并转换为 Markdown 供模型阅读', en: 'Fetch web pages and convert them to Markdown' },
    config: { transport: 'stdio', command: 'uvx', args: ['mcp-server-fetch==2026.11.27'] },
  },
  {
    id: 'postgres',
    title: 'PostgreSQL',
    description: { zh: '只读查询数据库表结构与业务数据', en: 'Read-only schema inspection and SQL queries' },
    config: { transport: 'stdio', command: 'npx', args: ['-y', '@modelcontextprotocol/server-postgres@0.6.2', 'postgres://user:pass@host:5432/db'] },
  },
  {
    id: 'sequential-thinking',
    title: 'Sequential Thinking',
    description: { zh: '结构化分步推理与复杂问题拆解', en: 'Structured step-by-step reasoning and decomposition' },
    config: { transport: 'stdio', command: 'npx', args: ['-y', '@modelcontextprotocol/server-sequential-thinking@2.2.0'] },
  },
]

function loc(value) {
  if (!value) return ''
  if (typeof value === 'string') return value
  return lang === 'en' ? (value.en ?? value.zh ?? '') : (value.zh ?? value.en ?? '')
}

function slugId(raw) {
  const cleaned = String(raw ?? '').replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32)
  return cleaned || 'mcp-server'
}

/**
 * Parse standard MCP JSON snippets (Claude Desktop / Cursor / Windsurf / VS Code / DSH):
 *   - { "mcpServers": { "name": { "url": "..." } | { "command": "...", "args": [...] } } }
 *   - { "servers": { ... } }
 *   - Single server object { "url": "..." } or { "command": "..." }
 */
export function parseMcpJson(text) {
  const cleaned = String(text ?? '').trim()
  if (cleaned === '') return null
  let json = null
  for (const candidate of [cleaned, '{' + cleaned + '}']) {
    try { json = JSON.parse(candidate.replace(/,\s*([}\]])/g, '$1').replace(/,\s*$/, '')); break } catch { /* ignore */ }
  }
  if (!json || typeof json !== 'object' || Array.isArray(json)) return null

  const normalizeOne = (rawName, raw) => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
    const name = slugId(rawName || raw.name || 'mcp')
    const url = typeof raw.url === 'string' && raw.url.trim() !== '' ? raw.url.trim()
      : typeof raw.serverUrl === 'string' && raw.serverUrl.trim() !== '' ? raw.serverUrl.trim() : ''
    const command = typeof raw.command === 'string' && raw.command.trim() !== '' ? raw.command.trim() : ''
    if (url !== '' && command === '') {
      const headers = raw.headers && typeof raw.headers === 'object' && !Array.isArray(raw.headers)
        ? Object.fromEntries(Object.entries(raw.headers).map(([k, v]) => [String(k), String(v)]))
        : undefined
      return {
        name,
        title: typeof raw.title === 'string' && raw.title.trim() ? raw.title.trim() : name,
        description: typeof raw.description === 'string' ? raw.description.trim() : '',
        config: { name, transport: 'streamable-http', url, ...headers && Object.keys(headers).length > 0 && { headers }, enabled: raw.enabled !== false },
      }
    }
    if (command !== '') {
      const args = Array.isArray(raw.args) ? raw.args.map(item => String(item)) : undefined
      const env = raw.env && typeof raw.env === 'object' && !Array.isArray(raw.env)
        ? Object.fromEntries(Object.entries(raw.env).map(([k, v]) => [String(k), String(v)]))
        : undefined
      const cwd = typeof raw.cwd === 'string' && raw.cwd.trim() !== '' ? raw.cwd.trim() : undefined
      return {
        name,
        title: typeof raw.title === 'string' && raw.title.trim() ? raw.title.trim() : name,
        description: typeof raw.description === 'string' ? raw.description.trim() : '',
        config: {
          name, transport: 'stdio', command,
          ...args && args.length > 0 && { args },
          ...env && Object.keys(env).length > 0 && { env },
          ...cwd && { cwd },
          enabled: raw.enabled !== false,
        },
      }
    }
    return null
  }

  const container = json.mcpServers && typeof json.mcpServers === 'object' ? json.mcpServers
    : json.servers && typeof json.servers === 'object' ? json.servers : null
  if (container) {
    const items = uniqueMcpIds(Object.entries(container).map(([k, v]) => normalizeOne(k, v)).filter(Boolean))
    return items.length > 0 ? items : null
  }
  const single = normalizeOne(json.name, json)
  if (single) return [single]
  const topEntries = uniqueMcpIds(Object.entries(json).map(([k, v]) => normalizeOne(k, v)).filter(Boolean))
  return topEntries.length > 0 ? topEntries : null
}

function uniqueMcpIds(items) {
  const used = new Set()
  for (const item of items) {
    const base = item.name
    let name = base
    for (let n = 2; used.has(name); n += 1) name = (base.slice(0, 28) + '-' + String(n)).slice(0, 32)
    if (name !== base) {
      item.name = name
      item.config.name = name
    }
    used.add(name)
  }
  return items
}

function endpointSummary(config) {
  if (config.transport === 'streamable-http') return config.url ?? ''
  return [config.command, ...(config.args ?? [])].filter(Boolean).join(' ')
}

function kvToText(obj) {
  return Object.entries(obj ?? {}).map(([k, v]) => k + '=' + v).join('\n')
}

function textToKv(text) {
  const out = {}
  for (const raw of String(text ?? '').split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue
    const sep = line.indexOf('=') >= 0 ? '=' : line.indexOf(':') >= 0 ? ':' : ''
    if (!sep) continue
    const idx = line.indexOf(sep)
    const k = line.slice(0, idx).trim()
    const v = line.slice(idx + 1).trim()
    if (k) out[k] = v
  }
  return out
}

export async function render(ctx) {
  const [list, profiles] = await Promise.all([api('GET', '/admin/api/mcps'), api('GET', '/admin/api/profiles')])
  const existingIds = new Set(list.map(item => item.id))
  const writable = ctx.canWrite()
  const usedIn = new Map()
  for (const profile of profiles) {
    const ids = new Set([...(profile.spec?.mcpLibrary ?? []), ...(profile.spec?.mcp ?? []).map(server => server.name)])
    for (const id of ids) {
      if (!usedIn.has(id)) usedIn.set(id, [])
      usedIn.get(id).push(profile)
    }
  }
  const pushMcpToProfile = (item) => addResourceToProfileDialog(ctx, {
    title: tf('将 MCP「{name}」加入场景包', { name: item.title }),
    summary: t('按部门或岗位定向挂载此 MCP 服务；若希望全员自动挂载，直接在 MCP 配置中选「所有人」即可。'),
    note: 'add mcp ' + item.id,
    alreadyIn: spec => (spec.mcpLibrary ?? []).includes(item.id) || (spec.mcp ?? []).some(server => server.name === item.id),
    apply: spec => {
      spec.mcpLibrary = [...new Set([...(spec.mcpLibrary ?? []), item.id])]
    },
    createExtra: { summary: tf('将自动挂载 MCP「{name}」', { name: item.title }) },
  })

  const remove = (item) => busy(null, async () => {
    const copies = (await api('GET', '/admin/api/profiles')).filter(profile => (profile.spec?.mcp ?? []).some(server => server.name === item.id))
    const text = copies.length > 0
      ? tf('删除后，以下场景包中的内嵌配置仍会继续下发，请按需单独移除：{profiles}', { profiles: copies.map(profile => profile.name).join('、') })
      : t('删除后，员工客户端将在下次同步时卸载该 MCP 服务')
    if (!await confirmAction({ title: tf('删除 MCP {name}', { name: item.title }), text, confirmLabel: t('删除') })) return
    await api('DELETE', '/admin/api/mcps/' + encodeURIComponent(item.id))
    toast(t('已删除 MCP 服务'))
    ctx.refresh()
  })

  ctx.render([{ label: t('MCP 库') }], [
    pageHead({
      title: t('MCP 库'),
      actions: writable && list.length > 0 ? [
        button(t('粘贴 JSON 导入'), { iconName: 'copy', onclick: () => pasteImportDialog(ctx, existingIds) }),
        button(t('添加 MCP'), { kind: 'primary', iconName: 'plus', onclick: () => mcpPickerDialog(ctx, existingIds) }),
      ] : [],
    }),
    panel({
      body: cardGrid(list, item => resourceCard({
        leading: h('span', { class: 'plugin-icon letter' }, icon('plug')),
        title: item.title,
        titleExtras: [
          badge(TRANSPORT_LABEL[item.config.transport] ?? item.config.transport, 'plain'),
          item.proxy && badge(t('网关代理'), 'ok'),
        ].filter(Boolean),
        subtitle: h('span', { class: 'mono' }, item.id),
        description: item.description,
        meta: [
          { label: t('接入配置'), value: endpointSummary(item.config), wide: true, mono: true },
          item.proxy && { label: t('代理地址'), value: (ctx.me.mcpGatewayUrl ?? '/mcp') + '/' + encodeURIComponent(item.id), wide: true, mono: true },
          { label: t('下发方式'), value: badge(DISTRIBUTION[item.distribution].label, 'plain') },
          { label: t('已安装'), value: item.distribution === 'everyone' ? t('全员') : tf('{n} 人', { n: full(item.subscribers) }) },
          { label: t('场景包'), value: (usedIn.get(item.id)?.length ?? 0) === 0
            ? '—'
            : usedIn.get(item.id).map((profile, index) => [index > 0 && '、', h('a', { href: '#/profiles/' + profile.id }, profile.name)]) },
          { label: t('更新'), value: [h('span', { class: 'num' }, 'v' + String(item.version)), lang === 'en' ? ', ' : '，', timeCell(item.updatedAt)] },
        ].filter(Boolean),
        actions: [
          item.proxy && h('a', { class: 'btn small ghost', href: '#/usage/mcp?mcp=' + encodeURIComponent(item.id) }, t('用量')),
          ...(writable ? [
            button(t('加入场景包'), { kind: 'small ghost', onclick: () => pushMcpToProfile(item) }),
            button(t('编辑'), { kind: 'small ghost', onclick: () => mcpDialog(ctx, { item }) }),
            button(t('删除'), { kind: 'small ghost', onclick: () => remove(item) }),
          ] : []),
        ].filter(Boolean),
        onclick: writable ? () => mcpDialog(ctx, { item }) : undefined,
      }), {
        emptyState: empty({
          iconName: 'plug',
          title: t('暂无 MCP 服务'),
          text: t('选择内置官方 MCP 预设，或粘贴 mcpServers JSON 一键导入'),
          action: writable && h('div', { class: 'title-line' },
            button(t('粘贴 JSON 导入'), { iconName: 'copy', onclick: () => pasteImportDialog(ctx, existingIds) }),
            button(t('添加 MCP'), { kind: 'primary', iconName: 'plus', onclick: () => mcpPickerDialog(ctx, existingIds) })),
        }),
      }),
    }),
  ])
}

function mcpPickerDialog(ctx, existingIds) {
  let query = ''
  const host = h('div')
  return openDialog({
    title: t('添加 MCP 服务'),
    wide: true,
    build: (close) => {
      const search = searchBox(t('搜索预设，或直接粘贴 mcpServers JSON'), (value) => { query = value; draw() })
      search.querySelector('input').addEventListener('paste', (event) => {
        const parsed = parseMcpJson(event.clipboardData?.getData('text') ?? '')
        if (!parsed) return
        event.preventDefault()
        close()
        if (parsed.length === 1) void mcpDialog(ctx, { pasted: parsed[0] })
        else void batchPasteSaveDialog(ctx, parsed, existingIds)
      })
      const draw = () => {
        const q = query.trim().toLowerCase()
        const matched = MCP_PRESETS.filter(p => q === '' || p.id.includes(q) || p.title.toLowerCase().includes(q) || loc(p.description).toLowerCase().includes(q))
        host.replaceChildren(h('div', { class: 'preset-grid' }, matched.map(preset => h('button', {
          type: 'button', class: 'preset-tile', onclick: () => { close(); void mcpDialog(ctx, { preset }) },
        },
        h('span', { class: 'preset-tile-name' }, preset.title),
        h('span', { class: 'preset-tile-note' }, loc(preset.description))))))
      }
      draw()
      return {
        body: [
          h('div', { class: 'paste-bar' },
            search,
            button(t('粘贴 JSON'), { iconName: 'copy', onclick: () => { close(); void pasteImportDialog(ctx, existingIds) } }),
            button(t('自定义 MCP'), { iconName: 'plus', onclick: () => { close(); void mcpDialog(ctx, {}) } })),
          h('div', { class: 'preset-group-title' }, t('常用官方 MCP 预设')),
          host,
        ],
        actions: [button(t('取消'), { onclick: () => close() })],
      }
    },
  })
}

function pasteImportDialog(ctx, existingIds) {
  const input = h('textarea', {
    class: 'paste-area',
    rows: 8,
    placeholder: '{\n  "mcpServers": {\n    "context7": { "url": "https://mcp.context7.com/mcp" }\n  }\n}',
  })
  const feedback = h('div')
  let parsed = null
  return openDialog({
    title: t('粘贴 mcpServers JSON 导入'),
    wide: true,
    isDirty: () => input.value.trim() !== '',
    build: (close) => {
      const next = button(t('识别并导入'), { kind: 'primary', disabled: true, onclick: () => {
        if (!parsed) return
        close()
        if (parsed.length === 1) void mcpDialog(ctx, { pasted: parsed[0] })
        else void batchPasteSaveDialog(ctx, parsed, existingIds)
      } })
      input.addEventListener('input', () => {
        parsed = parseMcpJson(input.value)
        next.disabled = !parsed
        if (input.value.trim() === '') { feedback.replaceChildren(); return }
        if (!parsed) {
          feedback.replaceChildren(callout('warn', t('未识别出有效的 mcpServers JSON，请检查格式')))
          return
        }
        feedback.replaceChildren(callout('ok', tf('已识别 {n} 个 MCP 服务：{names}', { n: parsed.length, names: parsed.map(x => x.name).join('、') })))
      })
      return {
        body: [field(t('MCP 配置 JSON'), input, t('兼容 Claude Desktop、Cursor、Windsurf 与 DSH 标准 mcpServers 格式，支持一次粘贴多个')), feedback],
        actions: [button(t('取消'), { onclick: () => close() }), next],
      }
    },
  })
}

function batchPasteSaveDialog(ctx, entries, existingIds) {
  let distribution = 'everyone'
  const conflicts = new Set(entries.filter(entry => existingIds.has(entry.name)).map(entry => entry.name))
  const selected = new Set(entries.filter(entry => !conflicts.has(entry.name)).map(entry => entry.name))
  const initialCount = selected.size
  return openDialog({
    title: tf('批量导入 {n} 个 MCP 服务', { n: entries.length }),
    wide: true,
    isDirty: () => selected.size !== initialCount,
    build: (close) => {
      const distHost = h('div')
      const drawDist = () => distHost.replaceChildren(h('div', { class: 'checks two' }, Object.entries(DISTRIBUTION).map(([value, info]) => h('label', { class: 'check' + (distribution === value ? ' on' : '') },
        h('input', { type: 'radio', name: 'mcp-batch-dist', checked: distribution === value, onchange: () => { distribution = value; drawDist() } }),
        h('div', {}, h('div', { class: 'check-title' }, info.label), h('div', { class: 'check-desc' }, info.help))))))
      drawDist()
      const save = button(tf('导入 {n} 个 MCP', { n: selected.size }), { kind: 'primary', disabled: selected.size === 0, onclick: () => busy(save, async () => {
        const chosen = entries.filter(e => selected.has(e.name))
        for (const entry of chosen) {
          await api('PUT', '/admin/api/mcps/' + encodeURIComponent(entry.name), {
            title: entry.title, description: entry.description, distribution, config: entry.config,
          })
        }
        toast(tf('已导入 {n} 个 MCP 服务', { n: chosen.length }))
        close(true)
        ctx.refresh()
      }) })
      return {
        body: [
          conflicts.size > 0 && callout('warn', tf('检测到 {n} 个 MCP ID 已存在，默认未勾选。勾选表示明确覆盖现有配置。', { n: conflicts.size })),
          h('div', { class: 'import-list' }, entries.map(entry => h('label', { class: 'import-item' + (selected.has(entry.name) ? ' on' : '') },
            h('input', { type: 'checkbox', checked: selected.has(entry.name), onchange: (event) => {
              if (event.target.checked) selected.add(entry.name); else selected.delete(entry.name)
              event.target.closest('.import-item').classList.toggle('on', event.target.checked)
              save.disabled = selected.size === 0
              save.textContent = tf('导入 {n} 个 MCP', { n: selected.size })
            } }),
            h('div', { class: 'import-item-main' },
              h('div', { class: 'title-line' }, h('span', { class: 'cell-title mono' }, entry.name), badge(TRANSPORT_LABEL[entry.config.transport], 'plain'), conflicts.has(entry.name) && badge(t('将覆盖已有'), 'warn')),
              h('div', { class: 'cell-sub mono' }, endpointSummary(entry.config)))))),
          field(t('下发方式'), distHost),
        ],
        actions: [button(t('取消'), { onclick: () => close() }), save],
      }
    },
  })
}

function mcpDialog(ctx, { item, preset, pasted } = {}) {
  const srcConfig = item?.config ?? pasted?.config ?? preset?.config ?? { transport: 'streamable-http', url: '' }
  const creating = item === undefined
  const draft = {
    id: item?.id ?? pasted?.name ?? preset?.id ?? '',
    title: item?.title ?? pasted?.title ?? preset?.title ?? '',
    description: item?.description ?? pasted?.description ?? loc(preset?.description) ?? '',
    distribution: item?.distribution ?? 'everyone',
    transport: srcConfig.transport ?? 'streamable-http',
    url: srcConfig.url ?? '',
    headersText: kvToText(srcConfig.headers),
    command: srcConfig.command ?? '',
    argsText: (srcConfig.args ?? []).join('\n'),
    envText: kvToText(srcConfig.env),
    cwd: srcConfig.cwd ?? '',
    enabled: srcConfig.enabled !== false,
    proxy: item?.proxy === true,
  }
  const pristine = JSON.stringify(draft)

  return openDialog({
    title: creating ? (preset ? tf('添加 {name}', { name: preset.title }) : t('添加 MCP 服务')) : tf('编辑 MCP / {name}', { name: item.title }),
    wide: true,
    isDirty: () => JSON.stringify(draft) !== pristine,
    build: (close) => {
      const host = h('div')
      const idError = h('div', { class: 'error', role: 'alert' })
      const urlError = h('div', { class: 'error', role: 'alert' })
      const cmdError = h('div', { class: 'error', role: 'alert' })
      let idInput = null
      let urlInput = null
      let cmdInput = null
      const save = button(creating ? t('添加') : t('保存'), { kind: 'primary', onclick: () => busy(save, async () => {
        const id = draft.id.trim()
        let firstInvalid = null
        if (setFieldError(idInput, idError, !MCP_ID.test(id) ? t('MCP ID 仅支持字母、数字、下划线和连字符（1–32 位）') : '')) firstInvalid ??= idInput
        if (draft.transport === 'streamable-http') {
          if (setFieldError(urlInput, urlError, !/^https?:\/\/[^\s#]+$/i.test(draft.url.trim()) ? t('请填写以 http:// 或 https:// 开头的服务地址') : '')) firstInvalid ??= urlInput
        } else if (setFieldError(cmdInput, cmdError, draft.command.trim() === '' ? t('请填写启动命令') : '')) {
          firstInvalid ??= cmdInput
        }
        if (firstInvalid) { firstInvalid.focus(); return }
        if (creating) {
          const existing = await api('GET', '/admin/api/mcps/' + encodeURIComponent(id)).catch((error) => {
            if (error.status === 404) return null
            throw error
          })
          if (existing !== null) {
            setFieldError(idInput, idError, tf('MCP ID「{id}」已存在，请换一个 ID 或在列表编辑', { id }))
            idInput?.focus()
            return
          }
        }
        const headers = textToKv(draft.headersText)
        const env = textToKv(draft.envText)
        const args = draft.argsText.split(/\r?\n/).map(s => s.trim()).filter(Boolean)
        const config = draft.transport === 'streamable-http'
          ? { name: id, transport: 'streamable-http', url: draft.url.trim(), ...Object.keys(headers).length > 0 && { headers }, enabled: draft.enabled }
          : { name: id, transport: 'stdio', command: draft.command.trim(), ...args.length > 0 && { args }, ...Object.keys(env).length > 0 && { env }, ...draft.cwd.trim() && { cwd: draft.cwd.trim() }, enabled: draft.enabled }
        await api('PUT', '/admin/api/mcps/' + encodeURIComponent(id), {
          title: draft.title.trim() || id,
          description: draft.description,
          distribution: draft.distribution,
          proxy: draft.transport === 'streamable-http' && draft.proxy,
          config,
        })
        toast(creating
          ? (draft.distribution === 'everyone' ? t('已添加 MCP，在线员工端几秒内自动同步') : t('已添加 MCP 服务'))
          : t('已保存 MCP 服务'))
        close(true)
        ctx.refresh()
      }) })

      const draw = () => {
        idInput = h('input', { value: draft.id, class: 'mono', disabled: !creating, placeholder: 'context7', oninput: (e) => { draft.id = e.target.value; setFieldError(idInput, idError, '') } })
        urlInput = h('input', { value: draft.url, class: 'mono', placeholder: 'https://mcp.example.com/mcp', oninput: (e) => { draft.url = e.target.value; setFieldError(urlInput, urlError, '') } })
        cmdInput = h('input', { value: draft.command, class: 'mono', placeholder: 'npx', oninput: (e) => { draft.command = e.target.value; setFieldError(cmdInput, cmdError, '') } })
        host.replaceChildren(...[
          h('div', { class: 'field-row' },
            field(t('名称'), h('input', { value: draft.title, placeholder: 'Context7', oninput: (e) => { draft.title = e.target.value } })),
            field('MCP ID', idInput, creating ? t('字母、数字、下划线或连字符，创建后不可修改') : null, idError)),
          field(t('简介'), h('input', { value: draft.description, placeholder: t('一句话说明用途'), oninput: (e) => { draft.description = e.target.value } })),
          field(t('传输协议'), select([['streamable-http', t('Streamable HTTP（远程服务）')], ['stdio', t('Stdio（本地命令）')]], draft.transport, (v) => { draft.transport = v; if (v === 'stdio') draft.proxy = false; draw() }, t('传输协议'))),
          draft.transport === 'streamable-http' && [
            field(t('服务地址'), urlInput, null, urlError),
            field(t('请求头（可选）'), h('textarea', { rows: 2, class: 'mono', value: draft.headersText, placeholder: 'Authorization=Bearer sk-…', oninput: (e) => { draft.headersText = e.target.value } }), t('每行一条，格式为 Header=Value；密钥保存后只显示掩码，留作掩码表示不修改')),
            field(t('网关代理'), h('label', { class: 'check' + (draft.proxy ? ' on' : '') },
              h('input', {
                type: 'checkbox',
                checked: draft.proxy,
                disabled: ctx.me.gateway !== 'direct',
                onchange: (e) => { draft.proxy = e.target.checked; draw() },
              }),
              h('div', {},
                h('div', { class: 'check-title' }, t('经内置网关代理（隐藏密钥并统计用量）')),
                h('div', { class: 'check-desc' }, t('开启后，上游地址和 API Key 仅保存在服务端，员工端改用个人网关 Key 经服务端转发，支持实时权限校验、次数额度与用量统计')))),
            ctx.me.gateway !== 'direct' ? t('仅内置网关模式（DSH_GATEWAY=direct）支持 MCP 网关代理') : null),
          ],
          draft.transport === 'stdio' && [
            h('div', { class: 'field-row' },
              field(t('启动命令'), cmdInput, null, cmdError),
              field(t('工作目录（可选）'), h('input', { value: draft.cwd, class: 'mono', placeholder: t('默认工作区'), oninput: (e) => { draft.cwd = e.target.value } }))),
            field(t('启动参数（每行一个）'), h('textarea', { rows: 3, class: 'mono', value: draft.argsText, placeholder: '-y\n@playwright/mcp@0.0.86', oninput: (e) => { draft.argsText = e.target.value } })),
            field(t('环境变量（可选）'), h('textarea', { rows: 2, class: 'mono', value: draft.envText, placeholder: 'API_KEY=…', oninput: (e) => { draft.envText = e.target.value } }), t('每行一条，格式为 KEY=VALUE；密钥保存后只显示掩码，留作掩码表示不修改')),
          ],
          field(t('运行状态'), select([['true', t('启用')], ['false', t('禁用（保留配置）')]], String(draft.enabled), (v) => { draft.enabled = v === 'true' }, t('运行状态')), t('禁用可用于暂时下线，或覆盖同名上游配置')),
          field(t('下发方式'), h('div', { class: 'checks two' }, Object.entries(DISTRIBUTION).map(([value, info]) => h('label', { class: 'check' + (draft.distribution === value ? ' on' : '') },
            h('input', { type: 'radio', name: 'mcp-dist', checked: draft.distribution === value, onchange: () => { draft.distribution = value; draw() } }),
            h('div', {}, h('div', { class: 'check-title' }, info.label), h('div', { class: 'check-desc' }, info.help)))))),
        ].flat().filter(Boolean))
      }
      draw()
      return { body: host, actions: [button(t('取消'), { onclick: () => close() }), save] }
    },
  })
}
