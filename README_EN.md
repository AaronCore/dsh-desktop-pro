# DSH Desktop Pro

[中文](README.md) | English

**A desktop client for DeepSeek Harness (`dsh`). Individuals install it and start working; in a company, IT sets up models, MCP servers, plugins, skills and tool permissions once, and employees sign in and get to work.**

> [!IMPORTANT]
> **This is an unofficial community project.** It is not developed, published, endorsed, or supported by DeepSeek. `DeepSeek`, `DeepSeek Harness`, `dsh`, and related names and marks belong to their respective owners.

![DSH Desktop Pro home](docs/images/dsh-desktop-home.png)

The client loads the official Web UI, and the installer includes a pinned version of the official `@deepseek-ai/dsh` runtime, so no separate Node.js or `dsh` CLI is needed. The client manages the runtime, the tray, notifications, updates and security controls; the organisation features come from the client together with an open-source management server.

## Two ways to use it

| | Personal | Organisation |
|---|---|---|
| Getting started | Enter your own API key | IT provides a configuration; employees sign in with their company account |
| Models & MCP | Your own DeepSeek or other model account and MCP servers | Company model gateway & MCP gateway proxy; upstream keys stay on the server while each device gets its own key |
| Plugins, skills & MCP library | Bundled plugin market (DSH Market Pro) and curated index; install as needed | Assigned by IT or opt-in from the company library; people can add their own |
| Data directory | `~/.dsh` or the client's own directory | A separate organisation directory; a personal `~/.dsh` is never touched |
| Deployment | None | One configuration file, or the management server (Docker Compose) |

It is one installer. On a machine without an organisation configuration, the client behaves exactly as for personal use.

> [!NOTE]
> Organisation features are generally available starting with 0.7.0. The management console & server are versioned and released independently (`console-v*`) from the desktop client (`v*`); see the [Console & Server README](apps/console/README.md) and [Console CHANGELOG](apps/console/CHANGELOG.md) (in Chinese). See the [roadmap](docs/roadmap.md) (in Chinese) for upcoming plans.

## Download

