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
- Windows 安装程序会把应用完整解压到安装目录旁边，再改名替换（`scripts/installer-directories.nsh`）；在线更新每次下载完整安装包（`differentialPackage: false`）。
- macOS 用自签名证书签名（`scripts/sign-mac.mjs`），没有 Developer ID，没开 hardened runtime，也没有公证。
- macOS 上 Agent 子进程访问文稿、桌面、下载等受保护目录时，系统把这次访问算在客户端头上，授权也记在客户端名下（`src/main/mac-folder-access.ts`）。

## 目标与范围

**目标**：员工只拿到一个安装包，不需要做任何操作，或者最多点一次确认，Agent 就能离线运行 Python 脚本和办公 Skill 里的脚本。整个过程不要管理员权限，不弹系统安全提示，不改系统环境，不用重启客户端。

**本期**：

- Windows x64、macOS arm64（Apple 芯片）；
- 带 pandas 的完整集；
- 企业模式默认强制使用内置 Python，运行时缺失时不改用本机 Python。

**不在本期**：Linux、LibreOffice / Poppler、OCR（Tesseract）、接入内网 PyPI 镜像、Windows ARM64 单独出包（先靠 x64 模拟运行，需要实测一次）、macOS x64（Intel 芯片）运行时。

客户端仍然发布 macOS x64 和 Linux 安装包，但它们不带运行时。处理方式见 3.3。

## 决定

**主安装包里带上运行时 zip，作为一个单独的资源文件；客户端按需把它导入到数据目录。**

- 运行时 zip 仍然单独构建、单独发布，有自己的版本号。客户端发版时把固定版本的 zip 原样放进安装包的 `resources/agent-runtime/`，不解压。
- 客户端启动时比较版本：数据目录里已经装了同一版本或更高版本，就跳过；否则在后台导入（解压、校验、切换），装完不用重启。
- 企业模式自动导入。个人模式首次启动时问一次，同意后从本地 zip 导入，不用联网。
- 企业可以用 MDM 或内网下载地址提供另一个版本的运行时（例如锁定某个版本，或者紧急修复包）。企业指定的版本优先于客户端内置的版本。

### 这样做的好处

| 关注点 | 结果 |
|---|---|
| 员工拿到几个文件 | 一个安装包。内网个人用户也不需要再拷一个 zip |
| 每次更新重写几千个文件 | 安装程序每次只写一个约 100 MB 的 zip，速度快，杀毒软件扫一个文件也快。运行时版本没变就不会重新解压 |
| macOS 签名 | zip 对 .app 来说只是一个资源文件，被应用签名一起封装，里面的 Python 不用逐个签名 |
| 装不装由谁决定 | 在客户端里决定，不需要安装程序的组件选择页，也不用在更新时记住上次的选择 |

### 要接受的代价

1. **安装包变大**：从约 202 MB 涨到约 300–330 MB，每次在线更新全体用户都多下约 100 MB。
2. **磁盘多占约 100 MB**：zip 留在安装目录里，解压后的运行时在数据目录里，两份并存。zip 不能删：macOS 上删了会破坏应用签名，Windows 下次更新也会再写回来。
3. **运行时版本跟着客户端走**：Python 或包清单要升级，就得发一个客户端版本。企业可以通过 MDM 或下载地址单独升级（见 1.2）。
4. **发布流程多一步**：客户端发版时要先拿到对应版本的运行时 zip（见 2.5）。仓库是公开的，CI 时长免费。

### 放弃的方案

