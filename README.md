# DSH Desktop Pro

中文 | [English](README_EN.md)

**让 AI 在企业里“既能提效、又管得住”的 DeepSeek Harness（`dsh`）桌面客户端与开源管理平台。IT 一次配置好模型算力、MCP 服务、插件、Skill 方法论、工具安全边界与品牌标识，员工登录即可安全开工；没有企业配置的个人电脑上，同一安装包也可作为个人桌面客户端开箱即用。**

> [!IMPORTANT]
> **这是社区维护的非官方项目。** 本项目不是 DeepSeek 官方产品，也不代表 DeepSeek。`DeepSeek`、`DeepSeek Harness`、`dsh` 及相关名称和标识归各自权利人所有。

![DSH Desktop Pro 企业管理控制台概览](docs/images/console-overview.png)

## 产品观点与企业真实场景

### 我们的产品观点

- **增效是企业愿意试的理由，管得住是企业敢推广的条件。** 员工拿到适合本职工作的模型、工具和方法，登录就能开工；IT 负责人可以按岗位授权、按人或部门设额度，并清晰看到经公司服务端代理的每一笔用量、费用与策略拦截。
- **真正值得留下的是做事的方法。** 一个熟练运营摸索出来的品牌口径、写作步骤和审稿标准，可以直接沉淀进公司 Skill 库；同岗位同事一键复用，新员工接手时也有现成的起点，能力沉淀在组织而非个人电脑里。
- **AI 沉淀下来的数据与方法，才是企业未来的核心资产。** 购买闭源 SaaS 工具，团队的业务提示词、工作流、调用明细与组织知识往往被锁在外部黑盒里，既带不走也留不住；DSH Desktop Pro 全栈开源、支持企业私有化部署，模型路由、技能库、用量数据与审计日志全部留在企业自己的服务器与数据库中。

### IT 负责人最关心的四个落地场景

| 企业真实痛点 | DSH Desktop Pro 如何解决 |
|---|---|
| **担心普通员工无意中越权操作**<br>怕把强大的 Agent 发下去后，员工误引导 AI 执行命令行、内网扫描、渗透测试、高频爬虫或危险脚本，带来安全与合规事故 | 通过场景包按岗位精准收紧工具边界：非技术岗位分配 **「办公安全」**（禁用 `bash` 与终端，仅保留安全文档生成）或 **「严格管控」**（连代码执行一并禁用，仅保留阅读、写作与检索）。被禁用的工具不会提供给模型，拦截记录自动上报并写入防篡改链式审计日志。 |
| **需要为管理层与核心团队配专属算力**<br>老板和重点岗位需要顶级推理/长文本模型与充裕额度，同时要防止全员无节制消耗预算 | 场景包支持按全员、部门与**指定个人**精细叠加；在统一模型库中对接多家上游或私有部署模型，为老板与核心团队单独绑定旗舰模型与更高个人额度覆盖，其余岗位按预算设定周期上限，超限自动降级至高性价比模型而不中断工作。 |
| **普通白领不会找、不会装，自行下载怕中病毒**<br>非技术同事不了解如何检索、下载第三方 AI 工具与环境依赖，自行搜索下载极易误装捆绑木马或恶意软件 | 全公司统一分发 IT 校验过的单一安装包（内置固定版本官方运行时，免装 Node.js / CLI），并可定制企业白标 Logo 与应用名；员工无需自己找工具、配环境或挑插件，登录公司账号即进入专属「企业工作台」；插件由 IT 审核后固定版本上架，发现风险一键全员卸载。 |
| **个人买会员 / API 单独报销，流程繁琐且成本黑箱**<br>员工各自充值订阅并零散贴发票报销，财务难以核算真实使用情况，离职后密钥也难以收回 | 企业统一采购模型与 MCP 服务，真实上游密钥加密保存于服务端，员工端仅使用自动签发的单设备访问密钥，彻底免除个人垫资与零散报销；控制台按成员、部门、模型和 MCP 自动汇总调用与费用，一键导出 UTF-8 CSV 供财务直接对账与部门分摊。 |

