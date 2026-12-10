# Agent 离线运行时包（Python + 办公库）设计

状态：草案，待评审

## 背景

客户端安装包只带运行官方 Harness 所需的东西：固定版本的 `@deepseek-ai/dsh` 运行时、Electron 自带的 Node.js、内置 pnpm，以及启动时写到 `<客户端目录>/bin` 的 `node` / `dsh` / `pnpm` 入口（`src/main/runtime-environment.ts`）。安装包里没有 Python 解释器、Python 第三方包、npm，也没有 LibreOffice。

内网用户让 Agent 运行 Python 脚本或办公 Skill（Word / Excel / PPT / PDF）时会失败：

| 平台 | 常见情况 |
|---|---|
| Windows | 本机没装 Python，或者 PATH 上只有 `WindowsApps\python.exe` 商店占位符 |
| macOS，没装 Xcode 命令行工具（CLT） | `/usr/bin/python3` 是占位程序，一执行就弹出「需要安装命令行开发者工具」，安装要连 Apple 服务器，内网装不了 |
| macOS，装了 CLT | 系统带的是 Python 3.9，低于 3.10，也没有办公库 |
| 两个平台都有 | 缺 `openpyxl`、`python-docx` 等第三方包，内网连不上 PyPI；新建 Word / PPT 时要 `npm install docx` / `pptxgenjs`，安装包里没有 npm，内网也连不上 registry |

办公 Skill 脚本实际用到的第三方 Python 包（统计自 `apps/server/office-skills` 和 `apps/server/preset-skills` 的 import）：defusedxml（最多）、pypdf、python-docx、openpyxl。文档里还提到 pdfplumber、reportlab、python-pptx、pandas、markitdown。其余都是标准库。

## 已确定的约束

**由 deepseek-harness 决定，客户端不覆盖：**

- **Agent 用什么 shell 执行命令**：`packages/bundle/base/cordis.patch.yml` 在 Windows 上挂 `pwsh-sandbox` + `tool-pwsh`（PowerShell），在 macOS 上挂 `bash-sandbox` + `tool-bash`。
- **沙箱只允许写工作区和私有临时目录**：Windows 用 `sandbox-windows-acl`（受限令牌 + Low 完整性级别），macOS 用 `sandbox-exec`。运行时目录可以读、可以执行，但不能写：`__pycache__` 和 `pip install` 进 `site-packages` 都会被拒。
- 客户端能控制的只有 Agent 子进程的 PATH 和环境变量。

**由客户端现状决定：**

- Windows 是按用户安装（`electron-builder.yml` 里 `perMachine: false`），安装包没有 Authenticode 签名。
- macOS 用自签名证书签名（`scripts/sign-mac.mjs`），没有 Developer ID，没开 hardened runtime，也没有公证。
- macOS 上 Agent 子进程访问文稿、桌面、下载等受保护目录时，系统把这次访问算在客户端头上，授权也记在客户端名下（`src/main/mac-folder-access.ts`）。

## 目标与范围

**目标**：员工不需要做任何操作，或者最多点一次按钮，Agent 就能离线运行 Python 脚本和办公 Skill 里的脚本。整个过程不要管理员权限，不弹系统安全提示，不改系统环境，不用重启客户端。

**本期**：

- Windows x64、macOS arm64（Apple 芯片）；
- 带 pandas 的完整集；
- 企业模式默认强制使用内置 Python，运行时包缺失时不改用本机 Python。

**不在本期**：Linux、LibreOffice / Poppler、OCR（Tesseract）、接入内网 PyPI 镜像、Windows ARM64 单独出包（先靠 x64 模拟运行，需要实测一次）、macOS x64（Intel 芯片）运行时包。

客户端本身仍然发布 macOS x64 安装包。Intel Mac 上没有内置运行时，处理方式见 3.3。

## 决定

运行时做成**独立的离线运行时包**，和客户端分开发布，主安装包不变，也不进自动更新清单。客户端负责获取、解压、校验和选择运行时，并把它注入到 Agent 的 PATH 和环境变量里。

