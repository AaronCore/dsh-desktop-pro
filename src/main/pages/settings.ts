import { choiceControlsCss } from '../choice-controls.ts'
import { releaseNotesCss } from '../release-notes.ts'
import { RELEASES_PAGE_URL } from '../updater.ts'
import { hostTokensCss } from './tokens.ts'

const EXTERNAL_LINK_SVG = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor"'
  + ' stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">'
  + '<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path>'
  + '<path d="M15 3h6v6"></path><path d="M10 14 21 3"></path></svg>'

/** Linear glyphs for the sidebar navigation, matching the DSH host settings dialog. */
const GLYPH: Record<string, string> = {
  org: '<path d="M4 17V4.6A1.6 1.6 0 0 1 5.6 3h5.8A1.6 1.6 0 0 1 13 4.6V17M13 8h2.4A1.6 1.6 0 0 1 17 9.6V17M2.5 17h15M7 6.5h3M7 9.5h3M7 12.5h3"/>',
  connection: '<path d="M8.6 11.4l2.8-2.8M7.2 8.8l-1.9 1.9a2.7 2.7 0 0 0 3.8 3.8l1.9-1.9M12.8 11.2l1.9-1.9a2.7 2.7 0 0 0-3.8-3.8L9 7.4"/>',
  data: '<ellipse cx="10" cy="5.6" rx="5.4" ry="2.2"/><path d="M4.6 5.6v8.8c0 1.2 2.4 2.2 5.4 2.2s5.4-1 5.4-2.2V5.6M4.6 10c0 1.2 2.4 2.2 5.4 2.2s5.4-1 5.4-2.2"/>',
  skills: '<path d="M4 15.4V4.6A1.6 1.6 0 0 1 5.6 3H16v11.4H5.6A1.6 1.6 0 0 0 4 16a1.6 1.6 0 0 0 1.6 1.6H16M7.5 6.5h5M7.5 9.5h3.5"/>',
  runtime: '<rect x="3.2" y="4" width="13.6" height="12" rx="2.2"/><path d="M6.6 8.2 8.8 10 6.6 11.8M10.4 11.8h3"/>',
  updates: '<circle cx="10" cy="10" r="6.6"/><path d="M10 6.6v6.4M7.3 10.4 10 13.1l2.7-2.7"/>',
}

function glyph(name: string): string {
  return '<span class="nav-icon" aria-hidden="true"><svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6"'
    + ' stroke-linecap="round" stroke-linejoin="round">' + GLYPH[name] + '</svg></span>'
}

/**
 * The desktop settings window, styled to match the DSH host settings dialog:
 * a unified surface with a clean monochrome sidebar on the left and bordered
 * cards / hairline-separated controls on the right.
 */
