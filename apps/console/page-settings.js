import { lang, t, tf } from './i18n.js'
import { api } from './api.js'
import { busy, button, callout, copyButton, h, icon, pageHead, panel, tabs, toast } from './ui.js'

const PLATFORMS = {
  macos: {
    label: 'macOS',
    dir: '/Library/Application Support/DSH Desktop Pro',
    steps: [
      t('通过 MDM（Jamf、Kandji、Intune 等）将 enrollment.json 推送至以下目录，或在安装包的 postinstall 脚本中写入'),
      t('该目录仅管理员可写，员工无法修改；客户端下次启动时将自动进入企业模式'),
    ],
    command: (file) => 'sudo mkdir -p "/Library/Application Support/DSH Desktop Pro" && sudo cp ' + file + ' "/Library/Application Support/DSH Desktop Pro/enrollment.json"',
  },
  windows: {
    label: 'Windows',
    dir: '%ProgramData%\\DSH Desktop Pro',
    steps: [
      t('通过 Intune、SCCM 或组策略将 enrollment.json 复制到以下目录'),
      t('普通用户对该目录仅有只读权限；客户端下次启动时将自动进入企业模式'),
    ],
    command: (file) => 'New-Item -ItemType Directory -Force "$env:ProgramData\\DSH Desktop Pro"; Copy-Item ' + file + ' "$env:ProgramData\\DSH Desktop Pro\\enrollment.json"',
  },
  linux: {
    label: 'Linux',
    dir: '/etc/dsh-desktop-pro',
    steps: [
      t('通过 Ansible、Salt 等配置管理工具，或在 DEB 安装后脚本中写入'),
      t('客户端下次启动时将自动进入企业模式'),
    ],
    command: (file) => 'sudo install -D -m 0644 ' + file + ' /etc/dsh-desktop-pro/enrollment.json',
  },
}

