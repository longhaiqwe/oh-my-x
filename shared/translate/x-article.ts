import { simpleTextHash, shouldTranslateTweet } from './tweet-text'

export type XArticleBlockType =
  | 'h1'
  | 'h2'
  | 'h3'
  | 'paragraph'
  | 'quote'
  | 'list-item'
  | 'code'
  | 'image'

export interface XArticleBlock {
  id: string
  type: XArticleBlockType
  text: string
  sourceHash: string
  translatable: boolean
  listPrefix?: string
  imageUrl?: string
  imageAlt?: string
}

export interface XArticleDocument {
  articleId: string
  url: string
  title: string
  titleHash: string
  titleTranslatable: boolean
  authorName: string
  authorHandle: string
  coverImageUrl?: string
  blocks: XArticleBlock[]
  rootElement: HTMLElement
}

export type XArticleExportMode = 'translation-only' | 'bilingual'

export interface XArticleTranslationMap {
  translatedTitle: string
  blocks: Record<string, string>
}

const ARTICLE_ROOT_SELECTORS = [
  '[data-testid="twitterArticleReadView"]',
  '[data-testid="twitterArticleRichTextView"]',
  '[data-testid="longformRichTextComponent"]',
]

const ARTICLE_TITLE_SELECTORS = [
  '[data-testid="twitter-article-title"]',
  '[data-testid="articleTitle"]',
]

const ARTICLE_BODY_SELECTORS = [
  '[data-testid="longformRichTextComponent"]',
  '[data-testid="twitterArticleRichTextView"]',
]

const ENGLISH_FUNCTION_WORDS = new Set([
  'the', 'and', 'to', 'of', 'in', 'is', 'that', 'for', 'with', 'on',
  'are', 'as', 'be', 'this', 'it', 'from', 'you', 'we', 'can', 'not',
  'or', 'by', 'at', 'an', 'have', 'has', 'was', 'will', 'but', 'they',
  'their', 'your', 'our', 'about', 'how', 'what', 'when', 'more', 'into',
])

/**
 * 判断提取出的 X 长文是否以英文为主体。
 * 排除纯中文、夹杂英文术语的中文文章，以及日/韩/法/德/西/俄等非英文文章。
 */