| 方案 | 放弃原因 |
|---|---|
| 运行时只单独发布，员工另外下载 | 员工要多拿一个文件或多做几步。内网个人用户只拿到安装包时，仍然解决不了问题 |
| 把解压好的 Python 打进主安装包 | 安装程序每次更新都会整体替换安装目录，Python 的几千个文件每次都要重写，杀毒软件也要重扫；macOS 上 .app 里的每个 Mach-O 都要用应用身份重新签名 |
| 同一个安装包里做成可选组件 | 问题和上一条一样；另外 macOS 的 dmg 是拖进「应用程序」安装的，没有可选组件；electron-builder 的 NSIS 不直接支持组件选择页，「上次勾没勾」还要在更新时保留下来 |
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
| 把运行时放到电脑上 | 跟着客户端安装包一起来，按用户安装，不需要管理员权限 | 跟着 dmg 里的 .app 一起来 | 企业另外指定版本时，用 MDM 推送或内网下载地址（见 1.2） |
| 导入（解压安装） | 解压到用户目录，不需要管理员权限，不弹 UAC | 解压到用户目录，不需要管理员密码 | 客户端在后台用 JS 解压，不调用资源管理器、访达或 `ditto` |
| 系统安全提示 | SmartScreen 只检查通过资源管理器打开、带 MOTW 的文件。Agent 用 CreateProcess 启动 `python.exe`，客户端自己写出的文件也不带 MOTW，所以**不会弹** | Gatekeeper 只检查带隔离属性的文件。客户端自己写出的文件没有这个属性，所以**不会弹**。Apple Silicon 要求代码至少有 ad-hoc 签名，python-build-standalone 和 wheel 里的二进制本身带链接器签名 | 解压时不传递 MOTW 或隔离属性；不修改任何二进制，保留原有签名，CI 用 `codesign --verify` 检查 |
| 隐私授权（TCC） | 不涉及 | Agent 用 Python 读写文稿、桌面、下载时，授权记在客户端名下。员工已经给客户端授过权的话，**不会再弹**；没授过权的话，和现在用 node 时弹的是同一个提示 | 不需要新增权限说明 |
| 杀毒 / EDR | 安装和更新时只多写一个 zip。首次导入时解压几千个文件会被扫描，变慢；用户目录里没签名的 `python.exe` 可能被启发式规则盯上 | 开了白名单模式的 EDR（如 Santa）可能拦截没有 Team ID 的二进制 | 导入在后台进行；Windows 改用 python.org 官方 NuGet 包，`python.exe` 和核心 DLL 带 Python 软件基金会（PSF）的签名（见 2.1）；`runtime.json` 里列出所有文件的哈希，方便 IT 加白名单 |
| 防火墙 | Agent 脚本监听 `0.0.0.0` 时（如 `python -m http.server`），Windows 防火墙会弹窗，而且放行要管理员权限 | 开了应用防火墙时会问「是否允许 python3 接受传入连接」 | Skill 指引里要求监听 `127.0.0.1`。这一点无法彻底避免，属于低频场景 |
| 生效时机 | — | — | PATH 指向一个固定路径 `runtimes/agent/current`，导入完成后**马上生效，不用重启客户端**（见 3.3） |
| 客户端更新 | 只重写安装目录里的一个 zip | 拖入新的 .app 时一起替换 | 内置 zip 的版本没变，就不重新导入 |
| 卸载 | — | — | 跟着客户端数据目录一起删，不在系统里留东西 |

### 1.2 运行时从哪里来

| 来源 | 适用场景 | 员工要做的事 |
|---|---|---|
| **内置**（默认） | 所有 Windows x64 和 macOS arm64 用户 | 企业模式下无；个人模式下首次启动时点一次确认 |
| A. MDM 推送到系统目录 | 企业想用和内置不同的版本，并且有 MDM 或软件分发系统 | 无 |
| B. 期望状态里给内网下载地址 | 企业想用和内置不同的版本，但没有 MDM；服务端模式下可以指向控制台服务端 | 无。客户端在后台下载、校验、导入 |
| C. 手动导入 zip | 兜底，例如个人用户想先用上新版本的运行时 | 在设置页点「导入运行时包」并选择文件 |

**用哪个版本：**

- 期望状态里写了本平台的 `sha256`（见 4.1）时，只认这个包：内置 zip 的哈希一致就导入内置的；不一致就从 A 或 B 取。客户端内置的版本不会覆盖企业指定的版本。
- 没有企业指定时，目标版本取内置 zip 和已安装版本里较高的那个。已安装的版本大于或等于内置版本，就跳过导入；所以手动导入的新版本不会被内置的旧版本覆盖。

**什么时候导入：**

