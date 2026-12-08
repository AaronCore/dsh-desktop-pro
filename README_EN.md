# DSH Desktop Pro

[中文](README.md) | English

**An enterprise-ready desktop client and open-source management platform for DeepSeek Harness (`dsh`)—delivering productivity employees want and governance IT can trust. IT configures models, MCP servers, plugins, reusable Skill workflows, tool security boundaries, and organization branding once, and employees sign in to work safely. Without an organization config, the exact same installer works out of the box as a personal desktop client.**

> [!IMPORTANT]
> **This is an unofficial community project.** It is not developed, published, endorsed, or supported by DeepSeek. `DeepSeek`, `DeepSeek Harness`, `dsh`, and related names and marks belong to their respective owners.

![DSH Desktop Pro management console overview](docs/images/console-overview-en.png)

## Product Philosophy & Real-World IT Scenarios

### Our Product Philosophy

- **Productivity earns the pilot; governance earns the rollout.** Employees receive the models, tools, and proven workflows tailored to their role and start working on sign-in. Meanwhile, IT admins authorize tools by role, cap quotas per person or department, and gain full visibility into every request, cost, and policy block routed through the company server.
- **What endures is how the work gets done.** When a seasoned operations specialist refines a brand voice, writing SOP, or editorial checklist, it goes straight into the Company Skill Library—so teammates reuse it in one click and new hires start with institutional know-how instead of a blank prompt.
- **AI-accumulated data and workflows are your core future asset.** Buying closed SaaS locks your prompts, workflows, usage telemetry, and organizational knowledge inside an external black box you can never truly own. DSH Desktop Pro is open-source and self-hostable end to end: your model routes, skill library, metering records, and audit trail stay on your own servers and databases.

### Four Scenarios IT Leaders Care About Most

| Real-World Pain Point | How DSH Desktop Pro Solves It |
|---|---|
| **Preventing unintended risky operations by non-technical staff**<br>Fear that giving a powerful Agent to everyone could accidentally trigger shell commands, internal network scans, penetration tests, aggressive scraping, or unsafe scripts | Lock down workstation capabilities by role via Scene Packs: assign **Office Safe** (blocks `bash` & terminal tools while keeping safe document generation) or **Strict** (also blocks `run_code`, leaving only reading, writing, and search). Disabled tools are hidden from the model, and blocked attempts feed the tamper-evident audit log. |
| **Dedicated compute & flagship models for executives and key teams**<br>Leadership and priority teams need top-tier reasoning/long-context models and higher limits, while broader rollout requires strict budget guardrails | Scene Packs layer cleanly across **everyone → department → specific individual**. Connect multiple upstreams or self-hosted models in the Model Library, assign flagship models and higher quota overrides to executives/key teams, and set periodic caps with automatic downgrade to cost-efficient models for everyone else. |
| **Eliminating risky third-party downloads for everyday office staff**<br>Non-technical employees don't know where or how to install AI tools safely, risking malware, trojans, or broken dependencies from web searches | Distribute a single IT-vetted installer across the company (bundling the pinned official runtime—no Node.js or CLI setup needed) with optional custom white-label branding. Employees never hunt for tools or plugins online: they sign in once to enter the **Enterprise Workbench**, and IT can block and uninstall risky plugins fleet-wide in one click. |
| **Ending scattered employee subscriptions & reimbursement headaches**<br>Employees buying individual plans or API keys and filing expense reports creates finance friction and zero visibility—and keys walk out the door when people leave | Procure models and MCP services centrally. Real upstream keys stay encrypted on the server while each device gets a revocable per-device gateway key—zero out-of-pocket expenses or individual receipts. Usage dashboards aggregate requests and spend by member, department, model, and MCP with one-click UTF-8 CSV export for finance reconciliation. |

## Overview & Editions

The client renders the official Web UI and bundles a pinned version of the official `@deepseek-ai/dsh` runtime, so no separate Node.js or `dsh` CLI installation is required. Organization capabilities are delivered jointly by the desktop client and the open-source management server (`apps/server` + Web console).