export function isEnglishXArticle(
  article: Pick<XArticleDocument, 'title' | 'blocks'>,
): boolean {
  const parts: string[] = []
  if (article.title.trim()) {
    parts.push(article.title)
  }
  for (const block of article.blocks) {
    if (block.type === 'code' || block.type === 'image') continue
    if (block.text.trim()) {
      parts.push(block.text)
    }
  }

  const rawText = parts
    .join(' ')
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/[@#][\w\u4e00-\u9fff]+/g, ' ')
    .trim()

  if (!rawText) return false

  const asciiLetters = (rawText.match(/[A-Za-z]/g) || []).length
  const extendedLatin = (rawText.match(/[\u00C0-\u024F]/g) || []).length
  const cjkChars = (rawText.match(/[\u4E00-\u9FFF]/g) || []).length
  const kanaOrHangul = (rawText.match(/[\u3040-\u30FF\uAC00-\uD7AF]/g) || []).length
  const otherScripts = (rawText.match(/[\u0370-\u052F\u0590-\u06FF\u0E00-\u0E7F]/g) || []).length

  const totalLetters = asciiLetters + extendedLatin + cjkChars + kanaOrHangul + otherScripts
  if (totalLetters === 0) return false

  const englishWords = rawText.match(/\b[A-Za-z]{2,}\b/g) || []
  if (asciiLetters < 20 || englishWords.length < 4) return false

  // 排除日/韩/俄/阿等其他语种
  if (kanaOrHangul / totalLetters >= 0.03 || otherScripts / totalLetters >= 0.05) {
    return false
  }
  // 排除中文为主但夹带英文术语的长文
  if (cjkChars / totalLetters >= 0.15) {
    return false
  }
  // 排除法/德/西/葡等大量使用重音变音符号的拉丁语系文章
  const latinTotal = asciiLetters + extendedLatin
  if (latinTotal > 0 && extendedLatin / latinTotal > 0.04) {
    return false
  }
  if (asciiLetters / totalLetters < 0.75) {
    return false
  }

  // 较长文本校验至少出现英文常见功能词，避免拼音或无重音其他拉丁语误判
  if (englishWords.length >= 12) {
    const hasFunctionWord = englishWords.some((word) => ENGLISH_FUNCTION_WORDS.has(word.toLowerCase()))
    if (!hasFunctionWord) return false
  }

  return true
}

/** 从 URL 提取稳定的 X 长文 ID；无法提取时结合标题与首段生成哈希 */
export function extractXArticleId(url: string, title: string, fallbackText = ''): string {
  const statusMatch = url.match(/\/status\/(\d+)/i)
  if (statusMatch?.[1]) {
    return `status_${statusMatch[1]}`
  }
  const articleMatch = url.match(/\/articles\/(\d+)/i)
  if (articleMatch?.[1]) {
    return `article_${articleMatch[1]}`
  }
  return `hash_${simpleTextHash(`${title.trim()}|${fallbackText.trim().slice(0, 200)}`)}`
}

/** 在当前页面查找 X 长文阅读视图根节点 */
export function findXArticleRoot(doc: Document = document): HTMLElement | null {
  for (const selector of ARTICLE_ROOT_SELECTORS) {
    const el = doc.querySelector<HTMLElement>(selector)
    if (el) {
      return el
    }
  }

  const titleEl = doc.querySelector<HTMLElement>(ARTICLE_TITLE_SELECTORS.join(', '))
  if (titleEl) {
    return titleEl.closest<HTMLElement>('article') || titleEl.parentElement
  }

  return null
}

function extractInlineText(element: HTMLElement): string {
  const chunks: string[] = []

  function walk(node: Node) {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = (node.nodeValue || '').replace(/\r\n?/g, '\n')
      if (text) {
        chunks.push(text)
      }
      return
    }

    if (node.nodeType !== Node.ELEMENT_NODE) {
      return
    }

    const el = node as HTMLElement
    if (
      el.classList.contains('dualfeed-article-entry')
      || el.classList.contains('dualfeed-article-studio')
      || el.classList.contains('x-immersive-tweet-container')
      || el.classList.contains('immersive-paragraph-container')
      || el.classList.contains('dualfeed-inline-translation')
    ) {
      return
    }

    const tag = el.tagName.toUpperCase()
    if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT' || tag === 'SVG') {
      return
    }

    if (tag === 'BR') {
      chunks.push('\n')
      return
    }

    if (tag === 'IMG') {
      const alt = el.getAttribute('alt') || ''
      const src = el.getAttribute('src') || ''
      if (alt && (src.includes('emoji') || alt.length <= 4)) {
        chunks.push(alt)
      }
      return
    }

    for (let i = 0; i < el.childNodes.length; i += 1) {
      walk(el.childNodes[i])
    }
  }

  walk(element)

  return chunks
    .join('')
    .replace(/[^\S\n]+/g, ' ')
    .replace(/[ \t]*\n[ \t]*/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function isArticleContentImage(img: HTMLImageElement): boolean {
  const src = img.getAttribute('src') || img.src || ''
  if (!src) return false
  if (/profile_images|emoji|hashflags|abs-0\.twimg\.com\/emoji/i.test(src)) {
    return false
  }
  const width = Number(img.getAttribute('width') || img.naturalWidth || 0)
  const height = Number(img.getAttribute('height') || img.naturalHeight || 0)
  if ((width > 0 && width < 48) || (height > 0 && height < 48)) {
    return false
  }
  return true
}

function detectHeadingLevel(el: HTMLElement): 'h1' | 'h2' | 'h3' | null {
  const tag = el.tagName.toUpperCase()
  if (tag === 'H1') return 'h1'
  if (tag === 'H2') return 'h2'
  if (tag === 'H3') return 'h3'

  const className = typeof el.className === 'string' ? el.className : ''
  if (/header-one|longform-header-one/i.test(className)) return 'h1'
  if (/header-two|longform-header-two/i.test(className)) return 'h2'
  if (/header-three|longform-header-three/i.test(className)) return 'h3'

  return null
}

function extractAuthorInfo(root: HTMLElement, doc: Document): { authorName: string; authorHandle: string } {
  const scope = root.closest<HTMLElement>('article') || root.parentElement || doc.body
  const userNameEl = scope?.querySelector<HTMLElement>('[data-testid="User-Name"]')
  if (userNameEl) {
    const raw = extractInlineText(userNameEl)
    const handleMatch = raw.match(/@[A-Za-z0-9_]+/)
    const authorHandle = handleMatch ? handleMatch[0] : ''
    const authorName = raw
      .split('\n')
      .map((line) => line.trim())
      .find((line) => line && !line.startsWith('@') && line !== '·') || ''
    return { authorName, authorHandle }
  }

  const urlMatch = (doc.defaultView?.location?.pathname || '').match(/^\/([A-Za-z0-9_]+)\/status\//)
  return {
    authorName: '',
    authorHandle: urlMatch?.[1] ? `@${urlMatch[1]}` : '',
  }
}

function extractCoverImage(root: HTMLElement, bodyContainer: HTMLElement | null): string | undefined {
  const explicitCover = root.querySelector<HTMLImageElement>(
    '[data-testid="articleCoverImage"] img, [data-testid="twitterArticleCoverImage"] img',
  )
  if (explicitCover && isArticleContentImage(explicitCover)) {
    return explicitCover.src || explicitCover.getAttribute('src') || undefined
  }

  const images = Array.from(root.querySelectorAll<HTMLImageElement>('img'))
  for (const img of images) {
    if (bodyContainer && bodyContainer.contains(img)) {
      continue
    }
    if (isArticleContentImage(img)) {
      return img.src || img.getAttribute('src') || undefined
    }
  }
  return undefined
}

/** 将 X 长文正文容器解析为有序结构化内容块（标题、段落、引用、列表、代码、配图） */
export function extractXArticleDocument(
  doc: Document = document,
  targetLang: string = 'zh-CN',
  pageUrl?: string,
): XArticleDocument | null {
  const root = findXArticleRoot(doc)
  if (!root) {
    return null
  }

  const titleEl = root.querySelector<HTMLElement>(ARTICLE_TITLE_SELECTORS.join(', '))
    || doc.querySelector<HTMLElement>(ARTICLE_TITLE_SELECTORS.join(', '))
  const title = titleEl ? extractInlineText(titleEl) : ''

  let bodyContainer: HTMLElement | null = null
  for (const selector of ARTICLE_BODY_SELECTORS) {
    const found = root.matches(selector) ? root : root.querySelector<HTMLElement>(selector)
    if (found) {
      bodyContainer = found
      break
    }
  }
  if (!bodyContainer) {
    bodyContainer = root
  }

  const coverImageUrl = extractCoverImage(root, bodyContainer)
  const { authorName, authorHandle } = extractAuthorInfo(root, doc)

  const blocks: XArticleBlock[] = []
  const seenImages = new Set<string>(coverImageUrl ? [coverImageUrl] : [])
  let blockIndex = 0

  const pushTextBlock = (
    type: Exclude<XArticleBlockType, 'image'>,
    text: string,
    listPrefix?: string,
  ) => {
    const normalized = text.trim()
    if (!normalized) return
    const isCode = type === 'code'
    const translatable = !isCode && shouldTranslateTweet(null, normalized, targetLang)
    blocks.push({
      id: `block-${blockIndex++}`,
      type,
      text: normalized,
      sourceHash: simpleTextHash(normalized),
      translatable,
      ...(listPrefix ? { listPrefix } : {}),
    })
  }

  const pushImageBlock = (img: HTMLImageElement) => {
    if (!isArticleContentImage(img)) return
    const src = img.src || img.getAttribute('src') || ''
    if (!src || seenImages.has(src)) return
    seenImages.add(src)
    blocks.push({
      id: `block-${blockIndex++}`,
      type: 'image',
      text: '',
      sourceHash: simpleTextHash(src),
      translatable: false,
      imageUrl: src,
      imageAlt: img.getAttribute('alt') || '',
    })
  }

  const visited = new Set<HTMLElement>()

  function collectBlocks(container: HTMLElement) {
    const children = Array.from(container.children) as HTMLElement[]
    if (children.length === 0) {
      const text = extractInlineText(container)
      if (text && container !== titleEl) {
        pushTextBlock('paragraph', text)
      }
      return
    }

    let orderedIndex = 0

    for (const child of children) {
      if (visited.has(child)) continue
      if (titleEl && (child === titleEl || child.contains(titleEl))) {
        if (child !== titleEl) {
          collectBlocks(child)
        }
        continue
      }
      if (
        child.classList.contains('dualfeed-article-entry')
        || child.classList.contains('dualfeed-article-studio')
        || child.classList.contains('x-immersive-tweet-container')
        || child.classList.contains('immersive-paragraph-container')
      ) {
        continue
      }

      const tag = child.tagName.toUpperCase()
      if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT' || tag === 'BUTTON') {
        continue
      }

      if (tag === 'PRE' || child.getAttribute('data-testid') === 'markdown-code-block') {
        visited.add(child)
        const codeEl = child.querySelector('code') || child
        const codeText = (codeEl.textContent || '').replace(/\r\n?/g, '\n').trim()
        if (codeText) {
          pushTextBlock('code', codeText)
        }
        continue
      }

      const heading = detectHeadingLevel(child)
      if (heading) {
        visited.add(child)
        pushTextBlock(heading, extractInlineText(child))
        continue
      }

      if (tag === 'BLOCKQUOTE') {
        visited.add(child)
        pushTextBlock('quote', extractInlineText(child))
        continue
      }

      if (tag === 'UL' || tag === 'OL') {
        visited.add(child)
        const items = Array.from(child.querySelectorAll<HTMLElement>(':scope > li'))
        items.forEach((li, idx) => {
          visited.add(li)
          const prefix = tag === 'OL' ? `${idx + 1}. ` : '- '
          pushTextBlock('list-item', extractInlineText(li), prefix)
        })
        continue
      }

      if (tag === 'LI') {
        visited.add(child)
        const parentTag = child.parentElement?.tagName.toUpperCase()
        orderedIndex += 1
        const prefix = parentTag === 'OL' ? `${orderedIndex}. ` : '- '
        pushTextBlock('list-item', extractInlineText(child), prefix)
        continue
      }

      if (tag === 'IMG') {
        visited.add(child)
        pushImageBlock(child as HTMLImageElement)
        continue
      }
      if (tag === 'FIGURE') {
        visited.add(child)
        child.querySelectorAll<HTMLImageElement>('img').forEach(pushImageBlock)
        const caption = child.querySelector<HTMLElement>('figcaption')
        if (caption) {
          pushTextBlock('paragraph', extractInlineText(caption))
        }
        continue
      }

      const isDraftBlock = child.getAttribute('data-block') === 'true'
        || child.classList.contains('public-DraftStyleDefault-block')
      if (tag === 'P' || isDraftBlock) {
        visited.add(child)
        const nestedImgs = Array.from(child.querySelectorAll<HTMLImageElement>('img')).filter(isArticleContentImage)
        const text = extractInlineText(child)
        if (text) {
          const innerHeading = detectHeadingLevel(child)
          pushTextBlock(innerHeading || 'paragraph', text)
        }
        nestedImgs.forEach(pushImageBlock)
        continue
      }

      const hasNestedStructure = Boolean(
        child.querySelector(
          'h1, h2, h3, p, ul, ol, li, blockquote, pre, figure, [data-block="true"], [data-testid="markdown-code-block"], [data-testid="tweetPhoto"]',
        ),
      )
      if (hasNestedStructure) {
        collectBlocks(child)
        continue
      }

      const nestedImgs = Array.from(child.querySelectorAll<HTMLImageElement>('img')).filter(isArticleContentImage)
      const text = extractInlineText(child)
      if (text) {
        pushTextBlock('paragraph', text)
      }
      nestedImgs.forEach(pushImageBlock)
    }
  }

  collectBlocks(bodyContainer)

  if (!title && blocks.length === 0) {
    return null
  }

  const resolvedUrl = pageUrl || doc.defaultView?.location?.href || ''
  const firstText = blocks.find((block) => block.text)?.text || ''
  const articleId = extractXArticleId(resolvedUrl, title, firstText)
  const titleTranslatable = Boolean(title) && shouldTranslateTweet(null, title, targetLang)

  return {
    articleId,
    url: resolvedUrl,
    title,
    titleHash: simpleTextHash(title),
    titleTranslatable,
    authorName,
    authorHandle,
    coverImageUrl,
    blocks,
    rootElement: root,
  }
}

/** 将长文原文与译文组装为 Markdown 文档（支持仅译文 / 双语对照） */
export function buildXArticleMarkdown(
  article: Pick<
    XArticleDocument,
    'title' | 'authorName' | 'authorHandle' | 'url' | 'coverImageUrl' | 'blocks'
  >,
  translations: XArticleTranslationMap,
  mode: XArticleExportMode,
): string {
  const lines: string[] = []
  const translatedTitle = translations.translatedTitle.trim()
  const displayTitle = translatedTitle || article.title || 'X 长文译文'

  lines.push(`# ${displayTitle}`)
  if (mode === 'bilingual' && article.title && translatedTitle && translatedTitle !== article.title) {
    lines.push('')
    lines.push(`> 原文标题：${article.title}`)
  }

  const metaParts: string[] = []
  if (article.authorName || article.authorHandle) {
    const authorLabel = [article.authorName, article.authorHandle].filter(Boolean).join(' ')
    metaParts.push(`作者：${authorLabel}`)
  }
  if (article.url) {
    metaParts.push(`原文链接：${article.url}`)
  }
  if (metaParts.length > 0) {
    lines.push('')
    metaParts.forEach((part) => lines.push(`> ${part}`))
  }

  if (article.coverImageUrl) {
    lines.push('')
    lines.push(`![](${article.coverImageUrl})`)
  }

  for (const block of article.blocks) {
    if (block.type === 'image' && block.imageUrl) {
      lines.push('')
      lines.push(`![](${block.imageUrl})`)
      continue
    }

    if (block.type === 'code') {
      lines.push('')
      lines.push('```')
      lines.push(block.text)
      lines.push('```')
      continue
    }

    const translated = (translations.blocks[block.id] ?? '').trim()
    const targetText = translated || block.text
    const isSameAsSource = !translated || translated === block.text.trim()

    lines.push('')

    if (block.type === 'h1' || block.type === 'h2' || block.type === 'h3') {
      const hashes = block.type === 'h1' ? '##' : block.type === 'h2' ? '##' : '###'
      if (mode === 'bilingual' && !isSameAsSource) {
        lines.push(`${hashes} ${targetText}`)
        lines.push('')
        lines.push(`*${block.text}*`)
      } else {
        lines.push(`${hashes} ${targetText}`)
      }
      continue
    }

    if (block.type === 'quote') {
      if (mode === 'bilingual' && !isSameAsSource) {
        lines.push(formatBlockquote(block.text))
        lines.push('')
        lines.push(formatBlockquote(targetText))
      } else {
        lines.push(formatBlockquote(targetText))
      }
      continue
    }

    if (block.type === 'list-item') {
      const prefix = block.listPrefix || '- '
      if (mode === 'bilingual' && !isSameAsSource) {
        lines.push(`${prefix}${block.text}`)
        lines.push(`  ${targetText}`)
      } else {
        lines.push(`${prefix}${targetText}`)
      }
      continue
    }

    if (mode === 'bilingual' && !isSameAsSource) {
      lines.push(block.text)
      lines.push('')
      lines.push(targetText)
    } else {
      lines.push(targetText)
    }
  }

  return `${lines.join('\n').replace(/\n{3,}/g, '\n\n').trim()}\n`
}

function formatBlockquote(text: string): string {
  return text
    .split('\n')
    .map((line) => `> ${line}`)
    .join('\n')
}

/** 生成安全的本地下载文件名（.md） */
export function buildXArticleFilename(
  title: string,
  mode: XArticleExportMode,
): string {
  const cleanTitle = (title || 'x-article')
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60) || 'x-article'

  const suffix = mode === 'bilingual' ? '双语对照' : '译文'
  return `${cleanTitle}-${suffix}.md`
}