export function renderSettingsPageHtml(chinese: boolean, icon: string): string {
  // Plain text, not escaped: every value below is a literal written here, and
  // none of them contains a character HTML or an attribute would read.
  const h = (zh: string, en: string): string => chinese ? zh : en
  const nav = (pane: string, label: string, hidden = false): string =>
    '<button type="button" class="nav-item" data-pane="' + pane + '" id="nav-' + pane + '"' + (hidden ? ' hidden' : '') + '>'
    + glyph(pane) + '<span>' + label + '</span></button>'
  const actionRow = (label: string, help: string, control: string): string =>
    '<div class="row action-row"><div class="row-text"><div class="row-label">' + label + '</div><div class="row-help">' + help + '</div></div>'
    + '<div class="row-end">' + control + '</div></div>'
  return '<!doctype html><html lang="' + (chinese ? 'zh-CN' : 'en') + '"><head><meta charset="utf-8">'
    + '<title>' + h('DSH Desktop Pro 设置', 'DSH Desktop Pro settings') + '</title>'
    + '<meta http-equiv="Content-Security-Policy" content="default-src \'self\'; img-src data:; style-src \'unsafe-inline\'">'
    + '<meta name="color-scheme" content="light dark">'
    + '<style>'
    + hostTokensCss()
    + '*{box-sizing:border-box;margin:0;padding:0}'
    + 'body{font-size:14px;line-height:22px;min-height:100vh;'
    + '--choice-text:var(--dsw-alias-label-primary);--choice-muted:var(--dsw-alias-label-secondary);'
    + '--choice-border:var(--dsw-alias-border-l3);--choice-surface:var(--dsw-alias-bg-module-platform);'
    + '--choice-inverse:var(--dsw-alias-button-elevated-fill);--choice-hover:var(--dsw-alias-interactive-bg-hover);'
    + '--choice-check-fg:var(--dsw-alias-label-primary-foreground)}'
    + '[hidden]{display:none!important}'
    // Window: unified DSH-style two-column layout. On macOS, top padding clears the traffic lights.
    + '.window{display:grid;grid-template-columns:212px minmax(0,1fr);min-height:100vh}'
    + '.sidebar{background:var(--dsw-alias-bg-base);border-right:.5px solid var(--dsw-alias-border-l2);position:sticky;top:0;height:100vh;overflow-y:auto;padding:20px 12px 18px;display:flex;flex-direction:column}'
    + 'body.mac .sidebar{padding-top:46px}'
    + '.drag{position:fixed;top:0;left:0;right:0;height:40px;-webkit-app-region:drag;z-index:0}'
    + 'body:not(.mac) .drag{display:none}'
    + 'button,input,a,.nav-item{-webkit-app-region:no-drag}'
    + '.identity{display:flex;align-items:center;gap:10px;padding:2px 10px 16px;margin-bottom:4px}'
    + '.identity .mark{width:28px;height:28px;border-radius:var(--dsw-radius-sm);flex:none}'
    + '.identity-name{font-size:14px;font-weight:500;line-height:22px;color:var(--dsw-alias-label-primary)}'
    + '.identity-sub{font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:136px}'
    + '.nav{display:flex;flex-direction:column;gap:2px}'
    + '.nav-item{display:flex;align-items:center;justify-content:flex-start;gap:8px;width:100%;height:auto;min-height:40px;padding:9px 16px 9px 12px;border:0;border-radius:var(--dsw-radius-md);background:transparent;color:var(--dsw-alias-label-secondary);font-family:inherit;font-size:14px;line-height:22px;font-weight:400;text-align:left;cursor:pointer;box-shadow:none;transition:background var(--ds-transition-duration-fast) var(--ds-ease-in-out),color var(--ds-transition-duration-fast) var(--ds-ease-in-out)}'
    + '@media(hover:hover){.nav-item:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}}'
    + '.nav-item[aria-current="page"]{background:var(--dsw-specific-sidebar-nav-item-active);color:var(--dsw-alias-label-primary);font-weight:500}'
    + '@media(hover:hover){.nav-item[aria-current="page"]:hover{background:var(--dsw-specific-sidebar-nav-item-active);color:var(--dsw-alias-label-primary)}}'
    + '.nav-item:focus-visible{outline-offset:-2px}'
    + '.nav-item.attention::after{content:"";width:7px;height:7px;border-radius:50%;corner-shape:round;background:var(--dsw-alias-state-warn-primary);margin-left:auto}'
    + '.nav-icon{width:18px;height:18px;display:grid;place-items:center;flex:none;color:currentColor}'
    + '.nav-icon svg{width:16px;height:16px}'
    // Panes
    + '.panes{min-width:0;padding:0 32px 48px 24px;position:relative;z-index:1;background:var(--dsw-alias-bg-base)}'
    + '.pane-head{position:sticky;top:0;z-index:2;background:var(--dsw-alias-bg-base);padding:22px 0 12px;margin-bottom:2px}'
    + 'body.mac .pane-head{padding-top:18px;-webkit-app-region:drag}'
    + '.pane-title{display:flex;align-items:center;font-size:16px;line-height:24px;font-weight:500;color:var(--dsw-alias-label-primary)}'
    + '.pane{max-width:640px}'
    + '.group-title{font-size:14px;line-height:22px;font-weight:500;color:var(--dsw-alias-label-primary);margin:24px 0 8px 2px}'
    + '.group{background:var(--dsw-alias-settings-card-fill);border:.5px solid var(--dsw-alias-settings-card-stroke);border-radius:var(--dsw-radius-xl);overflow:hidden}'
    + '.row{display:flex;align-items:center;gap:16px;min-height:52px;padding:16px 20px;background:transparent}'
    + '.row:not([hidden]):not(.action-row:has(>.row-end>button[hidden]))~.row{border-top:.5px solid var(--dsw-alias-border-l2)}'
    + '.row-text{flex:1;min-width:0}'
    + '.row-label{font-size:14px;line-height:22px;font-weight:400;color:var(--dsw-alias-label-primary)}'
    + '.row-help{font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary);margin-top:2px}'
    + '.row-value{flex:1;min-width:0;text-align:right;font-size:13px;line-height:20px;color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere}'
    + '.row-end{display:flex;align-items:center;gap:8px;flex:none;flex-wrap:wrap;justify-content:flex-end}'
    + '.row.stack{display:block}'
    + '.row.stack .row-value{text-align:left;margin-top:4px}'
    + '.action-row:has(.row-end>button[hidden]){display:none}'
    + '.caption{font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary);margin:8px 4px 0;overflow-wrap:anywhere}'
    + '.caption:empty{display:none}'
    + '.lead{font-size:13px;line-height:20px;color:var(--dsw-alias-label-secondary);margin:0 0 16px}'
    + '.skill-row .row-help{overflow-wrap:anywhere}'
    + '.empty-row{justify-content:center;color:var(--dsw-alias-label-tertiary);min-height:72px;font-size:13px;line-height:20px}'
    + '.caption.error,.status-text.error{color:var(--dsw-alias-state-error-primary)}'
    // Organisation identity
    + '.org-row{min-height:68px;gap:14px}'
    + '.monogram{width:40px;height:40px;border-radius:10px;display:grid;place-items:center;flex:none;font-size:16px;line-height:24px;font-weight:500;color:var(--dsw-alias-label-primary-foreground);background:var(--dsw-alias-brand-primary)}'
    + '.org-name{font-size:14px;line-height:22px;font-weight:500;overflow-wrap:anywhere;color:var(--dsw-alias-label-primary)}'
    + '.org-kind{font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary);margin-top:2px}'
    + '.state{display:inline-flex;align-items:center;gap:6px;font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary);white-space:nowrap}'
    + '.state::before{content:"";width:7px;height:7px;border-radius:50%;corner-shape:round;background:currentColor}'
    + '.state.ok{color:var(--dsw-alias-state-success-primary)}.state.warn{color:var(--dsw-alias-state-warn-primary)}.state.bad{color:var(--dsw-alias-state-error-primary)}'
    // Controls: DSH host buttons, fields and segmented controls.
    + 'button{font:inherit;display:inline-flex;align-items:center;justify-content:center;gap:4px;font-size:12px;line-height:18px;font-weight:400;white-space:nowrap;cursor:pointer;color:var(--dsw-alias-label-primary);background:transparent;border:0;box-shadow:inset 0 0 0 .5px var(--dsw-alias-border-l3);border-radius:var(--dsw-radius-sm);padding:0 10px;height:28px;min-height:28px;transition:background var(--ds-transition-duration-fast) var(--ds-ease-in-out),color var(--ds-transition-duration-fast) var(--ds-ease-in-out),opacity var(--ds-transition-duration-fast) var(--ds-ease-in-out)}'
    + '@media(hover:hover){button:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover)}}'
    + 'button:active:not(:disabled){background:var(--dsw-alias-interactive-bg-active)}'
    + 'button:disabled{opacity:.4;cursor:not-allowed}'
    + 'button.primary{background:var(--dsw-alias-button-primary-fill);box-shadow:none;color:var(--dsw-alias-label-primary-foreground);font-weight:500}'
    + '@media(hover:hover){button.primary:hover:not(:disabled){background:var(--dsw-alias-button-primary-hover)}}'
    + 'button.primary:active:not(:disabled){background:var(--dsw-alias-button-primary-hover);opacity:.9}'
    + 'button.danger{color:var(--dsw-alias-state-error-primary);box-shadow:inset 0 0 0 .5px color-mix(in srgb,var(--dsw-alias-state-error-primary) 35%,transparent);background:transparent}'
    + '@media(hover:hover){button.danger:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover-danger)}}'
    + 'button.danger:active:not(:disabled){background:var(--dsw-alias-interactive-bg-hover-danger);opacity:.9}'
    + 'input{font:inherit;font-size:14px;line-height:22px;width:100%;background:var(--dsw-alias-bg-layer-1);border:.5px solid var(--dsw-alias-border-l4);border-radius:var(--dsw-radius-md);padding:0 12px;height:34px;min-height:34px;color:var(--dsw-alias-label-primary);outline:none;transition:border-color var(--ds-transition-duration-fast) var(--ds-ease-in-out)}'
    + 'input:focus{border-color:var(--dsw-alias-state-business-primary)}'
    + 'input:focus-visible{outline:none}'
    + 'input::placeholder{color:var(--dsw-alias-label-tertiary)}'
    + '@media(pointer:coarse){input{font-size:16px}}'
    + '.field-row{display:flex;gap:8px;align-items:center;flex:1}'
    + '.field-row input{flex:1;min-width:0}'
    + '.field-row button{height:34px;min-height:34px;padding:0 14px;border-radius:var(--dsw-radius-md);font-size:14px;line-height:22px}'
    + '.icon-link{display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;border-radius:var(--dsw-radius-sm);color:var(--dsw-alias-label-caption);text-decoration:none;transition:background var(--ds-transition-duration-fast) var(--ds-ease-in-out),color var(--ds-transition-duration-fast) var(--ds-ease-in-out)}'
    + '@media(hover:hover){.icon-link:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-secondary)}}'
    + '.icon-link:active{background:var(--dsw-alias-interactive-bg-active)}'
    + '.managed-line{font-size:13px;line-height:20px;color:var(--dsw-alias-label-secondary);background:var(--dsw-alias-bg-module-platform)}'
    + 'span.managed-line{display:inline-flex;align-items:center;padding:1px 8px;border-radius:999px;corner-shape:round;font-size:11px;line-height:17px;font-weight:500}'
    + '.ok-text{color:var(--dsw-alias-state-success-primary);font-size:12px;line-height:18px}.warn-text{color:var(--dsw-alias-state-warn-label)}'
    + '.path-text{overflow-wrap:anywhere;word-break:break-word;font-family:var(--ds-font-family-code);font-size:12px;line-height:18px}'
    + '.tag{display:inline-flex;align-items:center;margin-left:8px;padding:1px 8px;border:0;border-radius:999px;corner-shape:round;background:var(--dsw-alias-bg-module-platform);color:var(--dsw-alias-label-secondary);font-size:11px;line-height:17px;font-weight:500}'
    // Runtime sources: horizontal checkboxes matching the DSH host desktop settings panel.
    + '.runtime-checks{display:flex;flex-wrap:wrap;gap:4px 12px;margin-top:8px}'
    + '.action-bar{display:flex;gap:8px;align-items:center;margin-top:12px;flex-wrap:wrap}'
    + '.section-divider{margin:20px 0 16px;border-top:.5px solid var(--dsw-alias-border-l2)}'
    + '.subhead{font-size:14px;line-height:22px;font-weight:500;color:var(--dsw-alias-label-primary);margin:0 0 8px}'
    + '.conn-status{font-size:13px;line-height:20px;color:var(--dsw-alias-label-secondary);margin:0 0 12px;overflow-wrap:anywhere}'
    + '.managed-banner{margin:0 0 12px;padding:10px 12px;border-radius:var(--dsw-radius-md);font-size:13px;line-height:20px;background:var(--dsw-alias-bg-module-platform);color:var(--dsw-alias-label-primary)}'
    + '.flat-row{display:flex;align-items:center;gap:16px;padding:16px 0}'
    + '.flat-field{margin-top:10px}'
    + '.status-text{font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary);overflow-wrap:anywhere}'
    + '.progress{position:relative;height:6px;border-radius:999px;corner-shape:round;background:var(--dsw-alias-border-l2);overflow:hidden}'
    + '.progress span{position:absolute;top:0;bottom:0;left:0;width:0;min-width:6px;border-radius:inherit;corner-shape:round;background:var(--dsw-alias-brand-primary);transition:width .3s linear}'
    + '.progress.is-indeterminate span{width:30%!important;animation:progress-slide 1.2s ease-in-out infinite}'
    + '@keyframes progress-slide{from{transform:translateX(-100%)}to{transform:translateX(340%)}}'
    + '@media(prefers-reduced-motion:reduce){.progress.is-indeterminate span{animation:none;width:100%!important;opacity:.35}}'
    + '.notes-box{--dsh-scrollbar-thumb:var(--dsw-alias-scrollbar-bg-l2);--dsh-scrollbar-thumb-hover:var(--dsw-alias-scrollbar-hover-l2);margin-top:12px;padding:16px 20px;border-radius:var(--dsw-radius-xl);background:var(--dsw-alias-settings-card-fill);border:.5px solid var(--dsw-alias-settings-card-stroke)}'
    + '.app-row .mark{width:40px;height:40px;border-radius:10px;flex:none}'
    + '.row.stack:not(:has(>:not([hidden]))){display:none}'
    + releaseNotesCss('#update-notes', {
      text: 'var(--dsw-alias-label-secondary)',
      strong: 'var(--dsw-alias-label-primary)',
      border: 'var(--dsw-alias-border-l2)',
      surface: 'var(--dsw-alias-bg-module-platform)',
    })
    + '#update-notes.notes-box{margin:12px 0 0;max-height:none}'
    + choiceControlsCss('body', 'primary')
    // Switch matching the DSH host settings toggle (36x20, label-primary active track).
    + '#market-toggle{position:relative;flex-shrink:0;width:36px;height:20px;min-height:20px;padding:0;border:0;box-shadow:none;border-radius:999px;corner-shape:round;background:var(--dsw-alias-switch-track-off);transition:background var(--ds-transition-duration-fast) var(--ds-ease-in-out)}'
    + '@media(hover:hover){#market-toggle:hover:not(:disabled){background:var(--dsw-alias-switch-track-off)}}'
    + '#market-toggle[aria-checked="true"]{background:var(--dsw-alias-label-primary)}'
    + '@media(hover:hover){#market-toggle[aria-checked="true"]:hover:not(:disabled){background:var(--dsw-alias-label-primary)}}'
    + '#market-toggle::before{content:"";position:absolute;top:2px;left:2px;width:16px;height:16px;border-radius:50%;corner-shape:round;background:var(--dsw-alias-switch-thumb);box-shadow:0 1px 2px rgba(0,0,0,.2);transition:transform var(--ds-transition-duration-fast) var(--ds-ease-in-out);pointer-events:none}'
    + '#market-toggle[aria-checked="true"]::before{transform:translateX(16px);background:var(--dsw-alias-label-primary-foreground)}'
    // A narrow window keeps the panes, with the sidebar along the top.
    + '@media(max-width:767px){.window{grid-template-columns:1fr}.sidebar{position:static;height:auto;border-right:0;border-bottom:.5px solid var(--dsw-alias-border-l2);padding:12px 20px}'
    + 'body.mac .sidebar{padding-top:42px}'
    + '.nav{flex-direction:row;flex-wrap:wrap;gap:4px}.nav-item{width:auto;min-height:36px;padding:6px 12px}.identity{display:none}.panes{padding:0 20px 32px}}'
    + '</style></head><body' + (process.platform === 'darwin' ? ' class="mac"' : '') + '><div class="drag" aria-hidden="true"></div><div class="window">'
    // Sidebar
    + '<aside class="sidebar"><div class="identity">' + icon
    + '<div><div class="identity-name">' + h('桌面设置', 'Desktop settings') + '</div><div class="identity-sub" id="sidebar-mode">' + h('个人使用', 'Personal use') + '</div></div></div>'
    + '<nav class="nav" aria-label="' + h('设置分类', 'Settings sections') + '">'
    + nav('org', h('组织', 'Organisation'), true)
    + nav('skills', h('公司 Skill', 'Company skills'), true)
    + nav('mcp', h('公司 MCP', 'Company MCP'), true)
    + nav('connection', h('连接', 'Connection'))
    + nav('runtime', h('Agent 运行环境', 'Agent runtime'))
    + nav('data', h('数据环境', 'Data environment'))
    + nav('updates', h('应用更新', 'App updates'))
    + '</nav></aside>'
    + '<main class="panes">'
    // Organisation pane: the enrolled organisation, or — on a computer nobody
    // manages — the way to join one.
    + '<section class="pane" data-pane="org" id="ent-section" hidden>'
    + '<div class="pane-head"><h1 class="pane-title">' + h('组织', 'Organisation') + '</h1></div>'
    + '<div id="ent-join" hidden>'
    + '<p class="lead">' + h('输入 IT 提供的组织地址并登录，组织数据与个人环境隔离', 'Enter the organisation address from IT to sign in. Organisation data stays isolated.') + '</p>'
    + '<div class="group"><div class="row"><div class="field-row">'
    + '<input id="join-url" placeholder="https://dsh.example.com" spellcheck="false" autocomplete="url" aria-label="' + h('加入地址', 'Join address') + '">'
    + '<button type="button" id="join-go" class="primary">' + h('登录并加入', 'Sign in and join') + '</button>'
    + '</div></div></div>'
    + '<p class="caption status-text" id="join-status" role="status" aria-live="polite"></p>'
    + '</div>'
    + '<div id="ent-body">'
    + '<div class="group"><div class="row org-row"><div class="monogram" id="ent-monogram" aria-hidden="true"></div>'
    + '<div class="row-text"><div class="org-name" id="ent-org"></div><div class="org-kind" id="ent-kind"></div></div>'
    + '<span class="state" id="ent-state" hidden></span></div></div>'
    + '<div class="group" id="ent-facts" style="margin-top:12px"></div>'
    + '<p class="caption status-text" id="ent-problems" hidden></p>'
    + '<div id="ent-quotas-wrap" hidden>'
    + '<h2 class="group-title">' + h('我的额度', 'My limits') + '</h2>'
    + '<div class="group" id="ent-quotas"></div>'
    + '</div>'
    + '<h2 class="group-title">' + h('操作', 'Actions') + '</h2>'
    + '<div class="group">'
    + actionRow(h('企业账号', 'Organisation account'), h('登录后应用组织模型、插件与策略', 'Sign in to apply organisation models, plugins, and policies'),
      '<button type="button" id="ent-organisation" class="primary" hidden>' + h('使用企业账号登录', 'Sign in to organisation') + '</button>')
    + actionRow(h('同步配置', 'Sync configuration'), h('手动拉取最新组织配置', 'Pull the latest configuration from your organisation'),
      '<button type="button" id="ent-sync" hidden>' + h('立即同步', 'Sync now') + '</button>')
    + actionRow(h('诊断信息', 'Diagnostics'), h('导出日志与配置状态供 IT 排查', 'Export logs and state for IT support'),
      '<button type="button" id="ent-diagnostics">' + h('导出诊断信息', 'Export diagnostics') + '</button>')
    + actionRow(h('个人模式', 'Personal mode'), h('使用个人 Key 与独立数据，保留组织配置', 'Use your own API key and personal data while keeping organisation settings'),
      '<button type="button" id="ent-personal" hidden>' + h('改用个人模式', 'Use personal mode') + '</button>')
    + actionRow(h('退出登录', 'Sign out'), h('清除组织下发的配置，保留对话记录', 'Clear managed configuration while keeping conversations'),
      '<button type="button" id="ent-sign-out" class="danger" hidden>' + h('退出企业账号', 'Sign out') + '</button>')
    + '</div>'
    + '<p class="caption" id="ent-locked"></p>'
    + '</div>'
    + '</section>'
    // Company skills: the organisation's skill library (server mode, signed in).
    + '<section class="pane" data-pane="skills" hidden>'
    + '<div class="pane-head"><h1 class="pane-title">' + h('公司 Skill', 'Company skills') + '</h1></div>'
    + '<p class="lead">' + h('全员 Skill 自动安装，其余按需安装后在新对话生效', 'Mandatory skills install automatically; optional ones apply to new conversations.') + '</p>'
    + '<div class="group" id="skills-list"></div>'
    + '<p class="caption status-text" id="skills-status"></p>'
    + '</section>'
    // Company MCP servers: the organisation's MCP library (server mode, signed in).
    + '<section class="pane" data-pane="mcp" hidden>'
    + '<div class="pane-head"><h1 class="pane-title">' + h('公司 MCP', 'Company MCP') + '</h1></div>'
    + '<p class="lead">' + h('全员 MCP 自动配置，其余按需启用后在新对话生效', 'Mandatory MCP servers are configured automatically; optional ones apply to new conversations.') + '</p>'
    + '<div class="group" id="mcp-list"></div>'
    + '<p class="caption status-text" id="mcp-status"></p>'
    + '</section>'
    // Connection pane: matches the DSH host desktop settings panel layout.
    + '<section class="pane" data-pane="connection">'
    + '<div class="pane-head"><h1 class="pane-title">' + h('连接', 'Connection') + '</h1></div>'
    + '<p class="conn-status" id="status">' + h('连接状态读取中…', 'Reading connection status…') + '</p>'
    + '<p class="managed-banner" id="managed-connection" hidden></p>'
    + '<div id="mode-row">'
    + '<div class="runtime-picks" id="mode-picks" role="radiogroup" aria-label="' + h('连接方式', 'Connection mode') + '">'
    + '<button type="button" id="mode-smart" class="primary">' + h('智能', 'Smart') + '</button>'
    + '<button type="button" id="mode-custom">' + h('自定义', 'Custom') + '</button>'
    + '</div></div>'
    + '<div id="smart-block">'
    + '<div id="runtime-editor">'
    + '<p class="caption" style="margin:12px 0 0">' + h('多选来源，启用客户端内置时优先使用，应用后生效', 'Select sources; Bundled takes priority when enabled. Changes apply on reconnect.') + '</p>'
    + '<div class="runtime-checks runtime-picks">'
    + '<button type="button" data-smart-runtime="bundled" class="primary" data-tip="' + h('使用内置官方运行时，无需另装 Node 或 dsh', 'Use the bundled official runtime with no separate Node or dsh needed') + '" aria-description="' + h('使用内置官方运行时，无需另装 Node 或 dsh', 'Use the bundled official runtime with no separate Node or dsh needed') + '">' + h('客户端内置', 'Bundled') + '</button>'
    + '<button type="button" data-smart-runtime="probe" class="primary" data-tip="' + h('直连本机已运行的官方 Web UI（默认 3080）', 'Connect to an official Web UI already running on this machine (3080 by default)') + '" aria-description="' + h('直连本机已运行的官方 Web UI（默认 3080）', 'Connect to an official Web UI already running on this machine (3080 by default)') + '">' + h('本机已运行', 'Already running') + '</button>'
    + '<button type="button" data-smart-runtime="installed" class="primary" data-tip="' + h('由客户端在后台启动本机 PATH 中的 dsh', 'Start the dsh binary on your PATH in the background') + '" aria-description="' + h('由客户端在后台启动本机 PATH 中的 dsh', 'Start the dsh binary on your PATH in the background') + '">' + h('本机已安装', 'Installed') + '</button>'
    + '<button type="button" data-smart-runtime="npx" class="primary" data-tip="' + h('离线使用本地 npx 缓存包启动', 'Start offline from the local npx cache') + '" aria-description="' + h('离线使用本地 npx 缓存包启动', 'Start offline from the local npx cache') + '">' + h('npx 缓存', 'npx cache') + '</button>'
    + '</div>'
    + '<p class="caption" style="margin:8px 0 0" data-runtime-status role="status" aria-live="polite"></p>'
    + '<div class="action-bar"><button type="button" data-runtime-undo disabled>' + h('撤销更改', 'Undo changes') + '</button>'
    + '<button type="button" class="primary" data-runtime-apply disabled>' + h('应用并重新连接', 'Apply and reconnect') + '</button></div></div>'
    + '<div class="section-divider"></div>'
    + '<div class="subhead">' + h('本地服务端口', 'Local service port') + '</div>'
    + '<div class="runtime-picks" role="radiogroup" aria-label="' + h('本地服务端口', 'Local service port') + '">'
    + '<button type="button" id="port-random" class="primary">' + h('自动', 'Automatic') + '</button>'
    + '<button type="button" id="port-fixed">' + h('固定', 'Fixed') + '</button>'
    + '</div>'
    + '<div class="field-row flat-field" id="port-fixed-block" hidden>'
    + '<input id="port" inputmode="numeric" placeholder="' + h('例如 13080', 'e.g. 13080') + '" spellcheck="false">'
    + '<button id="port-save">' + h('保存', 'Save') + '</button>'
    + '</div>'
    + '<p class="caption" style="margin:10px 0 0" id="port-note">' + h('仅作用于客户端启动的服务；自动优先 3080 / 13080，固定端口不回退', 'Applies to client-started services; Auto tries 3080, 13080, then random. Fixed ports do not fall back.') + '</p>'
    + '<div class="section-divider"></div>'
    + '<div class="subhead">' + h('网络代理', 'Network proxy') + '</div>'
    + '<div class="runtime-picks" role="radiogroup" aria-label="' + h('网络代理', 'Network proxy') + '">'
    + '<button type="button" id="proxy-system" class="primary">' + h('跟随系统', 'System') + '</button>'
    + '<button type="button" id="proxy-custom">' + h('自定义', 'Custom') + '</button>'
    + '<button type="button" id="proxy-direct">' + h('直连', 'Direct') + '</button>'
    + '</div>'
    + '<div class="field-row flat-field" id="proxy-custom-block" hidden>'
    + '<input id="proxy-url" placeholder="' + h('例如 http://127.0.0.1:7890', 'e.g. http://127.0.0.1:7890') + '" spellcheck="false">'
    + '<button type="button" id="proxy-save">' + h('保存', 'Save') + '</button>'
    + '</div>'
    + '<p class="caption" style="margin:10px 0 0" id="proxy-note">' + h('注入本地服务及插件/Git 安装子进程；保存后自动重载本地服务', 'Passed to the local service and plugin/Git install subprocesses; saving reloads the local service.') + '</p>'
    + '<div id="registry-block">'
    + '<div class="section-divider"></div>'
    + '<div class="subhead">' + h('插件安装源', 'Plugin npm registry') + '</div>'
    + '<div class="runtime-picks" role="radiogroup" aria-label="' + h('插件安装源', 'Plugin npm registry') + '">'
    + '<button type="button" id="reg-auto" class="primary">' + h('自动', 'Automatic') + '</button>'
    + '<button type="button" id="reg-npmmirror">' + h('中国大陆镜像', 'China mirror') + '</button>'
    + '<button type="button" id="reg-official">' + h('npm 官方', 'Official npm') + '</button>'
    + '<button type="button" id="reg-custom">' + h('自定义', 'Custom') + '</button>'
    + '</div>'
    + '<div class="field-row flat-field" id="reg-custom-block" hidden>'
    + '<input id="registry-url" placeholder="https://npm.example.com/" spellcheck="false">'
    + '<button type="button" id="registry-save">' + h('保存', 'Save') + '</button>'
    + '</div>'
    + '<p class="caption" style="margin:10px 0 0" id="registry-note">' + h('自动模式在中文环境优先使用 npmmirror 并支持官方源回退；仅个人模式生效', 'Automatic prefers npmmirror in Chinese locale with fallback; personal mode only.') + '</p>'
    + '</div>'
    + '</div>'
    + '<div id="custom-block" hidden>'
    + '<div class="field-row flat-field">'
    + '<input id="url" placeholder="' + h('例如 http://127.0.0.1:3080', 'e.g. http://127.0.0.1:3080') + '" spellcheck="false">'
    + '<button id="save" class="primary">' + h('保存并连接', 'Save and connect') + '</button>'
    + '</div>'
    + '<p class="caption" style="margin:10px 0 0">' + h('直连指定 Web UI，断开时不自动回退本地运行时', 'Connect directly to this Web UI without falling back to a local runtime.') + '</p>'
    + '</div>'
    + '<p class="caption" style="margin:10px 0 0" id="note"></p>'
    + '</section>'
    // Agent runtime pane: Python + office library diagnostics, source selector and pack management.
    + '<section class="pane" data-pane="runtime" hidden>'
    + '<div class="pane-head"><h1 class="pane-title">' + h('Agent 运行环境', 'Agent runtime') + '<span class="tag" id="ar-badge" hidden></span></h1></div>'
    + '<p class="managed-banner" id="ar-external-note" hidden>' + h('当前连接的是外部服务或终端里已启动的 DSH 实例，内置 Python 仅在由客户端自行启动本地服务时生效。', 'Currently connected to an external or terminal-started DSH server. Built-in Python only applies to client-started local services.') + '</p>'
    + '<p class="lead" id="ar-hero-lead">' + h('离线 Python 与办公库（Word / Excel / PPT / PDF）供 Agent 运行脚本使用，不需要管理员权限。', 'Offline Python and office libraries (Word / Excel / PPT / PDF) used by Agent scripts without administrator privileges.') + '</p>'
    + '<div class="group">'
    + '<div class="row"><div class="row-text"><div class="row-label">Python</div><div class="row-help path-text" id="ar-python-detail"></div></div>'
    + '<span class="state" id="ar-python-state"></span></div>'
    + '<div class="row stack" id="ar-progress-row" hidden><p class="status-text" id="ar-progress-text"></p>'
    + '<div class="progress" id="ar-progress-bar" style="margin-top:8px"><span></span></div></div>'
    + '<div class="row"><div class="row-text"><div class="row-label">' + h('办公库', 'Office libraries') + '</div><div class="row-help" id="ar-office-detail">' + h('openpyxl、python-docx、python-pptx 等办公处理库', 'openpyxl, python-docx, python-pptx and related document libraries') + '</div></div>'
    + '<span class="state" id="ar-office-state"></span></div>'
    + '<div class="row"><div class="row-text"><div class="row-label">' + h('版本与来源', 'Version & trust') + '</div><div class="row-help" id="ar-version-detail"></div></div>'
    + '<div class="row-value" id="ar-trust-label"></div></div>'
    + '</div>'
    + '<div id="ar-source-block" style="margin-top:20px">'
    + '<div class="subhead">' + h('Python 来源', 'Python source') + '</div>'
    + '<div class="runtime-picks" role="radiogroup" aria-label="' + h('Python 来源', 'Python source') + '">'
    + '<button type="button" id="ar-src-auto" class="primary">' + h('自动', 'Automatic') + '</button>'
    + '<button type="button" id="ar-src-bundled">' + h('内置优先', 'Prefer built-in') + '</button>'
    + '</div>'
    + '<p class="caption" id="ar-source-note" style="margin:8px 0 0"></p>'
    + '</div>'
    + '<h2 class="group-title">' + h('维护与操作', 'Maintenance & actions') + '</h2>'
    + '<div class="group">'
    + actionRow(h('环境检测', 'Environment check'), h('重新检测本机 Python 与办公库就绪状态', 'Re-detect local Python and office libraries'),
      '<button type="button" id="ar-recheck">' + h('重新检测', 'Re-check') + '</button>')
    + actionRow(h('一键安装内置运行时', 'Install built-in runtime'), h('直接从客户端安装包解压离线 Python 3.12 与办公库', 'Unpack the bundled offline Python 3.12 and office libraries'),
      '<button type="button" id="ar-install" class="primary" hidden>' + h('一键安装内置运行时', 'Install built-in runtime') + '</button>')
    + actionRow(h('校验与重装内置运行时', 'Verify & reinstall'), h('重新校验所有文件完整性，异常时自动重新安装恢复', 'Re-verify and cleanly reinstall the installed runtime pack'),
      '<button type="button" id="ar-repair">' + h('校验并重装', 'Verify & reinstall') + '</button>')
    + actionRow(h('手动导入离线包 (.zip)', 'Import offline pack (.zip)'), h('高级：从本地选择带官方签名的运行时 zip 文件导入', 'Advanced: import a signed offline runtime zip file from disk'),
      '<button type="button" id="ar-import">' + h('选择文件导入', 'Choose .zip file') + '</button>')
    + actionRow(h('诊断信息', 'Diagnostics info'), h('复制当前 Agent 运行环境摘要以便排查问题', 'Copy Agent runtime environment summary for troubleshooting'),
      '<button type="button" id="ar-copy">' + h('复制诊断信息', 'Copy diagnostics') + '</button>')
    + actionRow(h('移除内置运行时', 'Remove built-in runtime'), h('释放约 250 MB 磁盘空间并关闭自动导入（仅个人模式，随时可重装）', 'Free ~250 MB and disable auto-import (personal mode only)'),
      '<button type="button" id="ar-remove" class="danger">' + h('移除', 'Remove') + '</button>')
    + '<div class="row" id="ar-remove-confirm" role="alert" hidden><div class="row-text"><div class="row-help" style="margin-top:0">'
    + h('确认移除内置运行时并关闭自动导入？之后可随时重新安装。', 'Remove the built-in runtime and disable auto-import? You can reinstall it any time.')
    + '</div></div><div class="row-end">'
    + '<button type="button" id="ar-remove-cancel">' + h('取消', 'Cancel') + '</button>'
    + '<button type="button" id="ar-remove-confirm-go" class="danger">' + h('确认移除', 'Confirm remove') + '</button>'
    + '</div></div>'
    + '</div>'
    + '<p class="caption status-text" id="ar-action-status" role="status" aria-live="polite"></p>'
    + '</section>'
    // Data environment pane: matches the DSH host settings flow.
    + '<section class="pane" data-pane="data" hidden>'
    + '<div class="pane-head"><h1 class="pane-title">' + h('数据环境', 'Data environment') + '<span class="tag" id="data-badge" hidden></span></h1></div>'
    + '<div class="runtime-picks data-mode-picks" id="data-picks" role="radiogroup" aria-label="' + h('DSH 数据环境', 'DSH data environment') + '">'
    + '<button type="button" role="radio" aria-checked="true" id="data-shared" class="primary" disabled>' + h('共享环境', 'Shared') + '</button>'
    + '<button type="button" role="radio" aria-checked="false" id="data-isolated" disabled>' + h('桌面端独立环境', 'Desktop isolated') + '</button>'
    + '</div>'
    + '<p class="caption path-text" style="margin:10px 0 0" id="data-path"></p>'
    + '<p class="caption" style="margin:8px 0 0" id="data-note" aria-live="polite">' + h('正在读取数据环境…', 'Reading data environment…') + '</p>'
    // The bundled marketplace lives in the profile of this data environment.
    + '<div id="market-section">'
    + '<div class="section-divider"></div>'
    + '<div class="subhead">' + h('插件市场', 'Plugin marketplace') + '</div>'
    + '<div class="flat-row"><div class="row-text"><div class="row-label" id="market-label">' + h('启动时接入内置 DSH Market Pro', 'Load the bundled DSH Market Pro on startup') + '</div>'
    + '<div class="row-help status-text" id="market-status" aria-live="polite"></div></div>'
    + '<div class="row-end"><button id="market-restart" class="primary" type="button" hidden>' + h('立即重启', 'Restart now') + '</button>'
    + '<button id="market-toggle" type="button" role="switch" aria-checked="false" aria-labelledby="market-label" disabled></button></div></div>'
    + '<p class="caption" style="margin:8px 0 0" id="market-note" aria-live="polite"></p>'
    + '</div>'
    + '</section>'
    // App updates pane
    + '<section class="pane" data-pane="updates" hidden>'
    + '<div class="pane-head"><h1 class="pane-title">' + h('应用更新', 'App updates') + '</h1></div>'
    + '<div class="group">'
    + '<div class="row app-row">' + icon + '<div class="row-text"><div class="org-name">DSH Desktop Pro</div><div class="row-help" id="versions"></div></div>'
    + '<div class="row-end">'
    + '<a class="icon-link" id="update-page" href="' + RELEASES_PAGE_URL + '" target="_blank" rel="noreferrer"'
    + ' title="' + h('打开 GitHub 发布页手动下载', 'Open the GitHub releases page to download manually') + '" aria-label="' + h('打开 GitHub 发布页手动下载', 'Open the GitHub releases page to download manually') + '">' + EXTERNAL_LINK_SVG + '</a>'
    + '<button id="update-dismiss" hidden>' + h('稍后提醒', 'Remind me later') + '</button>'
    + '<button id="update-check">' + h('检查更新', 'Check for updates') + '</button>'
    + '<button id="update-install" class="primary" hidden>' + h('下载并安装', 'Download and install') + '</button>'
    + '</div></div>'
    + '<div class="row managed-line" id="managed-updates" hidden></div>'
    + '<div class="row stack" id="update-progress-row"><p class="status-text" id="update-status" hidden></p>'
    + '<div class="progress" id="update-bar" hidden style="margin-top:8px"><span></span></div></div>'
    + '</div>'
    + '<div class="notes-box" id="update-notes" hidden></div>'
    + '</section>'
    + '</main></div><script src="desktop/settings.js"></script></body></html>'
}
