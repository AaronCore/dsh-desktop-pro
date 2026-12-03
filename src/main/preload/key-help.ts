import { visible } from '../settings-adapter.ts'
import { connection } from './bridge.ts'
import { currentEnglish } from './language.ts'

// ---------------------------------------------------------------------------
// "Where do I get a key?" line + post-save validation under the OFFICIAL
// DeepSeek credential field.
//
// The official first-run modal ("添加一个 API Key 开始使用") and the Models
// provider editor both ask for a key without saying where to create one, and
// accept an invalid key silently until the user sends a message. We add a
// creation link and, when the user submits a non-empty key, validate it once
// against `/models` to warn within seconds on HTTP 401/403.
// ---------------------------------------------------------------------------

const KEY_HELP_CLASS = 'dsh-desktop-key-help'
const KEY_ERROR_CLASS = 'dsh-desktop-key-error'
const KEY_TOAST_CLASS = 'dsh-desktop-key-toast'
const DEEPSEEK_KEY_URL = 'https://platform.deepseek.com/api_keys'
const SAVE_BUTTON_RE = /保存|确定|完成|继续|Save|Confirm|Done|Continue/i
const observedInputs = new WeakSet<HTMLInputElement>()
const lastTypedValues = new WeakMap<HTMLInputElement, string>()

/**
 * The container to append the hint to: the credential field's own row, but
 * only when its nearest provider card is the official DeepSeek card, or the
 * field belongs to the dedicated first-run DeepSeek dialog. Never climb to
 * the whole Models section: that section also contains custom-provider forms.
 */
function keyHelpHost(input: HTMLInputElement): Element | null {
  const row = input.parentElement
  if (row === null) return null

  const providerCard = input.closest('li')
  if (providerCard !== null) {
    return /deepseek-official/i.test(providerCard.textContent ?? '') ? row : null
  }

  const dialog = input.closest('[role="dialog"]')
  const dialogText = dialog?.textContent ?? ''
  if (/official DeepSeek provider|DeepSeek 官方模型|API Key 开始使用|Add an API key to get started/i.test(dialogText)) return row
  return null
}

function clearKeyErrors(): void {
  for (const el of document.querySelectorAll('.' + KEY_ERROR_CLASS + ', .' + KEY_TOAST_CLASS)) el.remove()
}

function showKeyError(host: Element, english: boolean, httpStatus?: number): void {
  clearKeyErrors()
  const statusTag = httpStatus === undefined ? '' : ' (HTTP ' + String(httpStatus) + ')'
  if (host.isConnected) {
    const msg = document.createElement('p')
    msg.className = KEY_ERROR_CLASS
    msg.setAttribute('role', 'alert')
    msg.textContent = english
      ? 'Invalid API key' + statusTag + '. Please check and enter a valid key.'
      : 'API Key 无效' + statusTag + '，请检查是否填写正确。'
    host.appendChild(msg)
  }
  const toast = document.createElement('div')
  toast.className = KEY_TOAST_CLASS
  toast.setAttribute('role', 'alert')
  const text = document.createElement('span')
  text.textContent = english
    ? 'The DeepSeek API key you entered is invalid' + statusTag + '. Open Settings → Models to update it.'
    : '刚保存的 DeepSeek API Key 无效' + statusTag + '，请打开「设置 → 模型」重新填写正确的 Key。'
  const close = document.createElement('button')
  close.type = 'button'
  close.setAttribute('aria-label', english ? 'Dismiss' : '关闭提示')
  close.textContent = '×'
  close.addEventListener('click', () => { toast.remove() })
  toast.append(text, close)
  document.body?.appendChild(toast)
}