### 放弃的方案

| 方案 | 放弃原因 |
|---|---|
| 打进主安装包 | 主包从约 202 MB 涨到约 300–330 MB（按完整集估算），个人用户也被迫下载；Python 跟着客户端每次更新重复下载 |
| 同一个安装包里做成可选组件 | 一是省不了下载量：不管勾不勾，Python 都在安装包里，而 Windows 在线更新每次下载的都是完整安装包（`differentialPackage: false`），全体用户每次更新都要多下约 80–100 MB。二是 macOS 的 dmg 是拖进「应用程序」安装的，没有可选组件，两个平台体验会不一致。三是每次更新都要重新解压：安装程序会把应用完整解压到安装目录旁边再改名替换（`scripts/installer-directories.nsh`），Python 放在安装目录里，每次更新都要重写几千个文件，杀毒软件也要重扫。另外 electron-builder 的 NSIS 不直接支持组件选择页，「上次勾没勾」还要在更新时保留下来。运行时装在客户端数据目录里，装一次就一直在，客户端更新不会动它 |
| 用 python.org 安装器（Windows .exe、macOS .pkg）装进系统 | macOS .pkg 要管理员密码；两者都会改系统环境，和本机已有 Python 冲突，卸载不干净 |
| 裸用 Windows embeddable zip | 默认没有 pip，要改 `python._pth`，原生扩展和证书都要自己补 |
| 运行时在线执行 `uv python install` / `pip install` | 内网第一步就失败 |
| 写 `python.cmd` 入口代替真 exe | 多一层 cmd.exe，`%`、`^`、引号可能被改写；Ctrl+C 会弹「终止批处理作业」 |
| 让员工自己用资源管理器或访达解压 zip | 访达解压后每个文件都带隔离属性（quarantine），Gatekeeper 会逐个拦截 `.so`；资源管理器会把网络来源标记（MOTW）传给解压出的文件，更容易触发杀毒软件 |
| 把 LibreOffice 放进同一个包 | 体积大一个量级，签名、杀毒误报和升级节奏都不一样 |

## 1. 无摩擦安装

### 1.1 各环节会不会打扰员工

| 环节 | Windows | macOS | 设计措施 |
|---|---|---|---|
| 把运行时包放到电脑上 | 企业用 MDM 推送到 `%ProgramData%`，需要管理员权限，但由 IT 静默完成，员工无感 | 企业用 MDM（如 Jamf）推送到 `/Library/Application Support`，同样静默 | 另外支持「期望状态里给下载地址」，没有 MDM 的企业也不需要逐台操作（见 1.2） |
| 解压安装 | 解压到用户目录，不需要管理员权限，不弹 UAC | 解压到用户目录，不需要管理员密码 | 客户端在后台用 JS 解压，不调用资源管理器、访达或 `ditto` |
| 系统安全提示 | SmartScreen 只检查通过资源管理器打开、带 MOTW 的文件。Agent 用 CreateProcess 启动 `python.exe`，客户端自己写出的文件也不带 MOTW，所以**不会弹** | Gatekeeper 只检查带隔离属性的文件。客户端自己写出的文件没有这个属性，所以**不会弹**。Apple Silicon 要求代码至少有 ad-hoc 签名，python-build-standalone 和 wheel 里的二进制本身带链接器签名 | 解压时不传递 MOTW 或隔离属性；不修改任何二进制，保留原有签名，CI 用 `codesign --verify` 检查 |
| 隐私授权（TCC） | 不涉及 | Agent 用 Python 读写文稿、桌面、下载时，授权记在客户端名下。员工已经给客户端授过权的话，**不会再弹**；没授过权的话，和现在用 node 时弹的是同一个提示 | 不需要新增权限说明 |
| 杀毒 / EDR | 解压几千个文件时会被扫描，变慢；用户目录里没签名的 `python.exe` 可能被启发式规则盯上 | 开了白名单模式的 EDR（如 Santa）可能拦截没有 Team ID 的二进制 | Windows 改用 python.org 官方 NuGet 包，`python.exe` 和核心 DLL 带 Python 软件基金会（PSF）的签名（见 2.1）；`runtime.json` 里列出所有文件的哈希，方便 IT 加白名单 |
| 防火墙 | Agent 脚本监听 `0.0.0.0` 时（如 `python -m http.server`），Windows 防火墙会弹窗，而且放行要管理员权限 | 开了应用防火墙时会问「是否允许 python3 接受传入连接」 | Skill 指引里要求监听 `127.0.0.1`。这一点无法彻底避免，属于低频场景 |
| 生效时机 | — | — | PATH 指向一个固定路径 `runtimes/agent/current`，装好后**马上生效，不用重启客户端**（见 3.3） |
| 卸载 | — | — | 跟着客户端数据目录一起删，不在系统里留东西 |

