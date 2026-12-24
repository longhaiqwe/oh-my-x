/**
 * 网页段落文本提取与外文正文识别服务（用于 X 长文与时间线段落沉浸式批量翻译）
 */

import { createTranslationCopyButton } from './translation-copy'
import { extractTranslationBlockText, shouldTranslateBlock, TRANSLATION_BLOCK_SELECTOR } from './translation-block'

const EXCLUDED_TAGS = new Set([
  'SCRIPT',
  'STYLE',
  'TEXTAREA',
  'INPUT',
  'BUTTON',
  'SELECT',
  'OPTION',
  'CODE',
  'PRE',
  'KBD',
  'SAMP',
  'NAV',
  'HEADER',
  'FOOTER',
  'NOSCRIPT',
  'SVG',
  'CANVAS',
  'AUDIO',
  'VIDEO',
  'DIALOG',
  'FORM',
])

export function extractParagraphText(element: HTMLElement): string {
  if (element.matches(TRANSLATION_BLOCK_SELECTOR)) {
    return extractTranslationBlockText(element)
  }
  try {
    const clone = element.cloneNode(true) as HTMLElement

    clone.querySelectorAll(
      'script, style, code, pre, kbd, samp, noscript, svg, [aria-hidden="true"], .immersive-paragraph-container, .x-immersive-tweet-container, .dualfeed-article-entry, .dualfeed-article-studio',
    ).forEach((node) => node.remove())

    clone.querySelectorAll('br').forEach((br) => {
      br.replaceWith(document.createTextNode('\n'))
    })

    const inner = clone.innerText
    if (typeof inner === 'string' && inner.trim()) {
      return inner
        .replace(/[^\S\r\n]+/g, ' ')
        .replace(/[ \t]*\n[ \t]*/g, '\n')
        .replace(/\n{4,}/g, '\n\n\n')
        .trim()
    }
  } catch {
    // 降级使用节点遍历
  }

  const chunks: string[] = []

  function traverse(node: Node, isRoot = false) {
    if (node.nodeType === Node.TEXT_NODE) {
      const val = (node.nodeValue || '')
        .replace(/\r\n/g, '\n')
        .replace(/\r/g, '\n')
        .replace(/[^\S\n]+/g, ' ')
      if (val) {
        chunks.push(val)
      }
      return
    }

    if (node.nodeType === Node.ELEMENT_NODE) {
      const el = node as HTMLElement
      const tag = el.tagName.toUpperCase()

      if (
        tag === 'CODE' ||
        tag === 'PRE' ||
        tag === 'SCRIPT' ||
        tag === 'STYLE' ||
        el.classList.contains('immersive-paragraph-container') ||
        el.classList.contains('x-immersive-tweet-container')
      ) {
        return
      }

      if (tag === 'BR') {
        chunks.push('\n')
        return
      }

      const isBlock = !isRoot && (tag === 'DIV' || tag === 'P' || tag === 'BLOCKQUOTE' || tag === 'LI')

      for (let i = 0; i < el.childNodes.length; i += 1) {
        traverse(el.childNodes[i])
      }

      if (isBlock && chunks.length > 0 && !chunks[chunks.length - 1].endsWith('\n')) {
        chunks.push('\n')
      }
    }
  }

  traverse(element, true)

  return chunks
    .join('')
    .replace(/[^\S\r\n]+/g, ' ')
    .replace(/[ \t]*\n[ \t]*/g, '\n')
    .replace(/\n{4,}/g, '\n\n\n')
    .trim()
}

