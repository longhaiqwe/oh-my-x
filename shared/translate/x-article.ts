import { simpleTextHash } from './tweet-text'
import { resolveEffectiveNativeLang, type PublicTranslateConfig } from './types'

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
  lang?: string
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
  'article:has([data-article-part="body"]):not([role="none"])',
]

const ARTICLE_TITLE_SELECTORS = [
  '[data-testid="twitter-article-title"]',
  '[data-testid="articleTitle"]',
  '[data-article-part="title"]',
]

const ARTICLE_BODY_SELECTORS = [
  '[data-testid="longformRichTextComponent"]',
  '[data-testid="twitterArticleRichTextView"]',
  '[data-article-part="body"]',
]

export type DetectedXArticleLang =
  | 'zh'
  | 'en'
  | 'ja'
  | 'ko'
  | 'es'
  | 'fr'
  | 'de'
  | 'pt'
  | 'it'
  | 'vi'
  | 'ru'
  | 'ar'
  | 'th'
  | 'other'

type ScoredLatinLang = 'en' | 'fr' | 'es' | 'de' | 'pt' | 'it'

const IGNORED_LANG_ATTRS = new Set(['und', 'zxx', 'qme', 'qht', 'qam', 'art', 'mul'])

const ENGLISH_FUNCTION_WORDS = new Set([
  'the', 'and', 'to', 'of', 'is', 'that', 'for', 'with', 'are', 'be',
  'this', 'it', 'from', 'you', 'we', 'can', 'not', 'or', 'by', 'have',
  'has', 'had', 'was', 'were', 'will', 'would', 'could', 'should', 'but', 'they',
  'their', 'your', 'our', 'about', 'how', 'what', 'when', 'where', 'while', 'which',
  'who', 'why', 'more', 'into', 'there', 'been', 'also', 'just', 'all', 'one',
  'out', 'its', 'than', 'then', 'them', 'some', 'only', 'very', 'even', 'because',
  'through', 'after', 'before', 'between', 'without', 'each', 'these', 'those', 'such', 'most',
  'many', 'much', 'make', 'like', 'work', 'here', 'other', 'being', 'does', 'did',
])

const SPANISH_FUNCTION_WORDS = new Set([
  'los', 'las', 'una', 'uno', 'unos', 'unas', 'del', 'por', 'para', 'con',
  'que', 'como', 'más', 'pero', 'sus', 'este', 'esta', 'estos', 'estas', 'ese',
  'esa', 'todo', 'todos', 'toda', 'todas', 'son', 'está', 'están', 'fue', 'ser',
  'tiene', 'tienen', 'hacer', 'puede', 'pueden', 'sobre', 'entre', 'hasta', 'desde', 'cuando',
  'donde', 'porque', 'también', 'muy', 'sin', 'nos', 'ellos', 'ellas', 'nosotros', 'hay',
  'sido', 'así', 'cada', 'otros', 'otras', 'otro', 'otra', 'mucho', 'después', 'antes',
  'ahora', 'aquí', 'hace', 'mejor', 'nuevo', 'nueva', 'trabajo', 'tiempo', 'forma', 'parte',
  'siempre', 'nunca', 'menos', 'aunque', 'mientras', 'según', 'hacia',
])

const FRENCH_FUNCTION_WORDS = new Set([
  'les', 'des', 'une', 'dans', 'pour', 'que', 'qui', 'est', 'sont', 'avec',
  'sur', 'pas', 'plus', 'vous', 'nous', 'mais', 'comme', 'tout', 'tous', 'cette',
  'ces', 'aux', 'par', 'être', 'avoir', 'fait', 'faire', 'aussi', 'très', 'elle',
  'ils', 'elles', 'leur', 'leurs', 'peut', 'même', 'sans', 'entre', 'après', 'avant',
  'donc', 'alors', 'encore', 'chez', 'dont', 'où', 'été', 'étaient', 'notre', 'votre',
  'peuvent', 'selon', 'chaque', 'autres', 'autre', 'sous', 'vers', 'depuis', 'toujours', 'jamais',
  'moins', 'bien', 'ici', 'comment',
])

