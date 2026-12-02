import { DESKTOP_PANEL_ID, DESKTOP_TAB_ID } from './constants.ts'
import { connection, type CompanyQuotaItem } from './bridge.ts'
import { formatQuotaRuleLine } from '../quota-format.ts'

const NOTICE_CLASS = 'dsh-managed-quota-notice'
const STYLE_ID = NOTICE_CLASS + '-style'
const CACHE_TTL_MS = 10_000

let managedMode: boolean | undefined
let lastQuotaFetchAt = 0
let cachedQuotas: { timeZone: string; quotas: CompanyQuotaItem[] } | undefined
let quotaFetchInFlight: Promise<void> | undefined

function ensureStyle(): void {
  if (document.getElementById(STYLE_ID) !== null) return
  const style = document.createElement('style')
  style.id = STYLE_ID
  style.textContent = '.' + NOTICE_CLASS + '{margin:6px 0 0;padding:8px 10px;border-radius:var(--dsw-radius-sm,8px);'
    + 'font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary,rgb(97,102,107));'
    + 'background:color-mix(in srgb,var(--dsw-alias-state-error-primary,rgb(236,19,19)) 6%,var(--dsw-alias-bg-layer-1,#fff));'
    + 'box-shadow:inset 0 0 0 .5px color-mix(in srgb,var(--dsw-alias-state-error-primary,rgb(236,19,19)) 22%,transparent)}'
  document.head?.appendChild(style)
}

function isQuotaErrorElement(el: Element): boolean {
  if (el.closest('#' + DESKTOP_PANEL_ID + ', #' + DESKTOP_TAB_ID + ', [role="dialog"]') !== null) return false
  if (el.classList.contains(NOTICE_CLASS)) return false
  const text = (el.textContent ?? '').trim()
  if (text === '' || text.length > 400) return false
  if (!/(?:额度已用尽|quota_exceeded|\bQUOTA\b|rate.?limit)/i.test(text)) return false
  // Only match leaf-like elements so we attach directly beneath the error bubble.
  return el.querySelector('.' + NOTICE_CLASS) === null && el.childElementCount <= 3
}

function renderQuotaText(english: boolean): string | null {
  if (cachedQuotas === undefined || cachedQuotas.quotas.length === 0) return null
  const relevant = cachedQuotas.quotas.filter(q => q.spent && q.action === 'block')
  const list = relevant.length > 0 ? relevant : cachedQuotas.quotas.slice(0, 2)
  const tz = cachedQuotas.timeZone
  const lines = list.map(q => {
    const formatted = formatQuotaRuleLine(q, tz, english)
    return formatted.title + '（' + formatted.detail + '）'
  })
  return (english ? 'Limit details: ' : '触发的额度规则：') + lines.join(english ? '; ' : '；')
}

function attachNotices(english: boolean): void {
  const detail = renderQuotaText(english)
  if (detail === null) return
  const matches = new Set<Element>()
  for (const el of document.querySelectorAll('p, span, div')) {
    if (isQuotaErrorElement(el)) matches.add(el)
  }
  for (const el of matches) {
    const parent = el.parentElement
    if (parent === null) continue
    // Avoid attaching to an ancestor if a child already matched.
    if ([...matches].some(other => other !== el && el.contains(other))) continue
    const existing = el.nextElementSibling
    if (existing !== null && existing.classList.contains(NOTICE_CLASS)) {
      if (existing.textContent !== detail) existing.textContent = detail
      continue
    }
    ensureStyle()
    const note = document.createElement('p')
    note.className = NOTICE_CLASS
    note.textContent = detail
    parent.insertBefore(note, el.nextSibling)
  }
}

export function clearManagedQuotaNotices(): void {
  for (const el of document.querySelectorAll('.' + NOTICE_CLASS)) el.remove()
}

/** In enterprise server mode, clarify generic QUOTA errors with rule limits and reset times. */
export function reconcileManagedQuotaNotice(english: boolean): void {
  if (managedMode === false) {
    clearManagedQuotaNotices()
    return
  }
  const hasVisibleQuotaError = [...document.querySelectorAll('p, span, div')].some(isQuotaErrorElement)
  if (!hasVisibleQuotaError) return

  const now = Date.now()
  if (managedMode === undefined || cachedQuotas === undefined || now - lastQuotaFetchAt > CACHE_TTL_MS) {
    if (quotaFetchInFlight === undefined) {
      quotaFetchInFlight = (async () => {
        try {
          if (managedMode === undefined) {
            const status = await connection.getStatus()
            const ent = status.enterprise
            managedMode = ent !== undefined && ent.mode === 'server' && ent.user !== undefined
          }
          if (managedMode) {
            const res = await connection.enterpriseQuotas()
            if (res.ok && Array.isArray(res.quotas)) {
              cachedQuotas = { timeZone: res.timeZone ?? 'UTC', quotas: res.quotas }
              lastQuotaFetchAt = Date.now()
            }
          }
        } catch {
          // Best effort: retry on the next mutation after TTL.
        } finally {
          quotaFetchInFlight = undefined
          if (managedMode === true) attachNotices(english)
        }
      })()
    }
    return
  }
  attachNotices(english)
}