export function isEligibleParagraphElement(element: HTMLElement): boolean {
  if (!element || !element.tagName) {
    return false
  }

  const tag = element.tagName.toUpperCase()

  if (element.parentElement?.closest(TRANSLATION_BLOCK_SELECTOR)) return false
  if (element.parentElement?.closest('h1, h2, h3, h4, h5, h6')) return false
  if (element.closest('code, kbd, samp, script, style, nav, header, footer, button, [data-app-frame-nav], [data-page-header], [data-app-frame] aside, [role="tablist"], [role="menu"], [contenteditable="true"], [role="textbox"], [aria-hidden="true"], .dualfeed-inline-translation, .immersive-paragraph-container, .x-immersive-tweet-container, .dualfeed-article-entry, .dualfeed-article-studio, .xf-toc-container, .xf-jump-replies-btn')) return false
  const isTranslationBlock = element.matches(TRANSLATION_BLOCK_SELECTOR)

  if (EXCLUDED_TAGS.has(tag) && !(tag === 'PRE' && isTranslationBlock)) {
    return false
  }

  if (
    element.isContentEditable ||
    element.getAttribute('contenteditable') === 'true' ||
    element.getAttribute('role') === 'textbox' ||
    element.getAttribute('role') === 'combobox'
  ) {
    return false
  }

  if (
    element.getAttribute('data-immersive-translate-attached') === 'true' ||
    element.classList.contains('immersive-paragraph-container') ||
    element.classList.contains('x-immersive-tweet-container')
  ) {
    return false
  }

  if (
    element.style.display === 'none' ||
    element.style.visibility === 'hidden'
  ) {
    return false
  }

  if (isTranslationBlock) {
    return shouldTranslateBlock(element, extractTranslationBlockText(element))
  }
  const nestedCandidates = element.querySelectorAll(
    `p, article, section, li, dd, h1, h2, h3, h4, h5, h6, div[dir="auto"], [data-testid="tweetText"], ${TRANSLATION_BLOCK_SELECTOR}`,
  )
  if (nestedCandidates.length > 0) {
    for (let i = 0; i < nestedCandidates.length; i += 1) {
      if (nestedCandidates[i] !== element) {
        return false
      }
    }
  }

  return true
}

function isBoilerplateNoise(text: string): boolean {
  const lower = text.toLowerCase().trim().replace(/[.,!?:;]+$/, '')
  if (/^(©|&copy;|copyright|\(c\))\s*\d{4}/i.test(lower)) {
    return true
  }
  if (/^all rights reserved/i.test(lower)) {
    return true
  }
  if (
    /^(click here( to [a-z ]+)?|sign in|sign up|log in|log out|table of contents)$/i.test(lower)
  ) {
    return true
  }
  return false
}

export function shouldTranslateParagraph(
  element: HTMLElement,
  text: string,
  targetLang: string = 'zh-CN',
): boolean {
  const trimmed = text.trim()
  if (!trimmed) return false

  const meaningfulText = trimmed
    .replace(/https?:\/\/\S+/gi, '')
    .trim()

  if (!meaningfulText) return false

  if (isBoilerplateNoise(meaningfulText)) {
    return false
  }

  const words = meaningfulText.match(/\b[a-zA-Z]{2,}\b/g) || []
  const foreignLetters = meaningfulText.match(/[a-zA-Z\u00C0-\u024F\u0400-\u04FF]/g) || []
  const charLength = meaningfulText.length

  if (foreignLetters.length < 3) {
    return false
  }

  const hasSentenceEnding = /[.!?…""]\s*$/.test(meaningfulText)
  const isHeading = typeof element?.tagName === 'string' && /^H[1-6]$/i.test(element.tagName)

  if (isHeading) {
    if (charLength < 4) return false
  } else if (hasSentenceEnding) {
    if (charLength < 4) return false
  } else if (charLength < 16 && words.length < 3) {
    return false
  }

  const normalizedTarget = (targetLang || 'zh-CN').toLowerCase()
  const langAttr = element.getAttribute('lang') || element.closest('[lang]')?.getAttribute('lang')
  const normalizedLang = langAttr ? langAttr.toLowerCase().trim() : ''

  if (normalizedTarget.startsWith('zh')) {
    const hasKanaOrHangul = /[\u3040-\u30ff\uac00-\ud7af]/.test(meaningfulText)
    if (hasKanaOrHangul) {
      return true
    }

    const chineseChars = meaningfulText.match(/[\u4e00-\u9fa5]/g) || []
    const visibleChars = meaningfulText.replace(/\s+/g, '')
    const chineseRatio = visibleChars.length > 0 ? chineseChars.length / visibleChars.length : 0

    if (normalizedLang.startsWith('zh') && chineseChars.length > 0) {
      return false
    }

    if (chineseRatio >= 0.20 || /[\u4e00-\u9fa5]{4,}/.test(meaningfulText)) {
      return false
    }

    if (foreignLetters.length >= 3 && chineseRatio < 0.20) {
      return true
    }

    return false
  }

  if (normalizedLang) {
    if (normalizedTarget.startsWith('en') && normalizedLang.startsWith('en')) {
      return false
    }
    if (normalizedLang === normalizedTarget) {
      return false
    }
    return true
  }

  if (normalizedTarget.startsWith('en') && words.length >= 10) {
    return false
  }

  return true
}