- **企业模式**：启动时自动在后台导入，不阻塞客户端启动。
- **个人模式**：本平台有内置 zip、Python 状态是「未安装」或「只有占位符」时，首次启动问一次：「是否安装 Python 办公运行时？会在本机占用约 250 MB 空间，不需要联网。」选项为「安装」和「暂不安装」。选「暂不安装」后不再主动提示，记在 `settings.json` 里，设置页仍然保留「安装」按钮。本机已有可用的 Python 3.10+ 时不提示。
- 已经装过的用户，客户端更新带来更高版本的内置 zip 时，自动在后台升级，不再询问。

**其他：**

- B 的下载走 Electron 的 `net.fetch`，和客户端在线更新用同一套代理和证书逻辑：沿用系统代理、PAC 和系统证书库。
- 导入前先检查磁盘空间，需要解压后体积的约 2 倍。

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

**运行时包本身**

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

发布：tag 用 `agent-runtime-v<pyver>-r<n>`，作为独立的 GitHub Release，两个平台的包放在同一个 Release 里。企业做 A、B 渠道和用户手动导入，都用这里的包。

**打进客户端安装包**

- 新增 `runtime-packs/agent/pin.json`，写明客户端要内置的运行时版本，以及每个平台 zip 的 sha256。改这个文件就是升级内置运行时。
- 客户端发布流程（`.github/workflows/release.yml`）在 Windows x64 和 macOS arm64 两个构建里，先从运行时包的 Release 下载 `pin.json` 指定的 zip，校验 sha256，再放到 `resources/agent-runtime/`。macOS x64 和 Linux 构建不放。
- Windows 用 `electron-builder.yml` 的 `win.extraResources`。macOS 的 arm64 和 x64 共用 `mac` 配置，所以要在 `scripts/package-mac-dmg.mjs` 里按架构决定放不放。
- zip 原样放入，不解压。macOS 上它作为 `Contents/Resources` 里的普通资源，由 `scripts/sign-mac.mjs` 签应用时一起封装，里面的 Mach-O 不需要单独签名。
- 本地开发构建拿不到 zip 时，客户端当作「本平台没有内置运行时」处理，不报错。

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

内置 zip 的位置：打包后是 `process.resourcesPath/agent-runtime/`，目录下只有一个 zip。

### 3.2 识别本机 Python

**两个平台都一样**：在 PATH 上找候选文件（Windows 是 `python.exe` / `python3.exe`，macOS 是 `python3`），执行 `-c "import sys;print(*sys.version_info[:2])"`，超时 3 秒，要求版本 ≥ 3.10。结果整个进程只算一次（和 `ensureShims` 一样做 memo）。

**要先排除的占位符**：

- **Windows**：在 `WindowsApps` 目录下，或者是 reparse point 别名的候选，直接跳过，不执行。
- **macOS**：`/usr/bin/python3` 只有在 `xcode-select -p` 成功（说明装了 CLT）时才执行。否则直接跳过，**绝不执行它**，因为一执行就会给员工弹出安装对话框。装了 CLT 时，它是 3.9，也会被版本要求排除。

### 3.3 选择规则与固定路径

**选择规则**（「有运行时」指数据目录里已经导入，或者正在导入）：

| 模式 | 有运行时 | 没有运行时 |
|---|---|---|
| `bundled`（企业默认） | 用内置的，插到 PATH 前面 | 写报错入口（见 3.5），不改用本机 Python |
| `local-first`（个人默认） | 本机有 Python ≥ 3.10 就用本机的，否则用内置的并插到前面 | 用本机的；本机也没有就是 `missing` |

**没有内置运行时的平台**（Intel Mac、Linux）：不论哪种模式都按 `local-first` 处理，也不写报错入口，免得企业模式把这些机器上的 Python 整个挡掉。企业通过 A、B 给这些平台提供了包时除外。设置页显示「本平台暂不提供内置运行时」。

**固定路径：装完不用重启**

`dsh web` 启动时 Agent 的 PATH 就定下来了。如果 PATH 里写的是带版本号的目录，运行时导入完成后必须重启客户端才能生效。所以 PATH 里只写一个固定路径：

```
<客户端目录>/runtimes/agent/current      Windows 用目录联接（junction），macOS 用符号链接
```