Download the installer for your system from [GitHub Releases](https://github.com/bruc3van/dsh-desktop-pro/releases). Release builds already contain the official dsh runtime and do not run npm installation on first launch.

| Your device | Package to choose |
|---|---|
| macOS, Apple Silicon (Apple M series) | `mac-arm64.dmg` |
| macOS, Intel | `mac-x64.dmg` |
| Windows, 64-bit Intel/AMD | `win-x64.exe` |
| Linux, 64-bit Intel/AMD | `linux-x86_64.AppImage` |
| Ubuntu 24.04, 64-bit Intel/AMD installer | `linux-amd64.deb` |

These are filename suffixes; the full name also includes the client version. For Linux installation steps and requirements see the [user guide](docs/user-guide.md#install-on-linux-x64).

macOS/Windows packages do not yet have full developer signing and notarization, so the operating system may block the first launch:

- **macOS:** Move the app to Applications and open it. Then go to **System Settings → Privacy & Security** and choose **Open Anyway**. If macOS reports that the app is damaged and does not show **Open Anyway**, run:

  ```sh
  xattr -dr com.apple.quarantine "/Applications/DSH Desktop Pro.app"
  ```

- **Windows:** In Microsoft Defender SmartScreen, choose **More info**, then **Run anyway**.

## Getting started

**Personal use**

1. Enter an API key on first launch, or choose **Configure later**. Create a key at <https://platform.deepseek.com/api_keys> if needed; DeepSeek manages the account, balance, and charges.
2. Choose an Agent preset or model if needed.
3. Add and select a project folder as the conversation's workspace.
4. Start a conversation and send the task.

> [!TIP]
> Follows the system language by default; you can switch anytime in **Settings → General → Language**.

**Employees**

Once IT has placed the configuration, the client shows "Sign in to <company>". Click it, sign in with your company account in the system browser, and return to the client to use the models and plugins your company set up.

**IT administrators**

Read the [Console & Server README](apps/console/README.md) (in Chinese) for an illustrated feature overview, then follow the [enterprise deployment guide](docs/enterprise.md): try file mode on one computer first, or launch the management server with Docker Compose.

## The client

- It keeps running in the background after the window closes and reopens from the tray or menu bar.
- An official Web UI already running on the machine is reused; otherwise the client starts and manages the bundled runtime. It can also connect to an address you specify.
- On first launch it subscribes to a curated plugin index you can browse and install from on the Discover page. The client only adds the subscription; it does not install plugins for you.
- Bundles [DSH Market Pro](https://github.com/bruc3van/dsh-market-pro) (enabled by default in personal mode, toggleable in Desktop settings, and registered in the official **Plugins → Installed** list so you can check for updates, upgrade, disable, or uninstall it directly): manage plugins, skills, and 200 curated / managed MCP servers in one place, with batch updates, post-install AI security review, and in-chat AI-native plugin & MCP discovery (`/dsh-market-pro`, `/dsh-mcp-pro`, toggleable anytime in market settings).
- It updates itself, and checks update packages against SHA-256 before installing.
- Windows run sandboxed with context isolation, and navigation and permissions are restricted.

Connection modes, data directories and updates are covered in the [user guide](docs/user-guide.md).

## Organisation features

![Management console overview: rollout progress, devices that need attention, and organisation figures](docs/images/console-overview-en.png)

### Two ways to deploy

- **File mode**: place one `managed.json` in a system directory; the client opens straight onto the company's model gateway, with plugin indexes, skills and tool restrictions applied. No server is needed, and the file can be signed against tampering.
- **Server mode**: run the open-source management server (Docker Compose + PostgreSQL) with Feishu (Lark), DingTalk, WeCom directory sync & sign-in or any OpenID Connect (OIDC) SSO provider; IT manages everything below from the console.

### Configuration rollout

- Profiles bundle models, MCP servers, plugin indexes, skills and tool permissions, and are assigned to everyone, a department (via the org directory tree), or a person.
- Online devices apply a changed configuration within seconds; offline, a device keeps using the last configuration within a grace period.
- The console shows whether each device runs the current configuration, and which devices failed and why.
- When IT allows it, employees can switch between organisation mode and personal mode. Organisation mode uses a separate data directory, so personal data is unaffected.

### Models, MCP gateway, usage and limits

- The server's built-in model gateway connects to any OpenAI-compatible API, with as many upstreams as you need (or LiteLLM), and also proxies remote Streamable HTTP MCP servers so upstream MCP tokens never leave the server.
- The real keys for company models and proxied MCP servers stay on the server; employees' machines hold only their own per-device gateway keys.
- Requests, tokens, cost, and MCP tool-call counts/latency by member, department, model, and MCP/tool, with CSV export for finance.
- Cost, token, or MCP tool-call limits for the company, departments, and people; when one is used up, requests are refused (with clear guidance for the model) or continue on a cheaper model.

### Plugin market, skill library and MCP library

- Plugins IT has reviewed go into the company plugin market at a pinned version and appear first on people's Discover page; a risky plugin can be blocked, which removes it from every computer.
- A shared library for company skills and MCP servers: install for everyone, or let people choose in the client.

### Security and audit

- When an employee is disabled, their key stops working at once and their device removes the organisation's configuration.
- IT can disable specific tools. Disabled tools are not offered to the model, and blocked calls are recorded in the audit log.
- Each audit record is chained to the previous one, so edited or deleted records can be detected.
- Configuration sent to clients is signed and verified before it is applied.

The console is available in Chinese and English. See the [Console & Server README](apps/console/README.md) (in Chinese) for an illustrated tour, and the [enterprise deployment guide](docs/enterprise.md) for deployment steps.

## Status and roadmap

- **Desktop client (`v0.8.2`)**: file and server enterprise modes (protocol v3 with managed MCP & company Skill opt-in), self-service organisation join, a refreshed client UI aligned with official DSH design tokens, first-run onboarding, and the bundled [DSH Market Pro](https://github.com/bruc3van/dsh-market-pro) `1.21.6`. See [CHANGELOG.md](CHANGELOG.md).
- **Management console & server (`console-v1.2.0`)**: independently versioned and published (`console-v*` tags and Docker image), featuring profile rollout & archiving, org directory tree, Feishu/DingTalk/WeCom & OIDC identity sources, built-in model gateway & remote Streamable HTTP MCP gateway proxy, unified LLM/MCP call-count & cost quotas, usage analytics & CSV export, and tamper-evident audit logs. See the [Console & Server README](apps/console/README.md) and [Console CHANGELOG](apps/console/CHANGELOG.md) (in Chinese).
- **What comes next**: finer audit filtering and export; employees submitting the skills they write to the company skill library, for colleagues to install once reviewed.

The [roadmap](docs/roadmap.md) (in Chinese) lists what each step must meet; see [CHANGELOG](CHANGELOG.md) (client) and [Console CHANGELOG](apps/console/CHANGELOG.md) (console & server) for what has shipped.

## Documentation

- [Console & Server README](apps/console/README.md) (in Chinese): illustrated overview of console features, MCP proxy, unified quotas, and independent [Console CHANGELOG](apps/console/CHANGELOG.md).
- [User guide](docs/user-guide.md): connection modes, data and security, background operation and updates, the bundled runtime, the preset plugin subscription.
- [Enterprise deployment guide](docs/enterprise.md): file mode, server deployment, the model gateway, the console and SSO.
- [Desktop client architecture](docs/desktop-client-architecture.md): process model, trust boundary and design decisions.
- [Development guide](docs/development.md): running from source, verification and releases.
- [Roadmap](docs/roadmap.md) (in Chinese) and [architecture decision records](docs/adr): the plan and the decisions already made.
- [Contributing](CONTRIBUTING.md).

## FAQ

**Q: Can individuals use it?**

Yes. Without an organisation configuration the client is a complete personal desktop client and needs no server.

**Q: Does organisation mode read or change my personal data?**

No. Organisation mode uses a separate data directory and does not read or write a personal `~/.dsh`. After switching back to personal mode, your own sessions and plugins are still there.

**Q: Is this a browser wrapper?**

The window loads the official Web UI, but the client also manages runtimes, connections, the tray, notifications, permissions, updates and organisation configuration. It does not maintain a separate product interface.

**Q: Does the preset subscription install plugins automatically?**

No. The client only adds the index address. Whether and what to install is your choice on the Discover page, and installation is done by the official plugin manager.

## Related projects

- [awesome-dsh-plugin-pro](https://github.com/bruc3van/awesome-dsh-plugin-pro): source of the preset index. It collects plugin repositories daily and maintains exclusion records.
- [DSH Market Pro](https://github.com/bruc3van/dsh-market-pro): an agent-native DSH plugin and MCP marketplace with curated and full plugin catalogs, batch updates, 200 curated and managed MCP servers, skill browsing, in-chat AI discovery (`/dsh-market-pro`, `/dsh-mcp-pro`), and post-install AI security review, bundled with the installer.
- [deepseek-harness](https://github.com/deepseek-ai/deepseek-harness): the upstream project for the official dsh and Web UI.

## License

[Apache-2.0](LICENSE)

From 0.6.0 this repository is licensed under the Apache License 2.0; releases up to and including 0.5.29 remain under the MIT License. The license covers only code and assets maintained in this repository. Official `@deepseek-ai/dsh` and other third-party dependencies use their own licenses. “DSH” identifies the compatible product and does not imply an official relationship.