export function injectGlobalTranslationStyles(): void {
  if (typeof document === 'undefined') return
  const STYLE_ID = 'dualfeed-global-translation-style'
  if (document.getElementById(STYLE_ID)) return

  const style = document.createElement('style')
  style.id = STYLE_ID
  style.textContent = `
    html[data-dualfeed-display-mode="target-only"] [data-dualfeed-translated="true"],
    body[data-dualfeed-display-mode="target-only"] [data-dualfeed-translated="true"],
    [data-dualfeed-hidden="true"] {
      display: none !important;
      visibility: hidden !important;
      height: 0 !important;
      max-height: 0 !important;
      min-height: 0 !important;
      margin-top: 0 !important;
      margin-bottom: 0 !important;
      padding-top: 0 !important;
      padding-bottom: 0 !important;
      opacity: 0 !important;
      font-size: 0 !important;
      line-height: 0 !important;
      pointer-events: none !important;
      overflow: hidden !important;
    }

    .dualfeed-inline-translation {
      display: block !important;
      visibility: visible !important;
      opacity: 0.95 !important;
      position: relative;
    }

    .dualfeed-inline-translation .dualfeed-copy-translation--icon {
      opacity: 0;
      pointer-events: none;
      transition: opacity 0.16s ease, background-color 0.16s ease, color 0.16s ease;
    }

    .dualfeed-inline-translation:hover .dualfeed-copy-translation--icon,
    .dualfeed-inline-translation:focus-within .dualfeed-copy-translation--icon,
    .dualfeed-inline-translation .dualfeed-copy-translation--icon[data-copy-state="copied"],
    .dualfeed-inline-translation .dualfeed-copy-translation--icon[data-copy-state="error"] {
      opacity: 0.65;
      pointer-events: auto;
    }

    .dualfeed-inline-translation .dualfeed-copy-translation--icon:hover,
    .dualfeed-inline-translation .dualfeed-copy-translation--icon:focus-visible {
      opacity: 1;
      background: rgba(128, 128, 128, 0.14);
    }

    .dualfeed-inline-translation .dualfeed-copy-translation--icon[data-copy-state="copied"] {
      opacity: 1;
      color: #10B981;
    }

    .dualfeed-inline-translation .dualfeed-copy-translation--icon[data-copy-state="error"] {
      opacity: 1;
      color: #EF4444;
    }

    @media (hover: none) {
      .dualfeed-inline-translation .dualfeed-copy-translation--icon {
        opacity: 0.45;
        pointer-events: auto;
      }
    }
  `
  ;(document.head || document.documentElement).appendChild(style)
}

export function attachInlineTranslation(
  element: HTMLElement,
  translation: string,
  displayMode: 'bilingual' | 'target-only' = 'bilingual',
): HTMLElement {
  const nextEl = element.nextElementSibling as HTMLElement | null
  let inlineContainer: HTMLElement | null = null
  if (nextEl?.classList.contains('dualfeed-inline-translation')) {
    inlineContainer = nextEl
  }

  if (!inlineContainer) {
    inlineContainer = document.createElement('div')
    inlineContainer.className = 'dualfeed-inline-translation'
    inlineContainer.setAttribute('data-dualfeed-inline', 'true')
    inlineContainer.style.cssText = `
      position: relative;
      display: block;
      margin-top: 4px;
      margin-bottom: 8px;
      font-size: 0.95em;
      line-height: 1.6;
      color: inherit;
      opacity: 0.92;
      border-left: 2px solid var(--xf-accent, rgba(59, 130, 246, 0.7));
      padding-left: 8px;
      padding-right: 28px;
      user-select: text;
      white-space: pre-wrap;
      word-break: break-word;
      transition: opacity 0.2s ease;
    `
    inlineContainer.addEventListener('click', (event) => {
      if (!event.altKey || event.button !== 0) return
      const target = event.target as Element | null
      if (target?.closest('a, button')) return
      if (window.getSelection?.()?.toString().trim()) return
      const copyBtn = inlineContainer?.querySelector<HTMLButtonElement>('.dualfeed-copy-translation')
      if (!copyBtn) return
      event.preventDefault()
      event.stopPropagation()
      copyBtn.click()
    })
    if (element.nextSibling) {
      element.parentNode?.insertBefore(inlineContainer, element.nextSibling)
    } else {
      element.parentNode?.appendChild(inlineContainer)
    }
  }

  const text = document.createElement('span')
  text.className = 'dualfeed-translation-text'
  text.textContent = translation
  inlineContainer.replaceChildren(
    text,
    createTranslationCopyButton(() => translation, '复制译文', {
      variant: 'icon',
      tooltip: '复制译文（Alt+单击整段）',
    }),
  )
  element.setAttribute('data-dualfeed-translated', 'true')

  setElementDisplayMode(element, displayMode)

  return inlineContainer
}