export async function renderDistribution(ctx) {
  const orgAllowPersonal = ctx.me.organization.allowPersonal !== false
  const personal = ctx.query.get('personal') === '1'
  const [enrollment, joining, users, identity, bindings] = await Promise.all([
    api('GET', '/admin/api/enrollment' + (personal ? '?personal=1' : '')),
    api('GET', '/admin/api/join-address'),
    api('GET', '/admin/api/users'),
    api('GET', '/admin/api/identity'),
    api('GET', '/admin/api/bindings'),
  ])
  const writable = ctx.canWrite()
  const mode = ctx.query.get('mode') === 'mdm' ? 'mdm' : 'self'
  const platform = ctx.query.get('os') ?? 'macos'
  const here = (changes) => {
    const query = new URLSearchParams({ mode, os: platform, ...personal && { personal: '1' }, ...changes })
    if (query.get('personal') !== '1') query.delete('personal')
    if (query.get('mode') === 'self') query.delete('mode')
    return '#/distribution' + (query.toString() ? '?' + query.toString() : '')
  }
  const setOrgPersonal = (allowPersonal, node) => busy(node, async () => {
    const updated = await api('PATCH', '/admin/api/organization', { allowPersonal })
    ctx.me.organization.allowPersonal = updated.allowPersonal
    ctx.me.organization.revision = updated.revision
    toast(allowPersonal ? t('已允许员工切换至个人模式') : t('已禁止切换个人模式，在线设备将自动同步'))
    ctx.refresh()
  })
  const chosen = PLATFORMS[platform] ?? PLATFORMS.macos
  const command = chosen.command('enrollment.json')

  // Joining only helps when there is something to join into: people to sign in,
  // a way to sign in, and an assigned profile waiting for them.
  const gaps = []
  if (!users.some(user => user.status === 'active')) gaps.push(h('a', { href: '#/members' }, t('在职成员')))
  if (identity.signIn.length === 0) gaps.push(h('a', { href: '#/identity' }, t('登录方式')))
  if (bindings.length === 0) gaps.push(h('a', { href: '#/profiles' }, t('已分配的场景包')))

  const noticeText = tf('大家好：\n\n公司现已启用 DSH Desktop Pro 作为工作 AI 助手，请按以下步骤加入组织：\n\n1. 在电脑上安装并打开 DSH Desktop Pro。\n2. 打开「桌面设置 → 组织」，粘贴加入地址：\n   {address}\n3. 使用公司账号登录。登录完成后，公司的模型、插件和 Skill 配置将自动同步到你的电脑。\n\n如有疑问，请联系 IT 支持。', { address: joining.address })

  const modeSwitch = h('div', { class: 'filters' },
    h('div', { class: 'segmented', role: 'group', 'aria-label': t('接入方式') }, [
      ['self', t('员工自助加入（推荐）')],
      ['mdm', t('MDM 批量部署')],
    ].map(([id, label]) => h('a', { href: here({ mode: id }), class: id === mode ? 'active' : null, 'aria-current': id === mode ? 'true' : null }, label))))

  const selfView = [
    panel({
      title: t('加入地址'),
      description: t('员工在客户端「桌面设置 → 组织」中粘贴以下地址并登录即可加入'),
      body: [
        h('div', { class: 'title-line' }, h('code', { class: 'mono' }, joining.address), copyButton(joining.address)),
        gaps.length > 0 && h('div', { class: 'notice warn' }, icon('alert'), h('div', {},
          t('配置尚未就绪，员工加入后暂无法收到配置，缺少：'), gaps.flatMap((link, index) => (index === 0 ? [link] : [lang === 'en' ? ', ' : '、', link])))),
        h('p', { class: 'muted' }, t('地址末尾的校验码用于验证组织身份，请通过邮件或企业 IM 等可信渠道发送给员工')),
        ...joining.secure ? [] : [callout('warn', t('当前使用 HTTP 协议，员工必须通过含校验码的完整地址加入。为保障凭据传输安全，建议尽快启用 HTTPS'))],
      ],
    }),
    panel({
      title: t('个人模式策略'),
      description: t('决定已接入设备是否允许员工切换回个人模式。个人模式下将使用个人密钥，不受企业策略与额度管控'),
      body: [
        h('div', { class: 'filters' },
          h('div', { class: 'segmented small', role: 'group', 'aria-label': t('个人模式权限') },
            writable
              ? [
                  button(t('允许切换个人模式'), { kind: orgAllowPersonal ? 'active' : '', onclick: (event) => !orgAllowPersonal && setOrgPersonal(true, event.currentTarget) }),
                  button(t('禁止切换个人模式'), { kind: !orgAllowPersonal ? 'active' : '', onclick: (event) => orgAllowPersonal && setOrgPersonal(false, event.currentTarget) }),
                ]
              : [h('span', { class: 'muted' }, orgAllowPersonal ? t('允许切换个人模式') : t('禁止切换个人模式'))])),
        callout(orgAllowPersonal ? 'info' : 'warn', orgAllowPersonal
          ? t('当前允许切换个人模式。如需公司设备全程受企业策略管控，请设为禁止，或通过 MDM 部署锁定配置。自助加入的员工仍可在客户端主动退出组织')
          : t('已禁止切换个人模式，在线设备将自动同步生效')),
      ],
    }),
    panel({
      title: t('员工通知模板'),
      actions: [copyButton(noticeText)],
      body: h('pre', { class: 'code notice-text' }, noticeText),
    }),
  ]

  const mdmView = [
    panel({
      title: t('配置文件 enrollment.json'),
      description: t('按设备归属选择个人模式权限，下载后部署至系统目录'),
      actions: [h('a', { class: 'btn primary small', href: '/admin/api/enrollment' + (personal ? '?personal=1' : ''), download: 'enrollment.json' }, icon('download'), t('下载 enrollment.json'))],
      body: [
        h('div', { class: 'filters' },
          h('div', { class: 'segmented small', role: 'group', 'aria-label': t('个人模式权限') }, [
            ['0', t('禁止个人模式（公司设备）')],
            ['1', t('允许个人模式（个人设备）')],
          ].map(([value, label]) => h('a', { href: here({ personal: value }), class: (value === '1') === personal ? 'active' : null }, label)))),
        h('dl', { class: 'props' },
          h('dt', {}, t('服务地址')), h('dd', { class: 'mono' }, enrollment.server),
          h('dt', {}, t('组织')), h('dd', {}, enrollment.organization.name),
          h('dt', {}, t('个人模式')), h('dd', {}, personal ? t('允许') : t('禁止')),
          h('dt', {}, t('签名公钥')), h('dd', {}, tf('{n} 把', { n: enrollment.keys.length }), h('span', { class: 'faint mono' }, ' / ' + enrollment.keys.map(key => key.keyId).join(', ')))),
        h('details', { class: 'details-box' },
          h('summary', {}, t('查看 JSON 内容（不含密钥）')),
          h('pre', { class: 'code' }, JSON.stringify(enrollment, null, 2))),
      ],
    }),
    panel({
      title: t('系统目录与安装命令'),
      body: [
        tabs(Object.entries(PLATFORMS).map(([id, item]) => ({ id, label: item.label, href: here({ os: id }) })), platform),
        h('ol', { class: 'muted' }, chosen.steps.map(step => h('li', {}, step))),
        h('div', { class: 'field' }, h('div', { class: 'label' }, t('放置目录')), h('div', { class: 'title-line' }, h('code', { class: 'mono' }, chosen.dir), copyButton(chosen.dir))),
        h('div', { class: 'field' }, h('div', { class: 'label' }, t('安装命令')), h('pre', { class: 'code' }, command), h('div', { class: 'inline-add' }, copyButton(command))),
      ],
    }),
  ]

  ctx.render([{ label: t('设备与接入') }], [
    pageHead({
      title: t('设备与接入'),
    }),
    tabs([
      { id: 'devices', label: t('已接入设备'), href: '#/devices' },
      { id: 'distribution', label: t('员工接入'), href: '#/distribution' },
      { id: 'updates', label: t('客户端更新'), href: '#/updates' },
    ], 'distribution'),
    modeSwitch,
    ...(mode === 'mdm' ? mdmView : selfView),
  ])
}
