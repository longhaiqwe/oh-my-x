import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PageTranslationManager } from '../../content-scripts/features/translate/paragraph-translator'
import { TranslateExtensionClient } from '../../shared/translate/extension-client'
import {
  attachInlineTranslation,
  extractParagraphText,
  findPageTranslatableElements,
  removeInlineTranslation,
  setElementDisplayMode,
} from '../../shared/translate/paragraph-text'
import {
  extractTranslationBlockText,
  shouldTranslateBlock,
} from '../../shared/translate/translation-block'
import {
  copyTranslationText,
  createTranslationCopyButton,
} from '../../shared/translate/translation-copy'
import {
  DEFAULT_TRANSLATE_CONFIG,
  toPublicTranslateConfig,
  type PublicTranslateConfig,
} from '../../shared/translate/types'

async function flushMicrotasks() {
  for (let i = 0; i < 6; i += 1) {
    await Promise.resolve()
  }
}

function makeConfig(overrides: Partial<PublicTranslateConfig> = {}): PublicTranslateConfig {
  return {
    ...toPublicTranslateConfig(DEFAULT_TRANSLATE_CONFIG),
    pageParagraphTranslateEnabled: true,
    pageParagraphAutoTranslate: false,
    targetLang: 'zh-CN',
    ...overrides,
  }
}

describe('translation-block 与 translation-copy', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    document.body.innerHTML = ''
  })

  it('区分代码块、Prompt 块与普通引用块', () => {
    const codePre = document.createElement('pre')
    codePre.textContent = 'const answer = 42;\nconsole.log(answer);'
    expect(shouldTranslateBlock(codePre, extractTranslationBlockText(codePre))).toBe(false)

    const promptPre = document.createElement('pre')
    promptPre.textContent = 'Please summarize the following customer feedback into three concrete action items.'
    expect(shouldTranslateBlock(promptPre, extractTranslationBlockText(promptPre))).toBe(true)

    const quote = document.createElement('blockquote')
    quote.textContent = 'We released an update to improve subtitle timing.'
    expect(shouldTranslateBlock(quote, extractTranslationBlockText(quote))).toBe(true)
  })

  it('复制按钮优先调用 Clipboard API 并在成功后切换 copyState 为 copied', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    })

    await copyTranslationText('译文内容')
    expect(writeText).toHaveBeenCalledWith('译文内容')

    const btn = createTranslationCopyButton(() => '段落译文', '复制译文')
    document.body.appendChild(btn)
    btn.click()
    await flushMicrotasks()

    expect(writeText).toHaveBeenCalledWith('段落译文')
    expect(btn.dataset.copyState).toBe('copied')
  })
})

describe('paragraph-text 与 PageTranslationManager', () => {
  let manager: PageTranslationManager | null = null

  beforeEach(() => {
    vi.restoreAllMocks()
    document.head.innerHTML = ''
    document.body.innerHTML = ''
    delete window.__IMMERSIVE_PAGE_TRANSLATION_MANAGER__
    delete window.__IMMERSIVE_PARAGRAPH_MANAGER__
  })

  afterEach(() => {
    manager?.destroy()
    manager = null
  })

  it('只选取叶子正文段落，跳过导航栏、TOC 与纯代码容器', () => {
    document.body.innerHTML = `
      <nav><p>Home Explore Notifications Messages</p></nav>
      <div class="xf-toc-container"><p>Table of contents heading item</p></div>
      <main>
        <article>
          <p id="p1">First meaningful paragraph written in English for reading.</p>
          <p id="p2">Second meaningful paragraph describing local tools.</p>
          <pre><code>function hello() { return 1; }</code></pre>
        </article>
      </main>
    `
    const found = findPageTranslatableElements(document, 'zh-CN')
    const ids = found.map((el) => el.id)
    expect(ids).toEqual(['p1', 'p2'])
    expect(extractParagraphText(document.getElementById('p1')!)).toContain('First meaningful paragraph')
  })

  it('挂载行内译文支持切换双语/仅译文并支持完全还原', () => {
    const p = document.createElement('p')
    p.textContent = 'Original English paragraph.'
    document.body.appendChild(p)

    attachInlineTranslation(p, '中文译文段落。', 'bilingual')
    expect(document.querySelector('.dualfeed-inline-translation')?.textContent).toContain('中文译文段落。')
    expect(p.getAttribute('data-dualfeed-hidden')).toBeNull()

    setElementDisplayMode(p, 'target-only')
    expect(p.getAttribute('data-dualfeed-hidden')).toBe('true')
    expect(p.style.display).toBe('none')

    removeInlineTranslation(p)
    expect(document.querySelector('.dualfeed-inline-translation')).toBeNull()
    expect(p.getAttribute('data-dualfeed-hidden')).toBeNull()
    expect(p.style.display).toBe('')
  })

  it('批量翻译页面段落并正确处理翻译中途还原的竞态保护', async () => {
    document.body.innerHTML = `
      <main>
        <p id="a">First long English sentence that should be translated cleanly.</p>
        <p id="b">Second long English sentence that should also be translated.</p>
      </main>
    `

    let resolveBatch!: (value: { translations: string[] }) => void
    const batchPromise = new Promise<{ translations: string[] }>((resolve) => {
      resolveBatch = resolve
    })
    vi.spyOn(TranslateExtensionClient, 'translateBatchText').mockReturnValueOnce(batchPromise)
    vi.spyOn(TranslateExtensionClient, 'getPublicConfig').mockResolvedValue(makeConfig())

    manager = new PageTranslationManager({ bindGlobalShortcuts: false })
    await manager.start()

    expect(document.querySelector('.dualfeed-float-ball')).not.toBeNull()

    const runPromise = manager.translatePage()
    manager.restorePage()
    resolveBatch({ translations: ['第一句译文', '第二句译文'] })
    await runPromise

    expect(document.querySelector('.dualfeed-inline-translation')).toBeNull()

    vi.spyOn(TranslateExtensionClient, 'translateBatchText').mockResolvedValueOnce({
      translations: ['第一句译文', '第二句译文'],
    })
    await manager.togglePageTranslation()
    const blocks = document.querySelectorAll('.dualfeed-inline-translation')
    expect(blocks.length).toBe(2)
    expect(blocks[0].textContent).toContain('第一句译文')

    await manager.reloadConfig(makeConfig({ pageParagraphTranslateEnabled: false }))
    expect(document.querySelector('.dualfeed-float-ball')).toBeNull()
  })
})
