import { lang, t, tf } from './i18n.js'
import { api } from './api.js'
import { price } from './format.js'
import { badge, callout, copyButton, empty, h, icon, pageHead, panel, table, tabs } from './ui.js'

const PLATFORMS = {
  macos: {
    label: 'macOS',
    dir: '/Library/Application Support/DSH Desktop Pro',
    steps: [
      t('用 MDM（Jamf、Kandji、Intune 等）把 enrollment.json 推到下面的目录，或者在安装包的 postinstall 脚本里写入。'),
      t('目录归 root 所有，员工改不了；客户端下次启动时就进入企业模式。'),
    ],
    command: (file) => 'sudo mkdir -p "/Library/Application Support/DSH Desktop Pro" && sudo cp ' + file + ' "/Library/Application Support/DSH Desktop Pro/enrollment.json"',
  },
  windows: {
    label: 'Windows',
    dir: '%ProgramData%\\DSH Desktop Pro',
    steps: [
      t('用 Intune、SCCM 或组策略把 enrollment.json 复制到下面的目录。'),
      t('普通用户对 ProgramData 只有读权限；客户端下次启动时就进入企业模式。'),
    ],
    command: (file) => 'New-Item -ItemType Directory -Force "$env:ProgramData\\DSH Desktop Pro"; Copy-Item ' + file + ' "$env:ProgramData\\DSH Desktop Pro\\enrollment.json"',
  },
  linux: {
    label: 'Linux',
    dir: '/etc/dsh-desktop-pro',
    steps: [
      t('用 Ansible、Salt 等配置管理工具，或者在 DEB 安装后脚本里写入。'),
      t('客户端下次启动时就进入企业模式。'),
    ],
    command: (file) => 'sudo install -D -m 0644 ' + file + ' /etc/dsh-desktop-pro/enrollment.json',
  },
}

