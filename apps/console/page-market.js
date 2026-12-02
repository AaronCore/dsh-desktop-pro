// Plugin market: plugins IT has reviewed for employees' Discover page, blocked plugins, and the public indexes they come from.
import { lang, t, tf } from './i18n.js'
import { api } from './api.js'
import { addResourceToProfileDialog, installSpec } from './page-profiles.js'
import { full } from './format.js'
import { badge, busy, button, callout, cardGrid, confirmAction, empty, field, h, icon, openDialog, pageHead, panel, resourceCard, searchBox, select, setFieldError, tabs, timeCell, toast } from './ui.js'

/** The community index this client offers to personal users. */
const COMMUNITY_INDEX = 'https://bruc3van.com/dsh-plugins/index.json'

/** One language of an index's LocalizedText. */
export function loc(value) {
  if (value === undefined || value === null) return ''
  if (typeof value === 'string') return value
  return (lang === 'en' ? value.en : value.zh ?? value['zh-cn'] ?? value['zh-hans']) ?? value.en ?? Object.values(value)[0] ?? ''
}

/** An inline icon, or a letter: remote images would tell third parties who is browsing. */
function pluginIcon(plugin) {
  if (typeof plugin.icon === 'string' && plugin.icon.startsWith('data:image/')) return h('img', { class: 'plugin-icon', src: plugin.icon, alt: '' })
  const letter = (loc(plugin.title) || plugin.name.replace(/^@[^/]+\//, '')).trim().slice(0, 1).toUpperCase()
  return h('span', { class: 'plugin-icon letter', 'aria-hidden': 'true' }, letter)
}

function pluginTitle(plugin, ...extra) {
  return h('div', { class: 'plugin-cell' }, pluginIcon(plugin), h('div', { class: 'plugin-text' },
    h('div', { class: 'title-line' }, h('span', { class: 'cell-title' }, loc(plugin.title) || plugin.name), extra),
    h('div', { class: 'cell-sub mono' }, plugin.name)))
}

function sourceText(version) {
  if (version === undefined) return ''
  if (version.source.type === 'git') return 'Git / ' + version.source.commit.slice(0, 7)
  return version.source.registry ? 'npm / ' + new URL(version.source.registry).host : 'npm'
}

export async function render(ctx, section = 'approved') {
  const [market, users, profiles] = await Promise.all([api('GET', '/admin/api/market'), api('GET', '/admin/api/users'), api('GET', '/admin/api/profiles')])
  const writable = ctx.canWrite()
  const people = new Map(users.map(user => [user.id, user.name]))
  const reviewer = (id) => (id === 'bootstrap' ? t('初始管理员') : people.get(id) ?? id ?? '—')
  const approved = market.plugins.filter(plugin => plugin.status === 'approved')
  const blocked = market.plugins.filter(plugin => plugin.status === 'blocked')
  const sourceName = new Map(market.sources.map(source => [source.id, loc(source.title) || source.url]))
  const requiredBy = new Map()
  for (const profile of profiles) {
    for (const req of profile.spec?.plugins?.required ?? []) {
      if (!requiredBy.has(req.name)) requiredBy.set(req.name, [])
      requiredBy.get(req.name).push(profile)
    }
  }
  const pushToProfile = (plugin) => addResourceToProfileDialog(ctx, {
    title: tf('将「{name}」设为场景包必装', { name: loc(plugin.title) || plugin.name }),
    summary: t('已上架插件默认供员工在发现页自选；加入场景包后会按当前审核版本自动强制安装到对应成员设备。'),
    note: 'require plugin ' + plugin.name + '@' + plugin.version.version,
    alreadyIn: spec => (spec.plugins?.required ?? []).some(item => item.name === plugin.name),
    apply: spec => {
      spec.plugins ??= {}
      const list = (spec.plugins.required ?? []).filter(item => item.name !== plugin.name)
      list.push({ name: plugin.name, spec: installSpec(plugin) })
      spec.plugins.required = list
    },
    createExtra: { summary: tf('将自动设为必装插件：{name} {v}', { name: loc(plugin.title) || plugin.name, v: plugin.version.version }) },
  })

  const feature = (plugin, node) => busy(node, async () => {
    await api('PATCH', '/admin/api/market/plugins/' + encodeURIComponent(plugin.name), { featured: !plugin.featured })
    toast(plugin.featured ? t('已取消推荐') : t('已设为推荐'))
    ctx.refresh()
  })
  const remove = async (plugin, node) => {
    const unblock = plugin.status === 'blocked'
    await busy(node, async () => {
      await api('DELETE', '/admin/api/market/plugins/' + encodeURIComponent(plugin.name))
      toast(unblock ? t('已解除禁用') : t('已下架，已安装员工不受影响'))
      ctx.refresh()
    })
  }
  const changeVersion = (plugin) => plugin.sourceId !== null && sourceName.has(plugin.sourceId)
    ? browseDialog(ctx, market, plugin.sourceId, plugin.name)
    : manualDialog(ctx, plugin)

  const views = {
    approved: panel({
      actions: approved.length > 0 ? [h('a', { class: 'btn small ghost', href: '/admin/api/market/index', target: '_blank', rel: 'noopener' }, t('预览索引'))] : [],
      title: approved.length > 0 ? t('已上架插件') : undefined,
      body: cardGrid(approved, plugin => resourceCard({
        leading: pluginIcon(plugin),
        title: loc(plugin.title) || plugin.name,
        titleExtras: [plugin.featured && badge(t('推荐'), 'plain'), plugin.category && badge(loc(plugin.category.title), 'plain')],
        subtitle: h('span', { class: 'mono' }, plugin.name),
        description: loc(plugin.description),
        meta: [
          { label: t('版本'), value: [h('span', { class: 'num' }, plugin.version?.version ?? '—'), plugin.version ? ' / ' + sourceText(plugin.version) : null] },
          { label: t('来源'), value: plugin.sourceId === null ? t('手动添加') : sourceName.get(plugin.sourceId) ?? t('来源已删除') },
          { label: t('必装场景包'), value: (requiredBy.get(plugin.name)?.length ?? 0) === 0
            ? t('仅发现页自选')
            : requiredBy.get(plugin.name).map((profile, index) => [index > 0 && '、', h('a', { href: '#/profiles/' + profile.id }, profile.name)]) },
        ],
        actions: writable ? [
          plugin.version && button(t('加入场景包'), { kind: 'small ghost', onclick: () => pushToProfile(plugin) }),
          h('span', { title: plugin.featured ? t('取消后回到普通顺序，员工仍能自行安装') : t('排在发现页「公司精选插件」的最前面，不影响能否安装') },
            button(plugin.featured ? t('取消推荐') : t('推荐'), { kind: 'small ghost', onclick: (event) => feature(plugin, event.currentTarget) })),
          button(t('编辑版本'), { kind: 'small ghost', onclick: () => changeVersion(plugin) }),
          button(t('下架'), { kind: 'small ghost', onclick: (event) => remove(plugin, event.currentTarget) }),
        ].filter(Boolean) : [],
      }), { emptyState: empty({
        iconName: 'store', title: t('暂无已上架插件'),
        text: market.sources.length === 0 ? t('添加插件来源以挑选审核，或手动添加企业内部插件') : t('从来源中挑选审核通过的插件上架'),
        action: writable && (market.sources.length === 0
          ? button(t('添加来源'), { kind: 'primary', iconName: 'plus', onclick: () => sourceDialog(ctx) })
          : button(t('从来源挑选'), { kind: 'primary', iconName: 'search', onclick: () => browseDialog(ctx, market) })),
      }) }),
    }),
    blocked: panel({
      description: t('全员自动卸载并禁止安装'),
      body: cardGrid(blocked, plugin => resourceCard({
        leading: pluginIcon(plugin),
        title: loc(plugin.title) || plugin.name,
        subtitle: h('span', { class: 'mono' }, plugin.name),
        description: loc(plugin.description),
        meta: [
          { label: t('操作人'), value: reviewer(plugin.reviewedBy) },
          { label: t('时间'), value: timeCell(plugin.reviewedAt) },
          { label: t('原因'), value: plugin.note ?? '—', wide: true },
        ],
        actions: writable ? [button(t('解除禁用'), { kind: 'small ghost', onclick: (event) => remove(plugin, event.currentTarget) })] : [],
      }), { emptyState: empty({ iconName: 'check', title: t('暂无禁用插件') }) }),
    }),
    sources: panel({
      description: t('管理员从中挑选并审核上架插件，员工仅见已上架项'),
      actions: writable && market.sources.length > 0 ? [button(t('添加来源'), { kind: 'small', iconName: 'plus', onclick: () => sourceDialog(ctx) })] : [],
      body: cardGrid(market.sources, source => resourceCard({
        leading: h('span', { class: 'plugin-icon letter' }, icon('book')),
        title: loc(source.title) || source.url,
        subtitle: h('span', { class: 'mono' }, source.url),
        description: loc(source.description),
        meta: [
          { label: t('插件数'), value: tf('{n} 个', { n: full(source.pluginCount) }) },
          { label: t('上次读取'), value: timeCell(source.fetchedAt) },
          ...(source.error ? [{ label: t('状态'), value: tf('上次刷新失败：{reason}', { reason: source.error }), wide: true }] : []),
        ],
        actions: [
          button(t('挑选插件'), { kind: 'small ghost', onclick: () => browseDialog(ctx, market, source.id) }),
          writable && button(t('刷新'), { kind: 'small ghost', onclick: (event) => busy(event.currentTarget, async () => {
            const result = await api('POST', '/admin/api/market/sources/' + encodeURIComponent(source.id) + '/refresh')
            if (result.error) toast(tf('刷新失败：{reason}', { reason: result.error }), 'bad'); else toast(tf('已刷新，共 {n} 个插件', { n: result.pluginCount }))
            ctx.refresh()
          }) }),
          writable && button(t('删除'), { kind: 'small ghost', onclick: async () => {
            if (!await confirmAction({ title: tf('删除来源 {name}', { name: loc(source.title) || source.url }), text: t('删除后不能再从它挑选插件，已上架的插件不受影响'), confirmLabel: t('删除') })) return
            await busy(null, async () => { await api('DELETE', '/admin/api/market/sources/' + encodeURIComponent(source.id)); toast(t('已删除来源')); ctx.refresh() })
          } }),
        ],
      }), { emptyState: empty({ iconName: 'book', title: t('暂无来源'), text: t('添加公开插件索引，如 DSH 社区精选'), action: writable && button(t('添加来源'), { kind: 'primary', iconName: 'plus', onclick: () => sourceDialog(ctx) }) }) }),
    }),
  }

  const showHeaderBrowse = market.sources.length > 0 && !(section === 'approved' && approved.length === 0) && !(section === 'sources' && market.sources.length === 0)
  ctx.render([{ label: t('插件市场') }], [
    pageHead({
      title: t('插件市场'),
      actions: writable ? [
        button(t('禁用插件'), { iconName: 'ban', onclick: () => blockDialog(ctx) }),
        button(t('手动添加'), { iconName: 'plus', onclick: () => manualDialog(ctx) }),
        showHeaderBrowse && button(t('从来源挑选'), { kind: 'primary', iconName: 'search', onclick: () => browseDialog(ctx, market) }),
      ].filter(Boolean) : [],
    }),
    tabs([
      { id: 'approved', href: '#/market', label: t('已上架'), count: approved.length },
      { id: 'blocked', href: '#/market/blocked', label: t('已禁用'), count: blocked.length },
      { id: 'sources', href: '#/market/sources', label: t('来源'), count: market.sources.length },
    ], section),
    views[section] ?? views.approved,
  ])
}

function sourceDialog(ctx) {
  const draft = { url: '' }
  return openDialog({
    title: t('添加来源'),
    isDirty: () => draft.url.trim() !== '',
    build: (close) => {
      const error = h('div', { class: 'error', role: 'alert' })
      const input = h('input', { type: 'url', placeholder: 'https://example.com/index.json', oninput: (event) => { draft.url = event.target.value; setFieldError(input, error, '') } })
      const save = button(t('添加'), { kind: 'primary', onclick: () => busy(save, async () => {
        const url = draft.url.trim()
        if (setFieldError(input, error, !/^https?:\/\/[^\s#]+$/i.test(url) ? t('请填写以 http:// 或 https:// 开头的索引地址') : '')) {
          input.focus()
          return
        }
        const source = await api('POST', '/admin/api/market/sources', { url })
        toast(tf('已添加来源，共 {n} 个插件', { n: source.pluginCount }))
        close(true)
        location.hash = '#/market/sources'
        ctx.refresh()
      }) })
      return {
        body: [
          field(t('索引地址'), input, t('DSH 发现页使用的插件索引 JSON 地址，服务端读取后供管理员挑选'), error),
          h('div', { class: 'suggest' }, h('span', { class: 'muted' }, t('常用：')), button(t('DSH 社区精选'), { kind: 'small', onclick: () => { input.value = COMMUNITY_INDEX; draft.url = COMMUNITY_INDEX; setFieldError(input, error, '') } })),
        ],
        actions: [button(t('取消'), { onclick: () => close() }), save],
      }
    },
  })
}

/** Search a source and pick a version to approve; `focus` opens one plugin directly. */
function browseDialog(ctx, market, sourceId = market.sources[0]?.id, focus) {
  const state = { sourceId, query: focus ?? '', offset: 0, entries: [], total: 0, seq: 0 }
  return openDialog({
    title: t('从来源挑选插件'),
    wide: true,
    build: (close) => {
      const list = h('div', { class: 'pick-list' })
      const more = h('div', { class: 'panel-more' })
      const load = async (append) => {
        const seq = ++state.seq
        const page = await api('GET', '/admin/api/market/sources/' + encodeURIComponent(state.sourceId) + '/plugins?q=' + encodeURIComponent(state.query) + '&offset=' + String(state.offset))
        if (seq !== state.seq) return
        state.entries = append ? [...state.entries, ...page.entries] : page.entries
        state.total = page.total
        draw()
      }
      const draw = () => {
        list.replaceChildren(...(state.entries.length === 0
          ? [empty({ iconName: 'search', title: t('没有找到插件'), text: t('换个关键词试试。') })]
          : state.entries.map(entry => pickRow(entry))))
        more.replaceChildren(...(state.entries.length < state.total ? [button(tf('再加载 20 个（共 {n} 个）', { n: state.total }), { kind: 'small', onclick: () => { state.offset = state.entries.length; void busy(null, () => load(true)) } })] : []))
      }
      const pickRow = (entry) => {
        const chosen = { version: entry.versions.find(item => !item.version.includes('-'))?.version ?? entry.versions[0].version }
        const status = entry.company?.status === 'approved' ? badge(tf('已上架 {v}', { v: entry.company.version }), 'ok') : entry.company?.status === 'blocked' ? badge(t('已禁用'), 'bad') : null
        return h('div', { class: 'pick-row' },
          pluginTitle(entry, status, entry.category && badge(loc(entry.category.title), 'plain')),
          h('p', { class: 'pick-desc' }, loc(entry.description) || h('span', { class: 'faint' }, t('没有介绍'))),
          h('div', { class: 'pick-meta' },
            entry.author && h('span', {}, entry.author),
            entry.repository && h('a', { href: entry.repository.url, target: '_blank', rel: 'noopener noreferrer' }, t('源码')),
            entry.homepage && h('a', { href: entry.homepage, target: '_blank', rel: 'noopener noreferrer' }, t('主页'))),
          ctx.canWrite() && h('div', { class: 'pick-actions' },
            select(entry.versions.map(item => [item.version, item.version + ' / ' + new Date(item.publishTimestamp * 1000).toLocaleDateString(lang === 'en' ? 'en' : 'zh-CN') + (item.engines.dsh ? ' / dsh ' + item.engines.dsh : '')]), chosen.version, (value) => { chosen.version = value }, t('版本')),
            button(entry.company?.status === 'approved' ? t('换成这个版本') : t('上架'), { kind: 'small primary', onclick: async () => {
              const done = await approveDialog(ctx, { sourceId: state.sourceId, entry, version: chosen.version })
              if (done) { close(true); ctx.refresh() }
            } })))
      }
      const sources = market.sources.length > 1 && select(market.sources.map(source => [source.id, loc(source.title) || source.url]), state.sourceId, (value) => { state.sourceId = value; state.offset = 0; void busy(null, () => load(false)) }, t('来源'))
      let timer
      const search = searchBox(t('搜索名称、介绍、作者或关键词'), (value) => {
        clearTimeout(timer)
        timer = setTimeout(() => { state.query = value; state.offset = 0; void busy(null, () => load(false)) }, 250)
      }, state.query)
      void busy(null, () => load(false))
      return { body: [h('div', { class: 'filters' }, search, sources), list, more], actions: [button(t('关闭'), { onclick: () => close() })] }
    },
  })
}

function approveDialog(ctx, { sourceId, entry, version }) {
  const draft = { note: '', featured: false }
  const picked = entry.versions.find(item => item.version === version)
  return openDialog({
    title: tf('上架 {name}', { name: loc(entry.title) || entry.name }),
    isDirty: () => draft.note.trim() !== '' || draft.featured,
    build: (close) => {
      const save = button(t('上架'), { kind: 'primary', onclick: () => busy(save, async () => {
        await api('POST', '/admin/api/market/plugins', { sourceId, name: entry.name, version, note: draft.note, featured: draft.featured })
        toast(tf('已上架 {name} {v}', { name: loc(entry.title) || entry.name, v: version }))
        close(true)
      }) })
      return {
        body: [
          h('dl', { class: 'props' },
            h('dt', {}, t('插件')), h('dd', { class: 'mono' }, entry.name),
            h('dt', {}, t('版本')), h('dd', { class: 'num' }, version),
            h('dt', {}, t('安装来源')), h('dd', {}, picked?.source.type === 'git' ? h('span', { class: 'mono' }, picked.source.url + ' @ ' + picked.source.commit.slice(0, 12)) : sourceText(picked)),
            picked?.engines.dsh && [h('dt', {}, t('需要 DSH')), h('dd', { class: 'num' }, picked.engines.dsh)]),
          field(t('审核备注'), h('textarea', { rows: '3', placeholder: t('例如：已检查源码，不访问外网；仅限内部数据'), oninput: (event) => { draft.note = event.target.value } }), t('仅记入审计日志，员工不可见')),
          h('label', { class: 'check' }, h('input', { type: 'checkbox', onchange: (event) => { draft.featured = event.target.checked } }), t('设为公司推荐，置顶于发现页')),
        ],
        actions: [button(t('取消'), { onclick: () => close() }), save],
      }
    },
  })
}

/** An internal plugin no public index lists, or a new version of one added by hand. */
function manualDialog(ctx, plugin) {
  const source = plugin?.version?.source
  const draft = {
    name: plugin?.name ?? '', version: '', type: source?.type ?? 'npm', registry: source?.type === 'npm' ? source.registry ?? '' : '',
    url: source?.type === 'git' ? source.url : '', commit: '', path: source?.type === 'git' ? source.path ?? '' : '',
    title: loc(plugin?.title), description: loc(plugin?.description), homepage: plugin?.homepage ?? '', note: '', featured: plugin?.featured ?? false,
  }
  const pristine = JSON.stringify(draft)
  return openDialog({
    title: plugin ? tf('编辑版本：{name}', { name: loc(plugin.title) || plugin.name }) : t('手动添加插件'),
    wide: true,
    isDirty: () => JSON.stringify(draft) !== pristine,
    build: (close) => {
      const host = h('div')
      const nameError = h('div', { class: 'error', role: 'alert' })
      const versionError = h('div', { class: 'error', role: 'alert' })
      const urlError = h('div', { class: 'error', role: 'alert' })
      const commitError = h('div', { class: 'error', role: 'alert' })
      const inputs = {}
      const input = (key, attrs = {}, errNode = null) => {
        const el = h('input', { value: draft[key], oninput: (event) => { draft[key] = event.target.value; if (errNode) setFieldError(el, errNode, '') }, ...attrs })
        inputs[key] = el
        return el
      }
      const save = button(t('上架'), { kind: 'primary', onclick: () => busy(save, async () => {
        let firstInvalid = null
        if (setFieldError(inputs.name, nameError, draft.name.trim() === '' ? t('请填写包名') : '')) firstInvalid ??= inputs.name
        if (setFieldError(inputs.version, versionError, !/^\d+\.\d+\.\d+(-[\w.-]+)?$/.test(draft.version.trim()) ? t('请填写精确版本号，例如 1.0.0') : '')) firstInvalid ??= inputs.version
        if (draft.type === 'git') {
          if (setFieldError(inputs.url, urlError, !/^https:\/\/[^\s#]+$/i.test(draft.url.trim()) ? t('请填写 https:// 开头的仓库地址') : '')) firstInvalid ??= inputs.url
          if (setFieldError(inputs.commit, commitError, !/^[0-9a-f]{40}$/i.test(draft.commit.trim()) ? t('请填写 40 位提交哈希') : '')) firstInvalid ??= inputs.commit
        }
        if (firstInvalid) { firstInvalid.focus(); return }
        await api('POST', '/admin/api/market/plugins', {
          name: draft.name.trim(), version: draft.version.trim(),
          source: draft.type === 'git'
            ? { type: 'git', url: draft.url.trim(), commit: draft.commit.trim().toLowerCase(), ...draft.path.trim() && { path: draft.path.trim() } }
            : { type: 'npm', ...draft.registry.trim() && { registry: draft.registry.trim() } },
          title: draft.title, description: draft.description, homepage: draft.homepage.trim(), note: draft.note, featured: draft.featured,
        })
        toast(t('已上架'))
        close(true)
        ctx.refresh()
      }) })
      const draw = () => host.replaceChildren(...[
        h('div', { class: 'field-row' },
          field(t('包名'), input('name', { class: 'mono', placeholder: '@acme/dsh-crm', disabled: plugin !== undefined }, nameError), null, nameError),
          field(t('版本'), input('version', { class: 'mono', placeholder: '1.0.0' }, versionError), t('精确版本号，不能写范围'), versionError)),
        h('div', { class: 'field-row' },
          field(t('安装来源'), select([['npm', t('npm 仓库')], ['git', t('Git 仓库')]], draft.type, (value) => { draft.type = value; draw() }, t('安装来源'))),
          draft.type === 'npm'
            ? field(t('npm 仓库地址'), input('registry', { class: 'mono', placeholder: 'https://npm.example.com/' }), t('留空使用客户端默认源'))
            : field(t('仓库地址'), input('url', { class: 'mono', placeholder: 'https://git.example.com/team/plugin' }, urlError), t('仅支持 https'), urlError)),
        draft.type === 'git' && h('div', { class: 'field-row' },
          field(t('提交'), input('commit', { class: 'mono', placeholder: t('40 位提交哈希') }, commitError), t('固定到指定提交，后续改动不会自动同步'), commitError),
          field(t('子目录'), input('path', { class: 'mono', placeholder: 'packages/plugin' }), t('插件不在仓库根目录时填写'))),
        h('div', { class: 'field-row' },
          field(t('显示名称'), input('title')),
          field(t('主页'), input('homepage', { placeholder: 'https://' }))),
        h('div', { class: 'field-row' },
          field(t('介绍'), h('textarea', { rows: '2', value: draft.description, oninput: (event) => { draft.description = event.target.value } })),
          field(t('审核备注'), h('textarea', { rows: '2', value: draft.note, oninput: (event) => { draft.note = event.target.value } }))),
        h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: draft.featured, onchange: (event) => { draft.featured = event.target.checked } }), t('设为公司推荐，置顶于发现页')),
      ].filter(Boolean))
      draw()
      return { body: host, actions: [button(t('取消'), { onclick: () => close() }), save] }
    },
  })
}

function blockDialog(ctx) {
  const draft = { name: '', note: '' }
  return openDialog({
    title: t('禁用插件'),
    isDirty: () => draft.name.trim() !== '' || draft.note.trim() !== '',
    build: (close) => {
      const nameError = h('div', { class: 'error', role: 'alert' })
      const nameInput = h('input', { class: 'mono', placeholder: 'some-plugin', oninput: (event) => { draft.name = event.target.value; setFieldError(nameInput, nameError, '') } })
      const save = button(t('禁用'), { kind: 'danger-outline', onclick: () => busy(save, async () => {
        if (setFieldError(nameInput, nameError, draft.name.trim() === '' ? t('请填写要禁用的插件包名') : '')) {
          nameInput.focus()
          return
        }
        await api('POST', '/admin/api/market/blocked', { name: draft.name.trim(), note: draft.note })
        toast(tf('已禁用 {name}', { name: draft.name.trim() }))
        close(true)
        location.hash = '#/market/blocked'
        ctx.refresh()
      }) })
      return {
        body: [
          callout('warn', t('禁用后，员工电脑下次同步时将卸载该插件并禁止再安装，已上架的同名插件也会下架')),
          field(t('包名'), nameInput, t('插件的 npm 包名，与员工电脑中列出的包名一致'), nameError),
          field(t('原因'), h('textarea', { rows: '2', placeholder: t('例如：会把文件上传到第三方服务'), oninput: (event) => { draft.note = event.target.value } })),
        ],
        actions: [button(t('取消'), { onclick: () => close() }), save],
      }
    },
  })
}

