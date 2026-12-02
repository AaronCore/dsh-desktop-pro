import { connection } from './bridge.ts'
import { currentEnglish } from './language.ts'
import { visible } from '../settings-adapter.ts'

const NOTICE_CLASS = 'dsh-desktop-discover-notice'
const STYLE_ID = NOTICE_CLASS + '-style'
const REFRESH_MS = 5_000

let managedMode: boolean | undefined
let lastFetchedAt = 0
let inFlight = false

function refreshManagedStatus(onDone: () => void): void {
  const now = Date.now()
  if (inFlight || now - lastFetchedAt < REFRESH_MS) return
  inFlight = true
  void connection.getStatus().then((status) => {
    const mode = status.enterprise?.mode
    managedMode = mode !== undefined && mode !== 'personal'
    lastFetchedAt = Date.now()
    onDone()
  }).catch(() => {
    // Keep last known state; retry on next refresh window.
  }).finally(() => {
    inFlight = false
  })
}

function ensureStyle(): void {
  if (document.getElementById(STYLE_ID) !== null) return
  const style = document.createElement('style')
  style.id = STYLE_ID
  style.textContent = '.' + NOTICE_CLASS + '{margin:0 0 12px;padding:8px 12px;border-radius:8px;font-size:12.5px;line-height:18px;'
    + 'color:var(--dsw-alias-label-secondary,rgb(97,102,107));'
    + 'background:var(--dsw-alias-bg-module-platform,rgba(127,127,127,0.08));'
    + 'border:1px solid var(--dsw-alias-border-l1,rgba(127,127,127,0.18))}'
  document.head.appendChild(style)
}

function buildNoticeNode(english: boolean): HTMLDivElement {
  const box = document.createElement('div')
  box.className = NOTICE_CLASS
  box.setAttribute('role', 'note')
  box.textContent = english
    ? 'Enterprise mode is active. Plugins are managed by your organisation and only approved sources are shown.'
    : '当前处于企业模式，插件市场由公司统一管理，仅显示公司审核通过的插件来源。'
  return box
}

function findDiscoverContainer(): { container: Element; anchor: Element | null } | null {
  const indexBtn = document.querySelector<HTMLButtonElement>(
    'button[aria-haspopup="menu"][aria-label*="插件索引"], button[aria-haspopup="menu"][aria-label*="plugin index" i]',
  )
  if (indexBtn !== null && visible(indexBtn)) {
    const toolbar = indexBtn.parentElement
    if (toolbar !== null && toolbar.parentElement !== null) {
      return { container: toolbar.parentElement, anchor: toolbar }
    }
  }
  for (const btn of document.querySelectorAll<HTMLButtonElement>('button')) {
    if (!visible(btn)) continue
    const label = btn.textContent?.trim() ?? ''
    if (label === '添加索引源' || /^add index source$/i.test(label)) {
      const container = btn.parentElement
      if (container !== null) return { container, anchor: container.firstElementChild }
    }
  }
  return null
}

/**
 * In enterprise mode, explain on the Plugins -> Discover page that plugins are
 * centrally managed by the organisation (since DSH Market Pro is hidden).
 */
export function injectManagedDiscoverNotice(): void {
  const host = findDiscoverContainer()
  if (host === null) {
    for (const stale of document.querySelectorAll('.' + NOTICE_CLASS)) stale.remove()
    return
  }
  refreshManagedStatus(() => { injectManagedDiscoverNotice() })
  if (managedMode !== true) {
    for (const stale of document.querySelectorAll('.' + NOTICE_CLASS)) stale.remove()
    return
  }
  ensureStyle()
  if (host.container.querySelector('.' + NOTICE_CLASS) !== null) return
  const notice = buildNoticeNode(currentEnglish())
  if (host.anchor !== null) host.container.insertBefore(notice, host.anchor)
  else host.container.prepend(notice)
}
