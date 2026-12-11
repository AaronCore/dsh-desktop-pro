import { describeAgentRuntime, formatAgentRuntimeError, type AgentRuntimeDiagnosticsView } from '../agent-runtime-copy.ts'
import { choiceControlsCss } from '../choice-controls.ts'
import { formatDeniedTools } from '../enterprise/tool-labels.ts'
import { formatMarketInstallationStatus } from '../market-status-copy.ts'
import { formatQuotaRuleLine } from '../quota-format.ts'
import { installRestartAction } from '../restart-action.ts'
import { installRuntimeSelection } from '../runtime-selection.ts'
import { agentRuntime, connection, type CompanyMcpItem, type CompanyQuotaItem, type CompanySkillItem, type ConnectionStatus } from './bridge.ts'
import { releaseNotesCss } from '../release-notes.ts'
import { ENHANCE_ID, UPDATE_ID, DESKTOP_PANEL_ID } from './constants.ts'

/** Append the connection block to the 桌面设置 panel, matching the official rows. */
export function injectEnhance(panel: Element): void {
  if (panel.querySelector('#' + ENHANCE_ID) !== null) return

  if (document.getElementById(ENHANCE_ID + '-style') === null) {
    const style = document.createElement('style')
    style.id = ENHANCE_ID + '-style'
    // Official form language: block flow under the options column (padding
    // 0 24px 24px), semantic --dsw-* tokens, 0.5px neutral hairlines, R8/R12/R20
    // role radii, 36x20 switches, and @media(hover:hover) guards.
    style.textContent = [
      // Our own panel replicates the official options-column flow (padding
      // 0 24px 24px), with a hairline between the two cards.
      '#' + DESKTOP_PANEL_ID + '{padding:0 24px 24px}',
      '#' + ENHANCE_ID + '{margin:0;padding:16px 0}',
      '#' + ENHANCE_ID + ' .dsh-enhance-title{display:flex;align-items:center;gap:8px;margin:0 0 4px;font-size:14px;line-height:22px;font-weight:500;color:var(--dsw-alias-label-primary,rgb(15,17,21))}',
      '#' + ENHANCE_ID + ' .dsh-enhance-status{margin:0 0 12px;font-size:13px;line-height:20px;color:var(--dsw-alias-label-secondary,rgb(97,102,107))}',
      '#' + ENHANCE_ID + ' .dsh-enhance-row{display:flex;gap:8px;align-items:center}',
      '#' + ENHANCE_ID + ' .dsh-enhance-input{flex:1;min-width:0;height:34px;min-height:34px;background:var(--dsw-alias-bg-layer-1,#fff);border:.5px solid var(--dsw-alias-border-l4,rgba(0,0,0,.16));border-radius:var(--dsw-radius-md,12px);padding:0 12px;font-size:14px;line-height:22px;color:var(--dsw-alias-label-primary,rgb(15,17,21));outline:none;transition:border-color var(--ds-transition-duration-fast,.1s) var(--ds-ease-in-out,ease)}',
      '#' + ENHANCE_ID + ' .dsh-enhance-input:focus{border-color:var(--dsw-alias-state-business-primary,rgb(65,118,230))}',
      '#' + ENHANCE_ID + ' .dsh-enhance-input::placeholder{color:var(--dsw-alias-label-tertiary,rgb(129,133,140))}',
      '@media(pointer:coarse){#' + ENHANCE_ID + ' .dsh-enhance-input{font-size:16px}}',
      '#' + ENHANCE_ID + ' .dsh-enhance-actions{display:flex;gap:8px;align-items:center;margin-left:auto}',
      '#' + ENHANCE_ID + ' .dsh-enhance-button,#' + UPDATE_ID + ' .dsh-enhance-button{display:inline-flex;align-items:center;justify-content:center;gap:4px;white-space:nowrap;height:28px;min-height:28px;padding:0 10px;border:0;box-shadow:inset 0 0 0 .5px var(--dsw-alias-border-l3,rgba(0,0,0,.12));border-radius:var(--dsw-radius-sm,8px);background:transparent;font-size:12px;line-height:18px;font-weight:400;color:var(--dsw-alias-label-primary,rgb(15,17,21));cursor:pointer;transition:background var(--ds-transition-duration-fast,.1s) var(--ds-ease-in-out,ease),opacity var(--ds-transition-duration-fast,.1s) var(--ds-ease-in-out,ease)}',
      '@media(hover:hover){#' + ENHANCE_ID + ' .dsh-enhance-button:hover:not(:disabled),#' + UPDATE_ID + ' .dsh-enhance-button:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,rgba(38,49,72,.06))}}',
      '#' + ENHANCE_ID + ' .dsh-enhance-button:active:not(:disabled),#' + UPDATE_ID + ' .dsh-enhance-button:active:not(:disabled){background:var(--dsw-alias-interactive-bg-active,rgba(38,49,72,.1))}',
      '#' + ENHANCE_ID + ' .dsh-enhance-button:disabled,#' + UPDATE_ID + ' .dsh-enhance-button:disabled{cursor:not-allowed;opacity:.4}',
      '#' + ENHANCE_ID + ' .dsh-enhance-row>.dsh-enhance-input+.dsh-enhance-button{height:34px;min-height:34px;padding:0 14px;border-radius:var(--dsw-radius-md,12px);font-size:14px;line-height:22px}',
      '#' + ENHANCE_ID + ' .dsh-enhance-button.dsh-enhance-switch,#' + UPDATE_ID + ' .dsh-enhance-button.dsh-enhance-switch{background:var(--dsw-alias-button-primary-fill,var(--dsw-alias-label-primary,rgb(15,17,21)));box-shadow:none;color:var(--dsw-alias-label-primary-foreground,#fff);font-weight:500}',
      '@media(hover:hover){#' + ENHANCE_ID + ' .dsh-enhance-button.dsh-enhance-switch:hover:not(:disabled),#' + UPDATE_ID + ' .dsh-enhance-button.dsh-enhance-switch:hover:not(:disabled){background:var(--dsw-alias-button-primary-hover,rgb(67,69,74))}}',
      '#' + ENHANCE_ID + ' .dsh-enhance-button.dsh-enhance-switch:active:not(:disabled),#' + UPDATE_ID + ' .dsh-enhance-button.dsh-enhance-switch:active:not(:disabled){background:var(--dsw-alias-button-primary-hover,rgb(67,69,74));opacity:.9}',
      '#' + ENHANCE_ID + ' .dsh-enhance-button.dsh-enhance-danger{color:var(--dsw-alias-state-error-primary,rgb(236,19,19));box-shadow:inset 0 0 0 .5px color-mix(in srgb,var(--dsw-alias-state-error-primary,rgb(236,19,19)) 35%,transparent)}',
      '@media(hover:hover){#' + ENHANCE_ID + ' .dsh-enhance-button.dsh-enhance-danger:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover-danger,rgba(236,19,19,.05))}}',
      '#' + ENHANCE_ID + ' .dsh-enhance-button.dsh-enhance-danger:active:not(:disabled){background:var(--dsw-alias-interactive-bg-hover-danger,rgba(236,19,19,.05));opacity:.9}',
      '#' + ENHANCE_ID + ' .dsh-enhance-note{margin:8px 0 0;font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary,rgb(129,133,140))}',
      '#' + ENHANCE_ID + ' .dsh-enhance-note.is-error{color:var(--dsw-alias-state-error-primary,rgb(236,19,19))}',
      '#' + ENHANCE_ID + ' .dsh-enhance-note:empty{display:none}',
      '#' + ENHANCE_ID + ' [hidden]{display:none!important}',
      '#' + ENHANCE_ID + ' .dsh-enhance-entBlock{margin:0 0 16px;padding:0 0 16px;border-bottom:.5px solid var(--dsw-alias-border-l2,rgba(0,0,0,.1))}',
      '#' + ENHANCE_ID + ' .dsh-enhance-entHead{gap:8px;flex-wrap:wrap}',
      '#' + ENHANCE_ID + ' .dsh-enhance-badge{display:inline-flex;align-items:center;font-size:11px;line-height:17px;font-weight:500;padding:1px 8px;border-radius:999px;corner-shape:round;background:var(--dsw-alias-bg-module-platform,rgb(245,246,247));color:var(--dsw-alias-label-secondary,rgb(97,102,107))}',
      '#' + ENHANCE_ID + ' .dsh-enhance-state{display:inline-flex;align-items:center;gap:6px;margin-left:auto;font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary,rgb(97,102,107));white-space:nowrap}',
      '#' + ENHANCE_ID + ' .dsh-enhance-state::before{content:"";width:7px;height:7px;border-radius:50%;corner-shape:round;background:currentColor}',
      '#' + ENHANCE_ID + ' .dsh-enhance-state.ok{color:var(--dsw-alias-state-success-primary,rgb(34,197,94))}',
      '#' + ENHANCE_ID + ' .dsh-enhance-state.warn{color:var(--dsw-alias-state-warn-primary,rgb(245,158,11))}',
      '#' + ENHANCE_ID + ' .dsh-enhance-state.bad{color:var(--dsw-alias-state-error-primary,rgb(236,19,19))}',
      '#' + ENHANCE_ID + ' .dsh-enhance-card{margin-top:10px;padding:14px 16px;border:.5px solid var(--dsw-alias-settings-card-stroke,var(--dsw-alias-border-l4,rgba(0,0,0,.16)));border-radius:var(--dsw-radius-xl,20px);background:var(--dsw-alias-settings-card-fill,var(--dsw-alias-bg-layer-2,#fff))}',
      '#' + ENHANCE_ID + ' .dsh-enhance-facts{display:grid;grid-template-columns:max-content minmax(0,1fr);gap:6px 18px;margin:10px 0 0;font-size:13px;line-height:20px}',
      '#' + ENHANCE_ID + ' .dsh-enhance-facts dt{color:var(--dsw-alias-label-tertiary,rgb(129,133,140))}',
      '#' + ENHANCE_ID + ' .dsh-enhance-facts dd{margin:0;color:var(--dsw-alias-label-primary,rgb(15,17,21));overflow-wrap:anywhere}',
      '#' + ENHANCE_ID + ' .dsh-enhance-skillsBlock{margin:0 0 16px;padding:0 0 16px;border-bottom:.5px solid var(--dsw-alias-border-l2,rgba(0,0,0,.1))}',
      '#' + ENHANCE_ID + ' .dsh-enhance-skillsList{display:flex;flex-direction:column;gap:8px;margin-top:10px}',
      '#' + ENHANCE_ID + ' .dsh-enhance-skillItem{display:flex;align-items:center;gap:12px;padding:12px 16px;border:.5px solid var(--dsw-alias-settings-card-stroke,var(--dsw-alias-border-l4,rgba(0,0,0,.16)));border-radius:var(--dsw-radius-xl,20px);background:var(--dsw-alias-settings-card-fill,var(--dsw-alias-bg-layer-2,#fff))}',
      '#' + ENHANCE_ID + ' .dsh-enhance-skillText{flex:1;min-width:0}',
      '#' + ENHANCE_ID + ' .dsh-enhance-skillName{font-size:14px;line-height:22px;font-weight:400;color:var(--dsw-alias-label-primary,rgb(15,17,21))}',
      '#' + ENHANCE_ID + ' .dsh-enhance-skillDesc{font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary,rgb(129,133,140));margin-top:2px;overflow-wrap:anywhere}',
      '#' + ENHANCE_ID + ' .dsh-enhance-skillEnd{display:flex;align-items:center;gap:8px;flex:none}',
      '#' + ENHANCE_ID + ' .dsh-enhance-skillOk{font-size:12px;line-height:18px;color:var(--dsw-alias-state-success-primary,rgb(34,197,94))}',
      '#' + ENHANCE_ID + ' .dsh-enhance-skillEmpty{padding:16px;border:.5px solid var(--dsw-alias-settings-card-stroke,var(--dsw-alias-border-l4,rgba(0,0,0,.16)));border-radius:var(--dsw-radius-xl,20px);font-size:13px;line-height:20px;color:var(--dsw-alias-label-tertiary,rgb(129,133,140));text-align:center}',
      '#' + ENHANCE_ID + ' .dsh-enhance-managed{margin:8px 0 4px;padding:10px 12px;border-radius:var(--dsw-radius-md,12px);font-size:13px;line-height:20px;background:var(--dsw-alias-bg-module-platform,rgb(245,246,247));color:var(--dsw-alias-label-primary,rgb(15,17,21))}',
      '#' + ENHANCE_ID + ' .dsh-enhance-dataBlock{margin:16px 0 0;padding:16px 0 0;border-top:.5px solid var(--dsw-alias-border-l2,rgba(0,0,0,.1))}',
      '#' + ENHANCE_ID + ' .dsh-enhance-dataModes{flex-wrap:wrap;margin-top:8px}',
      '#' + ENHANCE_ID + ' .dsh-enhance-dataPath{margin:8px 0 0;font-family:var(--ds-font-family-code,monospace);font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary,rgb(129,133,140));overflow-wrap:anywhere;word-break:break-word}',
      '#' + ENHANCE_ID + ' .dsh-enhance-marketBlock{margin:16px 0 0;padding:16px 0 0;border-top:.5px solid var(--dsw-alias-border-l2,rgba(0,0,0,.1))}',
      '#' + ENHANCE_ID + ' .dsh-enhance-marketRow{display:flex;align-items:center;gap:14px;margin-top:6px}',
      '#' + ENHANCE_ID + ' .dsh-enhance-marketText{flex:1;min-width:0}',
      '#' + ENHANCE_ID + ' .dsh-enhance-marketLabel{font-size:14px;line-height:22px;font-weight:400;color:var(--dsw-alias-label-primary,rgb(15,17,21))}',
      '#' + ENHANCE_ID + ' .dsh-enhance-marketStatus{margin:2px 0 0;font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary,rgb(129,133,140));overflow-wrap:anywhere}',
      '#' + ENHANCE_ID + ' .dsh-enhance-marketEnd{display:flex;align-items:center;gap:8px;flex:none}',
      '#' + ENHANCE_ID + ' .dsh-enhance-toggle{position:relative;flex-shrink:0;width:36px;height:20px;padding:0;border:0;border-radius:999px;corner-shape:round;background:var(--dsw-alias-border-l3,rgba(0,0,0,.12));cursor:pointer;transition:background var(--ds-transition-duration-fast,.1s) var(--ds-ease-in-out,ease)}',
      '#' + ENHANCE_ID + ' .dsh-enhance-toggle[aria-checked="true"]{background:var(--dsw-alias-label-primary,rgb(15,17,21))}',
      '#' + ENHANCE_ID + ' .dsh-enhance-toggle::before{content:"";position:absolute;top:2px;left:2px;width:16px;height:16px;border-radius:50%;corner-shape:round;background:var(--dsw-alias-switch-thumb,#fff);box-shadow:0 1px 2px rgba(0,0,0,.2);transition:transform var(--ds-transition-duration-fast,.1s) var(--ds-ease-in-out,ease);pointer-events:none}',
      '#' + ENHANCE_ID + ' .dsh-enhance-toggle[aria-checked="true"]::before{transform:translateX(16px);background:var(--dsw-alias-label-primary-foreground,#fff)}',
      '#' + ENHANCE_ID + ' .dsh-enhance-toggle:disabled{opacity:.4;cursor:not-allowed}',
      '#' + ENHANCE_ID + ' .dsh-enhance-modes{flex-wrap:wrap;margin:0 0 4px}',
      '#' + ENHANCE_ID + ' .dsh-enhance-smart[hidden],#' + ENHANCE_ID + ' .dsh-enhance-custom[hidden],'
        + '#' + ENHANCE_ID + ' #dsh-enhance-port-block[hidden]{display:none}',
      '#' + ENHANCE_ID + ' .dsh-enhance-runtimes{flex-wrap:wrap;margin-top:8px}',
      '#' + ENHANCE_ID + '{--choice-text:var(--dsw-alias-label-primary,rgb(15,17,21));--choice-muted:var(--dsw-alias-label-secondary,rgb(97,102,107));--choice-border:var(--dsw-alias-border-l3,rgba(0,0,0,.12));--choice-surface:var(--dsw-alias-bg-module-platform,rgb(245,246,247));--choice-inverse:var(--dsw-alias-button-elevated-fill,#fff);--choice-hover:var(--dsw-alias-interactive-bg-hover,rgba(38,49,72,.06));--choice-check-fg:var(--dsw-alias-label-primary-foreground,#fff)}',
      choiceControlsCss('#' + ENHANCE_ID, 'dsh-enhance-switch'),
      '#' + UPDATE_ID + '{margin:0;padding:16px 0;border-top:.5px solid var(--dsw-alias-border-l2,rgba(0,0,0,.1))}',
      '#' + UPDATE_ID + ' .dsh-update-title{display:flex;align-items:center;gap:8px;margin:0 0 4px;font-size:14px;line-height:22px;font-weight:500;color:var(--dsw-alias-label-primary,rgb(15,17,21))}',
      '#' + UPDATE_ID + ' .dsh-update-version{margin:0 0 4px;font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary,rgb(129,133,140))}',
      '#' + UPDATE_ID + ' .dsh-update-managed{margin:6px 0 8px;padding:8px 12px;border-radius:var(--dsw-radius-md,12px);font-size:12px;line-height:18px;background:var(--dsw-alias-bg-module-platform,rgb(245,246,247));color:var(--dsw-alias-label-secondary,rgb(97,102,107))}',
      '#' + UPDATE_ID + ' .dsh-update-status{margin:0 0 8px;font-size:13px;line-height:20px;color:var(--dsw-alias-label-secondary,rgb(97,102,107))}',
      '#' + UPDATE_ID + ' .dsh-update-status.is-error{color:var(--dsw-alias-state-error-primary,rgb(236,19,19))}',
      // The notes are release Markdown; the stylesheet for what it renders
      // into is shared with the client's own settings page.
      releaseNotesCss('#' + UPDATE_ID + ' .dsh-update-notes', {
        text: 'var(--dsw-alias-label-secondary,rgb(97,102,107))',
        strong: 'var(--dsw-alias-label-primary,rgb(15,17,21))',
        border: 'var(--dsw-alias-border-l2,rgba(0,0,0,.1))',
        surface: 'var(--dsw-alias-bg-module-platform,rgb(245,246,247))',
      }),
      // The buttons here are display:inline-flex, which outranks the user
      // agent's [hidden] rule — without this the install offer stayed on
      // screen with nothing to install, and clicking it reported a failure.
      '#' + UPDATE_ID + ' [hidden]{display:none!important}',
      '#' + UPDATE_ID + ' .dsh-update-bar{position:relative;height:6px;margin:2px 0 12px;border-radius:999px;corner-shape:round;background:var(--dsw-alias-border-l2,rgba(0,0,0,.08));overflow:hidden}',
      '#' + UPDATE_ID + ' .dsh-update-bar span{position:absolute;top:0;bottom:0;left:0;width:0;min-width:6px;border-radius:inherit;corner-shape:round;background:var(--dsw-alias-brand-primary,rgb(77,107,254));transition:width .3s linear}',
      // No percentage yet (or no content-length): a sliding segment says
      // "working" instead of a dot that never moves.
      '#' + UPDATE_ID + ' .dsh-update-bar.is-indeterminate span{width:30%!important;animation:dsh-update-slide 1.2s ease-in-out infinite}',
      '@keyframes dsh-update-slide{from{transform:translateX(-100%)}to{transform:translateX(340%)}}',
      '@media(prefers-reduced-motion:reduce){#' + UPDATE_ID + ' .dsh-update-bar.is-indeterminate span{animation:none;width:100%!important;opacity:.35}}',
      '#' + UPDATE_ID + ' .dsh-enhance-actions{display:flex;gap:8px;align-items:center;margin-left:auto;flex-wrap:wrap}',
      // A glyph rather than a fourth button: the row keeps one primary action,
      // and this stays a way out rather than a competing choice.
      '#' + UPDATE_ID + ' .dsh-update-link{display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;'
        + 'border-radius:var(--dsw-radius-sm,8px);text-decoration:none;color:var(--dsw-alias-label-caption,rgb(173,178,184));'
        + 'transition:background var(--ds-transition-duration-fast,.1s) var(--ds-ease-in-out,ease),color var(--ds-transition-duration-fast,.1s) var(--ds-ease-in-out,ease)}',
      '@media(hover:hover){#' + UPDATE_ID + ' .dsh-update-link:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(38,49,72,.06));color:var(--dsw-alias-label-secondary,rgb(97,102,107))}}',
      '#' + UPDATE_ID + ' .dsh-update-link:active{background:var(--dsw-alias-interactive-bg-active,rgba(38,49,72,.1))}',
    ].join('')
    document.head.appendChild(style)
  }

  const runtimePick = (id: string, label: string, tip: string): string =>
    '<button class="dsh-enhance-button dsh-enhance-runtime dsh-enhance-switch" type="button" data-smart-runtime="' + id
    + '" data-tip="' + tip + '" aria-description="' + tip + '">' + label + '</button>'

  const block = document.createElement('div')
  block.id = ENHANCE_ID
  block.innerHTML =
    '<div class="dsh-enhance-entBlock" id="dsh-enhance-ent" hidden>'
    + '<div id="dsh-enhance-entJoin" hidden>'
    + '<div class="dsh-enhance-title">组织</div>'
    + '<p class="dsh-enhance-note" style="margin-top:4px">输入 IT 提供的组织地址并登录，组织数据与个人环境隔离</p>'
    + '<div class="dsh-enhance-row" style="margin-top:10px">'
    + '<input class="dsh-enhance-input" id="dsh-enhance-joinUrl" spellcheck="false" autocomplete="url" placeholder="https://dsh.example.com" aria-label="加入地址">'
    + '<button class="dsh-enhance-button dsh-enhance-switch" id="dsh-enhance-joinGo" type="button">登录并加入</button>'
    + '</div>'
    + '<p class="dsh-enhance-note" id="dsh-enhance-joinStatus" role="status" aria-live="polite"></p>'
    + '</div>'
    + '<div id="dsh-enhance-entBody" hidden>'
    + '<div class="dsh-enhance-row dsh-enhance-entHead"><div class="dsh-enhance-title" id="dsh-enhance-entTitle">组织</div><span class="dsh-enhance-badge" id="dsh-enhance-entKind"></span><span class="dsh-enhance-state" id="dsh-enhance-entState" hidden></span></div>'
    + '<dl class="dsh-enhance-facts" id="dsh-enhance-entFacts"></dl>'
    + '<p class="dsh-enhance-note" id="dsh-enhance-entNote"></p>'
    + '<div class="dsh-enhance-row dsh-enhance-runtimes">'
    + '<button class="dsh-enhance-button dsh-enhance-switch" id="dsh-enhance-entOrganisation" type="button" hidden>使用企业账号登录</button>'
    + '<button class="dsh-enhance-button" id="dsh-enhance-entSync" type="button" hidden>立即同步</button>'
    + '<button class="dsh-enhance-button" id="dsh-enhance-entDiagnostics" type="button">导出诊断信息</button>'
    + '<button class="dsh-enhance-button" id="dsh-enhance-entPersonal" type="button" hidden>改用个人模式</button>'
    + '<button class="dsh-enhance-button dsh-enhance-danger" id="dsh-enhance-entSignOut" type="button" hidden>退出企业账号</button>'
    + '</div></div></div>'
    + '<div class="dsh-enhance-skillsBlock" id="dsh-enhance-skillsBlock" hidden>'
    + '<div class="dsh-enhance-title">公司 Skill</div>'
    + '<p class="dsh-enhance-note" style="margin-top:4px">全员 Skill 自动安装，其余按需安装后在新对话生效</p>'
    + '<div class="dsh-enhance-skillsList" id="dsh-enhance-skillsList"></div>'
    + '<p class="dsh-enhance-note" id="dsh-enhance-skillsStatus" role="status" aria-live="polite"></p>'
    + '</div>'
    + '<div class="dsh-enhance-skillsBlock" id="dsh-enhance-mcpsBlock" hidden>'
    + '<div class="dsh-enhance-title">公司 MCP</div>'
    + '<p class="dsh-enhance-note" style="margin-top:4px">全员 MCP 自动配置，其余按需启用后在新对话生效</p>'
    + '<div class="dsh-enhance-skillsList" id="dsh-enhance-mcpsList"></div>'
    + '<p class="dsh-enhance-note" id="dsh-enhance-mcpsStatus" role="status" aria-live="polite"></p>'
    + '</div>'
    + '<div class="dsh-enhance-skillsBlock" id="dsh-enhance-quotasBlock" hidden>'
    + '<div class="dsh-enhance-title">我的额度</div>'
    + '<div class="dsh-enhance-skillsList" id="dsh-enhance-quotasList"></div>'
    + '<p class="dsh-enhance-note" id="dsh-enhance-quotasStatus" role="status" aria-live="polite"></p>'
    + '</div>'
    + '<div class="dsh-enhance-title">连接</div>'
    + '<p class="dsh-enhance-status" id="dsh-enhance-status">连接状态读取中…</p>'
    + '<p class="dsh-enhance-managed" id="dsh-enhance-managed" hidden></p>'
    + '<div class="dsh-enhance-row dsh-enhance-modes" id="dsh-enhance-modes" role="radiogroup" aria-label="连接方式">'
    + '<button class="dsh-enhance-button dsh-enhance-switch" id="dsh-enhance-mode-smart" type="button" role="radio" aria-checked="true">智能</button>'
    + '<button class="dsh-enhance-button" id="dsh-enhance-mode-custom" type="button" role="radio" aria-checked="false">自定义</button>'
    + '</div>'
    + '<div class="dsh-enhance-smart" id="dsh-enhance-smart">'
    + '<div id="dsh-enhance-runtime-editor">'
    + '<p class="dsh-enhance-note">多选来源，启用客户端内置时优先使用，应用后生效</p>'
    + '<div class="dsh-enhance-row dsh-enhance-runtimes" id="dsh-enhance-runtimes">'
    + runtimePick('bundled', '客户端内置', '使用内置官方运行时，无需另装 Node 或 dsh')
    + runtimePick('probe', '本机已运行', '直连本机已运行的官方 Web UI（默认 3080）')
    + runtimePick('installed', '本机已安装', '由客户端在后台启动本机 PATH 中的 dsh')
    + runtimePick('npx', 'npx 缓存', '离线使用本地 npx 缓存包启动')
    + '</div>'
    + '<p class="dsh-enhance-note" data-runtime-status role="status" aria-live="polite"></p>'
    + '<div class="dsh-enhance-row dsh-enhance-runtimes">'
    + '<button class="dsh-enhance-button" type="button" data-runtime-undo disabled>撤销更改</button>'
    + '<button class="dsh-enhance-button dsh-enhance-switch" type="button" data-runtime-apply disabled>应用并重新连接</button></div></div>'
    + '<div style="margin:16px 0 12px;border-top:.5px solid var(--dsw-alias-border-l2,rgba(0,0,0,.1))"></div>'
    + '<div class="dsh-enhance-title">本地服务端口</div>'
    + '<div class="dsh-enhance-row dsh-enhance-runtimes" role="radiogroup" aria-label="本地服务端口">'
    + '<button class="dsh-enhance-button dsh-enhance-runtime dsh-enhance-switch" id="dsh-enhance-port-random" type="button">自动</button>'
    + '<button class="dsh-enhance-button dsh-enhance-runtime" id="dsh-enhance-port-fixed" type="button">固定</button>'
    + '</div>'
    + '<div id="dsh-enhance-port-block" hidden>'
    + '<div class="dsh-enhance-row" style="margin-top:8px">'
    + '<input class="dsh-enhance-input" id="dsh-enhance-port" spellcheck="false" inputmode="numeric" placeholder="例如 13080">'
    + '<button class="dsh-enhance-button" id="dsh-enhance-port-save" type="button">保存</button>'
    + '</div>'
    + '</div>'
    + '<p class="dsh-enhance-note" id="dsh-enhance-portNote">仅作用于客户端启动的服务；自动优先 3080 / 13080，固定端口不回退</p>'
    + '</div>'
    + '<div class="dsh-enhance-custom" id="dsh-enhance-custom" hidden>'
    + '<div class="dsh-enhance-row" style="margin-top:10px">'
    + '<input class="dsh-enhance-input" id="dsh-enhance-url" spellcheck="false" placeholder="例如 http://127.0.0.1:3080">'
    + '<button class="dsh-enhance-button dsh-enhance-switch" id="dsh-enhance-save" type="button">保存并连接</button>'
    + '</div>'
    + '<p class="dsh-enhance-note">直连指定 Web UI，断开时不自动回退本地运行时</p>'
    + '</div>'
    + '<p class="dsh-enhance-note" id="dsh-enhance-note"></p>'
    + '<div class="dsh-enhance-dataBlock">'
    + '<div class="dsh-enhance-title">数据环境<span class="dsh-enhance-badge" id="dsh-enhance-dataBadge" hidden></span></div>'
    + '<div class="dsh-enhance-row dsh-enhance-dataModes" id="dsh-enhance-dataModes" role="radiogroup" aria-label="DSH 数据环境">'
    + '<button class="dsh-enhance-button dsh-enhance-switch" id="dsh-enhance-data-shared" type="button" role="radio" aria-checked="true">共享环境</button>'
    + '<button class="dsh-enhance-button" id="dsh-enhance-data-isolated" type="button" role="radio" aria-checked="false">桌面端独立环境</button>'
    + '</div>'
    + '<p class="dsh-enhance-dataPath" id="dsh-enhance-dataPath"></p>'
    + '<p class="dsh-enhance-note" id="dsh-enhance-dataNote" aria-live="polite">正在读取数据环境…</p>'
    + '<div class="dsh-enhance-marketBlock" id="dsh-enhance-marketBlock">'
    + '<div class="dsh-enhance-title">插件市场</div>'
    + '<div class="dsh-enhance-marketRow">'
    + '<div class="dsh-enhance-marketText">'
    + '<div class="dsh-enhance-marketLabel" id="dsh-enhance-marketLabel">启动时接入内置 DSH Market Pro</div>'
    + '<p class="dsh-enhance-marketStatus" id="dsh-enhance-marketStatus" aria-live="polite"></p>'
    + '</div>'
    + '<div class="dsh-enhance-marketEnd">'
    + '<button class="dsh-enhance-button dsh-enhance-switch" id="dsh-enhance-marketRestart" type="button" hidden>立即重启</button>'
    + '<button class="dsh-enhance-toggle" id="dsh-enhance-marketToggle" type="button" role="switch" aria-checked="false" aria-labelledby="dsh-enhance-marketLabel" disabled></button>'
    + '</div></div>'
    + '<p class="dsh-enhance-note" id="dsh-enhance-marketNote" aria-live="polite"></p>'
    + '</div>'
    + '<div class="dsh-enhance-dataBlock" id="dsh-enhance-arBlock" hidden>'
    + '<div class="dsh-enhance-row dsh-enhance-entHead">'
    + '<div class="dsh-enhance-title">Agent 运行环境<span class="dsh-enhance-badge" id="dsh-enhance-arBadge" hidden></span></div>'
    + '<span class="dsh-enhance-state" id="dsh-enhance-arPyState"></span>'
    + '</div>'
    + '<p class="dsh-enhance-dataPath" id="dsh-enhance-arPyDetail"></p>'
    + '<p class="dsh-enhance-note" id="dsh-enhance-arMeta"></p>'
    + '<div class="dsh-enhance-row dsh-enhance-dataModes" role="radiogroup" aria-label="Python 来源">'
    + '<button class="dsh-enhance-button dsh-enhance-switch" id="dsh-enhance-arAuto" type="button" role="radio" aria-checked="true">自动</button>'
    + '<button class="dsh-enhance-button" id="dsh-enhance-arBundled" type="button" role="radio" aria-checked="false">内置优先</button>'
    + '</div>'
    + '<p class="dsh-enhance-note" id="dsh-enhance-arSourceNote"></p>'
    + '<div class="dsh-enhance-row dsh-enhance-runtimes">'
    + '<button class="dsh-enhance-button dsh-enhance-switch" id="dsh-enhance-arInstall" type="button" hidden>一键安装内置运行时</button>'
    + '<button class="dsh-enhance-button" id="dsh-enhance-arRecheck" type="button">重新检测</button>'
    + '<button class="dsh-enhance-button" id="dsh-enhance-arRepair" type="button" hidden>校验并重装</button>'
    + '<button class="dsh-enhance-button" id="dsh-enhance-arImport" type="button">选择文件导入</button>'
    + '<button class="dsh-enhance-button" id="dsh-enhance-arCopy" type="button">复制诊断信息</button>'
    + '<button class="dsh-enhance-button dsh-enhance-danger" id="dsh-enhance-arRemove" type="button" hidden>移除</button>'
    + '</div>'
    + '<div class="dsh-enhance-row dsh-enhance-runtimes" id="dsh-enhance-arRemoveConfirm" role="alert" hidden>'
    + '<span class="dsh-enhance-note" style="margin:0;flex:1">确认移除内置运行时并关闭自动导入？之后可随时重新安装。</span>'
    + '<button class="dsh-enhance-button" id="dsh-enhance-arRemoveCancel" type="button">取消</button>'
    + '<button class="dsh-enhance-button dsh-enhance-danger" id="dsh-enhance-arRemoveGo" type="button">确认移除</button>'
    + '</div>'
    + '<p class="dsh-enhance-note" id="dsh-enhance-arStatus" role="status" aria-live="polite"></p>'
    + '</div>'
    + '</div>'
  const statusEl = block.querySelector('#dsh-enhance-status') as HTMLElement
  const urlEl = block.querySelector('#dsh-enhance-url') as HTMLInputElement
  const noteEl = block.querySelector('#dsh-enhance-note') as HTMLElement
  const modeSmartEl = block.querySelector('#dsh-enhance-mode-smart') as HTMLButtonElement
  const modeCustomEl = block.querySelector('#dsh-enhance-mode-custom') as HTMLButtonElement
  const smartBlockEl = block.querySelector('#dsh-enhance-smart') as HTMLElement
  const customBlockEl = block.querySelector('#dsh-enhance-custom') as HTMLElement
  const portRandomEl = block.querySelector('#dsh-enhance-port-random') as HTMLButtonElement
  const portFixedEl = block.querySelector('#dsh-enhance-port-fixed') as HTMLButtonElement
  const portBlockEl = block.querySelector('#dsh-enhance-port-block') as HTMLElement
  const portEl = block.querySelector('#dsh-enhance-port') as HTMLInputElement
  const portNoteEl = block.querySelector('#dsh-enhance-portNote') as HTMLElement
  const dataSharedEl = block.querySelector('#dsh-enhance-data-shared') as HTMLButtonElement
  const dataIsolatedEl = block.querySelector('#dsh-enhance-data-isolated') as HTMLButtonElement
  const dataPathEl = block.querySelector('#dsh-enhance-dataPath') as HTMLElement
  const dataNoteEl = block.querySelector('#dsh-enhance-dataNote') as HTMLElement
  let dataMode: 'shared' | 'isolated' = 'shared'
  const paintDataMode = (status: ConnectionStatus): void => {
    dataMode = status.dshDataMode === 'isolated' ? 'isolated' : 'shared'
    dataSharedEl.classList.toggle('dsh-enhance-switch', dataMode === 'shared')
    dataIsolatedEl.classList.toggle('dsh-enhance-switch', dataMode === 'isolated')
    dataSharedEl.setAttribute('aria-checked', dataMode === 'shared' ? 'true' : 'false')
    dataIsolatedEl.setAttribute('aria-checked', dataMode === 'isolated' ? 'true' : 'false')
    dataSharedEl.disabled = status.dshDataModeSelectable === false
    dataIsolatedEl.disabled = status.dshDataModeSelectable === false
    const probe = block.querySelector('[data-smart-runtime="probe"]') as HTMLButtonElement | null
    if (probe !== null) probe.disabled = dataMode === 'isolated'
    dataPathEl.textContent = status.dshDataHome ?? ''
    dataNoteEl.textContent = status.dshDataModeSelectable === false
      ? '当前由 DSH_HOME 开发环境变量控制。'
      : status.dshDataFallbackReason === 'plugin-compatibility'
        ? '因共享环境中的插件与当前 DSH 不兼容，当前使用独立环境。解决后可切回共享环境。'
          + (status.dshDataFallbackPlugins === undefined || status.dshDataFallbackPlugins.length === 0
            ? (status.dshDataFallbackPlugin === undefined ? '' : ` 问题插件：${status.dshDataFallbackPlugin}`)
            : ` 问题插件：${status.dshDataFallbackPlugins.join('、')}`)
        : dataMode === 'shared'
          ? '与 CLI 和浏览器版 DSH 共用对话、凭据与插件'
          : '使用桌面端独立数据与插件，切换将重启客户端'
  }
  const saveDataMode = (mode: 'shared' | 'isolated'): void => {
    if (mode === dataMode) return
    dataSharedEl.disabled = true
    dataIsolatedEl.disabled = true
    dataNoteEl.textContent = '正在保存并重启客户端…'
    void connection.setDshDataMode(mode).then((result) => {
      if (!result.saved) {
        dataSharedEl.disabled = false
        dataIsolatedEl.disabled = false
        dataNoteEl.textContent = '切换失败：' + (result.error ?? '未知错误')
        return
      }
      dataMode = result.dshDataMode
      if (result.applied === true) {
        dataNoteEl.textContent = '已保存，正在重启客户端…'
        return
      }
      void connection.getStatus().then((status) => {
        paintDataMode(status)
        dataNoteEl.textContent = '当前已经是这个环境'
      }, () => {
        dataSharedEl.disabled = false
        dataIsolatedEl.disabled = false
        dataNoteEl.textContent = '当前已经是这个环境'
      })
    }, (error: unknown) => {
      dataSharedEl.disabled = false
      dataIsolatedEl.disabled = false
      dataNoteEl.textContent = '切换失败：' + (error instanceof Error ? error.message : String(error))
    })
  }
  dataSharedEl.addEventListener('click', () => { saveDataMode('shared') })
  dataIsolatedEl.addEventListener('click', () => { saveDataMode('isolated') })
  const paintPort = (port: number | undefined): void => {
    const n = port !== undefined && port > 0 ? port : 0
    const fixed = n > 0
    portRandomEl.classList.toggle('dsh-enhance-switch', !fixed)
    portFixedEl.classList.toggle('dsh-enhance-switch', fixed)
    portBlockEl.hidden = !fixed
    if (fixed) portEl.value = String(n)
  }
  const savePort = (value: number | string): void => {
    void connection.setLocalWebPort(value).then((result) => {
      paintPort(result.localWebPort)
      portNoteEl.textContent = result.saved
        ? (result.applied === true
          ? (result.localWebPort > 0 ? '已固定端口，正在重新启动本地服务…' : '已改回自动端口，正在重新启动本地服务…')
          : '已保存')
        : ('保存失败：' + (result.error ?? '未知错误'))
    }, (error: unknown) => {
      const text = error instanceof Error ? error.message : String(error)
      portNoteEl.textContent = '保存失败：' + (text.includes('sender is not the active Web UI')
        ? '正在重新启动本地服务，请稍后再试' : text)
    })
  }
  portRandomEl.addEventListener('click', () => { paintPort(0); savePort(0) })
  portFixedEl.addEventListener('click', () => {
    portRandomEl.classList.remove('dsh-enhance-switch')
    portFixedEl.classList.add('dsh-enhance-switch')
    portBlockEl.hidden = false
    portEl.focus()
  })
  block.querySelector('#dsh-enhance-port-save')?.addEventListener('click', () => {
    const value = portEl.value.trim()
    if (value === '') {
      portNoteEl.textContent = '请输入端口'
      return
    }
    savePort(value)
  })
  const paintMode = (mode: 'smart' | 'connect'): void => {
    const custom = mode === 'connect'
    modeSmartEl.setAttribute('aria-checked', custom ? 'false' : 'true')
    modeCustomEl.setAttribute('aria-checked', custom ? 'true' : 'false')
    modeSmartEl.classList.toggle('dsh-enhance-switch', !custom)
    modeCustomEl.classList.toggle('dsh-enhance-switch', custom)
    smartBlockEl.hidden = custom
    customBlockEl.hidden = !custom
  }
  modeSmartEl.addEventListener('click', async () => {
    paintMode('smart')
    try {
      const status = await connection.getStatus()
      if (status.selectedMode !== 'connect') return
      const result = await connection.switchMode()
      if (!result.switched) {
        paintMode('connect')
        noteEl.textContent = '切换失败：' + (result.error ?? '未知错误')
        return
      }
      noteEl.textContent = '正在切换到智能模式…'
    } catch (error) {
      paintMode('connect')
      noteEl.textContent = '切换失败：' + (error instanceof Error ? error.message : String(error))
    }
  })
  modeCustomEl.addEventListener('click', () => {
    paintMode('connect')
    if (urlEl.value !== '') return
    void connection.probeLocal().then((probe) => {
      if (probe.url === null || urlEl.value !== '') return
      urlEl.value = probe.url
      noteEl.textContent = '检测到本机已有 Web UI，可直接保存并连接。'
    }).catch(() => { /* offering a live instance is optional */ })
  })
  block.querySelector('#dsh-enhance-save')?.addEventListener('click', async () => {
    try {
      if (urlEl.value.trim() === '') {
        noteEl.textContent = '请先填写地址'
        return
      }
      const result = await connection.saveServerUrl(urlEl.value.trim())
      noteEl.textContent = result.saved
        ? (result.mode === 'smart' ? '正在连接（智能模式：该实例停止时自动回落）' : '已保存，正在连接…')
        : ('保存失败：' + (result.error ?? '未知错误'))
    } catch (error) {
      noteEl.textContent = '保存失败：' + (error instanceof Error ? error.message : String(error))
    }
  })
  const runtimeEditor = installRuntimeSelection({
    root: block.querySelector('#dsh-enhance-runtime-editor') as HTMLElement,
    selectedClass: 'dsh-enhance-switch',
    chinese: true,
    save: ids => connection.setSmartRuntimes(ids),
  })
  for (const button of block.querySelectorAll<HTMLButtonElement>('[data-smart-runtime]')) {
    const tip = button.getAttribute('data-tip') ?? ''
    button.title = tip
  }
  // Enterprise mode: who manages this client, what they fixed, what stays the person's.
  const entEl = block.querySelector('#dsh-enhance-ent') as HTMLElement
  const entJoinEl = block.querySelector('#dsh-enhance-entJoin') as HTMLElement
  const entBodyEl = block.querySelector('#dsh-enhance-entBody') as HTMLElement
  const entTitleEl = block.querySelector('#dsh-enhance-entTitle') as HTMLElement
  const entKindEl = block.querySelector('#dsh-enhance-entKind') as HTMLElement
  const entStateEl = block.querySelector('#dsh-enhance-entState') as HTMLElement
  const entFactsEl = block.querySelector('#dsh-enhance-entFacts') as HTMLElement
  const entNoteEl = block.querySelector('#dsh-enhance-entNote') as HTMLElement
  const entSyncEl = block.querySelector('#dsh-enhance-entSync') as HTMLButtonElement
  const entSignOutEl = block.querySelector('#dsh-enhance-entSignOut') as HTMLButtonElement
  const entPersonalEl = block.querySelector('#dsh-enhance-entPersonal') as HTMLButtonElement
  const entOrganisationEl = block.querySelector('#dsh-enhance-entOrganisation') as HTMLButtonElement
  const entDiagnosticsEl = block.querySelector('#dsh-enhance-entDiagnostics') as HTMLButtonElement
  const joinUrlEl = block.querySelector('#dsh-enhance-joinUrl') as HTMLInputElement
  const joinGoEl = block.querySelector('#dsh-enhance-joinGo') as HTMLButtonElement
  const joinStatusEl = block.querySelector('#dsh-enhance-joinStatus') as HTMLElement
  const skillsBlockEl = block.querySelector('#dsh-enhance-skillsBlock') as HTMLElement
  const skillsListEl = block.querySelector('#dsh-enhance-skillsList') as HTMLElement
  const skillsStatusEl = block.querySelector('#dsh-enhance-skillsStatus') as HTMLElement
  const mcpsBlockEl = block.querySelector('#dsh-enhance-mcpsBlock') as HTMLElement
  const mcpsListEl = block.querySelector('#dsh-enhance-mcpsList') as HTMLElement
  const mcpsStatusEl = block.querySelector('#dsh-enhance-mcpsStatus') as HTMLElement
  const quotasBlockEl = block.querySelector('#dsh-enhance-quotasBlock') as HTMLElement
  const quotasListEl = block.querySelector('#dsh-enhance-quotasList') as HTMLElement
  const quotasStatusEl = block.querySelector('#dsh-enhance-quotasStatus') as HTMLElement
  const dataBadgeEl = block.querySelector('#dsh-enhance-dataBadge') as HTMLElement
  const marketBlockEl = block.querySelector('#dsh-enhance-marketBlock') as HTMLElement
  const marketToggleEl = block.querySelector('#dsh-enhance-marketToggle') as HTMLButtonElement
  const marketStatusEl = block.querySelector('#dsh-enhance-marketStatus') as HTMLElement
  const marketNoteEl = block.querySelector('#dsh-enhance-marketNote') as HTMLElement
  const marketRestartEl = block.querySelector('#dsh-enhance-marketRestart') as HTMLButtonElement

  let marketSaving = false
  let marketReading = false
  let marketEpoch = 0
  let marketChanged = false
  let marketError = false
  const paintMarket = (enabled: boolean): void => {
    marketToggleEl.disabled = false
    marketToggleEl.setAttribute('aria-checked', String(enabled))
  }
  const paintMarketInstallation = (status: ConnectionStatus): void => {
    marketRestartEl.hidden = !marketChanged || status.marketRestartAvailable !== true
    if (marketChanged && !marketError) {
      marketNoteEl.classList.remove('is-error')
      marketNoteEl.textContent = '已保存。下次由客户端启动本地服务时生效。'
        + (status.marketRestartAvailable === true ? '可立即重启，尝试应用更改。' : '')
    }
    marketStatusEl.textContent = formatMarketInstallationStatus(status, true)
  }
  const refreshMarket = async (): Promise<void> => {
    if (marketSaving || marketReading || !block.isConnected || marketBlockEl.hidden) return
    marketReading = true
    const epoch = marketEpoch
    try {
      const status = await connection.getStatus()
      if (!marketSaving && epoch === marketEpoch && block.isConnected) {
        paintMarket(status.bundledMarketEnabled !== false)
        paintMarketInstallation(status)
      }
    } catch {
      if (!marketSaving && epoch === marketEpoch && block.isConnected) {
        marketStatusEl.textContent = '安装状态暂时无法确认。'
      }
    } finally {
      marketReading = false
    }
  }
  marketToggleEl.addEventListener('click', () => {
    const wanted = marketToggleEl.getAttribute('aria-checked') !== 'true'
    marketSaving = true
    marketError = false
    marketEpoch++
    marketToggleEl.disabled = true
    marketRestartEl.disabled = true
    void connection.setBundledMarketEnabled(wanted).then((result) => {
      paintMarket(result.enabled)
      marketNoteEl.classList.remove('is-error')
      marketNoteEl.textContent = '已保存。下次由客户端启动本地服务时生效。'
      marketChanged = true
      marketRestartEl.hidden = true
      marketRestartEl.textContent = '立即重启'
    }, (error: unknown) => {
      marketError = true
      marketNoteEl.classList.add('is-error')
      marketNoteEl.textContent = '保存失败：' + (error instanceof Error ? error.message : String(error))
    }).finally(() => {
      marketSaving = false
      marketToggleEl.disabled = false
      marketRestartEl.disabled = false
      void refreshMarket()
    })
  })
  installRestartAction({
    button: marketRestartEl,
    chinese: true,
    setBusy: (busy) => { marketSaving = busy; marketEpoch++; marketToggleEl.disabled = busy },
    showError: (message) => {
      marketError = true
      marketNoteEl.classList.add('is-error')
      marketNoteEl.textContent = message
    },
    request: () => connection.restart(),
  })

  const setSkillsStatus = (text: string, isError = false): void => {
    skillsStatusEl.classList.toggle('is-error', isError)
    skillsStatusEl.textContent = text
  }
  const paintSkills = (list: CompanySkillItem[]): void => {
    skillsListEl.replaceChildren()
    if (list.length === 0) {
      const empty = document.createElement('div')
      empty.className = 'dsh-enhance-skillEmpty'
      empty.textContent = '公司还没有发布 Skill。'
      skillsListEl.append(empty)
      return
    }
    for (const skill of list) {
      const item = document.createElement('div')
      item.className = 'dsh-enhance-skillItem'
      const text = document.createElement('div')
      text.className = 'dsh-enhance-skillText'
      const name = document.createElement('div')
      name.className = 'dsh-enhance-skillName'
      name.textContent = skill.title
      const desc = document.createElement('div')
      desc.className = 'dsh-enhance-skillDesc'
      desc.textContent = (skill.description !== undefined && skill.description !== '' ? skill.description + ' · ' : '') + 'v' + String(skill.version)
      text.append(name, desc)
      const end = document.createElement('div')
      end.className = 'dsh-enhance-skillEnd'
      if (skill.distribution === 'everyone') {
        const tag = document.createElement('span')
        tag.className = 'dsh-enhance-badge'
        tag.textContent = '全员 · 已安装'
        end.append(tag)
      } else {
        if (skill.installed) {
          const ok = document.createElement('span')
          ok.className = 'dsh-enhance-skillOk'
          ok.textContent = '已安装'
          end.append(ok)
        }
        const btn = document.createElement('button')
        btn.type = 'button'
        btn.className = skill.installed ? 'dsh-enhance-button dsh-enhance-danger' : 'dsh-enhance-button dsh-enhance-switch'
        btn.textContent = skill.installed ? '移除' : '安装'
        btn.addEventListener('click', () => { void toggleSkill(skill, !skill.installed) })
        end.append(btn)
      }
      item.append(text, end)
      skillsListEl.append(item)
    }
  }
  let skillsLoaded = false
  const loadSkills = async (): Promise<void> => {
    setSkillsStatus('正在读取…')
    try {
      const result = await connection.enterpriseSkills()
      if (!result.ok) throw new Error(result.error ?? '读取失败')
      paintSkills(result.skills ?? [])
      setSkillsStatus('')
    } catch (error) {
      setSkillsStatus(error instanceof Error ? error.message : String(error), true)
    }
  }
  const toggleSkill = async (skill: CompanySkillItem, installed: boolean): Promise<void> => {
    for (const btn of skillsListEl.querySelectorAll<HTMLButtonElement>('button')) btn.disabled = true
    setSkillsStatus(installed ? '正在安装…' : '正在移除…')
    try {
      const result = await connection.setEnterpriseSkill({ id: skill.id, installed })
      if (!result.saved) throw new Error(result.error ?? '操作失败')
      paintSkills(result.skills ?? [])
      const synced = result.synced === true
      setSkillsStatus(installed
        ? synced ? '已安装「' + skill.title + '」，已生效，新对话里就能用。' : '「' + skill.title + '」的安装已保存，将在下次同步成功后可用。'
        : synced ? '已移除「' + skill.title + '」，已生效。' : '「' + skill.title + '」的移除已保存，将在下次同步成功后生效。')
    } catch (error) {
      setSkillsStatus(error instanceof Error ? error.message : String(error), true)
      for (const btn of skillsListEl.querySelectorAll<HTMLButtonElement>('button')) btn.disabled = false
    }
  }

  const setMcpsStatus = (text: string, isError = false): void => {
    mcpsStatusEl.classList.toggle('is-error', isError)
    mcpsStatusEl.textContent = text
  }
  const paintMcps = (list: CompanyMcpItem[]): void => {
    mcpsListEl.replaceChildren()
    if (list.length === 0) {
      const empty = document.createElement('div')
      empty.className = 'dsh-enhance-skillEmpty'
      empty.textContent = '公司还没有发布 MCP。'
      mcpsListEl.append(empty)
      return
    }
    for (const mcp of list) {
      const item = document.createElement('div')
      item.className = 'dsh-enhance-skillItem'
      const text = document.createElement('div')
      text.className = 'dsh-enhance-skillText'
      const name = document.createElement('div')
      name.className = 'dsh-enhance-skillName'
      name.textContent = mcp.title
      const desc = document.createElement('div')
      desc.className = 'dsh-enhance-skillDesc'
      const kind = mcp.transport === 'stdio' ? '本地进程' : '远程 HTTP'
      desc.textContent = (mcp.description !== undefined && mcp.description !== '' ? mcp.description + ' · ' : '') + kind + ' · v' + String(mcp.version)
      text.append(name, desc)
      const end = document.createElement('div')
      end.className = 'dsh-enhance-skillEnd'
      if (mcp.distribution === 'everyone') {
        const tag = document.createElement('span')
        tag.className = 'dsh-enhance-badge'
        tag.textContent = '全员 · 已启用'
        end.append(tag)
      } else {
        if (mcp.installed) {
          const ok = document.createElement('span')
          ok.className = 'dsh-enhance-skillOk'
          ok.textContent = '已启用'
          end.append(ok)
        }
        const btn = document.createElement('button')
        btn.type = 'button'
        btn.className = mcp.installed ? 'dsh-enhance-button dsh-enhance-danger' : 'dsh-enhance-button dsh-enhance-switch'
        btn.textContent = mcp.installed ? '禁用' : '启用'
        btn.addEventListener('click', () => { void toggleMcp(mcp, !mcp.installed) })
        end.append(btn)
      }
      item.append(text, end)
      mcpsListEl.append(item)
    }
  }
  let mcpsLoaded = false
  const loadMcps = async (): Promise<void> => {
    setMcpsStatus('正在读取…')
    try {
      const result = await connection.enterpriseMcps()
      if (!result.ok) throw new Error(result.error ?? '读取失败')
      paintMcps(result.mcps ?? [])
      setMcpsStatus('')
    } catch (error) {
      setMcpsStatus(error instanceof Error ? error.message : String(error), true)
    }
  }
  const toggleMcp = async (mcp: CompanyMcpItem, installed: boolean): Promise<void> => {
    for (const btn of mcpsListEl.querySelectorAll<HTMLButtonElement>('button')) btn.disabled = true
    setMcpsStatus(installed ? '正在启用…' : '正在禁用…')
    try {
      const result = await connection.setEnterpriseMcp({ id: mcp.id, installed })
      if (!result.saved) throw new Error(result.error ?? '操作失败')
      paintMcps(result.mcps ?? [])
      const synced = result.synced === true
      setMcpsStatus(installed
        ? synced ? '已启用「' + mcp.title + '」，新对话里就能用。' : '「' + mcp.title + '」已保存，将在下次同步成功后可用。'
        : synced ? '已禁用「' + mcp.title + '」，已生效。' : '「' + mcp.title + '」的禁用已保存，将在下次同步成功后生效。')
    } catch (error) {
      setMcpsStatus(error instanceof Error ? error.message : String(error), true)
      for (const btn of mcpsListEl.querySelectorAll<HTMLButtonElement>('button')) btn.disabled = false
    }
  }

  const paintQuotas = (list: CompanyQuotaItem[], timeZone: string): void => {
    quotasListEl.replaceChildren()
    if (list.length === 0) {
      const empty = document.createElement('div')
      empty.className = 'dsh-enhance-skillEmpty'
      empty.textContent = '当前没有对您生效的额度上限。'
      quotasListEl.append(empty)
      return
    }
    for (const q of list) {
      const { title, detail } = formatQuotaRuleLine(q, timeZone, false)
      const item = document.createElement('div')
      item.className = 'dsh-enhance-skillItem'
      const text = document.createElement('div')
      text.className = 'dsh-enhance-skillText'
      const name = document.createElement('div')
      name.className = 'dsh-enhance-skillName'
      name.textContent = title
      const desc = document.createElement('div')
      desc.className = 'dsh-enhance-skillDesc'
      desc.textContent = detail
      text.append(name, desc)
      item.append(text)
      quotasListEl.append(item)
    }
  }
  let quotasLoaded = false
  const loadQuotas = async (): Promise<void> => {
    quotasStatusEl.textContent = '正在读取…'
    quotasStatusEl.classList.remove('is-error')
    try {
      const result = await connection.enterpriseQuotas()
      if (!result.ok) throw new Error(result.error ?? '读取失败')
      paintQuotas(result.quotas ?? [], result.timeZone ?? 'UTC')
      quotasStatusEl.textContent = ''
    } catch (error) {
      quotasStatusEl.classList.add('is-error')
      quotasStatusEl.textContent = error instanceof Error ? error.message : String(error)
    }
  }

  const lockedNote = '连接、运行时与数据环境由组织托管，本地端口与更新可自行调整'
  const paintEnterprise = (status: ConnectionStatus): void => {
    const ent = status.enterprise
    const managed = ent !== undefined && ent.mode !== 'personal'
    const offer = ent !== undefined && !managed && ent.available !== undefined
    const joinable = ent !== undefined && !managed && !offer && ent.joinable === true
    const show = (selector: string, visible: boolean): void => { (block.querySelector(selector) as HTMLElement).hidden = !visible }
    entEl.hidden = !managed && !offer && !joinable
    entJoinEl.hidden = !joinable
    entBodyEl.hidden = joinable
    entSignOutEl.textContent = ent?.joined === true ? '离开组织' : '退出企业账号'
    const showSkills = managed && ent.mode === 'server' && ent.user !== undefined
    skillsBlockEl.hidden = !showSkills
    mcpsBlockEl.hidden = !showSkills
    quotasBlockEl.hidden = !showSkills
    if (showSkills && !skillsLoaded) {
      skillsLoaded = true
      void loadSkills()
    }
    if (showSkills && !mcpsLoaded) {
      mcpsLoaded = true
      void loadMcps()
    }
    if (showSkills && !quotasLoaded) {
      quotasLoaded = true
      void loadQuotas()
    }
    entOrganisationEl.hidden = !offer
    entPersonalEl.hidden = !(managed && ent.personalAllowed === true)
    entDiagnosticsEl.hidden = !managed
    marketBlockEl.hidden = managed
    const badgeText = managed ? '组织数据' : status.dshDataModeSelectable === false ? 'DSH_HOME' : ''
    dataBadgeEl.textContent = badgeText
    dataBadgeEl.hidden = badgeText === ''
    if (offer) {
      entTitleEl.textContent = ent.available === 'My Organisation' ? '我的组织' : (ent.available ?? '组织')
      entKindEl.textContent = '个人模式'
      entStateEl.hidden = true
      entSyncEl.hidden = true
      entSignOutEl.hidden = ent.joined !== true
      entFactsEl.replaceChildren()
      entNoteEl.classList.remove('is-error')
      entNoteEl.textContent = '当前使用个人 Key 与独立数据目录，组织配置原样保留，随时可切回企业账号'
    }
    show('#dsh-enhance-modes', !managed)
    show('#dsh-enhance-runtime-editor', !managed)
    show('#dsh-enhance-dataModes', !managed)
    show('#dsh-enhance-managed', managed)
    if (!managed) return
    show('#dsh-enhance-smart', true)
    show('#dsh-enhance-custom', false)
    entTitleEl.textContent = ent.organization ?? '组织'
    entKindEl.textContent = ent.mode === 'server' && ent.joined === true
      ? '自助加入 · 服务端托管'
      : ent.mode === 'server' ? '服务端托管' : ent.mode === 'file' ? '配置文件托管' : '配置无效'
    entStateEl.hidden = false
    entStateEl.className = 'dsh-enhance-state ' + (ent.mode === 'invalid' ? 'bad' : ent.offline === true ? 'warn' : 'ok')
    entStateEl.textContent = ent.mode === 'invalid' ? '配置无效' : ent.offline === true ? '离线' : '已连接'
    entSyncEl.hidden = ent.mode !== 'server'
    entSignOutEl.hidden = ent.mode !== 'server'
    const facts: Array<[string, string]> = []
    if (ent.user !== undefined) facts.push(['账号', ent.user])
    if (ent.revision !== undefined) facts.push(['配置修订', 'r' + String(ent.revision)])
    if (ent.mode === 'server') {
      const minutes = ent.lastCheckedAt === undefined ? undefined : Math.round((Date.now() - ent.lastCheckedAt) / 60000)
      facts.push(['上次同步', minutes === undefined ? '等待首次同步' : minutes < 1 ? '刚刚' : minutes < 60 ? String(minutes) + ' 分钟前' : String(Math.round(minutes / 60)) + ' 小时前'])
    }
    if (ent.mode === 'file' && ent.managedFile !== undefined) {
      facts.push(['配置文件', ent.managedFile + (ent.signed === true ? '（已签名）' : '')])
    }
    if (ent.mode === 'invalid') facts.push(['状态', '配置无效，客户端不会启动运行时'])
    else if (ent.offline === true) facts.push(['状态', '离线，正沿用上次配置'])
    if (ent.policy !== undefined) {
      if (ent.policy.models.length > 0) {
        const defaultName = ent.policy.defaultModel
        facts.push(['可用模型', ent.policy.models.map(name => name === defaultName ? name + '（默认）' : name).join('、')])
      }
      facts.push(['工具策略', ent.policy.deniedTools.length > 0 ? '已禁用：' + formatDeniedTools(ent.policy.deniedTools, true) : '未限制'])
    }
    entFactsEl.replaceChildren(...facts.flatMap(([label, value]) => {
      const term = document.createElement('dt')
      term.textContent = label
      const detail = document.createElement('dd')
      detail.textContent = value
      return [term, detail]
    }))
    entNoteEl.classList.toggle('is-error', ent.problems.length > 0)
    if (ent.problems.length > 0) {
      const nodes: Node[] = []
      for (const problem of ent.problems) {
        const match = /^([\s\S]+?)\s*\(([^()]{4,})\)$/.exec(problem)
        const item = document.createElement('div')
        const mainText = document.createElement('span')
        mainText.textContent = match?.[1] ?? problem
        item.append(mainText)
        if (match && match[2] !== undefined) {
          const details = document.createElement('details')
          const summary = document.createElement('summary')
          summary.textContent = '技术详情'
          const pre = document.createElement('div')
          pre.textContent = match[2]
          details.append(summary, pre)
          item.append(details)
        }
        nodes.push(item)
      }
      entNoteEl.replaceChildren(...nodes)
    } else {
      entNoteEl.textContent = lockedNote
    }
    ;(block.querySelector('#dsh-enhance-managed') as HTMLElement).textContent = '由组织托管 · 内置 DSH ' + (status.dshVersion ?? '')
    dataNoteEl.textContent = '组织数据独立存放，退出时清除托管配置并保留对话'
  }
  const joinOrganisation = async (): Promise<void> => {
    const server = joinUrlEl.value.trim()
    if (server === '') {
      joinStatusEl.classList.add('is-error')
      joinStatusEl.textContent = '请先粘贴加入地址'
      return
    }
    joinGoEl.disabled = true
    joinUrlEl.disabled = true
    joinStatusEl.classList.remove('is-error')
    joinStatusEl.textContent = '正在连接企业服务端…确认后请在浏览器里完成登录。'
    try {
      const result = await connection.joinOrganisation(server)
      if (result.saved) {
        joinStatusEl.textContent = '已加入，客户端正在重启…'
        return
      }
      joinStatusEl.classList.toggle('is-error', result.error !== undefined && result.error !== '')
      joinStatusEl.textContent = result.error ?? ''
    } catch (error) {
      joinStatusEl.classList.add('is-error')
      joinStatusEl.textContent = error instanceof Error ? error.message : String(error)
    } finally {
      joinGoEl.disabled = false
      joinUrlEl.disabled = false
    }
  }
  joinGoEl.addEventListener('click', () => { void joinOrganisation() })
  joinUrlEl.addEventListener('keydown', (event) => { if (event.key === 'Enter') void joinOrganisation() })
  const runEnterpriseAction = async (action: 'sync' | 'diagnostics' | 'sign-out' | 'use-personal' | 'use-organisation', button: HTMLButtonElement): Promise<void> => {
    button.disabled = true
    entNoteEl.classList.remove('is-error')
    if (action === 'sync') entNoteEl.textContent = '正在同步…'
    try {
      const result = await connection.enterpriseAction(action)
      if (!result.ok) {
        // A failed or partial sync still advances what it could: repaint first,
        // then the note carries the problems instead of a stale panel.
        if (action === 'sync') paintEnterprise(await connection.getStatus())
        entNoteEl.classList.add('is-error')
        entNoteEl.textContent = result.error ?? '操作失败'
        return
      }
      if (action === 'sync') {
        paintEnterprise(await connection.getStatus())
        entNoteEl.classList.remove('is-error')
        entNoteEl.textContent = '已同步到最新配置。'
      }
    } catch (error) {
      entNoteEl.classList.add('is-error')
      entNoteEl.textContent = error instanceof Error ? error.message : String(error)
    } finally {
      button.disabled = false
    }
  }
  entSyncEl.addEventListener('click', () => { void runEnterpriseAction('sync', entSyncEl) })
  entPersonalEl.addEventListener('click', () => { void runEnterpriseAction('use-personal', entPersonalEl) })
  entOrganisationEl.addEventListener('click', () => { void runEnterpriseAction('use-organisation', entOrganisationEl) })
  entDiagnosticsEl.addEventListener('click', () => { void runEnterpriseAction('diagnostics', entDiagnosticsEl) })
  entSignOutEl.addEventListener('click', () => { void runEnterpriseAction('sign-out', entSignOutEl) })
  const arBlockEl = block.querySelector('#dsh-enhance-arBlock') as HTMLElement
  const arBadgeEl = block.querySelector('#dsh-enhance-arBadge') as HTMLElement
  const arPyStateEl = block.querySelector('#dsh-enhance-arPyState') as HTMLElement
  const arPyDetailEl = block.querySelector('#dsh-enhance-arPyDetail') as HTMLElement
  const arMetaEl = block.querySelector('#dsh-enhance-arMeta') as HTMLElement
  const arAutoEl = block.querySelector('#dsh-enhance-arAuto') as HTMLButtonElement
  const arBundledEl = block.querySelector('#dsh-enhance-arBundled') as HTMLButtonElement
  const arSourceNoteEl = block.querySelector('#dsh-enhance-arSourceNote') as HTMLElement
  const arInstallEl = block.querySelector('#dsh-enhance-arInstall') as HTMLButtonElement
  const arRecheckEl = block.querySelector('#dsh-enhance-arRecheck') as HTMLButtonElement
  const arImportEl = block.querySelector('#dsh-enhance-arImport') as HTMLButtonElement
  const arRepairEl = block.querySelector('#dsh-enhance-arRepair') as HTMLButtonElement
  const arRemoveEl = block.querySelector('#dsh-enhance-arRemove') as HTMLButtonElement
  const arRemoveConfirmEl = block.querySelector('#dsh-enhance-arRemoveConfirm') as HTMLElement
  const arRemoveCancelEl = block.querySelector('#dsh-enhance-arRemoveCancel') as HTMLButtonElement
  const arRemoveGoEl = block.querySelector('#dsh-enhance-arRemoveGo') as HTMLButtonElement
  const arCopyEl = block.querySelector('#dsh-enhance-arCopy') as HTMLButtonElement
  const arStatusEl = block.querySelector('#dsh-enhance-arStatus') as HTMLElement
  let arBusy = false
  let arConfirmRemove = false
  let lastArDiagnostics: AgentRuntimeDiagnosticsView | undefined
  let arActionFeedback: { text: string; isError: boolean } | null = null
  const syncArConfirm = (showRemove: boolean, busyActions: boolean): void => {
    if (!showRemove) arConfirmRemove = false
    arRemoveConfirmEl.hidden = !arConfirmRemove
    arRemoveCancelEl.disabled = busyActions
    arRemoveGoEl.disabled = busyActions
  }
  const renderArStatus = (passiveError = ''): void => {
    const active = arActionFeedback ?? (passiveError !== '' ? { text: passiveError, isError: true } : null)
    if (active === null || active.text === '') {
      arStatusEl.classList.remove('is-error')
      arStatusEl.textContent = ''
      return
    }
    arStatusEl.classList.toggle('is-error', active.isError)
    arStatusEl.textContent = active.text
  }
  const setArStatus = (text: string, isError = false): void => {
    arActionFeedback = text === ''
      ? null
      : { text: isError ? formatAgentRuntimeError(text, true) : text, isError }
    renderArStatus()
  }
  const paintAgentRuntime = (a: AgentRuntimeDiagnosticsView | undefined): void => {
    lastArDiagnostics = a
    if (a === undefined) {
      arBlockEl.hidden = true
      return
    }
    arBlockEl.hidden = false
    const model = describeAgentRuntime(a, true)
    arBadgeEl.textContent = model.badgeText
    arBadgeEl.hidden = model.badgeText === ''
    arPyStateEl.className = 'dsh-enhance-state' + (model.pythonTone === 'neutral' ? '' : ' ' + model.pythonTone)
    arPyStateEl.textContent = model.pythonLabel
    arPyDetailEl.textContent = model.progressActive ? model.progressText : model.pythonDetail
    const metaParts = [model.heroTitle, '办公库：' + model.officeLabel, model.versionDetail]
    if (model.trustLabel !== '') metaParts.push(model.trustLabel)
    arMetaEl.textContent = metaParts.join(' · ')
    arAutoEl.classList.toggle('dsh-enhance-switch', model.effectiveSource === 'auto')
    arBundledEl.classList.toggle('dsh-enhance-switch', model.effectiveSource === 'bundled')
    arAutoEl.setAttribute('aria-checked', model.effectiveSource === 'auto' ? 'true' : 'false')
    arBundledEl.setAttribute('aria-checked', model.effectiveSource === 'bundled' ? 'true' : 'false')
    const sourceLocked = model.sourceLocked || arBusy
    arAutoEl.disabled = sourceLocked
    arBundledEl.disabled = sourceLocked
    arSourceNoteEl.textContent = model.sourceNote
    const busyActions = model.progressActive || arBusy
    arInstallEl.hidden = !model.showInstallBuiltin
    arInstallEl.disabled = busyActions
    arRecheckEl.disabled = busyActions
    arImportEl.disabled = !model.canImport || busyActions
    arRepairEl.hidden = !model.showRepair
    arRepairEl.disabled = busyActions
    arRemoveEl.hidden = !model.showRemove
    arRemoveEl.disabled = busyActions
    syncArConfirm(model.showRemove, busyActions)
    renderArStatus(model.friendlyLastError)
  }
  const runArAction = async (pending: string, fn: () => Promise<string | null>): Promise<void> => {
    if (arBusy) return
    arConfirmRemove = false
    arRemoveConfirmEl.hidden = true
    arBusy = true
    if (lastArDiagnostics !== undefined) {
      paintAgentRuntime(lastArDiagnostics)
    } else {
      arAutoEl.disabled = true
      arBundledEl.disabled = true
      arInstallEl.disabled = true
      arRecheckEl.disabled = true
      arImportEl.disabled = true
      arRepairEl.disabled = true
      arRemoveEl.disabled = true
    }
    setArStatus(pending)
    try {
      const done = await fn()
      setArStatus(done ?? '')
    } catch (error) {
      setArStatus(error instanceof Error ? error.message : String(error), true)
    } finally {
      arBusy = false
      try { paintAgentRuntime((await connection.getStatus()).agentRuntime) } catch { /* ignore */ }
    }
  }
  arInstallEl.addEventListener('click', () => {
    void runArAction('正在一键安装内置运行时…', async () => {
      const res = await agentRuntime.installBuiltin()
      if (!res.ok) throw new Error(res.error ?? '安装失败')
      return '已安装内置运行时 ' + (res.version ?? '')
    })
  })
  arRecheckEl.addEventListener('click', () => {
    void runArAction('正在检测本机 Python 与办公库…', async () => {
      const res = await agentRuntime.recheck()
      if (!res.ok) throw new Error(res.error ?? '检测失败')
      return '环境检测已更新。'
    })
  })
  arAutoEl.addEventListener('click', () => {
    void runArAction('正在保存…', async () => {
      const res = await agentRuntime.setSource('auto')
      if (!res.saved) throw new Error(res.error ?? '保存失败')
      return '已保存。'
    })
  })
  arBundledEl.addEventListener('click', () => {
    void runArAction('正在保存…', async () => {
      const res = await agentRuntime.setSource('bundled')
      if (!res.saved) throw new Error(res.error ?? '保存失败')
      return res.needsInstall === true
        ? '已切换为内置优先，正在后台初始化离线 Python 与办公库，完成后会自动生效。'
        : '已保存。'
    })
  })
  arImportEl.addEventListener('click', () => {
    void runArAction('正在选择并导入运行时包…', async () => {
      const res = await agentRuntime.importZip()
      if (res.cancelled === true) return null
      if (!res.ok) throw new Error(res.error ?? '导入失败')
      return '已导入版本 ' + (res.version ?? '')
    })
  })
  arRepairEl.addEventListener('click', () => {
    void runArAction('正在校验并重装…', async () => {
      const res = await agentRuntime.repair()
      if (!res.ok) throw new Error(res.error ?? '校验并重装失败')
      return '校验与重装完成。'
    })
  })
  arRemoveEl.addEventListener('click', () => {
    arConfirmRemove = true
    arRemoveConfirmEl.hidden = false
  })
  arRemoveCancelEl.addEventListener('click', () => {
    arConfirmRemove = false
    arRemoveConfirmEl.hidden = true
  })
  arRemoveGoEl.addEventListener('click', () => {
    void runArAction('正在移除…', async () => {
      const res = await agentRuntime.remove()
      if (!res.ok) throw new Error(res.error ?? '移除失败')
      return '已移除内置运行时并关闭自动导入。'
    })
  })
  arCopyEl.addEventListener('click', () => {
    void agentRuntime.copyInfo().then((res) => {
      if (!res.ok) throw new Error(res.error ?? '复制失败')
      setArStatus('已复制诊断信息到剪贴板。')
    }, (error: unknown) => {
      setArStatus(error instanceof Error ? error.message : String(error), true)
    })
  })

  const initialMarketEpoch = marketEpoch
  void connection.getStatus().then((status) => {
    // Named by WHO started the runtime, then which dsh it is — "本地"/"内置"
    // used to overlap, and a reused instance the user started got neither.
    const version = status.installedDshVersion === undefined ? '' : ' v' + status.installedDshVersion
    const startedByClient = status.runtimeSource === 'installed'
      ? '客户端启动·本机已安装' + version
      : status.runtimeSource === 'npx'
        ? '客户端启动·npx 缓存' + version
        : status.runtimeSource === 'bundled' ? '客户端启动·客户端内置' : '客户端启动'
    const modeLabel = status.mode === 'probe'
      ? '本机已运行'
      : status.mode === 'connect' ? '自定义地址' : startedByClient
    statusEl.textContent = modeLabel + ' → ' + (status.targetUrl === '' || status.targetUrl === undefined ? '（未就绪）' : status.targetUrl.replace(/[?#].*$/, ''))
      + (status.childPid !== undefined ? ' · PID ' + String(status.childPid) : '')
      + (status.lastError !== undefined ? ' · ' + status.lastError : '')
      // Non-blocking: the cache stays in use; re-running npx is how it updates.
      + (status.mode === 'local' && status.npxCacheOutdated === true
        ? ' · npx 缓存低于内置' + (status.dshVersion === null ? '' : ' v' + status.dshVersion) + '，重新运行 npx 可更新'
        : '')
    urlEl.value = status.savedServerUrl
    paintMode(status.selectedMode)
    runtimeEditor.load(status.smartRuntimes, status.dshDataMode === 'isolated')
    paintPort(status.localWebPort)
    paintDataMode(status)
    paintEnterprise(status)
    paintAgentRuntime(status.agentRuntime)
    if (!marketSaving && initialMarketEpoch === marketEpoch) {
      paintMarket(status.bundledMarketEnabled !== false)
      paintMarketInstallation(status)
    }
  }).catch(() => { statusEl.textContent = '连接状态不可用' })
  const onFocus = (): void => {
    if (!block.isConnected) {
      cleanupMarketWatch()
      return
    }
    void refreshMarket()
  }
  const marketTimer = window.setInterval(() => {
    if (!block.isConnected) {
      cleanupMarketWatch()
      return
    }
    if (!document.hidden) void refreshMarket()
  }, 2000)
  const unsubStatus = connection.subscribe((status) => {
    if (!block.isConnected) {
      cleanupMarketWatch()
      return
    }
    paintAgentRuntime(status.agentRuntime)
  })
  const cleanupMarketWatch = (): void => {
    window.clearInterval(marketTimer)
    window.removeEventListener('focus', onFocus)
    unsubStatus()
  }
  window.addEventListener('focus', onFocus)
  panel.appendChild(block)
}