function attachKeyValidation(input: HTMLInputElement, host: Element, englishFallback: boolean): void {
  if (observedInputs.has(input)) return
  observedInputs.add(input)
  let dirty = false
  input.addEventListener('input', () => {
    dirty = true
    lastTypedValues.set(input, input.value)
  })
  const triggerValidation = (): void => {
    if (!dirty) return
    const candidate = (input.value || lastTypedValues.get(input) || '').trim()
    lastTypedValues.delete(input)
    dirty = false
    if (candidate === '' || /^[•*]+$/.test(candidate)) return
    const english = englishFallback || currentEnglish()
    void connection.validateDeepSeekApiKey(candidate).then((result) => {
      if (result.status === 'invalid') showKeyError(host, english, result.httpStatus)
      else if (result.status === 'valid') clearKeyErrors()
    }).catch(() => { /* network/bridge unavailable: ignore silently */ })
  }
  const container = input.closest('li') ?? input.closest('[role="dialog"]') ?? host
  container.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target.closest('button') : null
    if (target === null) return
    const label = target.textContent?.trim() ?? ''
    if (target.getAttribute('type') === 'submit' || SAVE_BUTTON_RE.test(label)) triggerValidation()
  }, true)
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') triggerValidation()
  })
}

/** Append the platform link under every visible DeepSeek key field. */
export function injectKeyHelp(): void {
  const inputs = document.querySelectorAll('input[type="password"]')
  if (inputs.length === 0) return

  if (document.getElementById(KEY_HELP_CLASS + '-style') === null) {
    const style = document.createElement('style')
    style.id = KEY_HELP_CLASS + '-style'
    // Official secondary-text language, via the official theme variables so
    // the line follows the appearance setting (light/dark/system).
    style.textContent = '.' + KEY_HELP_CLASS + '{margin:8px 0 0;font-size:13px;line-height:20px;'
      + 'color:var(--dsw-alias-label-secondary,rgb(97,102,107))}'
      + '.' + KEY_HELP_CLASS + ' a{color:var(--dsw-alias-link,rgb(65,118,230));font-weight:500;text-decoration:none;cursor:pointer}'
      + '@media(hover:hover){.' + KEY_HELP_CLASS + ' a:hover{text-decoration:underline dotted;text-underline-offset:3px}}'
      + '.' + KEY_HELP_CLASS + ' a:focus-visible{text-decoration:underline dotted;text-underline-offset:3px}'
      + '.' + KEY_ERROR_CLASS + '{margin:6px 0 0;font-size:13px;line-height:20px;color:var(--dsw-alias-state-error-primary,rgb(212,56,44))}'
      + '.' + KEY_TOAST_CLASS + '{position:fixed;top:16px;right:16px;z-index:2147483647;max-width:420px;display:flex;align-items:flex-start;gap:10px;'
      + 'padding:10px 14px;border-radius:10px;font-size:13px;line-height:20px;'
      + 'background:var(--dsw-alias-bg-layer-2,rgb(255,245,244));color:var(--dsw-alias-state-error-primary,rgb(190,42,32));'
      + 'border:1px solid color-mix(in srgb,var(--dsw-alias-state-error-primary,rgb(212,56,44)) 35%,transparent);'
      + 'box-shadow:0 8px 24px rgba(0,0,0,0.16)}'
      + '.' + KEY_TOAST_CLASS + ' button{border:0;background:transparent;color:inherit;cursor:pointer;font-size:16px;line-height:18px;padding:0 2px}'
    document.head.appendChild(style)
  }

  for (const element of inputs) {
    const input = element as HTMLInputElement
    if (!visible(input)) continue
    const host = keyHelpHost(input)
    if (host === null) continue
    const english = /^Enter (your |an )?API key/i.test(input.placeholder)
    attachKeyValidation(input, host, english)
    if (host.querySelector('.' + KEY_HELP_CLASS) !== null) continue
    // The official copy follows the language setting; match it off the field's
    // own placeholder rather than a document-level guess.
    const help = document.createElement('p')
    help.className = KEY_HELP_CLASS
    const anchor = document.createElement('a')
    anchor.href = DEEPSEEK_KEY_URL
    anchor.target = '_blank'
    anchor.rel = 'noreferrer'
    anchor.textContent = english ? 'Create one on the DeepSeek platform' : '前往 DeepSeek 开放平台创建'
    help.append(english ? 'No API key yet? ' : '还没有 API Key？', anchor)
    host.appendChild(help)
  }
}
