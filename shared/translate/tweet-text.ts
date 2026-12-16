/**
 * 遍历推文元素 DOM 树，提取推文纯文本内容（保留换行、空行、emoji alt 与链接文字）
 */
export function extractTweetText(element: HTMLElement): string {
  // 1. 优先使用渲染内核 innerText 提取，反映屏幕视觉排版与空行
  try {
    const clone = element.cloneNode(true) as HTMLElement
    clone.querySelectorAll(
      '[data-testid="tweet-text-show-more-link"], [data-testid="tweet-text-show-less-link"], [data-testid*="show-more"]',
    ).forEach((node) => node.remove())

    clone.querySelectorAll('img[alt]').forEach((img) => {
      const alt = img.getAttribute('alt')
      if (alt) {
        img.replaceWith(document.createTextNode(alt))
      }
    })

    const inner = clone.innerText
    if (typeof inner === 'string' && inner.includes('\n')) {
      return inner
        .replace(/[^\S\r\n]+/g, ' ')
        .replace(/[ \t]*\n[ \t]*/g, '\n')
        .replace(/\n{4,}/g, '\n\n\n')
        .trim()
    }
  } catch {
    // 降级使用节点遍历
  }

  // 2. 节点遍历法（兼容 jsdom 环境或 innerText 不可用场景）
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
      const testId = el.getAttribute('data-testid') || ''
      if (
        testId === 'tweet-text-show-more-link' ||
        testId === 'tweet-text-show-less-link' ||
        testId.includes('show-more')
      ) {
        return
      }

      const tag = el.tagName.toUpperCase()

      if (tag === 'BR') {
        chunks.push('\n')
        return
      }

      if (tag === 'IMG') {
        const alt = el.getAttribute('alt')
        if (alt) {
          chunks.push(alt)
        }
        return
      }

      const isBlock = !isRoot && (tag === 'DIV' || tag === 'P')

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

/** 简单字符串哈希函数，用于没有推文 ID 时生成缓存键 */
export function simpleTextHash(text: string): string {
  let hash = 0
  for (let i = 0; i < text.length; i += 1) {
    const char = text.charCodeAt(i)
    hash = ((hash << 5) - hash) + char
    hash |= 0
  }
  return Math.abs(hash).toString(36)
}

/** 生成推文的唯一缓存键（v5 版本前缀 + 内容哈希，避免推文/引用推文缓存串用） */
export function generateTweetCacheKey(
  text: string,
  tweetId?: string | null,
  engine: string = 'default',
  targetLang: string = 'zh-CN',
): string {
  const textHash = simpleTextHash(text)
  const idPart = tweetId ? `id_${tweetId}_h_${textHash}` : `h_${textHash}`
  return `v5_${idPart}_${engine}_${targetLang}`
}

/** 判断推文是否需要翻译（非目标语言返回 true，已是目标语言或无需翻译返回 false） */
export function shouldTranslateTweet(
  langAttr: string | null | undefined,
  text: string,
  targetLang: string = 'zh-CN',
): boolean {
  const trimmed = text.trim()
  if (!trimmed) return false

  const meaningfulText = trimmed
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/[@#][\w\u4e00-\u9fa5]+/g, '')
    .trim()

  if (!meaningfulText) return false

  const normalizedTarget = (targetLang || 'zh-CN').toLowerCase()
  const normalizedLang = langAttr ? langAttr.toLowerCase().trim() : ''

  if (normalizedTarget.startsWith('zh')) {
    const hasKanaOrHangul = /[\u3040-\u30ff\uac00-\ud7af]/.test(meaningfulText)
    if (hasKanaOrHangul) {
      return true
    }

    const chineseChars = meaningfulText.match(/[\u4e00-\u9fa5]/g) || []
    const visibleChars = meaningfulText.replace(/\s+/g, '')
    const chineseRatio = visibleChars.length > 0 ? chineseChars.length / visibleChars.length : 0

    if (normalizedLang.startsWith('zh')) {
      return false
    }

    if (chineseRatio >= 0.25 || /[\u4e00-\u9fa5]{4,}/.test(meaningfulText)) {
      return false
    }

    if (normalizedLang && !normalizedLang.startsWith('zh') && normalizedLang !== 'und') {
      return true
    }

    const hasForeignLetters = /[a-zA-Z\u00C0-\u024F\u0400-\u04FF\u0600-\u06FF]/.test(meaningfulText)
    if (hasForeignLetters && (chineseChars.length === 0 || chineseRatio < 0.25)) {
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

  return true
}

export function shouldAutoTranslateTweet(
  langAttr: string | null | undefined,
  text: string,
  targetLang: string = 'zh-CN',
): boolean {
  return shouldTranslateTweet(langAttr, text, targetLang)
}