export function removeInlineTranslation(element: HTMLElement): void {
  const nextEl = element.nextElementSibling
  if (nextEl?.classList.contains('dualfeed-inline-translation')) {
    nextEl.remove()
  }
  element.style.removeProperty('display')
  element.removeAttribute('data-dualfeed-translated')
  element.removeAttribute('data-dualfeed-hidden')
}

export function setElementDisplayMode(
  element: HTMLElement,
  displayMode: 'bilingual' | 'target-only',
): void {
  const nextEl = element.nextElementSibling as HTMLElement | null
  const inlineContainer = nextEl?.classList.contains('dualfeed-inline-translation') ? nextEl : null

  if (displayMode === 'target-only') {
    element.style.setProperty('display', 'none', 'important')
    element.setAttribute('data-dualfeed-hidden', 'true')
    if (inlineContainer) {
      inlineContainer.style.setProperty('display', 'block', 'important')
    }
  } else {
    element.style.removeProperty('display')
    element.removeAttribute('data-dualfeed-hidden')
    if (inlineContainer) {
      inlineContainer.style.setProperty('display', 'block', 'important')
    }
  }
}

export function isElementInViewport(element: HTMLElement): boolean {
  if (!element.isConnected) return false
  try {
    const rect = element.getBoundingClientRect()
    const windowHeight = window.innerHeight || (typeof document !== 'undefined' ? document.documentElement.clientHeight : 800)
    const windowWidth = window.innerWidth || (typeof document !== 'undefined' ? document.documentElement.clientWidth : 1200)
    return (
      rect.top < windowHeight + 100 &&
      rect.bottom > -100 &&
      rect.left < windowWidth &&
      rect.right > 0
    )
  } catch {
    return true
  }
}

export function findPageTranslatableElements(
  root: Document | HTMLElement = typeof document !== 'undefined' ? document : (null as unknown as Document),
  targetLang: string = 'zh-CN',
): HTMLElement[] {
  if (!root || typeof root.querySelectorAll !== 'function') return []

  const baseSelector = [
    TRANSLATION_BLOCK_SELECTOR,
    'p',
    'blockquote',
    'article',
    'li',
    'dd',
    'h1',
    'h2',
    'h3',
    'h4',
    'h5',
    'h6',
    'div[dir="auto"]',
    'div[data-testid*="text" i]',
    'div[data-testid*="tweet" i]',
    'div[role="article"]',
  ].join(', ')

  const rawCandidates = Array.from(root.querySelectorAll<HTMLElement>(baseSelector))

  const bodyContainers = root.querySelectorAll<HTMLElement>(
    'article, [role="article"], main, .article, .post, .content, .entry-content',
  )
  bodyContainers.forEach((container) => {
    container.querySelectorAll<HTMLElement>('div').forEach((div) => {
      if (
        !div.querySelector('div, p, blockquote, ul, ol, table, header, nav, footer, h1, h2, h3, h4, h5, h6, dd') &&
        div.childNodes.length > 0
      ) {
        rawCandidates.push(div)
      }
    })
  })

  const results: HTMLElement[] = []
  const seen = new Set<HTMLElement>()

  for (let i = 0; i < rawCandidates.length; i++) {
    const el = rawCandidates[i]
    if (seen.has(el)) continue
    seen.add(el)

    if (!isEligibleParagraphElement(el)) {
      continue
    }

    const text = extractParagraphText(el)
    if (!shouldTranslateParagraph(el, text, targetLang)) {
      continue
    }

    results.push(el)
  }

  const resultSet = new Set(results)
  return results.filter((el) => {
    for (const other of resultSet) {
      if (other !== el && el.contains(other)) {
        return false
      }
    }
    return true
  })
}