| Capability | Organisation Edition (Core Focus) | Personal Edition |
|---|---|---|
| **Workspace & Branding** | Native in-client **Enterprise Workbench** plus custom org name, app brand title, workbench nav label, and live-synced logo | Default **Desktop Settings** panel, ready out of the box |
| **Onboarding & Auth** | Feishu (Lark), DingTalk, WeCom directory sync & SSO, any OIDC provider, or signed `managed.json` file mode | Enter your own API key after install |
| **Models & MCP** | Server-side Model Library & remote Streamable HTTP MCP proxy; upstream keys never leave the server; per-device keys on clients | Your own API key and local/custom MCP servers |
| **Skills & Plugins** | 16 mainland-China department scene-pack templates + offline bundled Word/Excel/PPT/PDF safe office core + company plugin market with 24h rotating tokens | Bundled [DSH Market Pro](https://github.com/bruc3van/dsh-market-pro) and curated plugin index |
| **Quotas & Audit** | Unified 4-tier periodic quotas across LLMs and MCPs, auto-downgrade on limit, finance CSV export, tool-denial reporting, and tamper-evident audit chain | No server quotas or central audit |
| **Data Isolation** | Dedicated organisation data directory governed by org-wide Personal Mode Policy; personal `~/.dsh` is never touched | Personal `~/.dsh` or isolated client data directory |

> [!NOTE]
> Organisation features shipped in `0.7.0`. The management console & server are now versioned and released independently (`console-v*`) from the desktop client (`v*`); see the [Console CHANGELOG](apps/console/CHANGELOG.md) (in Chinese) and [Enterprise Deployment Guide](docs/enterprise.md).

---

## Organisation Features

### Client-Server Architecture

```mermaid
flowchart LR
  C["DSH Desktop Pro Client (Enterprise Workbench · Branding · Isolated Data)"] -->|"OIDC / IM Sign-in & Signed Config Sync"| S["Management Server apps/server"]
  C -->|"Per-device Gateway Key (sk-dsh-...)"| LLM["Model Server Proxy /llm/v1/*"]
  C -->|"Per-device Gateway Key (sk-dsh-...)"| MCP["Remote MCP Proxy /mcp/:id"]
  LLM -->|"Auth · Quotas & Downgrade · Inject Org Key"| UP1["OpenAI-compatible Upstreams / LiteLLM"]
  MCP -->|"Live AuthZ · tools/call Metering · Inject Token"| UP2["Remote Streamable HTTP MCP"]
  IT["IT Admin / Auditor"] -->|"Web Console /console/"| S
  IDP["Feishu / DingTalk / WeCom / OIDC"] <-->|"Directory Sync & SSO"| S
  S --> DB[("PostgreSQL / SQLite")]
```

### 1. Native "Enterprise Workbench" & Live Organization Branding

- **Built into the Official Sidebar**: Using official plugin slots, the client mounts an **Enterprise Workbench** directly inside the official Web UI sidebar (staying completely silent when external browsers access a local `dsh` port, with no forked UI to maintain):
  - **Overview**: Shows connection state (online / offline grace / file mode), current config revision (`rN`), one-click **Sync now**, and diagnostics export.
  - **Company Skills**: Inspect auto-assigned skills and opt in or out of self-service company skills with one click.
  - **Company MCPs**: Browse assigned and proxied MCP servers and subscribe/unsubscribe to opt-in company MCPs.
  - **My Quotas** (server mode): Live usage bars and reset times for cost, tokens, requests, and proxied MCP calls across active windows.
  - **Client Settings**: Sync, diagnostics export, Personal/Organisation mode switching (governed by org policy), and sign-out.
- **Smart Status Footer**: Automatically surfaces a status bar at the bottom when running in offline grace mode, encountering config issues, or hitting a blocking quota, jumping straight to the relevant Workbench tab.
- **White-Label Branding & Hot Sync**: In the console's **Branding & Personalization** (`#/branding`) page, IT can customize the **organisation name**, **application brand name** (replacing the sidebar header and window title), **workbench navigation label**, and a square **brand logo** (PNG, JPG, WebP, or SVG—auto-cropped to 128×128 and strictly sanitized against SVG XSS). A live sidebar preview updates as you edit, and saving hot-syncs across online clients without requiring a restart.

![Desktop client native Enterprise Workbench with organization branding](docs/images/dsh-desktop-workbench.png)

![Console Branding & Personalization with live sidebar preview](docs/images/console-branding.png)

### 2. Scene Packs, 16 Department Templates & Bundled Safe Office Core

- **Profile Governance & Collaboration**: Bundle models, MCP servers, plugin subscriptions, skills, and tool policies into **Profiles (Scene Packs)** assigned to everyone, departments (inheriting sub-departments), or individuals. Supports version rollback, soft archiving/restoration with preserved audit links, `baseVersion` optimistic locking against concurrent overwrites, and local draft saving. Online devices apply revisions (`rN`) within seconds, while offline devices operate safely within a configurable grace period.
- **16 Preset Mainland-China Department Templates** (`#/profiles/templates`): Ships with **16 ready-to-use templates** across 4 categories, supporting automatic department-tree matching by keyword (deduplicating nested parent/child assignments) and tag-based default model selection (`reasoning`, `code`, `long`, `vision`, `fast`):
  - **All-Staff Baseline (1)**: General work reporting & meeting minutes (`standard` policy).
  - **Function Departments (5)**: Admin & official documents, HR & labor compliance, Finance & e-invoicing, Legal & contract review, Procurement & supply chain.
  - **Business Departments (4)**: Sales & proposals, Marketing & ad-law self-check, Customer service, Growth & operations.
  - **Product & Tech (6)**: Product (PRD), Design & UI/UX, Engineering (code review & tech design), QA & test cases, IT Ops & security baselines, Data & SQL analytics.
- **Three-Tier Tool Security Policies**: Enforce workstation boundaries per role—**Standard** (unrestricted), **Office Safe** (blocks shell & terminal tools while keeping `run_code` to generate Word/Excel/PPT files), and **Strict** (blocks shell, terminal, and `run_code`, leaving only reading, writing, and search).
- **Bundled Safe Office Core (`console-v1.3.0`)**: The management server image bundles Anthropic's official **Word (`docx`), Excel (`xlsx`), PowerPoint (`pptx`), and PDF (`pdf`)** skills pinned to a verified upstream commit with Apache-2.0 licenses and a SHA-256 manifest. Air-gapped intranet deployments never depend on GitHub or pull silent updates; IT can inspect status (`missing` / `installed` / `customized`) and transactionally seed missing skills without overwriting custom skills of the same name, while large desired-state payloads reuse unchanged content and stream with gzip compression.

![16 preset mainland-China department scene-pack templates](docs/images/console-templates.png)

![Company Skill Library with bundled Safe Office Core](docs/images/console-skills.png)

### 3. Model Library, Remote MCP Server Proxy & Unified Quotas

![MCP library and server proxy configuration](docs/images/console-mcps.png)

- **Central Model Library & Server Proxy**: Register any OpenAI-compatible upstream or LiteLLM instance in the Model Library with catalog visibility, unit pricing, and capability tags. Disabling models triggers immediate revision updates; models still referenced by active profiles or fallback rules cannot be deleted, and unregistered model IDs are rejected.
- **Remote Streamable HTTP MCP Server Proxy**: Batch-import `mcpServers` JSON and enable **Proxy via built-in server** for remote Streamable HTTP MCPs. Upstream URLs (including query-string tokens) and headers stay encrypted on the server, rewritten on employee devices to `/mcp/<mcpId>` with per-device keys, passing through JSON/SSE streams and `Mcp-Session-Id`. **Real upstream API keys and MCP tokens never leave the server.**
- **Unified LLM & MCP Quotas**: One quota engine governs both **Model calls** (cost, tokens, or requests, with hard block or automatic downgrade to a cheaper fallback model) and **Proxied MCP calls** (all proxied MCPs or a specific MCP; counts `tools/call` only—ignoring `initialize` and `tools/list`—and returns clear limit guidance to the model):
  - **4 Scope Tiers**: Whole company, department (recursively including sub-departments), per-member default, and per-member override.
  - **Flexible Windows**: Per-minute, rolling 5-hour, daily, weekly, and monthly (resetting in the configured server timezone).
- **Usage Analytics & Finance Export**: Dedicated dashboards for model usage (requests, tokens, cost, TTFT) and MCP usage (call volume, success rate, avg/P50/P95 latency, rankings by MCP/tool/member/department, plus failure/blocked logs), with UTF-8 CSV export for reconciliation.

![MCP usage analytics and breakdown](docs/images/console-mcp-usage.png)

![Unified model and MCP quota management](docs/images/console-quotas.png)

### 4. Org Directory Sync, Plugin Governance & Security Audit

![Members and organisation directory tree](docs/images/console-members.png)

- **Directory Tree & Identity Providers**: Auto-sync org structures from Feishu (Lark), DingTalk, or WeCom, import CSVs with diff previews, or connect any OpenID Connect (OIDC) SSO provider. A split org-tree + table layout surfaces each member's devices, effective config preview, 30-day usage, and personal quotas.
- **Company Plugin Market & Rotating Tokens**: Pin IT-reviewed plugins to the top of employees' Discover page. Plugin market index URLs use **24-hour rotating time-bucket signed tokens** (legacy permanent tokens are rejected), and blocking a risky plugin removes it across every connected machine.
- **Endpoint Isolation & Instant Revocation**:
  - Every enrolled device receives a unique gateway key. Disabling a member immediately invalidates their key and wipes the organisation config from their machine, while explicit device departures are tracked.
  - Organisation mode uses an isolated data directory and never touches `~/.dsh`; an org-wide **Personal Mode Policy** lets IT decide whether enrolled devices may switch back to personal mode.
  - Disabled tools are withheld from the model and blocked invocations are logged; server actions and security events feed a **tamper-evident chained audit log** where edits or deletions are detectable.

---

## Enterprise Deployment, Rollout & Release Status

### Two Deployment Modes

| Mode | Best For & Highlights | Quick Start |
|---|---|---|
| **File Mode** | Zero server footprint: drop one signed `managed.json` into the system directory to apply model gateway routes, plugin indexes, skills, and tool bans | See the [Enterprise Deployment Guide](docs/enterprise.md) |
| **Server Mode** | Full console, IM/OIDC SSO, scene packs, live branding, model/MCP server proxy, unified quotas, and chained audit (Docker Compose + PostgreSQL) | `docker compose -f deploy/docker-compose.yml up -d --build server` |

Before deploying, configure environment variables in [`deploy/`](deploy) based on [`deploy/.env.example`](deploy/.env.example) (`DSH_PUBLIC_URL`, `DSH_SERVER_SECRET`, `POSTGRES_PASSWORD`, etc.), or pull the independently published server container image (`console-v*` tags):

```bash
docker pull ghcr.io/bruc3van/dsh-desktop-pro-server:latest
```

### Rollout Workflow

1. **Deploy & Initialize (IT)**: Start the server and open `http://<host>:<port>/console/` (default `http://127.0.0.1:8080/console/`, with `/healthz` exposing health status and the running server version). Connect Feishu/DingTalk/WeCom or OIDC, seed the bundled Safe Office Core in **Skill Library**, initialize department packs from **Profiles → Templates**, and optionally customize **Branding & Personalization**.
2. **Distribute Discovery Config**: Place the organisation discovery file on managed endpoints or guide employees through onboarding.
3. **Sign In & Work (Employees)**: Launch the client, click **Sign in to \<Company\>**, authenticate in the system browser, and return to the app—your org branding, Enterprise Workbench, models, MCPs, skills, and policies are immediately active.

### Release Status & Roadmap

- **Management Console & Server (`console-v1.4.0`)**: Independently versioned (`console-v*`) and shipped as container images. `console-v1.3.0` delivered the bundled Anthropic Word/Excel/PPT/PDF Safe Office Core; `console-v1.2.0` added profile archiving, optimistic locking, and org Personal Mode Policy; `console-v1.1.0` shipped the remote MCP server proxy and unified quotas. `console-v1.4.0` adds the **16 mainland-China department scene-pack templates** and **client white-label branding**. See the [Console CHANGELOG](apps/console/CHANGELOG.md) (in Chinese).
- **Desktop Client (`v0.9.0`)**: `v0.8.2` supports file/server enterprise modes (protocol v3 with managed MCP and opt-in company skills), self-service org join, a refreshed UI aligned with official design tokens, and bundled `DSH Market Pro`. `v0.9.0` adds the native **Enterprise Workbench** and **live organization branding hot-sync**. See [CHANGELOG.md](CHANGELOG.md).
- **Next Up**: Finer audit filtering/export and employee-submitted skills reviewed into the company library. See the [Roadmap](docs/roadmap.md) (in Chinese).

---

## Download & Personal Desktop Client

One installer serves both enterprise employees and individual users. On any machine without an organisation configuration, it behaves as a complete, zero-server personal DeepSeek Harness desktop client.

### Download

Grab the installer for your OS from [GitHub Releases](https://github.com/bruc3van/dsh-desktop-pro/releases) (includes the pinned `@deepseek-ai/dsh` runtime—no `npm install` on first launch):

| Platform | Package Suffix | First-Launch Note |
|---|---|---|
| macOS (Apple Silicon) | `mac-arm64.dmg` | Unsigned/unnotarized: move to Applications, open, then allow via **System Settings → Privacy & Security → Open Anyway** (or run `xattr -dr com.apple.quarantine "/Applications/DSH Desktop Pro.app"`) |
| macOS (Intel) | `mac-x64.dmg` | Same as above |
| Windows (64-bit) | `win-x64.exe` | In Microsoft Defender SmartScreen, click **More info → Run anyway** |
| Linux (64-bit) | `linux-x86_64.AppImage` | See [User Guide](docs/user-guide.md#install-on-linux-x64) |
| Ubuntu 24.04 (64-bit) | `linux-amd64.deb` | See [User Guide](docs/user-guide.md#install-on-linux-x64) |

### Personal Mode at a Glance

![DSH Desktop Pro personal home](docs/images/dsh-desktop-home.png)

- **Ready in Seconds**: Enter your [DeepSeek Open Platform](https://platform.deepseek.com/api_keys) API key on first launch (or configure later), pick a project folder, and start chatting; can also attach to an existing local Web UI or custom URL.
- **Resident & Hardened**: Keeps running in the tray/menu bar when closed, verifies SHA-256 before applying auto-updates, and isolates windows with sandboxing and context isolation.
- **Plugin & MCP Ecosystem**: Subscribes to a curated plugin index on first run (subscription only—nothing is auto-installed) and bundles [DSH Market Pro](https://github.com/bruc3van/dsh-market-pro) (enabled by default in personal mode; manageable from Desktop Settings or **Plugins → Installed**) for batch updates, post-install AI security review, 200 curated/managed MCPs, and in-chat discovery (`/dsh-market-pro`, `/dsh-mcp-pro`).

---

## Documentation, FAQ & License

### Documentation

- [Enterprise Deployment Guide](docs/enterprise.md): File mode, signed `managed.json`, Docker Compose, model/MCP proxy, and Feishu/DingTalk/WeCom/OIDC setup ([Console CHANGELOG](apps/console/CHANGELOG.md) in Chinese).
- [User Guide](docs/user-guide.md): Personal connection modes, data directories, Linux installation, tray operation, and preset subscriptions.
- [Desktop Client Architecture](docs/desktop-client-architecture.md) · [Development Guide](docs/development.md) · [Roadmap](docs/roadmap.md) (in Chinese) · [ADRs](docs/adr) · [Contributing](CONTRIBUTING.md).

### FAQ

- **Q: Can individuals use it without a server?** Yes. Without an organisation config it works as a standalone personal desktop client.
- **Q: Does organisation mode touch my personal `~/.dsh` data?** No. Organisation mode uses a separate data directory; if your org allows switching back to personal mode, your sessions and plugins remain intact.
- **Q: Can the bundled Word/Excel/PPT/PDF skills be used in air-gapped intranets?** Yes. Starting in `console-v1.3.0`, those four official skills are vendored directly inside the server image and seed offline without reaching GitHub.
- **Q: Is this just a browser wrapper?** No. While the window renders the official Web UI, the client handles runtime lifecycle, native Enterprise Workbench injection, tray/notifications, permission boundaries, SHA-256 updates, and organisation config verification without forking the core UI.
- **Q: How do I inquire about commercial licensing or enterprise customization?** For commercial licensing, private deployment support, identity/gateway integration, or custom enterprise features, please email [brucevan@foxmail.com](mailto:brucevan@foxmail.com).

### Related Projects & License

- [awesome-dsh-plugin-pro](https://github.com/bruc3van/awesome-dsh-plugin-pro): Data source for the preset plugin subscription in personal mode.
- [DSH Market Pro](https://github.com/bruc3van/dsh-market-pro): Bundled agent-native marketplace for plugins, skills, and 200 curated/managed MCP servers.
- [deepseek-harness](https://github.com/deepseek-ai/deepseek-harness): Upstream project for the official `dsh` runtime and Web UI.

Licensed under [Apache-2.0](LICENSE) (repositories from `0.6.0` onward use Apache License 2.0; `0.5.29` and earlier remain under MIT). The license covers only code and assets maintained in this repository; official `@deepseek-ai/dsh` and third-party dependencies carry their own licenses. “DSH” indicates compatibility only and implies no official endorsement.