- 前置顺序：`current` 下的解释器目录（Windows 是 `current\python`，macOS 是 `current/python/bin`）→ 报错入口目录（仅 `bundled` 模式）→ 原 PATH → 现有 `bin` 目录（仍然追加在末尾）。
- `current` 不存在时，shell 会跳过这个 PATH 项，命令落到报错入口上；后台导入完成、`current` 建出来之后，Agent 下一条命令就能直接用上，**不用重启客户端**。
- `local-first` 模式下，本机没有可用 Python 时也提前写入这个固定路径，个人用户确认安装后同样马上生效。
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

`local-first` 模式下，启动时本机没有可用 Python，就按「使用内置」来设置环境变量。这样之后确认安装完，不重启也能用。

### 3.5 企业模式强制内置、但还没导入时的报错入口

在 `<客户端目录>/runtimes/agent-missing/` 里写入口：Windows 是 `python.cmd`、`python3.cmd`，macOS 是可执行的 `python3`、`python` shell 脚本。它们排在 `current` 后面、原 PATH 前面，只输出一句话，然后以非零退出码退出（Windows 用 9009，macOS 用 127）：

> 组织要求使用内置 Python 运行时，但本机还没准备好。如果刚启动客户端，请稍候再试；否则请联系 IT。

内置 zip 正常时，这个入口只在首次导入的那几十秒里可能被碰到。它主要防的是：企业指定的版本还没到位，或者导入失败。这样 Agent 拿到的是明确、可执行的错误信息，不会在员工不知情的情况下改用本机的 Python 环境。这里用 `.cmd` 没问题，因为它只报错，不转发参数。

### 3.6 接入现有的启动环境

现在有三处 spawn 各自拼环境变量：`src/main/index.ts` 里的 dsh CLI 调用和 `dsh web` 启动，以及 `src/main/plugin-recovery-controller.ts`。改法：

- 在 `runtime-environment.ts` 里新增 `agentEnv()`，返回 `{ PATH, ...env }`，三处 spawn 都改用它；
- `childPath()` 按 3.3 的顺序拼 PATH；
- 更新 `ensureShims` 上方「追加、绝不前置」的注释，写明 Python 目录是唯一的例外，以及原因（占位符、企业环境一致性）。

**风险**：Windows 上展开 `process.env` 后键名是 `Path`，再写 `PATH` 就会同时存在两个键。现有代码一直这么写没出过问题，但「插到前面」能不能真正生效，要在 Windows 上用 pwsh 实测（见第 6 节）。

### 3.7 导入流程

所有来源（内置、A、B、C）都走同一个流程：

1. 读取 zip：内置的从 `resources/agent-runtime/` 读，A 从系统目录读，B 下载到临时目录，C 读用户选择的文件；
2. 如果期望状态固定了 sha256，先校验整个 zip，不匹配就拒绝；
3. 用 JS 解压库解压到 `runtimes/agent/.staging-<随机>/`，不调用资源管理器、访达或 `ditto`。用哪个库实现时再定，要求是维护活跃、能流式解压；
4. 确认 `runtime.json` 里的平台和架构和本机一致，再逐个文件校验 sha256；
5. rename 到 `runtimes/agent/<version>/`，再原子地切换 `current`；
6. 任何一步失败都删掉 staging 目录，不留残留。设置页显示失败原因。

同一时间只运行一个导入任务；客户端启动时如果发现上次留下的 staging 目录，先清掉。

系统目录的位置复用 `systemManagedDir()`：