const GERMAN_FUNCTION_WORDS = new Set([
  'der', 'die', 'das', 'und', 'den', 'dem', 'des', 'ein', 'eine', 'einer',
  'einem', 'einen', 'eines', 'ist', 'sind', 'war', 'waren', 'wird', 'werden', 'wurde',
  'nicht', 'mit', 'auf', 'für', 'von', 'aus', 'bei', 'nach', 'über', 'unter',
  'durch', 'gegen', 'ohne', 'auch', 'als', 'noch', 'nur', 'wie', 'aber', 'oder',
  'wenn', 'weil', 'dass', 'wir', 'ihr', 'sie', 'ich', 'uns', 'sich', 'kann',
  'können', 'muss', 'müssen', 'soll', 'sollte', 'haben', 'hat', 'hatte', 'mehr', 'sehr',
  'schon', 'immer', 'hier', 'dort', 'dies', 'diese', 'dieser', 'dieses', 'alle', 'alles',
  'viele', 'welche', 'zwischen', 'während', 'bevor', 'seit', 'bis', 'damit', 'jedoch', 'bereits',
  'einfach', 'beispiel', 'möglich', 'man', 'was',
])

const PORTUGUESE_FUNCTION_WORDS = new Set([
  'não', 'você', 'vocês', 'com', 'para', 'uma', 'mais', 'pelo', 'pela', 'também',
  'são', 'está', 'estão', 'isso', 'esse', 'essa', 'este', 'esta', 'como', 'mas',
  'por', 'dos', 'das', 'nos', 'nas', 'entre', 'sobre', 'quando', 'onde', 'porque',
  'muito', 'tudo', 'todos', 'fazer', 'pode', 'podem', 'ser', 'tem', 'foi', 'trabalho',
  'equipes',
])

const ITALIAN_FUNCTION_WORDS = new Set([
  'che', 'non', 'per', 'una', 'sono', 'della', 'delle', 'degli', 'nella', 'nelle',
  'anche', 'questo', 'questa', 'questi', 'queste', 'come', 'più', 'tutto', 'tutti', 'essere',
  'gli', 'nel', 'dalla', 'quindi', 'perché', 'quando', 'dove', 'molto', 'può', 'possono',
  'fare', 'lavoro', 'tempo', 'sempre', 'ogni', 'tra', 'fra', 'senza', 'prima', 'dopo',
])

const LATIN_FUNCTION_WORD_SETS: Record<ScoredLatinLang, Set<string>> = {
  en: ENGLISH_FUNCTION_WORDS,
  es: SPANISH_FUNCTION_WORDS,
  fr: FRENCH_FUNCTION_WORDS,
  de: GERMAN_FUNCTION_WORDS,
  pt: PORTUGUESE_FUNCTION_WORDS,
  it: ITALIAN_FUNCTION_WORDS,
}

const NON_LATIN_DETECTED_LANGS = new Set<DetectedXArticleLang>(['zh', 'ja', 'ko', 'ru', 'ar', 'th'])
const SCORED_LATIN_LANGS: readonly ScoredLatinLang[] = ['en', 'fr', 'es', 'de', 'pt', 'it']