### 1.2 获取运行时包的渠道

按员工需要做的事从少到多排列：

| 渠道 | 适用场景 | 员工要做的事 |
|---|---|---|
| A. MDM 推送到系统目录 | 有 MDM 或软件分发系统的企业 | 无 |
| B. 期望状态里给内网下载地址 | 没有 MDM 的企业；服务端模式下可以指向控制台服务端 | 无。客户端在后台下载、校验、安装 |
| C. 同目录自动导入（仅 Windows） | 内网、没有企业配置；IT 或同事把安装包和运行时包一起拷过来 | 无。把 zip 和安装包放在同一个文件夹里，运行安装包时自动带上 |
| D. 个人一键安装 | 能上公网的个人用户 | 首次启动时确认一次，或在设置页点一次「安装」，从 GitHub Release 下载 |
| E. 手动导入 zip | 兜底 | 在设置页点「导入运行时包」并选择文件 |

- 企业模式下，A 和 B 在启动时自动执行，在后台进行，不阻塞客户端启动。
- **同目录自动导入**：安装程序在 `customInstall` 阶段（`resources/installer.nsh`）检查 `$EXEDIR` 下有没有 `dsh-agent-runtime-*-win-x64.zip`，有就复制到 `<客户端目录>/runtimes/inbox/`，客户端启动时自动导入并删除 inbox 里的副本。因为是按用户安装，这一步不需要管理员权限；用 `/S` 静默安装时也会执行。找到多个时取版本号最高的。macOS 的 dmg 做不到这一步。
- **首次启动提示**：只在个人模式、本平台有运行时包、Python 状态是「未安装」或「只有占位符」时出现一次：「是否安装 Python 办公运行时（约 100 MB）？」，选项为「安装」和「暂不安装」。选「暂不安装」后不再主动提示，记在 `settings.json` 里，设置页仍然保留「安装」按钮。体验和安装时打个勾一样，但只在用户需要时才下载。
- 个人模式**不静默下载**，免得在用户不知情时下载上百 MB。
- 下载走 Electron 的 `net.fetch`，和客户端在线更新用同一套代理和证书逻辑：沿用系统代理、PAC 和系统证书库。
- 安装前先检查磁盘空间，需要解压后体积的约 2 倍。

## 2. 运行时包

### 2.1 各平台用什么 Python

| 平台 | 来源 | 原因 |
|---|---|---|
| Windows x64 | python.org 官方 NuGet 包（`python`，内容在 `tools/` 目录下） | 官方给 CI 用的可重定位版本；Windows 二进制带 PSF 签名，杀毒和 AppLocker 发布者规则更容易放行；不含 tkinter，matplotlib 用 Agg 后端也不需要它 |
| macOS arm64 | python-build-standalone（install_only 版本） | python.org 的 macOS 版本只有 .pkg 安装器，需要管理员密码，也不能重定位 |

Windows 二进制的 PSF 签名要在 CI 里用 `Get-AuthenticodeSignature` 验证。如果发现没签名，就退回 python-build-standalone，其他设计不受影响。

### 2.2 命名与结构