- Windows：`%ProgramData%\DSH Desktop Pro\runtimes\`
- macOS：`/Library/Application Support/DSH Desktop Pro/runtimes/`

完整性：本期做 manifest 逐文件哈希校验，企业可以固定 zip 的 sha256。内置 zip 在发布流程里已经按 `pin.json` 校验过。用发布密钥签名 manifest 留到下一期，和 ADR-0003 的签名方案对齐。

卸载客户端时，Windows 按 `scripts/installer-directories.nsh` 的现有逻辑一起删除；macOS 和现有数据目录的处理方式一致。

## 4. 企业策略

### 4.1 期望状态新增字段

在 `packages/protocol/src/desired-state.ts` 的 `DesiredState` 中增加：

```ts
agentRuntime?: {
  /** 企业模式缺省为 'bundled'。 */
  python?: 'bundled' | 'local-first'
  /**
   * 企业指定的运行时包，优先于客户端内置的版本。
   * 只写 sha256：内置 zip 或系统目录里的 zip 匹配才导入。
   * 同时写 url：本机没有匹配的包时，从内网地址下载。
   */
  packages?: Partial<Record<'win-x64' | 'mac-arm64', { sha256: string; url?: string }>>
}
```

- `validateDesiredState` 校验：`python` 必须是两个取值之一；`sha256` 必须是 64 位十六进制；`url` 必须是 http(s) 地址。非法值走现有的 invalid → 拒绝启动路径。
- 文件模式（`managed.json`）和服务端模式共用这个字段，控制台（`apps/console`）的策略编辑页增加对应配置项。服务端托管运行时包留到下一期，本期 `url` 可以是任意内网 HTTP 服务。
- 企业 controller 提供 `pythonMode()`：个人模式返回 `local-first`；企业模式返回 `state.agentRuntime?.python ?? 'bundled'`。
- 不写 `packages` 时，企业模式直接用客户端内置的运行时，IT 什么都不用配。

### 4.2 已知限制

场景包如果禁用了终端 / shell 工具，Python 照样跑不了，运行时改变不了这一点。企业文档里要写明。

## 5. 设置页与诊断

- 设置页新增「Agent 运行环境」卡片，参照 `src/main/pages/settings.ts` 现有运行时卡片的写法：
  - Python：内置 3.12.8 / 本机 3.11.4（显示路径）/ 只有占位符 / 安装中（显示进度）/ 未安装 / 组织要求内置但还没准备好 / 本平台暂不提供内置运行时；
  - 办公库：已就绪 / 不可用；
  - 版本信息：客户端内置的版本、已安装的版本、企业指定的版本（如果有）；
  - 操作按钮：安装（个人模式，从内置 zip 导入）、导入运行时包、复制环境信息；
  - 企业模式下模式选择锁定，显示「由组织管理」。
- 日志沿用 `[desktop] ...` 格式，启动时和状态变化时各打一行，例如 `[desktop] agent python: bundled 3.12.8 (<dir>)`、`[desktop] agent python: importing built-in 3.12.8-r1`、`[desktop] agent python: missing (enforced)`。
- 仓库里目前没有统一的「导出诊断包」入口。本期先靠设置页的「复制环境信息」和日志，以后有诊断包再并进去。
- 设备运行时状态上报到控制台：下一期。

## 6. 测试

| 层 | 内容 | 位置 |
|---|---|---|
| 纯逻辑 | 目标版本选择（企业指定 > 已安装与内置中较高的版本）；占位符识别（Windows 的 WindowsApps，macOS 没装 CLT 时绝不执行 `/usr/bin/python3`）；模式 × 本机状态的决策表；首次启动提示的出现条件；环境变量组装；PATH 顺序 | 新增 `scripts/check-agent-runtime.mjs` |
| 现有回归 | `bin` 入口仍追加在末尾；前置目录只在规定条件下出现 | 扩展 `scripts/check-runtime-env.mjs` |
| 协议 | 新字段的合法 / 非法取值；非法时拒绝启动 | 扩展 `scripts/check-enterprise-file.mjs` |
| 导入 | 同版本跳过；内置版本低于已安装版本时跳过；哈希不匹配时拒绝；平台不符时拒绝；解压中途失败不留残留；残留的 staging 目录在启动时清掉；`current` 原子切换；解压出的文件不带 MOTW 或隔离属性 | `scripts/check-agent-runtime.mjs` |
| 发布产物 | Windows x64 和 macOS arm64 安装包里有 `resources/agent-runtime/*.zip` 且哈希与 `pin.json` 一致；macOS x64 和 Linux 安装包里没有；macOS 应用签名校验通过 | 扩展 `scripts/check-release-artifacts.mjs` |
| 不用重启 | 客户端运行中完成导入后，同一个 Agent 会话的下一条命令就能用上 Python | 实机冒烟 |
| 更新 | 从带运行时的版本更新到内置版本相同的新版本：不重新导入，Agent 仍能用 Python；更新到内置版本更高的新版本：后台自动升级 | 实机冒烟 |
| Windows 实机 | 打包客户端首次启动后导入内置运行时，用 `agentEnv()` 起 pwsh 执行 `python -c "import pandas, docx, openpyxl"`；PATH 同时有 `Path` / `PATH` 时确认前置生效；ACL 沙箱下用真实 Agent 跑一次办公 Skill 脚本；全程不弹 UAC、SmartScreen 或防火墙提示 | 扩展 `scripts/smoke-package.mjs`，加手工验收清单 |
| macOS 实机 | 在没装 CLT 的干净机器上：识别时不弹 CLT 对话框；`sandbox-exec` 下跑一次办公 Skill 脚本；在已经给客户端授权过「文稿」的前提下，Python 读写文稿不再弹隐私提示；全程不弹 Gatekeeper 提示 | 扩展 `scripts/smoke-dmg.mjs`，加手工验收清单 |
| 运行时包 | 2.5 节的 CI 冒烟 | `.github/workflows/agent-runtime.yml` |

## 7. Skill 内容与文档

办公 Skill 放在我们自己的 `apps/server/office-skills/`，内容可以直接改：

- 去掉「preinstalled」这种说法，改成：「如果设置了 `DSH_AGENT_RUNTIME`，所需的 Python 包和 docx / pptxgenjs 都已就绪，不要再执行 `pip install` / `npm install`」；
- `NODE_PATH` 只对 `require()` 生效，ESM 的 `import` 不读它，所以 Skill 示例统一用 `require`。改之前要先核对现有示例的写法；
- 需要临时起本地服务时，要求监听 `127.0.0.1`，避免触发防火墙弹窗。

要同步更新的文档：

- `docs/enterprise.md` / `docs/enterprise.zh.md`：默认即用内置运行时、需要指定版本时 A / B 的配置方法、两个平台的系统目录、`agentRuntime` 字段、报错入口的含义、EDR 白名单用的哈希清单、和场景包禁用终端的关系；
- `docs/user-guide.md` / `docs/user-guide.zh.md`：首次启动提示、设置页各状态的含义、手动导入；明确提醒不要自己解压 zip；
- 新增 ADR-0010：主安装包内置运行时 zip、按需导入到数据目录；企业模式默认强制内置，缺失时不回退；Python 目录是唯一插到 PATH 前面的例外；通过固定路径做到导入后不用重启。

## 8. 分期

每期一个 PR，可以单独合入。Windows 和 macOS 在每一期里一起做。

1. **诊断**：在 `agent-runtime.ts` 里实现本机 Python 识别（包括两个平台的占位符）和状态计算，设置页卡片只读展示，加日志。不改任何 PATH，风险最低，现场排查马上能用。
2. **运行时包**：锁文件、构建脚本、两平台 CI 构建与冒烟、独立 Release。
3. **接入客户端**：`pin.json` 和发布流程把 zip 放进安装包；内置 zip 导入（含版本比较和跳过）、首次启动提示、手动导入（C）；固定路径 `current`；`agentEnv()` 收拢三处 spawn、前置 PATH、注入环境变量；发布产物检查和两个平台的实机冒烟。
4. **企业策略**：协议字段、A 和 B、controller、报错入口、控制台配置项。
5. **内容与文档**：Skill 文案、企业文档和用户文档、ADR-0010。

## 9. 待定事项

不阻塞第 1 期。

- **代码签名**：客户端目前没有 Windows 代码签名，也没有 Apple Developer ID。运行时包本期保留上游原有签名，不重新签名。等有了正式证书，再给运行时包里我们自己产出的文件签名并做 macOS 公证，同时用发布密钥签名 manifest。
- **解压库**：仓库里目前没有 zip 依赖，实现第 3 期时选定，要求维护活跃、能流式解压、发布时间超过 7 天。
- **控制台托管运行时包**：服务端模式下由控制台直接提供下载，B 就不用另外搭 HTTP 服务。下一期评估。
- **Windows ARM64**：本期不单独出包，靠 x64 模拟运行，需要实测一次。