export async function renderDistribution(ctx) {
  const personal = ctx.query.get('personal') === '1'
  const [enrollment, joining, users, identity, bindings] = await Promise.all([
    api('GET', '/admin/api/enrollment' + (personal ? '?personal=1' : '')),
    api('GET', '/admin/api/join-address'),
    api('GET', '/admin/api/users'),
    api('GET', '/admin/api/identity'),
    api('GET', '/admin/api/bindings'),
  ])
  const mode = ctx.query.get('mode') === 'mdm' ? 'mdm' : 'self'
  const platform = ctx.query.get('os') ?? 'macos'
  const here = (changes) => {
    const query = new URLSearchParams({ mode, os: platform, ...personal && { personal: '1' }, ...changes })
    if (query.get('personal') !== '1') query.delete('personal')
    if (query.get('mode') === 'self') query.delete('mode')
    return '#/distribution' + (query.toString() ? '?' + query.toString() : '')
  }
  const chosen = PLATFORMS[platform] ?? PLATFORMS.macos
  const command = chosen.command('enrollment.json')

  // Joining only helps when there is something to join into: people to sign in,
  // a way to sign in, and an assigned profile waiting for them.
  const gaps = []
  if (!users.some(user => user.status === 'active')) gaps.push(h('a', { href: '#/members' }, t('在职成员')))
  if (identity.signIn.length === 0) gaps.push(h('a', { href: '#/identity' }, t('登录方式')))
  if (bindings.length === 0) gaps.push(h('a', { href: '#/profiles' }, t('已分配的场景包')))

  const noticeText = tf('大家好：\n\n公司已开始使用 DSH Desktop Pro 作为工作 AI 助手，请按下面的步骤加入组织：\n\n1. 在电脑上安装并打开 DSH Desktop Pro。\n2. 打开「桌面设置 → 组织」，粘贴加入地址：\n   {address}\n3. 用公司账号登录。登录成功即加入组织，公司的模型、插件和 Skill 配置会自动下发到电脑。\n\n遇到问题请联系 IT。', { address: joining.address })

  const modeSwitch = h('div', { class: 'filters' },
    h('div', { class: 'segmented', role: 'group', 'aria-label': t('接入方式') }, [
      ['self', t('自助加入（推荐）')],
      ['mdm', t('MDM / 系统目录批量部署')],
    ].map(([id, label]) => h('a', { href: here({ mode: id }), class: id === mode ? 'active' : null, 'aria-current': id === mode ? 'true' : null }, label))))

  const selfView = [
    panel({
      title: t('加入地址'),
      description: t('员工在客户端「桌面设置 → 组织」粘贴以下地址并登录'),
      body: [
        h('div', { class: 'title-line' }, h('code', { class: 'mono' }, joining.address), copyButton(joining.address)),
        gaps.length > 0 && h('div', { class: 'notice warn' }, icon('alert'), h('div', {},
          t('员工现在加入还收不到配置：缺少'), gaps.flatMap((link, index) => (index === 0 ? [link] : [lang === 'en' ? ', ' : '、', link])), lang === 'en' ? '.' : '。')),
        h('p', { class: 'muted' }, t('末尾校验码对应组织签名公钥，请通过邮件或企业 IM 等独立渠道发送')),
        ...joining.secure ? [] : [callout('warn', t('当前为 HTTP 地址：需使用含校验码的加入地址，建议条件允许时启用 HTTPS'))],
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
      description: t('按设备归属选择是否允许切换个人模式，下载后部署至系统目录'),
      actions: [h('a', { class: 'btn primary small', href: '/admin/api/enrollment' + (personal ? '?personal=1' : ''), download: 'enrollment.json' }, icon('download'), t('下载 enrollment.json'))],
      body: [
        h('div', { class: 'filters' },
          h('div', { class: 'segmented small', role: 'group', 'aria-label': t('个人模式权限') }, [
            ['0', t('不允许个人模式（公司设备）')],
            ['1', t('允许个人模式（自带设备）')],
          ].map(([value, label]) => h('a', { href: here({ personal: value }), class: (value === '1') === personal ? 'active' : null }, label)))),
        h('dl', { class: 'props' },
          h('dt', {}, t('服务地址')), h('dd', { class: 'mono' }, enrollment.server),
          h('dt', {}, t('组织')), h('dd', {}, enrollment.organization.name),
          h('dt', {}, t('个人模式')), h('dd', {}, personal ? t('允许') : t('不允许')),
          h('dt', {}, t('签名公钥')), h('dd', {}, tf('{n} 把', { n: enrollment.keys.length }), h('span', { class: 'faint mono' }, ' · ' + enrollment.keys.map(key => key.keyId).join(', ')))),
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

  ctx.render([{ label: t('设备与接入'), href: '#/devices' }, { label: t('员工接入') }], [
    pageHead({
      title: t('设备与接入'),
      description: t('管理已注册设备同步状态与员工接入部署'),
      actions: [h('a', { class: 'btn', href: '/admin/api/enrollment' + (personal ? '?personal=1' : ''), download: 'enrollment.json' }, icon('download'), t('下载 enrollment.json'))],
    }),
    tabs([
      { id: 'devices', label: t('已注册设备'), href: '#/devices' },
      { id: 'distribution', label: t('员工接入'), href: '#/distribution' },
    ], 'distribution'),
    modeSwitch,
    ...(mode === 'mdm' ? mdmView : selfView),
  ])
}

export async function renderGateway(ctx) {
  const kind = ctx.me.gateway
  const [catalog, quotas] = kind === 'direct'
    ? await Promise.all([api('GET', '/admin/api/catalog'), api('GET', '/admin/api/quotas')])
    : [{ upstreams: [], models: [] }, []]
  ctx.render([{ label: t('模型与网关'), href: '#/models' }, { label: t('网关与路由') }], [
    pageHead({
      title: t('模型与网关'),
      description: t('内置主流模型服务商预设，支持粘贴配置一键接入与自动参考计费'),
      badges: [kind === 'direct' ? badge(t('内置网关'), 'ok') : kind === 'litellm' ? badge(t('已接入 LiteLLM'), 'ok') : badge(t('未接入'), 'warn')],
    }),
    tabs([
      { id: 'models', label: t('服务商与模型'), href: '#/models', count: kind === 'direct' ? catalog.models.length : undefined },
      { id: 'gateway', label: t('网关与路由'), href: '#/gateway' },
    ], 'gateway'),
    kind === 'direct' ? directPanel(ctx, catalog, quotas) : kind === 'litellm' ? litellmPanel(ctx) : setupPanel(),
  ])
}

function directPanel(ctx, catalog, quotas) {
  const upstreamName = new Map(catalog.upstreams.map(u => [u.id, u.builtin ? t('默认服务商') : u.name]))
  const enabledModels = catalog.models.filter(m => m.enabled)
  const pricedCount = enabledModels.filter(m => m.prices.input !== null).length
  const sampleModel = enabledModels[0]?.id ?? 'deepseek-chat'
  const envSnippet = 'export OPENAI_BASE_URL=' + ctx.me.gatewayUrl + '\nexport OPENAI_API_KEY=<personal-gateway-key>'
  const curlSnippet = 'curl ' + ctx.me.gatewayUrl + '/chat/completions \\\n  -H "Authorization: Bearer <personal-gateway-key>" \\\n  -H "Content-Type: application/json" \\\n  -d \'{"model":"' + sampleModel + '","messages":[{"role":"user","content":"Hi"}]}\''
  return [
    h('div', { class: 'route-flow' },
      h('span', { class: 'route-step' }, t('员工客户端')), h('span', { class: 'route-arrow' }, '→'),
      h('span', { class: 'route-step' }, t('个人密钥与场景包校验')), h('span', { class: 'route-arrow' }, '→'),
      h('span', { class: 'route-step' }, tf('额度管控（{n} 条规则）', { n: quotas.length })), h('span', { class: 'route-arrow' }, '→'),
      h('span', { class: 'route-step' }, tf('模型路由转发（{n} 个服务商）', { n: catalog.upstreams.length })), h('span', { class: 'route-arrow' }, '→'),
      h('span', { class: 'route-step' }, t('用量与费用计量'))),
    panel({
      title: t('内置网关接入'),
      body: [
        h('dl', { class: 'props' },
          h('dt', {}, t('网关地址')), h('dd', {}, h('div', { class: 'title-line' }, h('code', { class: 'mono' }, ctx.me.gatewayUrl), copyButton(ctx.me.gatewayUrl))),
          h('dt', {}, t('凭据名称')), h('dd', {}, h('span', { class: 'mono' }, ctx.me.gatewayCredential)),
          h('dt', {}, t('默认服务商')), h('dd', {}, ctx.me.upstream ? h('span', { class: 'mono' }, ctx.me.upstream) : h('span', { class: 'faint' }, t('未通过环境变量设置'))),
          h('dt', {}, t('已启用模型')), h('dd', {}, tf('{enabled} 个启用，其中 {priced} 个已定价', { enabled: enabledModels.length, priced: pricedCount })),
          h('dt', {}, t('计量范围')), h('dd', {}, t('记录请求、Token、缓存命中、费用与延迟，不记录对话内容'))),
        h('details', { class: 'details-box' },
          h('summary', {}, t('查看 SDK / curl 接入示例')),
          h('div', { class: 'field' }, h('div', { class: 'label' }, t('环境变量')), h('pre', { class: 'code' }, envSnippet), h('div', { class: 'inline-add' }, copyButton(envSnippet))),
          h('div', { class: 'field' }, h('div', { class: 'label' }, 'curl'), h('pre', { class: 'code' }, curlSnippet), h('div', { class: 'inline-add' }, copyButton(curlSnippet)))),
      ],
    }),
    panel({
      title: t('模型路由与计费表'),
      actions: [h('a', { class: 'btn small ghost', href: '#/models' }, t('管理服务商与模型'))],
      flush: true,
      body: table([
        { label: t('对外模型 ID'), cell: m => h('div', {}, h('div', { class: 'cell-title mono' }, m.id), h('div', { class: 'cell-sub' }, m.name)) },
        { label: t('路由目标'), cell: m => h('div', {}, h('div', {}, upstreamName.get(m.upstreamId) ?? m.upstreamId), m.upstreamModel !== m.id && h('div', { class: 'cell-sub mono' }, '→ ' + m.upstreamModel)) },
        { label: t('计费（元 / 百万 Token）'), className: 'num', cell: m => m.prices.input === null ? badge(t('未定价'), 'warn') : price(m.prices.input) + ' / ' + price(m.prices.output) },
        { label: t('状态'), cell: m => badge(m.enabled ? t('启用') : t('已停用'), m.enabled ? 'ok' : '') },
      ], catalog.models, { emptyState: empty({ iconName: 'cpu', title: t('尚未配置模型路由'), text: t('前往「服务商与模型」添加服务商并导入模型'), action: h('a', { class: 'btn primary', href: '#/models' }, t('去添加服务商')) }) }),
    }),
  ]
}

function litellmPanel(ctx) {
  return panel({
    title: 'LiteLLM',
    body: h('dl', { class: 'props' },
      h('dt', {}, t('凭据名称')), h('dd', {}, h('span', { class: 'mono' }, ctx.me.gatewayCredential)),
      h('dt', {}, t('签发与吊销')), h('dd', {}, t('首次拉取配置自动签发与续期，停用成员时调用 /key/delete 立即作废'))),
  })
}

function setupPanel() {
  return panel({
    title: t('接入网关'),
    body: [
      h('p', { class: 'muted' }, t('直接对接一个 OpenAI 兼容接口（DeepSeek、通义千问、Kimi、智谱、内网 vLLM 等）：在服务端的 .env 里设置下面几项，然后重启服务端。')),
      h('pre', { class: 'code' }, 'DSH_GATEWAY=direct\nDSH_UPSTREAM_URL=https://api.deepseek.com/v1\nDSH_UPSTREAM_KEY=sk-…'),
      h('p', { class: 'muted' }, t('需要接多家模型、按人设预算时，改用 LiteLLM：DSH_GATEWAY=litellm，Docker Compose 部署可以用 --profile litellm 一起启动。')),
      h('p', { class: 'muted' }, t('没有网关时，场景包里的模型路由可以不填凭据，由员工自己在 DSH 里保存 API Key。')),
    ],
  })
}