文件名：`dsh-agent-runtime-<pyver>-r<n>-<platform>-<arch>.zip`。例如：

- `dsh-agent-runtime-3.12.8-r1-win-x64.zip`
- `dsh-agent-runtime-3.12.8-r1-mac-arm64.zip`

`r<n>` 在 Python 版本不变、只改包清单时递增。macOS 只出 arm64 包，不做 universal2，因为 pandas、numpy 不是每个版本都有 universal2 wheel。

```
runtime.json            格式版本、平台、Python 版本、ABI、包清单、每个文件的 sha256
python/                 解释器
  Windows: python.exe、python3.exe（拷贝）、Lib/site-packages/
  macOS:   bin/python3、bin/python（符号链接）、lib/python3.12/site-packages/
node_modules/           docx、pptxgenjs、react-icons（版本锁定，展开成普通目录，不用符号链接）
LICENSES/               CPython 和各个包的许可证
```

`site-packages` 里的包在构建时已经用 `compileall` 预编译。

### 2.3 包清单

| 分组 | 包 |
|---|---|
| 最小集 | defusedxml、lxml、python-docx、openpyxl、python-pptx、pypdf、pdfplumber、reportlab、Pillow |
| 完整集（本期采用） | 最小集 + pandas、numpy、matplotlib |
| Node 库 | docx、pptxgenjs、react-icons（纯 JS，两个平台共用同一份锁定版本） |
| 暂不放 | markitdown（依赖链太长，有实际使用场景再加） |

- Python 版本固定 3.12，pandas、lxml、matplotlib 在这个版本上两个平台的 wheel 覆盖都最稳。
- 体积是估算，以 CI 实际产物为准：每个平台解压后约 250 MB，zip 约 90–120 MB。

### 2.4 不放离线 wheel 目录

沙箱下 Agent 写不了运行时目录，`pip install` 本来就会被拒。常用包已经预装全，再放一份 wheel 只会让包变大。客户端设置 `PIP_NO_INDEX=1`，Agent 要装包时会立刻失败并给出原因，不会卡在连接公网 PyPI 上。

### 2.5 构建与发布

新增文件：

- `runtime-packs/agent/requirements.lock`：每个包都带 `--hash`；
- `runtime-packs/agent/package.json` 和对应的 lockfile：Node 库；
- `scripts/build-agent-runtime.mjs`：按平台参数构建；
- `.github/workflows/agent-runtime.yml`：矩阵为 `windows-latest`（x64）和 `macos-26`（arm64，和客户端发布用的同一种 runner）。

构建流程：

1. 获取解释器，校验 sha256。Windows 用 NuGet 包，macOS 用 python-build-standalone；
2. 执行 `pip install --target <site-packages> --require-hashes --only-binary=:all: -r requirements.lock`，不在构建机上从源码编译；
3. 执行 `python -m compileall`；
4. 生成 `python3.exe` 拷贝（Windows）或 `python` 符号链接（macOS）。**不修改任何二进制**，保留原有签名；
5. 用 pnpm 安装 Node 库，展开成普通的 `node_modules`；
6. 写 `runtime.json`，打 zip。

CI 冒烟（PATH 里只留系统目录）：

- 逐个 `import` 清单里的每个包；
- 用 pandas 读写一个 xlsx；用 python-docx 生成一个 docx；在 `MPLBACKEND=Agg` 下用 matplotlib 输出一张 png；
- 设好 `NODE_PATH` 后，用客户端同版本的 Electron Node 执行 `require('docx'); require('pptxgenjs')`；
- 设置 `PYTHONDONTWRITEBYTECODE=1` 后运行一遍，确认运行时目录里没有新增文件；
- Windows：`Get-AuthenticodeSignature` 检查 `python.exe` 的签名；找出路径最长的文件，加上 `<客户端目录>/runtimes/agent/<version>/` 前缀后要小于 240 个字符，给 MAX_PATH 留余量；
- macOS：对所有 Mach-O 文件执行 `codesign --verify`，并确认没有任何文件带 `com.apple.quarantine`。

