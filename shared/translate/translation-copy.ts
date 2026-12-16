/** 复制纯文本；在 Clipboard API 不可用或被拒绝时尝试选区复制。 */
export async function copyTranslationText(text: string): Promise<void> {
  if (!text.trim()) throw new Error('暂无可复制的译文')
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return
    }
  } catch {
    // HTTP 页面或受限 iframe 中尝试兼容复制。
  }

  const selection = window.getSelection()
  const ranges = selection
    ? Array.from({ length: selection.rangeCount }, (_, i) => selection.getRangeAt(i).cloneRange())
    : []
  let active = document.activeElement
  while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement
  const field = document.createElement('textarea')
  field.value = text
  field.readOnly = true
  field.style.cssText = 'position:fixed;top:0;left:-9999px;opacity:0;font-size:16px;'
  ;(document.fullscreenElement || document.body || document.documentElement).appendChild(field)
  try {
    field.focus({ preventScroll: true })
    field.select()
    if (!document.execCommand?.('copy')) throw new Error('复制失败，请重试')
  } finally {
    field.remove()
    if (active instanceof HTMLElement) active.focus({ preventScroll: true })
    if (selection) {
      selection.removeAllRanges()
      ranges.forEach((range) => selection.addRange(range))
    }
  }
}

export interface TranslationCopyButtonOptions {
  variant?: 'text' | 'icon'
  tooltip?: string
  copiedLabel?: string
  errorLabel?: string
}

const COPY_ICON_SVG = `
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="pointer-events:none;display:block;">
    <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
    <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
  </svg>
`

const CHECK_ICON_SVG = `
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="pointer-events:none;display:block;">
    <polyline points="20 6 9 17 4 12"></polyline>
  </svg>
`

const ERROR_ICON_SVG = `
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="pointer-events:none;display:block;">
    <circle cx="12" cy="12" r="9"></circle>
    <line x1="12" y1="8" x2="12" y2="12"></line>
    <line x1="12" y1="16" x2="12.01" y2="16"></line>
  </svg>
`

export function createTranslationCopyButton(
  getText: () => string,
  label = '复制译文',
  options?: TranslationCopyButtonOptions,
): HTMLButtonElement {
  const variant = options?.variant ?? 'text'
  const idleTitle = options?.tooltip ?? label
  const copiedLabel = options?.copiedLabel ?? '已复制'
  const errorLabel = options?.errorLabel ?? '复制失败，请重试'
  const button = document.createElement('button')
  button.type = 'button'
  button.className = variant === 'icon'
    ? 'dualfeed-copy-translation dualfeed-copy-translation--icon'
    : 'dualfeed-copy-translation'
  button.dataset.copyState = 'idle'
  button.title = idleTitle
  button.setAttribute('aria-label', label)
  button.setAttribute('aria-live', 'polite')

  if (variant === 'icon') {
    button.innerHTML = COPY_ICON_SVG
    button.style.cssText = 'position:absolute;top:2px;right:2px;display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;padding:0;margin:0;border:none;border-radius:6px;background:transparent;color:inherit;cursor:pointer;user-select:none;outline:none;'
  } else {
    button.textContent = label
    button.style.cssText = 'background:none;border:1px solid currentColor;border-radius:4px;color:inherit;cursor:pointer;font:12px/1.4 system-ui;padding:2px 6px;margin-left:8px;vertical-align:middle;white-space:nowrap;user-select:none;'
  }

  const setState = (state: 'idle' | 'copied' | 'error') => {
    button.dataset.copyState = state
    if (variant === 'icon') {
      if (state === 'copied') {
        button.innerHTML = CHECK_ICON_SVG
        button.title = copiedLabel
        button.setAttribute('aria-label', copiedLabel)
      } else if (state === 'error') {
        button.innerHTML = ERROR_ICON_SVG
        button.title = errorLabel
        button.setAttribute('aria-label', errorLabel)
      } else {
        button.innerHTML = COPY_ICON_SVG
        button.title = idleTitle
        button.setAttribute('aria-label', label)
      }
      return
    }

    if (state === 'copied') {
      button.textContent = copiedLabel
    } else if (state === 'error') {
      button.textContent = errorLabel
    } else {
      button.textContent = label
    }
  }

  button.addEventListener('pointerdown', (event) => event.stopPropagation())
  let pending = false
  let feedbackTimer: ReturnType<typeof setTimeout> | undefined
  button.addEventListener('click', async (event) => {
    event.preventDefault()
    event.stopPropagation()
    if (pending) return
    pending = true
    clearTimeout(feedbackTimer)
    let resetDelay = 2000
    try {
      await copyTranslationText(getText())
      setState('copied')
      resetDelay = variant === 'icon' ? 1500 : 2000
    } catch {
      setState('error')
    } finally {
      pending = false
      feedbackTimer = setTimeout(() => {
        setState('idle')
      }, resetDelay)
    }
  })
  return button
}