function stripUrlsAndMentions(text: string): string {
  return text
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/[@#][\w\u4e00-\u9fff]+/g, ' ')
    .trim()
}

function countMatches(text: string, pattern: RegExp): number {
  return (text.match(pattern) || []).length
}

/** 将 BCP-47 语言代码归一化为主语言族（例如 'zh-CN' -> 'zh'，'en_US' -> 'en'） */
export function normalizeLanguageFamily(lang: string | null | undefined): string {
  const normalized = (lang || '').trim().toLowerCase()
  if (!normalized) return ''
  return normalized.split(/[-_]/)[0] || ''
}

function normalizeExplicitLangAttr(lang: string | null | undefined): string | undefined {
  const raw = (lang || '').trim().toLowerCase()
  if (!raw) return undefined
  const family = normalizeLanguageFamily(raw)
  if (!family || IGNORED_LANG_ATTRS.has(family)) return undefined
  return raw
}

/**
 * 识别提取出的 X 长文主要语种。
 * 无有效正文（纯图、纯代码、纯数字标点）时返回 null。
 */
export function detectXArticleLanguage(
  article: Pick<XArticleDocument, 'title' | 'blocks'> & { lang?: string },
): DetectedXArticleLang | null {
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

  const rawText = stripUrlsAndMentions(parts.join(' '))
  if (!rawText) return null

  const hanChars = countMatches(rawText, /[\u4E00-\u9FFF\u3400-\u4DBF]/g)
  const kanaChars = countMatches(rawText, /[\u3040-\u309F\u30A0-\u30FF\u31F0-\u31FF]/g)
  const hangulChars = countMatches(rawText, /[\uAC00-\uD7AF\u1100-\u11FF\u3130-\u318F]/g)
  const asciiLatin = countMatches(rawText, /[A-Za-z]/g)
  const extendedLatin = countMatches(rawText, /[\u00C0-\u024F\u1E00-\u1EFF]/g)
  const cyrillic = countMatches(rawText, /[\u0400-\u04FF]/g)
  const arabic = countMatches(rawText, /[\u0600-\u06FF]/g)
  const thai = countMatches(rawText, /[\u0E00-\u0E7F]/g)
  const otherScripts = countMatches(rawText, /[\u0370-\u03FF\u0530-\u05FF\u0900-\u0DFF\u0E80-\u109F]/g)

  const totalLetters = hanChars + kanaChars + hangulChars + asciiLatin + extendedLatin + cyrillic + arabic + thai + otherScripts
  if (totalLetters < 4) return null

  // 1. 非拉丁脚本优先判定
  if (kanaChars >= 2 && kanaChars / totalLetters >= 0.05 && kanaChars / (kanaChars + hanChars) >= 0.1) {
    return 'ja'
  }
  if (hangulChars >= 2 && hangulChars / totalLetters >= 0.15) {
    return 'ko'
  }
  if (
    (hanChars >= 4 && hanChars / totalLetters >= 0.15)
    || (hanChars >= 2 && hanChars / totalLetters >= 0.35)
  ) {
    return 'zh'
  }
  if (cyrillic / totalLetters >= 0.2) {
    return 'ru'
  }
  if (arabic / totalLetters >= 0.2) {
    return 'ar'
  }
  if (thai / totalLetters >= 0.2) {
    return 'th'
  }
  if (otherScripts / totalLetters >= 0.2) {
    return 'other'
  }

  // 2. 拉丁语系判定
  const latinTotal = asciiLatin + extendedLatin
  if (latinTotal === 0 || latinTotal / totalLetters < 0.5) {
    return 'other'
  }

  const vietnameseChars = countMatches(
    rawText,
    /[\u1EA0-\u1EF9\u0102\u0103\u0110\u0111\u01A0\u01A1\u01AF\u01B0]/g,
  )
  if (vietnameseChars >= 2 && vietnameseChars / latinTotal >= 0.02) {
    return 'vi'
  }

  const lowerText = rawText.toLowerCase()
  const latinWords = lowerText.match(/\p{Script=Latin}+/gu) || []
  const extendedRatio = extendedLatin / latinTotal
  const explicitFamily = normalizeLanguageFamily(normalizeExplicitLangAttr(article.lang))

  const scores: Record<ScoredLatinLang, number> = {
    en: 0,
    fr: 0,
    es: 0,
    de: 0,
    pt: 0,
    it: 0,
  }

  for (const word of latinWords) {
    if (word.length < 2) continue
    for (const lang of SCORED_LATIN_LANGS) {
      if (lang === 'en' && extendedRatio > 0.04) continue
      if (LATIN_FUNCTION_WORD_SETS[lang].has(word)) {
        scores[lang] += 1
      }
    }
  }

  // 语种强特征字符与常见词法加分
  scores.es += countMatches(lowerText, /[ñ¿¡]/g) * 3
  scores.es += countMatches(lowerText, /[áíóú]/g) * 0.5
  scores.fr += countMatches(rawText, /\b(?:l|d|qu|n|c|j|s|m|t)['’]\p{Script=Latin}/giu) * 3
  scores.fr += countMatches(lowerText, /[éèêëçàùôîûœ]/g) * 0.5
  scores.de += countMatches(lowerText, /ß/g) * 3
  scores.de += countMatches(lowerText, /[äöü]/g) * 1.5
  scores.pt += countMatches(lowerText, /[ãõ]/g) * 3

  let bestScore = 0
  let tied: ScoredLatinLang[] = []
  for (const lang of SCORED_LATIN_LANGS) {
    const score = scores[lang]
    if (score > bestScore) {
      bestScore = score
      tied = [lang]
    } else if (score > 0 && score === bestScore) {
      tied.push(lang)
    }
  }

  if (bestScore > 0) {
    if (explicitFamily && tied.includes(explicitFamily as ScoredLatinLang)) {
      return explicitFamily as ScoredLatinLang
    }
    if (extendedLatin === 0 && tied.includes('en')) {
      return 'en'
    }
    return tied[0]
  }

  if (explicitFamily && SCORED_LATIN_LANGS.includes(explicitFamily as ScoredLatinLang)) {
    return explicitFamily as ScoredLatinLang
  }
  if (extendedRatio > 0.04) {
    return 'other'
  }
  if (latinWords.filter((w) => w.length >= 2).length >= 12) {
    return 'other'
  }
  if (asciiLatin >= 4) {
    return 'en'
  }
  return 'other'
}

/** 判断提取出的 X 长文是否以英文为主体（兼容既有调用） */
export function isEnglishXArticle(
  article: Pick<XArticleDocument, 'title' | 'blocks'> & { lang?: string },
): boolean {
  return detectXArticleLanguage(article) === 'en'
}

/** 判断提取出的 X 长文是否属于指定语言（按主语言族比较） */
export function isXArticleInLanguage(
  article: Pick<XArticleDocument, 'title' | 'blocks'> & { lang?: string },
  lang: string,
): boolean {
  const targetFamily = normalizeLanguageFamily(lang)
  if (!targetFamily) return false
  return detectXArticleLanguage(article) === targetFamily
}

/** 非母语且有可识别正文的长文显示「左右对照」入口 */
export function shouldShowXArticleStudio(
  article: Pick<XArticleDocument, 'title' | 'blocks'> & { lang?: string },
  nativeLang: string,
): boolean {
  const detected = detectXArticleLanguage(article)
  if (!detected) return false
  const nativeFamily = normalizeLanguageFamily(nativeLang)
  if (!nativeFamily) return false
  return detected !== nativeFamily
}

/** 计算打开长文工作台时的目标翻译语言：默认用 targetLang；若正文已是 targetLang 则回退到母语 */
export function resolveXArticleStudioTargetLang(
  article: Pick<XArticleDocument, 'title' | 'blocks'> & { lang?: string },
  config: Pick<PublicTranslateConfig, 'nativeLang' | 'targetLang'>,
): string {
  const targetLang = config.targetLang || 'zh-CN'
  if (isXArticleInLanguage(article, targetLang)) {
    return resolveEffectiveNativeLang(config)
  }
  return targetLang
}

function isXArticleBlockTranslatable(
  text: string,
  targetLang: string,
  articleLang: DetectedXArticleLang | null,
): boolean {
  const meaningful = stripUrlsAndMentions(text)
  if (!meaningful || !/\p{L}/u.test(meaningful)) return false

  const targetFamily = normalizeLanguageFamily(targetLang || 'zh-CN')
  const hanChars = countMatches(meaningful, /[\u4E00-\u9FFF\u3400-\u4DBF]/g)
  const kanaChars = countMatches(meaningful, /[\u3040-\u309F\u30A0-\u30FF\u31F0-\u31FF]/g)
  const hangulChars = countMatches(meaningful, /[\uAC00-\uD7AF\u1100-\u11FF\u3130-\u318F]/g)
  const letterCount = countMatches(meaningful, /\p{L}/gu)

  if (targetFamily === 'zh') {
    if (articleLang === 'ja') return true
    if (kanaChars > 0 || hangulChars > 0) return true
    const visibleChars = meaningful.replace(/\s+/g, '')
    const hanRatio = visibleChars.length > 0 ? hanChars / visibleChars.length : 0
    if (hanRatio >= 0.25 || /[\u4E00-\u9FFF\u3400-\u4DBF]{4,}/.test(meaningful)) {
      return false
    }
    return true
  }

  if (targetFamily === 'ja') {
    const isJapaneseBlock = letterCount > 0
      && kanaChars >= 2
      && kanaChars / letterCount >= 0.05
      && kanaChars / (kanaChars + hanChars) >= 0.1
    return !isJapaneseBlock
  }

  if (targetFamily === 'ko') {
    const isKoreanBlock = letterCount > 0 && hangulChars >= 2 && hangulChars / letterCount >= 0.15
    return !isKoreanBlock
  }

  if (targetFamily === 'en' || targetFamily === 'es' || targetFamily === 'fr' || targetFamily === 'de') {
    if (articleLang === targetFamily) return false
    if (targetFamily === 'en' && articleLang && NON_LATIN_DETECTED_LANGS.has(articleLang)) {
      if (!/[^\x00-\x7F]/.test(meaningful)) {
        return false
      }
    }
    return true
  }

  return true
}

/** 从 URL 提取稳定的 X 长文 ID；无法提取时结合标题与首段生成哈希 */
export function extractXArticleId(url: string, title: string, fallbackText = ''): string {
  const statusMatch = url.match(/\/status\/(\d+)/i)
  if (statusMatch?.[1]) {
    return `status_${statusMatch[1]}`
  }
  const articleMatch = url.match(/\/articles?\/(\d+)/i)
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

  return doc.querySelector('[data-app-frame] main article:has(h1):has(p):not([role="none"])')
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
      || el.classList.contains('xf-article-top-stats')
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

function extractAuthorInfo(
  root: HTMLElement,
  doc: Document,
  pageUrl?: string,
): { authorName: string; authorHandle: string } {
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

  let pathname = doc.defaultView?.location?.pathname || ''
  if (pageUrl) {
    try {
      pathname = new URL(pageUrl, 'https://x.com').pathname
    } catch {
      // fallback to location pathname
    }
  }
  const urlMatch = pathname.match(/^\/([A-Za-z0-9_]+)\/(?:status|articles?)\//)
  const rawHandle = urlMatch?.[1] || ''
  const authorHandle = rawHandle ? `@${rawHandle}` : ''
  let authorName = ''
  if (rawHandle && scope) {
    const profileLinks = Array.from(scope.querySelectorAll<HTMLAnchorElement>(`a[href="/${rawHandle}" i]`))
    for (const link of profileLinks) {
      const candidate = extractInlineText(link)
        .split('\n')
        .map((line) => line.trim())
        .find((line) => line && !line.startsWith('@') && line !== '·')
      if (candidate) {
        authorName = candidate
        break
      }
    }
  }
  return {
    authorName,
    authorHandle,
  }
}

function extractCoverImage(root: HTMLElement, bodyContainer: HTMLElement | null): string | undefined {
  const explicitCover = root.querySelector<HTMLImageElement>(
    '[data-testid="articleCoverImage"] img, [data-testid="twitterArticleCoverImage"] img, [data-article-part="cover"] img',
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
    || root.querySelector<HTMLElement>('h1')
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

  const resolvedUrl = pageUrl || doc.defaultView?.location?.href || ''
  const coverImageUrl = extractCoverImage(root, bodyContainer)
  const { authorName, authorHandle } = extractAuthorInfo(root, doc, resolvedUrl)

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
    blocks.push({
      id: `block-${blockIndex++}`,
      type,
      text: normalized,
      sourceHash: simpleTextHash(normalized),
      translatable: false,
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
        || child.classList.contains('dualfeed-inline-translation')
        || child.classList.contains('xf-article-top-stats')
      ) {
        continue
      }

      const articlePart = child.getAttribute('data-article-part')
      if (articlePart === 'byline' || articlePart === 'cover') {
        continue
      }
      if (child.matches('[role="article"][data-href*="/status/"]')) {
        continue
      }

      const tag = child.tagName.toUpperCase()
      if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT' || tag === 'BUTTON' || tag === 'HR') {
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

  const explicitLang = normalizeExplicitLangAttr(
    titleEl?.getAttribute('lang')
    || bodyContainer.getAttribute('lang')
    || root.getAttribute('lang'),
  )
  const articleLang = detectXArticleLanguage({ title, blocks, lang: explicitLang })
  for (const block of blocks) {
    if (block.type !== 'code' && block.type !== 'image') {
      block.translatable = isXArticleBlockTranslatable(block.text, targetLang, articleLang)
    }
  }

  const firstText = blocks.find((block) => block.text)?.text || ''
  const articleId = extractXArticleId(resolvedUrl, title, firstText)
  const titleTranslatable = Boolean(title) && isXArticleBlockTranslatable(title, targetLang, articleLang)

  return {
    articleId,
    url: resolvedUrl,
    title,
    titleHash: simpleTextHash(title),
    titleTranslatable,
    authorName,
    authorHandle,
    ...(explicitLang ? { lang: explicitLang } : {}),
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
      const targetLine = targetText.startsWith(prefix) || targetText.startsWith(prefix.trim() + ' ')
        ? targetText
        : `${prefix}${targetText}`
      if (mode === 'bilingual' && !isSameAsSource) {
        lines.push(`${prefix}${block.text}`)
        lines.push(`  ${targetLine}`)
      } else {
        lines.push(targetLine)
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