发布：tag 用 `agent-runtime-v<pyver>-r<n>`，作为独立的 GitHub Release，两个平台的包放在同一个 Release 里。不进 `scripts/write-update-feed.mjs` 生成的自动更新清单。

## 3. 客户端

### 3.1 新模块 `src/main/agent-runtime.ts`

职责只有一个：根据当前模式和本机状态，算出 Agent 要用的工具环境。模块不区分平台，平台差异只在路径布局和「识别本机 Python」这两处。

```ts
type PythonStatus =
  | { kind: 'bundled'; version: string; dir: string }
  | { kind: 'local'; version: string; path: string }
  | { kind: 'placeholder' }          // 只有商店占位符，或者没装 CLT 的 /usr/bin/python3
  | { kind: 'installing'; progress: number }
  | { kind: 'missing'; enforced: boolean }

interface AgentToolEnv {
  prepend: string[]                  // 需要插到 PATH 前面的目录
  env: Record<string, string>
  python: PythonStatus
}
```

### 3.2 识别本机 Python

**两个平台都一样**：在 PATH 上找候选文件（Windows 是 `python.exe` / `python3.exe`，macOS 是 `python3`），执行 `-c "import sys;print(*sys.version_info[:2])"`，超时 3 秒，要求版本 ≥ 3.10。结果整个进程只算一次（和 `ensureShims` 一样做 memo）。

**要先排除的占位符**：

- **Windows**：在 `WindowsApps` 目录下，或者是 reparse point 别名的候选，直接跳过，不执行。
- **macOS**：`/usr/bin/python3` 只有在 `xcode-select -p` 成功（说明装了 CLT）时才执行。否则直接跳过，**绝不执行它**，因为一执行就会给员工弹出安装对话框。装了 CLT 时，它是 3.9，也会被版本要求排除。

### 3.3 选择规则与固定路径

**选择规则**：

| 模式 | 有运行时包 | 没有运行时包 |
|---|---|---|
| `bundled`（企业默认） | 用内置的，插到 PATH 前面 | 写报错入口（见 3.5），不改用本机 Python |
| `local-first`（个人默认） | 本机有 Python ≥ 3.10 就用本机的，否则用内置的并插到前面 | 用本机的；本机也没有就是 `missing` |

**不提供运行时包的平台**（Intel Mac、Linux）：不论哪种模式都按 `local-first` 处理，也不写报错入口，免得企业模式把这些机器上的 Python 整个挡掉。设置页显示「本平台暂不提供内置运行时」。

**固定路径：装完不用重启**

`dsh web` 启动时 Agent 的 PATH 就定下来了。如果 PATH 里写的是带版本号的目录，运行时包装好后必须重启客户端才能生效。所以 PATH 里只写一个固定路径：

```
<客户端目录>/runtimes/agent/current      Windows 用目录联接（junction），macOS 用符号链接
```

- 前置顺序：`current` 下的解释器目录（Windows 是 `current\python`，macOS 是 `current/python/bin`）→ 报错入口目录（仅 `bundled` 模式）→ 原 PATH → 现有 `bin` 目录（仍然追加在末尾）。
- `current` 不存在时，shell 会跳过这个 PATH 项，命令落到报错入口上；后台装好、`current` 建出来之后，Agent 下一条命令就能直接用上，**不用重启客户端**。
- `local-first` 模式下，本机没有可用 Python 时也提前写入这个固定路径，个人用户一键安装后同样马上生效。
- Windows 建目录联接不需要管理员权限（Node 的 `symlinkSync(target, path, 'junction')`），macOS 建符号链接也不需要。
- 升级时先把新版本完整解压、校验到带版本号的目录，再原子地切换 `current`。正在运行的脚本还在用旧目录，所以只保留当前版本和上一个版本。删除旧版本失败时（Windows 上文件可能被占用），下次启动再试。

### 3.4 环境变量

**只在使用内置运行时时注入**，路径都指向 `current`：

