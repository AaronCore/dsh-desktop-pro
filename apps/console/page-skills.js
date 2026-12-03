// Skill library: the organisation's skills, installed for everyone or chosen by each person in the client.
import { lang, t, tf } from './i18n.js'
import { api } from './api.js'
import { addResourceToProfileDialog } from './page-profiles.js'
import { full } from './format.js'
import { badge, busy, button, cardGrid, confirmAction, empty, field, h, icon, openDialog, pageHead, panel, resourceCard, setFieldError, timeCell, toast } from './ui.js'

export const DISTRIBUTION = {
  profile: { label: t('仅场景包下发'), help: t('作为中央仓库保存，仅对引用了该 Skill 的场景包生效，修改后自动联动更新') },
  everyone: { label: t('所有人'), help: t('每位员工的电脑自动安装，员工不可移除') },
  optional: { label: t('员工自选'), help: t('员工在客户端「设置 → 公司 Skill」中按需安装') },
}

const SKILL_ID = /^[a-z0-9][a-z0-9._-]{0,63}$/

function starter(id, title) {
  return lang === 'en'
    ? '---\nname: ' + id + '\ndescription: One sentence on when to use this skill\n---\n\n# ' + title + '\n\n'
    : '---\nname: ' + id + '\ndescription: 一句话说明什么时候用它\n---\n\n# ' + title + '\n\n'
}

function pushSkillToProfile(ctx, skill) {
  return addResourceToProfileDialog(ctx, {
    title: tf('将 Skill「{name}」加入场景包', { name: skill.title }),
    summary: t('按部门或岗位定向强制下发此 Skill（含附带参考文件），后续在 Skill 库修改会自动同步；若希望所有员工自动安装，直接设为「所有人」即可。'),
    note: 'add skill ' + skill.id,
    alreadyIn: spec => (spec.skillLibrary ?? []).includes(skill.id) || (spec.skills ?? []).some(item => item.name === skill.id),
    apply: spec => {
      spec.skillLibrary = [...new Set([...(spec.skillLibrary ?? []), skill.id])]
    },
    createExtra: { summary: tf('将自动引用 Skill「{name}」', { name: skill.title }), apply: spec => { spec.skillLibrary = [skill.id] } },
  })
}

export async function renderList(ctx) {
  const [skills, profiles] = await Promise.all([api('GET', '/admin/api/skills'), api('GET', '/admin/api/profiles')])
  const writable = ctx.canWrite()
  const usedIn = new Map()
  for (const profile of profiles) {
    const ids = new Set([
      ...(profile.spec?.skillLibrary ?? []),
      ...(profile.spec?.skills ?? []).map(skill => skill.name),
    ])
    for (const skillId of ids) {
      if (!usedIn.has(skillId)) usedIn.set(skillId, [])
      usedIn.get(skillId).push(profile)
    }
  }

  ctx.render([{ label: t('Skill 库') }], [
    pageHead({
      title: t('Skill 库'),
      actions: writable && skills.length > 0 ? [button(t('新建 Skill'), { kind: 'primary', iconName: 'plus', onclick: () => { location.hash = '#/skills/new' } })] : [],
    }),
    panel({
      body: cardGrid(skills, skill => resourceCard({
        leading: h('span', { class: 'plugin-icon letter' }, icon('book')),
        title: skill.title,
        titleExtras: [badge(DISTRIBUTION[skill.distribution].label, 'plain')],
        subtitle: h('span', { class: 'mono' }, skill.id),
        description: skill.description,
        meta: [
          { label: t('已安装'), value: skill.distribution === 'everyone' ? t('全员') : skill.distribution === 'profile' ? t('按场景包') : tf('{n} 人', { n: full(skill.subscribers) }) },
          { label: t('文件'), value: tf('{n} 个', { n: full(skill.files.length) }) },
          { label: t('场景包'), value: (usedIn.get(skill.id)?.length ?? 0) === 0
            ? '—'
            : usedIn.get(skill.id).map((profile, index) => [index > 0 && '、', h('a', { href: '#/profiles/' + profile.id }, profile.name)]) },
          { label: t('更新'), value: [h('span', { class: 'num' }, 'v' + String(skill.version)), lang === 'en' ? ', ' : '，', timeCell(skill.updatedAt)] },
        ],
        actions: writable ? [button(t('加入场景包'), { kind: 'small ghost', onclick: () => pushSkillToProfile(ctx, skill) })] : [],
        onclick: () => { location.hash = '#/skills/' + encodeURIComponent(skill.id) },
      }), {
        emptyState: empty({ iconName: 'book', title: t('暂无 Skill'), text: t('新建 SKILL.md 并选择全员下发或员工自选'), action: writable && button(t('新建 Skill'), { kind: 'primary', iconName: 'plus', onclick: () => { location.hash = '#/skills/new' } }) }),
      }),
    }),
  ])
}