## 定位与版本对比

客户端直接加载官方 Web UI，安装包内已包含固定版本的官方 `@deepseek-ai/dsh` 运行时，无需额外安装 Node.js 或 `dsh` CLI。企业功能由桌面客户端与开源管理服务端（`apps/server` + Web 控制台）协同提供。

| 能力维度 | 企业使用（核心能力） | 个人使用 |
|---|---|---|
| **入口与品牌** | 内嵌原生「企业工作台」，支持自定义组织名称、应用品牌名、工作台入口名与 Logo 并热同步 | 默认「桌面设置」入口，个人开箱即用 |
| **接入方式** | 飞书 / 钉钉 / 企业微信 / OIDC SSO 登录，或下发签名 `managed.json` 离线接入 | 安装后填入自己的 API Key 即可使用 |
| **模型与 MCP** | 服务端模型库与远程 Streamable HTTP MCP 代理，真实密钥不出服务端，端侧持单设备密钥 | 使用个人 API Key 与本地/自定义 MCP |
| **Skill 与插件** | 19 套部门与办公 IM 场景包模板 + 70 个开源预置 Skill + 离线内置 Word/Excel/PPT/PDF 核心包 + 公司插件市场与 24h 短期令牌 | 内置 [DSH Market Pro](https://github.com/bruc3van/dsh-market-pro) 与精选插件订阅 |
| **额度与审计** | 模型 + MCP 统一四级周期额度、超限降级、财务 CSV 对账、工具禁用拦截与防篡改链式审计 | 无服务端额度与集中审计 |
| **数据隔离** | 独立企业数据目录，受组织「个人模式策略」控制，不读写个人 `~/.dsh` | 使用个人 `~/.dsh` 或客户端独立目录 |

> [!NOTE]
> 企业功能自 `0.7.0` 起正式提供；管理控制台与服务端采用独立版本号（`console-v*`）与独立更新日志发布，详见[控制台更新日志](apps/console/CHANGELOG.md)与[企业部署指南](docs/enterprise.zh.md)。

---

## 企业版核心功能

### 端云协同架构

```mermaid
flowchart LR
  C["DSH Desktop Pro 客户端（企业工作台 · 品牌白标 · 独立数据目录）"] -->|"OIDC / IM 登录 & 签名拉取配置"| S["开源管理服务端 apps/server"]
  C -->|"个人设备网关密钥 (sk-dsh-...)"| LLM["模型服务端代理 /llm/v1/*"]
  C -->|"个人设备网关密钥 (sk-dsh-...)"| MCP["远程 MCP 代理 /mcp/:id"]
  LLM -->|"鉴权 · 限额降级 · 注入企业密钥"| UP1["OpenAI 兼容上游 / LiteLLM"]
  MCP -->|"实时权限 · tools/call 计数 · 注入 Token"| UP2["远程 Streamable HTTP MCP"]
  IT["IT 管理员 / 审计员"] -->|"Web 管理控制台 /console/"| S
  IDP["飞书 / 钉钉 / 企业微信 / OIDC"] <-->|"通讯录同步与单点登录"| S
  S --> DB[("PostgreSQL / SQLite")]
```

### 1. 客户端原生「企业工作台」与组织品牌白标

- **原生侧边栏工作台**：桌面端通过官方插件槽位将「企业工作台」直接集成至官方 Web UI 左侧边栏（不维护分叉界面，外部浏览器访问本地服务时自动静默），员工无需切出客户端即可管理企业资源：
  - **概览**：展示当前连接状态（在线 / 离线宽限 / 文件模式）、配置修订号（`rN`）、一键立即同步与导出诊断包。
  - **公司 Skill 库**：查看全员或部门自动下发的 Skill，一键安装 / 卸载组织开放员工自选的 Skill。
  - **公司 MCP 库**：查看企业下发与代理的 MCP 服务，一键订阅 / 取消自选 MCP。
  - **我的额度**（服务端模式）：实时查看当前周期内模型费用、Token、请求数与代理 MCP 调用次数的使用进度及重置时间。
  - **客户端设置**：支持手动同步、诊断包导出、企业 / 个人模式切换（受组织策略控制）与退出登录。
- **底部状态智能提示条**：当设备处于离线宽限期、配置存在异常或阻断型额度耗尽时，界面底部自动提示并支持一键跳转对应页签处理。
- **品牌白标与在线热同步**：控制台「品牌与个性化」（`#/branding`）支持自定义**组织名称**、**应用品牌名称**（替换客户端左上角侧边栏与窗口标题）、**工作台导航名称**及上传方形 **品牌 Logo**（支持 PNG / JPG / WebP / SVG，自动居中裁剪缩放为 128×128，SVG 经白名单安全清洗防 XSS）。控制台提供实时侧边栏预览，保存后所有在线客户端无需重启即可自动同步生效。

![客户端原生企业工作台与组织品牌白标效果](docs/images/dsh-desktop-workbench.png)

![控制台品牌与个性化实时侧边栏预览](docs/images/console-branding.png)

### 2. 场景包治理、19 套场景模板、70 个开源预置 Skill 与内置办公核心包

- **场景包全生命周期与 Skill 库单源互通**：支持将模型、MCP、插件订阅、Skill 与工具策略打包为「场景包」，按全员、部门（递归继承子部门）或个人合并下发；场景包通过 `spec.skillLibrary` 直接引用「Skill 库」条目，在「Skill 库」更新任意 Skill 后，所有引用它的场景包自动同步生效，已有内嵌 Skill 也可一键「转入 Skill 库」。支持版本回滚、软归档与恢复、`baseVersion` 乐观锁防并发覆盖及未保存草稿暂存，在线设备几秒内应用配置修订（`rN`），断网时在宽限期内平滑兜底。
- **19 套预置场景包模板**（`#/profiles/templates`）：开箱内置 5 大类共 **19 套**标准中文部门、岗位与办公 IM 模板，支持按部门名称关键词自动匹配组织目录树（自动去重避免父子部门重复绑定），并依据模型标签（`reasoning` / `code` / `long` / `vision` / `fast`）自动选配默认模型，创建时自动将缺失的预置 Skill 写入「Skill 库」并建立引用（永不覆盖库中已有同名自定义版本）：
  - **全员通用（1 套）**：全员基础包（项目状态汇报、跨源信息综合、企业内部沟通与中文去 AI 味润色，不限制工具）。
  - **办公 IM 联动（3 套）**：飞书（官方 `larksuite/cli`，MIT，11 个技能）、钉钉（官方 `DingTalk-Real-AI/dingtalk-workspace-cli / dws`，Apache-2.0，9 个技能）、企业微信（官方 `WecomTeam/wecom-cli`，MIT，9 个技能）；默认不自动勾选，若同时存在禁用终端命令行的受控部门包，控制台实时提示权限并集冲突。
  - **职能部门（5 套）**：行政办公（国标公文排版与制度流程文档）、人力资源（招聘管线、结构化面试与绩效评估）、财务会计（三大报表、预算差异与账目核对）、法务合规（合同红线审查、NDA 初审与合规检查）、采购供应链（供应商评审与供应链风险矩阵）。
  - **业务部门（4 套）**：销售商务（拜访准备与异议应答）、市场品牌（转化文案、内容策略与 SEO 审计）、客户服务（工单分级路由与共情回复）、运营增长（产品上线攻略、A/B 测试与流程优化）。
  - **产品与技术（6 套）**：产品经理（PRD 与 Mermaid 图）、设计创意（UI/UX Pro Max 与前端视觉设计）、研发工程（PR 评审、系统化调试、OWASP 安全加固与架构图）、测试质量（官方 Playwright CLI、Web 测试与 TDD）、运维与 IT 支持（运维手册 SOP 与故障应急复盘）、数据分析（数据分析简报与 SQL 调优）。
- **70 个纯开源预置 Skill 库**：精选飞书/钉钉/企业微信官方开源套件与 `skills.sh` 规范上游仓库（`anthropics/skills`、`anthropics/knowledge-work-plugins`、`op7418/Humanizer-zh`、`chinese-official-writing-skill`、`coreyhaines31/marketingskills`、`ui-ux-pro-max`、`obra/superpowers`、`security-and-hardening`、`microsoft/playwright-cli`、`sql-optimization`、`mermaid-diagrams` 等），全部采用 **MIT / Apache-2.0** 协议、锁定上游 40 位 commit 并随服务端镜像离线分发（含 SHA-256 校验）。可在「Skill 库 → 从预置库导入」中按分类筛选、中英文检索、在线预览 `SKILL.md` 并一键导入（可选按场景包 / 全员 / 员工自选下发）。
- **三级岗位工具安全策略**：模板与自定义场景包均可按岗位精准收紧端侧执行边界——**不限制工具（`standard`）**、**办公安全（`office`：禁用命令行与终端，保留代码执行用于生成文档）**、**严格管控（`strict`：禁用命令行、终端与代码执行，仅保留阅读、写作与检索）**。
- **内置办公安全核心包（`console-v1.3.0`）**：管理服务端随镜像内置 Anthropic 官方 **Word（`docx`）、Excel（`xlsx`）、PowerPoint（`pptx`）、PDF（`pdf`）** 四大办公文档 Skill（锁定上游提交并附带 Apache-2.0 许可证与 SHA-256 清单）。纯内网部署不依赖 GitHub，升级不会静默改写已安装内容；控制台 Skill 库可识别「未启用 / 已启用 / 同名自定义」状态并一键事务级启用缺失项，且支持同修订内容复用与 gzip 压缩下发。

![19 套企业部门与办公 IM 预置场景包模板](docs/images/console-templates.png)

![公司 Skill 库与内置办公安全核心包](docs/images/console-skills.png)

![从开源预置库检索预览并一键导入 Skill](docs/images/console-preset-skills.png)

### 3. 模型库、远程 MCP 服务端代理与统一额度管控

![MCP 库与服务端代理配置](docs/images/console-mcps.png)

- **统一模型库与服务端代理**：在控制台「模型库」中集中对接任意 OpenAI 兼容上游或 LiteLLM，配置目录可见性、单价与标签；停用仍在场景包或回退策略中的模型时提供依赖保护，未登记模型调用直接拒绝。
- **远程 Streamable HTTP MCP 服务端代理**：支持从标准 `mcpServers` JSON 批量导入企业 MCP；开启「经内置网关代理」后，真实上游 URL（含查询参数密钥）与 Headers 加密保存在服务端，下发给员工端时自动改写为 `/mcp/<mcpId>` + 个人设备访问密钥，支持 JSON / SSE 流式响应与 `Mcp-Session-Id` 透传。**真实模型与 MCP 上游密钥永不出服务端。**
- **模型与 MCP 统一额度管控**：同一套额度体系覆盖 **模型调用**（费用 / Token / 请求数，超限支持硬拦截或自动降级至更经济的模型）与 **MCP 代理调用**（支持按「全部代理 MCP」或指定 MCP 限制调用次数，仅对 `tools/call` 计数，`initialize` 与 `tools/list` 不计入额度，超限时向模型返回清晰提示）：
  - **四级覆盖范围**：全公司合计、部门合计（递归包含子部门）、每位成员默认上限、指定成员覆盖。
  - **多统计周期**：每分钟、每 5 小时（滚动窗口）以及每日、每周、每月（按服务端时区重置）。
- **用量分析与财务对账导出**：分别提供模型用量（请求数、Token、费用、首字延迟）与 MCP 用量（调用总量、成功率、平均及 P50 / P95 耗时，按 MCP / 工具名 / 成员 / 部门排行及失败拦截明细），均支持 UTF-8 CSV 导出对账。

![MCP 调用统计与明细分析](docs/images/console-mcp-usage.png)

![模型与 MCP 统一额度管控](docs/images/console-quotas.png)

### 4. 组织通讯录同步、插件治理与企业级安全审计

![成员与组织目录树管理](docs/images/console-members.png)

- **组织目录树与身份源集成**：支持飞书 / 钉钉 / 企业微信通讯录自动同步、CSV 增量导入预览及任意 OpenID Connect（OIDC）SSO 登录；控制台采用「左侧组织目录树 + 右侧成员与设备详情」布局，直观查看每位成员的生效配置、近 30 天用量与个人额度。
- **公司插件市场与安全分发**：IT 审核通过的插件固定版本上架到公司插件市场并置顶展示在客户端「发现」页；插件市场索引采用 **24 小时轮换的短期签名令牌**；发现高危插件时一键禁用，所有在线设备自动卸载。
- **端侧安全隔离与即时吊销**：
  - 每台已接入设备持有独立的设备访问密钥，员工离职或被停用后密钥立即失效，端侧自动清除企业配置并记录主动/被动离网状态。
  - 企业模式使用独立数据目录，不读写个人 `~/.dsh`；管理员可通过组织级「个人模式策略」开关控制员工是否允许切回个人模式。
  - 被场景包禁用的工具不会暴露给模型，拦截事件自动上报；服务端所有管理操作与安全事件写入 **防篡改链式审计日志**，支持逐条校验防删改。

---

## 企业部署、接入与版本状态

### 两种部署方式

| 部署模式 | 适用阶段与特点 | 快速启动 |
|---|---|---|
| **文件模式** | 零服务端依赖，将签名的 `managed.json` 放置到系统目录即可下发模型地址、插件订阅、Skill 与工具策略 | 按 [企业部署指南](docs/enterprise.zh.md) 生成配置 |
| **服务端模式** | 完整体验控制台、IM/OIDC 登录、场景包、品牌白标、模型/MCP 代理、额度管控与链式审计（Docker Compose + PostgreSQL） | `docker compose -f deploy/docker-compose.yml up -d --build server` |

部署前请在 [`deploy/`](deploy) 目录参照 [`deploy/.env.example`](deploy/.env.example) 配置环境变量（`DSH_PUBLIC_URL`、`DSH_SERVER_SECRET`、`POSTGRES_PASSWORD` 等）；也可以直接拉取独立发布的管理服务端容器镜像（对应 `console-v*` 标签）：

```bash
docker pull ghcr.io/bruc3van/dsh-desktop-pro-server:latest
```

### 上线与使用流程

1. **IT 管理员部署**：启动服务端并访问 `http://<服务端地址>:<端口>/console/`（本地默认 `http://127.0.0.1:8080/console/`，服务内置 `/healthz` 健康检查端点并返回当前版本号），配置飞书 / 钉钉 / 企微或 OIDC 身份源，在「Skill 库」一键启用内置办公安全核心包，在「场景包 → 模板」一键初始化各部门策略，并可在「品牌与个性化」配置企业名称与 Logo。
2. **下发接入配置**：将企业发现配置放到员工桌面端目录，或引导员工在客户端通过组织引导页接入。
3. **员工开箱即用**：打开客户端点击「登录 <公司名>」，在系统浏览器完成 SSO 登录并返回客户端，侧边栏立即呈现企业品牌与「企业工作台」，所有模型、MCP、Skill 与工具策略自动生效。

### 独立版本与交付状态

- **管理控制台与服务端（`console-v1.7.0`）**：采用独立版本号（`console-v*`）与容器镜像发布。`console-v1.7.0` 新增客户端安装包托管、更新策略与用量状态筛选（协议 v7）；`console-v1.6.0` 新增 Agent 离线 Python 运行时策略下发（`bundled` / `local-first`）、平台包 SHA-256 校验、内网 `/admin/api/runtime-packs` 与 `/api/runtime-packs` 托管流式分发以及终端运行时状态上报（协议 v6）；`console-v1.5.1` 对齐 DSH 模型能力 schema（协议 v5）与 MCP 同步一致性；`console-v1.5.0` 交付场景包与 Skill 库单源互通、19 套场景模板、70 个预置开源 Skill、内网 npm 镜像与 `.tgz` 插件托管及 OIDC/MCP 身份头透传；`console-v1.4.0` 新增部门预置模板与品牌白标、`console-v1.3.0` 交付内置办公安全核心包、`console-v1.2.0` 交付软归档与乐观锁、`console-v1.1.0` 交付远程 MCP 代理与统一额度。详见[控制台更新日志](apps/console/CHANGELOG.md)。
- **桌面客户端（`v0.11.2`）**：`v0.11.2` 新增企业托管更新与强制升级，统一 Agent 运行时管理界面，并内置 DSH Market Pro `1.26.0`；`v0.10.0` 在 Windows x64 / macOS arm64 安装包内离线集成签名 `Python 3.12.16` 及常用办公/数据处理库（支持按需导入、启动签名与树完整性校验、自动修复与只读加固部署），并适配协议 v6 企业运行时策略下发与状态上报；`v0.9.1` 收紧企业托管模型与插件策略并支持协议 v5 模型能力与组织更名实时同步；`v0.9.0` 新增原生 **「企业工作台」** 与 **组织品牌白标实时热同步**，`v0.8.2` 支持企业文件 / 服务端双模式。详见[客户端更新日志](CHANGELOG.md)。
- **后续方向**：更细粒度的审计筛选与导出；员工自研 Skill 提交至公司 Skill 库审核上架流程。详见[路线图](docs/roadmap.md)。

---

## 下载安装与个人桌面端

同一个安装包同时服务企业员工与个人用户。在没有企业配置的电脑上，客户端就是一个完整的个人 DeepSeek Harness 桌面客户端，无需任何服务端部署。

### 下载安装包

从 [GitHub Releases](https://github.com/bruc3van/dsh-desktop-pro/releases) 下载对应平台安装包（已内置固定版本官方 `@deepseek-ai/dsh` 运行时，首次启动不会运行 `npm install`）：

| 设备与系统 | 安装包后缀 | 首次打开提示 |
|---|---|---|
| macOS（Apple Silicon M 系列） | `mac-arm64.dmg` | 未完成公证签名：拖入「应用程序」打开后，在 **系统设置 → 隐私与安全性** 点击 **仍要打开**；若提示已损坏可运行 `xattr -dr com.apple.quarantine "/Applications/DSH Desktop Pro.app"` |
| macOS（Intel） | `mac-x64.dmg` | 同上 |
| Windows（64 位 Intel/AMD） | `win-x64.exe` | 在 Microsoft Defender SmartScreen 点击 **更多信息 → 仍要运行** |
| Linux（64 位 Intel/AMD） | `linux-x86_64.AppImage` | 详见[使用指南](docs/user-guide.zh.md#linux-x64-安装) |
| Ubuntu 24.04（64 位安装版） | `linux-amd64.deb` | 详见[使用指南](docs/user-guide.zh.md#linux-x64-安装) |

### 个人使用概览

![DSH Desktop Pro 个人桌面客户端](docs/images/dsh-desktop-home.png)

- **开箱即用**：首次启动填入自己的 [DeepSeek 开放平台](https://platform.deepseek.com/api_keys) API Key（或稍后在设置中配置），选择工作区目录即可开始会话；也可连接本机已有的官方 Web UI 或自定义地址。
- **后台常驻与安全**：关闭窗口后在托盘 / 菜单栏持续运行，自动更新前校验 SHA-256；窗口启用沙箱与上下文隔离。
- **插件与 MCP 生态**：首次启动默认订阅精选插件索引（仅添加订阅，不自动安装），并内置 [DSH Market Pro](https://github.com/bruc3van/dsh-market-pro)（个人模式默认启用，可在「桌面设置」或官方「插件 → 已安装」管理），一站式管理插件、技能与 200 个精选 / 托管 MCP，支持批量更新、安装后 AI 安全审查及对话内选型（`/dsh-market-pro`、`/dsh-mcp-pro`）。

---

## 文档、常见问题与许可证

### 推荐阅读

- [企业部署指南](docs/enterprise.zh.md)：文件模式、`managed.json` 签名、Docker Compose、模型/MCP 网关与飞书/钉钉/企微/OIDC 配置（[控制台更新日志](apps/console/CHANGELOG.md)）。
- [使用指南](docs/user-guide.zh.md)：个人连接方式、数据目录、Linux 安装、后台运行与预置订阅。
- [桌面客户端架构](docs/desktop-client-architecture.zh.md) · [开发指南](docs/development.zh.md) · [路线图](docs/roadmap.md) · [架构决策记录](docs/adr) · [贡献指南](CONTRIBUTING.md)。

### 常见问题

- **Q：个人用户能用吗？** 可以。没有企业配置时就是完整的个人桌面端，无需任何服务器。
- **Q：企业模式会读取或改动我的个人数据吗？** 不会。企业模式使用独立数据目录，不读写个人 `~/.dsh`；在组织策略允许时切回个人模式，原有会话与插件仍完整保留。
- **Q：纯内网环境可以使用内置与预置的开源 Skill 吗？** 可以。管理服务端已将 4 个 Anthropic 官方办公 Skill（Word / Excel / PPT / PDF）以及 70 个官方 IM（飞书 / 钉钉 / 企业微信）与 `skills.sh` 精选开源 Skill（共 74 个，全部 MIT / Apache-2.0 协议并附带 SHA-256 清单）随服务端镜像离线打包，启用与导入过程完全不访问外网或 GitHub。
- **Q：这是浏览器套壳吗？** 窗口加载官方 Web UI，同时由客户端负责内置运行时管理、原生企业工作台注入、托盘、通知、权限边界、SHA-256 更新与企业配置校验，不维护分叉产品界面。
- **Q：如何咨询付费支持？** 如需部署协助、升级与故障响应、身份源/网关对接或定制集成，欢迎发邮件联系：[brucevan@foxmail.com](mailto:brucevan@foxmail.com)。功能全部开源，没有付费版；付费支持卖的是服务。价格与响应时限确定前不在此承诺。

### 交流群与联系

欢迎微信扫码加入 **DSH 专业版交流群**，交流企业私有化部署、场景包配置、办公 IM 联动与使用反馈：

<img src="docs/images/wechat-group-qr.jpg" alt="DSH 专业版微信交流群" width="240" />

> 微信群二维码 7 天内有效（12 月 16 日前）；如已过期，欢迎提交 Issue 或发送邮件至 [brucevan@foxmail.com](mailto:brucevan@foxmail.com) 获取最新入群二维码。

### 相关项目与许可证

- [awesome-dsh-plugin-pro](https://github.com/bruc3van/awesome-dsh-plugin-pro)：个人模式预置插件订阅的数据来源。
- [DSH Market Pro](https://github.com/bruc3van/dsh-market-pro)：随客户端内置的插件、Skill 与 200 个精选 / 托管 MCP 一站式市场。
- [deepseek-harness](https://github.com/deepseek-ai/deepseek-harness)：官方 `dsh` 运行时与 Web UI 上游项目。

本项目以 [Apache-2.0](LICENSE) 许可证开源（`0.6.0` 起改用 Apache License 2.0；`0.5.29` 及更早版本沿用 MIT 许可证）。许可证仅适用于本仓库维护的代码与素材；官方 `@deepseek-ai/dsh` 及内置第三方组件分别适用各自许可证。“DSH”仅用于说明兼容对象，不代表官方关系。