| 变量 | 作用 |
|---|---|
| `PYTHONNOUSERSITE=1` | 不加载用户自己的 site-packages |
| `PYTHONDONTWRITEBYTECODE=1` | 沙箱下写不了 `__pycache__` |
| `PYTHONUTF8=1` | Windows 下中文路径和输出不乱码 |
| `MPLBACKEND=Agg` | matplotlib 不尝试打开窗口；Windows 包里也没有 tkinter |
| `PIP_NO_INDEX=1`、`PIP_DISABLE_PIP_VERSION_CHECK=1` | pip 不联网 |
| `NODE_PATH=<current>/node_modules` | Node 脚本能 `require('docx')` 等 |
| `DSH_AGENT_RUNTIME=<current>` | 供 Skill 判断离线运行时是否就绪 |

使用本机 Python 时一个都不设，不影响用户自己的 pip 和 Python 环境。

`local-first` 模式下，启动时本机没有可用 Python，就按「使用内置」来设置环境变量。这样之后一键安装完，不重启也能用。

### 3.5 企业模式强制内置、但没装包时的报错入口

在 `<客户端目录>/runtimes/agent-missing/` 里写入口：Windows 是 `python.cmd`、`python3.cmd`，macOS 是可执行的 `python3`、`python` shell 脚本。它们排在 `current` 后面、原 PATH 前面，只输出一句话，然后以非零退出码退出（Windows 用 9009，macOS 用 127）：

> 组织要求使用内置 Python 运行时，但本机还没装好运行时包。如果刚启动客户端，请稍候再试；否则请联系 IT。

这样 Agent 拿到的是明确、可执行的错误信息，不会在员工不知情的情况下改用本机的 Python 环境。这里用 `.cmd` 没问题，因为它只报错，不转发参数。

### 3.6 接入现有的启动环境

现在有三处 spawn 各自拼环境变量：`src/main/index.ts` 里的 dsh CLI 调用和 `dsh web` 启动，以及 `src/main/plugin-recovery-controller.ts`。改法：

- 在 `runtime-environment.ts` 里新增 `agentEnv()`，返回 `{ PATH, ...env }`，三处 spawn 都改用它；
- `childPath()` 按 3.3 的顺序拼 PATH；
- 更新 `ensureShims` 上方「追加、绝不前置」的注释，写明 Python 目录是唯一的例外，以及原因（占位符、企业环境一致性）。

**风险**：Windows 上展开 `process.env` 后键名是 `Path`，再写 `PATH` 就会同时存在两个键。现有代码一直这么写没出过问题，但「插到前面」能不能真正生效，要在 Windows 上用 pwsh 实测（见第 6 节）。

### 3.7 安装流程

所有渠道（1.2 的 A–E）都走同一个流程：

1. 读取 zip：A 从系统目录读，B 和 D 下载到临时目录，C 从 inbox 读，E 读用户选择的文件；
2. 如果期望状态固定了 sha256，先校验整个 zip，不匹配就拒绝；
3. 用 JS 解压库解压到 `runtimes/agent/.staging-<随机>/`，不调用资源管理器、访达或 `ditto`。用哪个库实现时再定，要求是维护活跃、能流式解压；
4. 确认 `runtime.json` 里的平台和架构和本机一致，再逐个文件校验 sha256；
5. rename 到 `runtimes/agent/<version>/`，再原子地切换 `current`；
6. 任何一步失败都删掉 staging 目录，不留残留。设置页显示失败原因。

系统目录的位置复用 `systemManagedDir()`：