export async function renderDetail(ctx, rawId) {
  const id = decodeURIComponent(rawId)
  const creating = id === 'new'
  const [skill, users] = await Promise.all([creating ? Promise.resolve(null) : api('GET', '/admin/api/skills/' + encodeURIComponent(id)), api('GET', '/admin/api/users')])
  const writable = ctx.canWrite()
  const people = new Map(users.map(user => [user.id, user.name]))
  const draft = skill
    ? { id: skill.id, title: skill.title, description: skill.description ?? '', distribution: skill.distribution, files: { ...skill.files } }
    : { id: '', title: '', description: '', distribution: 'optional', files: { 'SKILL.md': '' } }
  let current = 'SKILL.md'
  let touchedStarter = !creating
  let idEditedManually = !creating

  const host = h('div')
  const titleError = h('div', { class: 'error', role: 'alert' })
  const idError = h('div', { class: 'error', role: 'alert' })
  let titleInput = null
  let idInput = null
  const changed = () => ctx.setDirty(true)
  const save = button(creating ? t('新建') : t('保存'), { kind: 'primary', disabled: !writable, onclick: () => busy(save, async () => {
    const target = creating ? draft.id.trim() : skill.id
    let firstInvalid = null
    if (setFieldError(titleInput, titleError, draft.title.trim() === '' ? t('请填写名称') : '')) firstInvalid ??= titleInput
    if (creating && setFieldError(idInput, idError, !SKILL_ID.test(target) ? t('Skill ID 只能包含小写字母、数字和 . _ -，且以字母或数字开头') : '')) firstInvalid ??= idInput
    if (firstInvalid) { firstInvalid.focus(); return }
    const saved = await api('PUT', '/admin/api/skills/' + encodeURIComponent(target), { title: draft.title.trim(), description: draft.description, distribution: draft.distribution, files: draft.files })
    ctx.setDirty(false)
    toast(creating
      ? draft.distribution === 'everyone'
        ? t('已新建 Skill，在线员工电脑几秒内同步')
        : draft.distribution === 'profile'
          ? t('已新建 Skill，可在「加入场景包」或场景包扩展页引用下发')
          : t('已新建 Skill，员工可在客户端「设置 → 公司 Skill」中安装')
      : tf('已保存，当前版本 v{n}', { n: saved.version }))
    if (creating) location.hash = '#/skills/' + encodeURIComponent(saved.id)
    else ctx.refresh()
  }) })
  const remove = () => busy(null, async () => {
    const copies = (await api('GET', '/admin/api/profiles')).filter(profile => (profile.spec?.skills ?? []).some(item => item.name === skill.id))
    const text = copies.length > 0
      ? tf('删除后，已通过 Skill 库引用的场景包会自动停止下发；以下场景包中的历史内嵌副本仍会继续下发，请按需单独移除：{profiles}', { profiles: copies.map(profile => profile.name).join('、') })
      : t('删除后，员工电脑及通过 Skill 库引用的场景包将在下次同步时移除该 Skill')
    if (!await confirmAction({ title: tf('删除 Skill {name}', { name: skill.title }), text, confirmLabel: t('删除') })) return
    await api('DELETE', '/admin/api/skills/' + encodeURIComponent(skill.id))
    ctx.setDirty(false)
    toast(t('已删除 Skill'))
    location.hash = '#/skills'
  })
  const addFile = async () => {
    const input = h('input', { autocomplete: 'off', placeholder: 'reference/checklist.md' })
    const error = h('div', { class: 'error', role: 'alert' })
    const path = await openDialog({
      title: t('添加文件'),
      isDirty: () => input.value.trim() !== '',
      build: (close) => {
        const save = button(t('添加'), { kind: 'primary', onclick: () => {
          const value = input.value.trim()
          if (!/^[\w./ -]{1,200}$/.test(value) || value.startsWith('/') || value.split('/').some(part => part === '' || part === '.' || part === '..')) {
            error.textContent = t('文件路径只能是 Skill 目录里的相对路径。')
            input.focus()
            return
          }
          close(value)
        } })
        input.addEventListener('keydown', (event) => { if (event.key === 'Enter') { event.preventDefault(); save.click() } })
        return {
          body: [field(t('文件路径'), input, t('SKILL.md 之外的参考文件，模型需要时会读取；路径相对 Skill 目录。'), error)],
          actions: [button(t('取消'), { onclick: () => close() }), save],
        }
      },
    })
    if (path === undefined) return
    if (Object.hasOwn(draft.files, path)) { current = path; draw(); return }
    draft.files[path] = ''
    current = path
    changed()
    draw()
  }

  /** name/description from the SKILL.md frontmatter, and the first heading for a title. */
  const frontmatter = (content) => {
    const out = {}
    const block = content.match(/^---\r?\n([\s\S]*?)\r?\n---/)
    if (block !== null) {
      for (const line of block[1].split('\n')) {
        const pair = line.match(/^(\w[\w-]*):\s*(.*)$/)
        if (pair) out[pair[1]] = pair[2].trim()
      }
    }
    const heading = content.match(/^#\s+(.+)$/m)
    if (heading !== null) out.heading = heading[1].trim()
    return out
  }

  const importFiles = async (list, asSkillMd = false) => {
    const files = [...list]
    if (files.length === 0) return
    let added = 0
    let importedSkillMd = false
    const skipped = []
    for (const file of files) {
      // Folder picks carry "root/sub/file"; the skill root is that first segment's child.
      const relative = asSkillMd ? 'SKILL.md' : file.webkitRelativePath ? file.webkitRelativePath.split('/').slice(1).join('/') : file.name
      // ASCII-only is the protocol's rule for skill paths (the server refuses
      // anything else), so a Chinese folder name can only be skipped — say so.
      if (relative === '' || !/^[\w./ -]{1,200}$/.test(relative) || relative.split('/').some(part => part === '' || part === '.' || part === '..')) {
        skipped.push((relative === '' ? file.name : relative) + ' ' + t('（路径只能包含字母、数字和 . _ - /，跳过）'))
        continue
      }
      if (file.size > 512 * 1024) { skipped.push(relative + ' ' + t('（超过 512 KB，跳过）')); continue }
      const text = await file.text()
      if (text.includes('\0')) { skipped.push(relative + ' ' + t('（二进制文件，跳过）')); continue }
      // Never drop edits silently: a path already in the editor stays as it is.
      // Exceptions: the untouched starter SKILL.md, and a deliberate single-file
      // SKILL.md import — replacing it is the point of both.
      const deliberateReplace = relative === 'SKILL.md' && (asSkillMd || !touchedStarter)
      if (Object.hasOwn(draft.files, relative) && !deliberateReplace) { skipped.push(relative + ' ' + t('（已存在，跳过）')); continue }
      draft.files[relative] = text
      if (relative === 'SKILL.md') importedSkillMd = true
      added += 1
    }
    if (added === 0) {
      toast(skipped.length === 0
        ? t('没有可导入的文件。Skill 文件必须是文本。')
        : tf('没有导入任何文件，跳过 {m} 个：', { m: skipped.length }) + skipped.slice(0, 3).join('、') + (skipped.length > 3 ? '…' : ''), 'bad')
      return
    }
    if (importedSkillMd) {
      touchedStarter = true
      current = 'SKILL.md'
      // Frontmatter carries the skill's identity: offer it for the fields still empty.
      const meta = frontmatter(draft.files['SKILL.md'])
      if (creating && typeof meta['name'] === 'string' && SKILL_ID.test(meta['name']) && (draft.id.trim() === '' || !SKILL_ID.test(draft.id))) draft.id = meta['name']
      if (draft.title.trim() === '') draft.title = meta['heading'] ?? meta['name'] ?? draft.title
      if (draft.description.trim() === '' && typeof meta['description'] === 'string') draft.description = meta['description'].slice(0, 500)
    } else {
      current = Object.keys(draft.files).sort()[0] ?? current
    }
    changed()
    draw()
    toast(skipped.length === 0 ? tf('已导入 {n} 个文件', { n: added }) : tf('已导入 {n} 个文件，跳过 {m} 个：', { n: added, m: skipped.length }) + skipped.slice(0, 3).join('、') + (skipped.length > 3 ? '…' : ''))
  }

  const pickImport = (directory) => {
    const input = directory
      ? h('input', { type: 'file', multiple: true, webkitdirectory: true, onchange: () => { void importFiles([...input.files ?? []]) } })
      : h('input', { type: 'file', accept: '.md,text/markdown', onchange: () => { void importFiles([...input.files ?? []], true) } })
    input.click()
  }

  /**
   * Until someone edits SKILL.md, keep the starter in step with the ID and title.
   * The visible editor is updated in place: redrawing the form here would detach
   * the input being typed in and drop its focus on every keystroke.
   */
  const syncStarter = () => {
    if (touchedStarter) return
    draft.files['SKILL.md'] = SKILL_ID.test(draft.id) ? starter(draft.id, draft.title || draft.id) : ''
    if (current !== 'SKILL.md') return
    const editor = host.querySelector('textarea.skill')
    if (editor !== null && editor.value !== draft.files['SKILL.md']) editor.value = draft.files['SKILL.md']
  }

  const draw = () => {
    titleInput = h('input', { value: draft.title, disabled: !writable, placeholder: t('例如：周报格式'), oninput: (event) => {
      draft.title = event.target.value
      setFieldError(titleInput, titleError, '')
      if (creating && !idEditedManually) {
        const suggested = draft.title.toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^[^a-z0-9]+|-+$/g, '').slice(0, 64)
        if (SKILL_ID.test(suggested)) {
          draft.id = suggested
          if (idInput) idInput.value = suggested
          setFieldError(idInput, idError, '')
        }
      }
      syncStarter()
      changed()
    } })
    idInput = h('input', { class: 'mono', value: draft.id, disabled: !creating || !writable, placeholder: 'weekly-report', oninput: (event) => {
      idEditedManually = true
      draft.id = event.target.value
      setFieldError(idInput, idError, '')
      syncStarter()
      changed()
    } })
    host.replaceChildren(...[
      panel({
        title: t('基本信息'),
        body: [
          h('div', { class: 'field-row' },
            field(t('名称'), titleInput, null, titleError),
            field('Skill ID', idInput, creating ? t('员工电脑上 Skill 目录名称，创建后不可修改') : null, idError)),
          field(t('一句话介绍'), h('input', { value: draft.description, disabled: !writable, placeholder: t('员工在客户端里看到的说明'), oninput: (event) => { draft.description = event.target.value; changed() } })),
          field(t('下发方式'), h('div', { class: 'checks two' }, Object.entries(DISTRIBUTION).map(([value, item]) => h('label', { class: 'check' + (draft.distribution === value ? ' on' : '') },
            h('input', { type: 'radio', name: 'distribution', value, checked: draft.distribution === value, disabled: !writable, onchange: () => { draft.distribution = value; changed(); draw() } }),
            h('div', {}, h('div', { class: 'check-title' }, item.label), h('div', { class: 'check-desc' }, item.help)))))),
        ],
      }),
      panel({
        title: t('文件'),
        description: t('包含必需的 SKILL.md 及可选参考文件'),
        actions: writable ? [
          button(t('导入文件夹'), { kind: 'small', iconName: 'upload', onclick: () => pickImport(true) }),
          button(t('导入 SKILL.md'), { kind: 'small', iconName: 'upload', onclick: () => pickImport(false) }),
          button(t('添加文件'), { kind: 'small', iconName: 'plus', onclick: addFile }),
        ] : [],
        body: h('div', { class: 'file-editor' },
          h('div', { class: 'file-list', role: 'tablist' }, Object.keys(draft.files).sort((a, b) => (a === 'SKILL.md' ? -1 : b === 'SKILL.md' ? 1 : a.localeCompare(b))).map(path => h('button', {
            type: 'button', role: 'tab', class: 'file-tab' + (path === current ? ' active' : ''), 'aria-selected': path === current ? 'true' : 'false',
            onclick: () => { current = path; draw() },
          }, path))),
          h('div', { class: 'file-body' },
            h('div', { class: 'subsection-head' }, h('span', { class: 'mono' }, current),
              writable && current !== 'SKILL.md' && button(t('删除文件'), { kind: 'small ghost', onclick: () => { draft.files = Object.fromEntries(Object.entries(draft.files).filter(([path]) => path !== current)); current = 'SKILL.md'; changed(); draw() } })),
            h('textarea', { class: 'skill tall', disabled: !writable, spellcheck: 'false', 'aria-label': current, value: draft.files[current] ?? '', placeholder: creating && current === 'SKILL.md' ? t('填写 Skill ID 后会自动生成模板') : '', oninput: (event) => {
              draft.files[current] = event.target.value
              if (current === 'SKILL.md') touchedStarter = true
              changed()
            } }))),
      }),
      skill && skill.distribution === 'optional' && panel({
        title: tf('已安装的员工（{n}）', { n: skill.subscriberIds.length }),
        body: skill.subscriberIds.length === 0
          ? h('p', { class: 'muted' }, t('还没有人安装，员工可在客户端「设置 → 公司 Skill」中查看'))
          : h('div', { class: 'chips' }, skill.subscriberIds.map(userId => h('a', { class: 'chip', href: '#/members/' + encodeURIComponent(userId) }, people.get(userId) ?? userId))),
      }),
      h('div', { class: 'form-actions' }, writable && skill && button(t('删除 Skill'), { kind: 'danger ghost', onclick: remove }), h('span', { class: 'spacer' }),
        skill && h('span', { class: 'faint' }, tf('v{n} 更新于 ', { n: skill.version }), timeCell(skill.updatedAt)), save),
    ].filter(Boolean))
  }
  draw()

  ctx.render([{ label: t('Skill 库'), href: '#/skills' }, { label: creating ? t('新建 Skill') : skill.title }], [
    pageHead({
      title: creating ? t('新建 Skill') : skill.title,
      badges: skill ? [badge(DISTRIBUTION[skill.distribution].label, 'plain')] : [],
      actions: writable && skill ? [button(t('加入场景包'), { iconName: 'layers', onclick: () => pushSkillToProfile(ctx, skill) })] : [],
    }),
    host,
  ])
}
