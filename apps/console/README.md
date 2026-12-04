# DSH Desktop Pro 企业管理控制台与服务端

[更新日志](CHANGELOG.md) | [项目主页](../../README.md) | [企业部署指南](../../docs/enterprise.zh.md)

**为企业提供统一的模型与 MCP 网关、组织架构同步、场景包配置下发、调用次数/费用额度管控以及防篡改审计日志。**

> [!NOTE]
> **独立版本与发布周期**：控制台与管理服务端采用独立版本号（`console-v*`，记录于 [`apps/server/package.json`](../server/package.json) 和 [控制台更新日志](CHANGELOG.md)），与桌面客户端（`v*`）解耦发布，并通过协议版本（`PROTOCOL_VERSION`）保持向后兼容。

## 整体架构

```mermaid
flowchart LR
  C["DSH Desktop Pro 客户端"] -->|"OAuth/OIDC 登录 & 设备签名拉取配置"| S["管理服务端 apps/server"]
  C -->|"携带个人设备网关 Key (sk-dsh-...)"| LLM["模型网关 /llm/v1/*"]
  C -->|"携带个人设备网关 Key (sk-dsh-...)"| MCP["MCP 网关 /mcp/:id"]
  LLM -->|"鉴权 · 限额 · 注入企业密钥"| UP1["OpenAI 兼容上游 / LiteLLM"]
  MCP -->|"实时权限 · tools/call 计数 · 注入上游 Token"| UP2["远程 Streamable HTTP MCP"]
  A["IT 管理员 / 审计员"] -->|"Web 控制台 /console/"| S
  S --> DB[("PostgreSQL / SQLite")]
```

## 核心功能一览

| 模块 | 能力说明 | 适用场景 |
|---|---|---|
| **工作区配置** | 场景包版本管理与回滚，按全员 / 部门 / 个人合并下发模型、插件、Skill、MCP 与工具禁用策略；控制台内置按中国内地常见部门与岗位分工预置的场景模板（`#/profiles/templates`），支持一键初始化并自动匹配部门 | 新员工开箱即用、按岗位差异化授权 |
| **模型与网关** | 内置 OpenAI 兼容网关（支持多上游目录、单价与模型降级）或对接 LiteLLM；真实 API Key 永不出服务端 | 统一模型采购、按部门/人员控制预算 |
| **MCP 库与代理** | 集中管理 Streamable HTTP / Stdio MCP，支持一键导入 `mcpServers` JSON 与**内置网关代理** | 保护联网检索/内部 MCP Token 不落客户端 |
| **组织与成员** | 对接飞书 / 钉钉 / 企业微信通讯录自动同步与 OIDC SSO 登录，左树右表直观查看权限与配额 | 离职自动停用账号并立即吊销设备 Key |
| **用量与额度** | 模型用量（请求/Token/费用/首字延迟）与 **MCP 用量**（调用数/成功率/耗时/工具排行），支持 CSV 导出与多维度额度封顶 | 财务对账、防刷限流、按 MCP 控制每日调用次数 |
| **安全与审计** | 单设备独立网关 Key、离线宽限期、客户端工具策略拦截上报、链式防篡改审计日志与过期数据自动清理 | 合规审计、设备丢失一键吊销 |

---

## 功能界面概览

### 1. 概览与工作区健康度（`#/overview`）

集中展示组织接入健康检查、设备配置生效率、近 14 天网关调用趋势、工作区能力统计与最近配置变更记录，帮助管理员快速定位待处理设备与额度预警。

![企业控制台概览页](../../docs/images/console-overview.png)

### 2. MCP 库与内置网关代理（`#/mcps`）

支持从预设或标准 `mcpServers` JSON 批量导入公司 MCP 服务；对远程 **Streamable HTTP** 类型的 MCP，可开启 **「经内置网关代理（隐藏密钥并统计用量）」**：

- **上游密钥不出服务端**：上游真实 URL（含查询参数 Token）与 Headers 加密保存于服务端，员工端自动改写为 `<服务端地址>/mcp/<mcpId>` + 个人设备网关 Key（`DSH_ORG_GATEWAY_KEY`）。
- **实时权限控制**：每次请求实时校验成员在职状态、设备状态与 MCP 授权（全员 / 自选已订阅 / 命中场景包），停用成员或取消授权立即失效。

![MCP 库与网关代理配置](../../docs/images/console-mcps.png)

### 3. MCP 调用统计与明细（`#/usage/mcp`）

自动统计经网关代理的 `tools/call` 调用（`initialize` 与 `tools/list` 不计入调用次数与额度），提供总调用次数、成功率、平均及 P50 / P95 耗时、每日趋势、按 **MCP / 工具名 / 成员 / 部门** 分布排行，以及失败/拦截明细查询与 UTF-8 CSV 导出。

![MCP 用量分析页](../../docs/images/console-mcp-usage.png)

### 4. 模型与 MCP 统一额度管控（`#/quotas`）

同一套额度体系同时支持 **模型网关**（费用 / Token / 请求数，超限可拦截或自动降级为更经济的模型）与 **MCP 代理调用**（按「全部代理 MCP」或指定 MCP 限制调用次数，超限时向模型返回明确超限提示，且与 LLM 额度相互独立）：

- **覆盖范围**：全公司合计、部门合计（递归包含子部门）、每位成员默认上限、指定成员覆盖。
- **统计周期**：每分钟、每 5 小时（滚动窗口）以及每天、每周、每月（按服务端配置的时区重置）。

![额度管控页](../../docs/images/console-quotas.png)

### 5. 组织目录树与成员详情（`#/members`）

支持导入 CSV 或直接同步飞书 / 钉钉 / 企业微信组织架构与部门树，左侧按目录树快速筛选部门与成员，右侧查看成员设备、生效配置预览、近 30 天用量与个人额度。

![成员与组织页](../../docs/images/console-members.png)

---

## 快速部署与独立升级

部署前请在仓库 [`deploy/`](../../deploy) 目录按 [`deploy/.env.example`](../../deploy/.env.example) 配置环境变量（`DSH_PUBLIC_URL`、`DSH_SERVER_SECRET`、`POSTGRES_PASSWORD` 等），然后执行：

```bash
# 首次部署或源码更新后重建启动（仅更新 server，保留 postgres 数据卷）
docker compose -f deploy/docker-compose.yml up -d --build server
```

也可以直接拉取独立发布的容器镜像（对应 `console-v*` 标签）：

```bash
docker pull ghcr.io/bruc3van/dsh-desktop-pro-server:latest
```

启动后访问 `http://<服务端地址>:<端口>/console/`（本地默认 `http://127.0.0.1:8080/console/`），服务提供 `/healthz` 健康检查端点并返回当前服务端版本号。完整部署参数、OIDC / IM 接入与反向代理说明请参见 [企业部署指南](../../docs/enterprise.zh.md)。