- Windows：`%ProgramData%\DSH Desktop Pro\runtimes\`
- macOS：`/Library/Application Support/DSH Desktop Pro/runtimes/`

完整性：本期做 manifest 逐文件哈希校验，企业可以固定 zip 的 sha256。用发布密钥签名 manifest 留到下一期，和 ADR-0003 的签名方案对齐。

卸载客户端时，Windows 按 `scripts/installer-directories.nsh` 的现有逻辑一起删除；macOS 和现有数据目录的处理方式一致。

## 4. 企业策略

### 4.1 期望状态新增字段

在 `packages/protocol/src/desired-state.ts` 的 `DesiredState` 中增加：

```ts
agentRuntime?: {
  /** 企业模式缺省为 'bundled'。 */
  python?: 'bundled' | 'local-first'
  /** 渠道 B：各平台运行时包的内网下载地址。 */
  packages?: Partial<Record<'win-x64' | 'mac-arm64', { url: string; sha256: string }>>
}
```

- `validateDesiredState` 校验：`python` 必须是两个取值之一；`url` 必须是 http(s) 地址；`sha256` 必须是 64 位十六进制，有 `url` 就必须有 `sha256`。非法值走现有的 invalid → 拒绝启动路径。
- 渠道 A 的 zip 如果和 `packages` 里本平台的 `sha256` 对不上，就拒绝导入。
- 文件模式（`managed.json`）和服务端模式共用这个字段，控制台（`apps/console`）的策略编辑页增加对应配置项。服务端托管运行时包留到下一期，本期 `url` 可以是任意内网 HTTP 服务。
- 企业 controller 提供 `pythonMode()`：个人模式返回 `local-first`；企业模式返回 `state.agentRuntime?.python ?? 'bundled'`。

### 4.2 已知限制

场景包如果禁用了终端 / shell 工具，Python 照样跑不了，运行时包改变不了这一点。企业文档里要写明。

## 5. 设置页与诊断

- 设置页新增「Agent 运行环境」卡片，参照 `src/main/pages/settings.ts` 现有运行时卡片的写法：
  - Python：内置 3.12.8 / 本机 3.11.4（显示路径）/ 只有占位符 / 安装中（显示进度）/ 未安装 / 组织要求内置但还没装好；
  - 办公库：已就绪 / 不可用；
  - 操作按钮：安装（仅个人模式，从 GitHub Release 下载）、导入运行时包、复制环境信息；
  - 企业模式下模式选择锁定，显示「由组织管理」。
- 日志沿用 `[desktop] ...` 格式，启动时和状态变化时各打一行，例如 `[desktop] agent python: bundled 3.12.8 (<dir>)`、`[desktop] agent python: installing from managed url`、`[desktop] agent python: missing (enforced)`。
- 仓库里目前没有统一的「导出诊断包」入口。本期先靠设置页的「复制环境信息」和日志，以后有诊断包再并进去。
- 设备运行时状态上报到控制台：下一期。

## 6. 测试

| 层 | 内容 | 位置 |
|---|---|---|
| 纯逻辑 | 运行时包发现与版本选择；占位符识别（Windows 的 WindowsApps，macOS 没装 CLT 时绝不执行 `/usr/bin/python3`）；模式 × 本机状态的决策表；环境变量组装；PATH 顺序 | 新增 `scripts/check-agent-runtime.mjs` |
| 现有回归 | `bin` 入口仍追加在末尾；前置目录只在规定条件下出现 | 扩展 `scripts/check-runtime-env.mjs` |
| 协议 | 新字段的合法 / 非法取值；有 `url` 缺 `sha256` 时拒绝；非法时拒绝启动 | 扩展 `scripts/check-enterprise-file.mjs` |
| 安装 | 哈希不匹配时拒绝；平台不符时拒绝；解压中途失败不留残留；重复安装幂等；`current` 原子切换；解压出的文件不带 MOTW 或隔离属性 | `scripts/check-agent-runtime.mjs` |
| 不用重启 | 客户端运行中完成安装后，同一个 Agent 会话的下一条命令就能用上 Python | 实机冒烟 |
| Windows 实机 | 打包客户端 + 运行时包，用 `agentEnv()` 起 pwsh 执行 `python -c "import pandas, docx, openpyxl"`；PATH 同时有 `Path` / `PATH` 时确认前置生效；ACL 沙箱下用真实 Agent 跑一次办公 Skill 脚本；安装包旁边放 zip 时，交互安装和 `/S` 静默安装都能自动导入；全程不弹 UAC、SmartScreen 或防火墙提示 | 扩展 `scripts/smoke-package.mjs`，加手工验收清单 |
| macOS 实机 | 在没装 CLT 的干净机器上：识别时不弹 CLT 对话框；`sandbox-exec` 下跑一次办公 Skill 脚本；在已经给客户端授权过「文稿」的前提下，Python 读写文稿不再弹隐私提示；全程不弹 Gatekeeper 提示 | 扩展 `scripts/smoke-dmg.mjs`，加手工验收清单 |
| 制品 | 2.5 节的 CI 冒烟 | `.github/workflows/agent-runtime.yml` |

## 7. Skill 内容与文档

办公 Skill 放在我们自己的 `apps/server/office-skills/`，内容可以直接改：

- 去掉「preinstalled」这种说法，改成：「如果设置了 `DSH_AGENT_RUNTIME`，所需的 Python 包和 docx / pptxgenjs 都已就绪，不要再执行 `pip install` / `npm install`」；
- `NODE_PATH` 只对 `require()` 生效，ESM 的 `import` 不读它，所以 Skill 示例统一用 `require`。改之前要先核对现有示例的写法；
- 需要临时起本地服务时，要求监听 `127.0.0.1`，避免触发防火墙弹窗。

要同步更新的文档：

- `docs/enterprise.md` / `docs/enterprise.zh.md`：渠道 A / B 的配置方法、两个平台的系统目录、`agentRuntime` 字段、报错入口的含义、EDR 白名单用的哈希清单、和场景包禁用终端的关系；
- `docs/user-guide.md` / `docs/user-guide.zh.md`：一键安装和手动导入、设置页各状态的含义；明确提醒不要自己解压 zip；
- 新增 ADR-0010：运行时包和客户端分开发布；企业模式默认强制内置，缺包时不回退；Python 目录是唯一插到 PATH 前面的例外；通过固定路径做到装完不用重启。

## 8. 分期

每期一个 PR，可以单独合入。Windows 和 macOS 在每一期里一起做。

1. **诊断**：在 `agent-runtime.ts` 里实现本机 Python 识别（包括两个平台的占位符）和状态计算，设置页卡片只读展示，加日志。不改任何 PATH，风险最低，现场排查马上能用。
2. **制品**：锁文件、构建脚本、两平台 CI 构建与冒烟、独立 Release。
3. **接入客户端**：安装流程（渠道 C、D、E，包括 `installer.nsh` 的同目录复制和首次启动提示）、固定路径 `current`、`agentEnv()` 收拢三处 spawn、前置 PATH、注入环境变量，以及两个平台的实机冒烟。
4. **企业策略**：协议字段、渠道 A 和 B、controller、报错入口、控制台配置项。
5. **内容与文档**：Skill 文案、企业文档和用户文档、ADR-0010。

## 9. 待定事项

不阻塞第 1 期。

- **代码签名**：客户端目前没有 Windows 代码签名，也没有 Apple Developer ID。运行时包本期保留上游原有签名，不重新签名。等有了正式证书，再给运行时包里我们自己产出的文件签名并做 macOS 公证，同时用发布密钥签名 manifest。
- **解压库**：仓库里目前没有 zip 依赖，实现第 3 期时选定，要求维护活跃、能流式解压、发布时间超过 7 天。
- **控制台托管运行时包**：服务端模式下由控制台直接提供下载，渠道 B 就不用另外搭 HTTP 服务。下一期评估。
- **Windows ARM64**：本期不单独出包，靠 x64 模拟运行，需要实测一次。
- **离线全量安装包**：如果客户坚持「只能给员工一个 exe」，再另外出一个内网用的安装包，就是普通安装包里带上运行时 zip，安装时放进 `runtimes/inbox/`，复用渠道 C 的导入流程。运行时装在数据目录里，员工之后用普通安装包更新时运行时还在，所以不用单独维护一条更新渠道。等有客户明确要求再做。
