/** 引用和代码格式内容先按整块判断，避免内部行节点被当作正文。 */
export const TRANSLATION_BLOCK_SELECTOR = [
  'blockquote', 'pre', '.code-block', '.codeBlock',
  '[data-type="codeBlock"]', '[data-node-type="codeBlock"]',
  '[data-testid="code-block"]', '[data-testid="markdown-code-block"]',
].join(', ')

const BLOCK_NOISE_SELECTOR = [
  'button', 'script', 'style', 'svg', 'textarea', 'input',
  '[aria-hidden="true"]', '.dualfeed-inline-translation',
  '.immersive-paragraph-container', '.x-immersive-tweet-container',
].join(', ')

export function extractTranslationBlockText(element: HTMLElement): string {
  const chunks: string[] = []
  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      chunks.push(node.nodeValue || '')
      return
    }
    if (!(node instanceof HTMLElement) || node.matches(BLOCK_NOISE_SELECTOR)) return
    if (node.tagName === 'BR') {
      chunks.push('\n')
      return
    }
    const isLine = /^(P|DIV|LI|BLOCKQUOTE|H[1-6])$/.test(node.tagName) || node.classList.contains('line')
    if (isLine && !node.hasChildNodes()) {
      chunks.push('\n')
      return
    }
    if (isLine && chunks.length && !chunks[chunks.length - 1].endsWith('\n')) chunks.push('\n')
    node.childNodes.forEach(walk)
    if (isLine && chunks.length && !chunks[chunks.length - 1].endsWith('\n')) chunks.push('\n')
  }
  walk(element)
  return chunks.join('').replace(/\r\n?/g, '\n').replace(/\n{4,}/g, '\n\n\n').trim()
}

function hasProgrammingLanguage(element: HTMLElement): boolean {
  const nodes = [element, ...element.querySelectorAll<HTMLElement>(
    'code, [data-language], [data-lang], [class*="language-"], [class*="lang-"]',
  )]
  return nodes.some((node) => {
    const className = typeof node.className === 'string' ? node.className : ''
    const language = node.getAttribute('data-language') || node.getAttribute('data-lang') ||
      className.match(/(?:^|\s)(?:language|lang)-([\w+-]+)/)?.[1]
    return Boolean(language && !/^(text|txt|plain|plaintext|markdown|md|mdx|prompt|none)$/i.test(language))
  })
}

function looksLikeCode(text: string): boolean {
  // 代码语法优先，避免把字符串或注释中的指令误认成提示词。
  return text.split('\n').some((line) => {
    const value = line.trim()
    return /^(?:\/\/|\/\*|\*\/|#!|<!--)/.test(value) ||
      /^(?:(?:export|public|private|static|async)\s+)*(?:const|let|var|function|def|class|import|from|interface|type)\s+[\w{*]+.*[=({;:]|^(?:import|from)\s+[\w.]+\s+import\b/.test(value) ||
      /^(?:if|for|while|switch|catch)\s*\(|^(?:def|class|if|for|while|elif|else|try|except)\b.*:\s*$/.test(value) ||
      /^[\w.$]+\s*\([^\n]*\)\s*[;{]?\s*$/.test(value) ||
      /^["'][^"']+["']\s*:|^[\w.-]+\s*=\s*\S|^\w+:\s*(?:[\[{]|true\b|false\b|\d|["'])/.test(value) ||
      /^(?:\$\s+)?(?:sudo\s+)?(?:npm|npx|pnpm|yarn|pip3?|python3?|node|git|curl|wget|docker|brew|cd|mkdir|chmod|echo)\s+[-\w./"']/.test(value) ||
      /^(?:SELECT\b.+\bFROM|INSERT\s+INTO|CREATE\s+TABLE|UPDATE\b.+\bSET|DELETE\s+FROM)\b/i.test(value) ||
      /^<\/?[a-z][\w:-]*(?:\s[^>]*|\s*\/?)>/i.test(value)
  })
}

/** 代码格式块只有出现明确的自然语言指令才翻译；普通引用整块翻译。 */
export function shouldTranslateBlock(element: HTMLElement, text: string): boolean {
  if (!text.trim() || hasProgrammingLanguage(element) || looksLikeCode(text)) return false
  if (element.tagName === 'BLOCKQUOTE') return true
  return text.split('\n').some((line) => {
    const value = line.trim().replace(/^(?:[-*+]\s+|\d+[.)]\s+|>\s*)/, '')
    const words = value.match(/\b[a-z]+\b/gi) || []
    return words.length >= 4 && /^(?:(?:please|always|never|first|then)\s+)?(?:you\s+(?:are|must|should|will)|act\s+as|set\s+up|help\s+me|i\s+(?:want|need|would\s+like)|your\s+(?:task|role|goal)|write|create|build|generate|explain|summarize|translate|review|analyze|analyse|look\s+up|use|read|return|output|respond|do\s+not|don't|ask|make|put|keep|follow|before\s+you)\b/i.test(value)
  })
}
