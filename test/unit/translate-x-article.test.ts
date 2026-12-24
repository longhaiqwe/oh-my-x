import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { XArticleManager } from '../../content-scripts/features/translate/x-article-studio'
import { TranslateExtensionClient } from '../../shared/translate/extension-client'
import { handleTranslateBackgroundMessage } from '../../shared/translate/message-handler'
import { TRANSLATE_MSG } from '../../shared/translate/messages'
import {
  DEFAULT_TRANSLATE_CONFIG,
  toPublicTranslateConfig,
  type XArticleDraftRecord,
} from '../../shared/translate/types'
import {
  buildXArticleFilename,
  buildXArticleMarkdown,
  detectXArticleLanguage,
  extractXArticleDocument,
  extractXArticleId,
  isEnglishXArticle,
  resolveXArticleStudioTargetLang,
  shouldShowXArticleStudio,
} from '../../shared/translate/x-article'

function mountSampleXArticleDOM() {
  document.body.innerHTML = `
    <article>
      <div data-testid="User-Name">
        <span>lauren</span>
        <span>@poteto</span>
      </div>
      <div data-testid="twitterArticleReadView">
        <div data-testid="articleCoverImage">
          <img src="https://pbs.twimg.com/media/cover123.jpg" width="800" height="400" />
        </div>
        <div data-testid="twitter-article-title">Automate Anything with Grok Bot</div>
        <div data-testid="longformRichTextComponent">
          <div data-block="true">Automation can be surprisingly hard to get right.</div>
          <h2>A way of thinking</h2>
          <div data-block="true">There are 2 parts to it: a goal, and a process.</div>
        </div>
      </div>
    </article>
  `
}

async function flushMicrotasks() {
  for (let i = 0; i < 6; i += 1) {
    await Promise.resolve()
  }
}

describe('x-article 提取与 Markdown 导出', () => {
  it('提取封面、作者、标题、小标题、段落、引用、列表、代码块和配图', () => {
    document.body.innerHTML = `
      <article>
        <div data-testid="User-Name">
          <span>lauren</span>
          <span>@poteto</span>
        </div>
        <div data-testid="twitterArticleReadView">
          <div data-testid="articleCoverImage">
            <img src="https://pbs.twimg.com/media/cover123.jpg" width="800" height="400" />
          </div>
          <div data-testid="twitter-article-title">Automate Anything with Grok Bot</div>
          <div data-testid="longformRichTextComponent">
            <div data-block="true">Automation can be surprisingly hard to get right.</div>
            <h2>A way of thinking</h2>
            <div data-block="true">There are 2 parts to it: a goal, and a process.</div>
            <blockquote>Start small, then iterate.</blockquote>
            <ul>
              <li>Define the goal</li>
              <li>Build the loop</li>
            </ul>
            <pre><code>console.log('hello');</code></pre>
            <div data-testid="tweetPhoto">
              <img src="https://pbs.twimg.com/media/inline456.png" width="600" height="300" />
            </div>
          </div>
        </div>
      </article>
    `

    const doc = extractXArticleDocument(
      document,
      'zh-CN',
      'https://x.com/poteto/status/2123159537016533493',
    )

    expect(doc).not.toBeNull()
    expect(doc!.articleId).toBe('status_2123159537016533493')
    expect(doc!.title).toBe('Automate Anything with Grok Bot')
    expect(doc!.titleTranslatable).toBe(true)
    expect(doc!.authorName).toBe('lauren')
    expect(doc!.authorHandle).toBe('@poteto')
    expect(doc!.coverImageUrl).toBe('https://pbs.twimg.com/media/cover123.jpg')
    expect(doc!.blocks.map((b) => b.type)).toEqual([
      'paragraph',
      'h2',
      'paragraph',
      'quote',
      'list-item',
      'list-item',
      'code',
      'image',
    ])
    expect(doc!.blocks[6].translatable).toBe(false)
    expect(doc!.blocks[7].imageUrl).toBe('https://pbs.twimg.com/media/inline456.png')
  })

  it('普通短推文不误识别为 X 长文', () => {
    document.body.innerHTML = `
      <article>
        <div data-testid="tweetText">Just a normal short tweet.</div>
      </article>
    `
    expect(extractXArticleDocument(document, 'zh-CN', 'https://x.com/user/status/12345')).toBeNull()
  })

  it('支持仅译文与双语对照 Markdown 导出，并保留标题、代码与配图', () => {
    const article = {
      title: 'Automate Anything with Grok Bot',
      authorName: 'lauren',
      authorHandle: '@poteto',
      url: 'https://x.com/poteto/status/2123159537016533493',
      coverImageUrl: 'https://pbs.twimg.com/media/cover123.jpg',
      blocks: [
        { id: 'block-0', type: 'h2' as const, text: 'A way of thinking', sourceHash: 'h0', translatable: true },
        { id: 'block-1', type: 'paragraph' as const, text: 'There are 2 parts to it.', sourceHash: 'h1', translatable: true },
        { id: 'block-2', type: 'code' as const, text: 'const x = 1;', sourceHash: 'h2', translatable: false },
        { id: 'block-3', type: 'image' as const, text: '', sourceHash: 'h3', translatable: false, imageUrl: 'https://pbs.twimg.com/media/inline456.png' },
      ],
    }

    const translations = {
      translatedTitle: '用 Grok Bot 自动化一切',
      blocks: {
        'block-0': '一种思维方式',
        'block-1': '它包含两个部分。',
      },
    }

    const onlyMd = buildXArticleMarkdown(article, translations, 'translation-only')
    expect(onlyMd).toContain('# 用 Grok Bot 自动化一切')
    expect(onlyMd).toContain('> 作者：lauren @poteto')
    expect(onlyMd).toContain('![](https://pbs.twimg.com/media/cover123.jpg)')
    expect(onlyMd).toContain('## 一种思维方式')
    expect(onlyMd).toContain('它包含两个部分。')
    expect(onlyMd).not.toContain('There are 2 parts to it.')
    expect(onlyMd).toContain('```\nconst x = 1;\n```')
    expect(onlyMd).toContain('![](https://pbs.twimg.com/media/inline456.png)')

    const bilingualMd = buildXArticleMarkdown(article, translations, 'bilingual')
    expect(bilingualMd).toContain('> 原文标题：Automate Anything with Grok Bot')
    expect(bilingualMd).toContain('*A way of thinking*')
    expect(bilingualMd).toContain('There are 2 parts to it.\n\n它包含两个部分。')

    // 列表项译文已带序号时导出不重复拼接前缀
    const listMd = buildXArticleMarkdown(
      {
        ...article,
        blocks: [
          { id: 'block-0', type: 'list-item', text: 'First item', sourceHash: 'l0', translatable: true, listPrefix: '1. ' },
          { id: 'block-1', type: 'list-item', text: 'Second item', sourceHash: 'l1', translatable: true, listPrefix: '2. ' },
        ],
      },
      {
        translatedTitle: '列表测试',
        blocks: { 'block-0': '第一项', 'block-1': '2. 第二项' },
      },
      'translation-only',
    )
    expect(listMd).toContain('1. 第一项')
    expect(listMd).toContain('2. 第二项')
    expect(listMd).not.toContain('2. 2. ')
  })

  it('清理文件名非法字符并生成稳定的兜底文章 ID', () => {
    expect(buildXArticleFilename('AI / Agent: 指南? *2026*', 'translation-only')).toBe('AI-Agent-指南-2026-译文.md')
    expect(buildXArticleFilename('My Title', 'bilingual')).toBe('My-Title-双语对照.md')
    expect(extractXArticleId('https://x.com/i/articles/99887766', 'Title')).toBe('article_99887766')
    expect(extractXArticleId('https://x.com/home', 'Fallback Title', 'Body')).toMatch(/^hash_/)
  })

  it('仅将英文为主体的长文识别为英文文章，排除中文、中英混排和日/法等非英文文章', () => {
    expect(isEnglishXArticle({
      title: 'Automate Anything with Grok Bot',
      blocks: [
        { id: 'b0', type: 'paragraph', text: 'Automation can be surprisingly hard to get right in real workflows.', sourceHash: '1', translatable: true },
        { id: 'b1', type: 'code', text: 'const x = 1;', sourceHash: '2', translatable: false },
      ],
    })).toBe(true)

    expect(isEnglishXArticle({
      title: '一个人如何用 Claude Code 和 Codex 搭工作流',
      blocks: [
        { id: 'b0', type: 'paragraph', text: '这篇文章记录我用 TypeScript 和 Vite 改造浏览器扩展的实际过程。', sourceHash: '1', translatable: false },
      ],
    })).toBe(false)

    expect(isEnglishXArticle({
      title: 'AI Agent を業務に組み込む設計メモ',
      blocks: [
        { id: 'b0', type: 'paragraph', text: 'ローカル実行環境とテスト自動化を組み合わせる方法をまとめます。', sourceHash: '1', translatable: true },
      ],
    })).toBe(false)

    expect(isEnglishXArticle({
      title: 'Créer une automatisation fiable pour les équipes produit',
      blocks: [
        { id: 'b0', type: 'paragraph', text: 'La génération réelle nécessite des critères vérifiables et des étapes très précises.', sourceHash: '1', translatable: true },
      ],
    })).toBe(false)
  })

  it('识别多语言长文并按母语判定是否显示左右对照入口与翻译目标语言', () => {
    const zhMixed = {
      title: '一个人如何用 Claude Code 和 Codex 搭工作流',
      blocks: [
        { id: 'b0', type: 'paragraph' as const, text: '这篇文章记录我用 TypeScript 和 Vite 改造浏览器扩展的实际过程。', sourceHash: '1', translatable: false },
      ],
    }
    const enArticle = {
      title: 'Automate Anything with Grok Bot',
      blocks: [
        { id: 'b0', type: 'paragraph' as const, text: 'Automation can be surprisingly hard to get right in real workflows.', sourceHash: '1', translatable: true },
      ],
    }
    const jaArticle = {
      title: 'AI Agent を業務に組み込む設計メモ',
      blocks: [
        { id: 'b0', type: 'paragraph' as const, text: 'ローカル実行環境とテスト自動化を組み合わせる方法をまとめます。', sourceHash: '1', translatable: true },
      ],
    }
    const koArticle = {
      title: 'AI 에이전트 워크플로우 설계 노트',
      blocks: [
        { id: 'b0', type: 'paragraph' as const, text: '실제 업무 환경에서 자동화 파이프라인을 안정적으로 운영하는 방법을 정리했습니다.', sourceHash: '1', translatable: true },
      ],
    }
    const esArticle = {
      title: 'Cómo construir automatizaciones fiables con equipos pequeños',
      blocks: [
        { id: 'b0', type: 'paragraph' as const, text: 'Para lograr mejores resultados en cada proyecto, necesitamos pasos claros y pruebas simples.', sourceHash: '1', translatable: true },
      ],
    }
    const frArticle = {
      title: "Créer une automatisation fiable pour les équipes produit",
      blocks: [
        { id: 'b0', type: 'paragraph' as const, text: "La génération réelle nécessite des critères vérifiables et c'est une approche très précise.", sourceHash: '1', translatable: true },
      ],
    }
    const deArticle = {
      title: 'Wie wir verlässliche Automatisierung für kleine Teams bauen',
      blocks: [
        { id: 'b0', type: 'paragraph' as const, text: 'In diesem Beitrag erkläre ich, wie man Workflows einfach testen und verbessern kann.', sourceHash: '1', translatable: true },
      ],
    }
    const ruArticle = {
      title: 'Как построить надёжную автоматизацию рабочих процессов',
      blocks: [
        { id: 'b0', type: 'paragraph' as const, text: 'В этой статье я расскажу, как мы тестируем и улучшаем локальные инструменты.', sourceHash: '1', translatable: true },
      ],
    }
    const ptArticle = {
      title: 'Como criar automações confiáveis para equipes pequenas',
      blocks: [
        { id: 'b0', type: 'paragraph' as const, text: 'Não é fácil construir fluxos de trabalho confiáveis, mas você pode começar com passos simples.', sourceHash: '1', translatable: true },
      ],
    }
    const thArticle = {
      title: 'วิธีสร้างระบบอัตโนมัติที่เชื่อถือได้สำหรับทีมเล็ก',
      blocks: [
        { id: 'b0', type: 'paragraph' as const, text: 'บทความนี้สรุปขั้นตอนการออกแบบและทดสอบเวิร์กโฟลว์ในงานจริงอย่างเป็นระบบ', sourceHash: '1', translatable: true },
      ],
    }
    const codeOnlyArticle = {
      title: '',
      blocks: [
        { id: 'b0', type: 'code' as const, text: 'const x = 1;', sourceHash: '1', translatable: false },
      ],
    }
    const imageOnlyArticle = {
      title: '',
      blocks: [
        { id: 'b0', type: 'image' as const, text: '', sourceHash: '1', translatable: false, imageUrl: 'https://pbs.twimg.com/media/1.png' },
      ],
    }

    expect(detectXArticleLanguage(zhMixed)).toBe('zh')
    expect(detectXArticleLanguage(enArticle)).toBe('en')
    expect(detectXArticleLanguage(jaArticle)).toBe('ja')
    expect(detectXArticleLanguage(koArticle)).toBe('ko')
    expect(detectXArticleLanguage(esArticle)).toBe('es')
    expect(detectXArticleLanguage(frArticle)).toBe('fr')
    expect(detectXArticleLanguage(deArticle)).toBe('de')
    expect(detectXArticleLanguage(ruArticle)).toBe('ru')
    expect(detectXArticleLanguage(ptArticle)).toBe('pt')
    expect(detectXArticleLanguage(thArticle)).toBe('th')
    expect(detectXArticleLanguage(codeOnlyArticle)).toBeNull()
    expect(detectXArticleLanguage(imageOnlyArticle)).toBeNull()

    // 母语中文：中文隐藏，其它语种均显示，空/纯代码/纯图隐藏
    expect(shouldShowXArticleStudio(zhMixed, 'zh-CN')).toBe(false)
    for (const art of [enArticle, jaArticle, koArticle, esArticle, frArticle, deArticle, ruArticle, ptArticle, thArticle]) {
      expect(shouldShowXArticleStudio(art, 'zh-CN')).toBe(true)
    }
    expect(shouldShowXArticleStudio(codeOnlyArticle, 'zh-CN')).toBe(false)
    expect(shouldShowXArticleStudio(imageOnlyArticle, 'zh-CN')).toBe(false)

    // 目标语言回退：母语设为 en、目标语言为 zh-CN 时，中文长文译为 en；日文长文仍译为 zh-CN
    expect(resolveXArticleStudioTargetLang(zhMixed, { nativeLang: 'en', targetLang: 'zh-CN' })).toBe('en')
    expect(resolveXArticleStudioTargetLang(jaArticle, { nativeLang: 'en', targetLang: 'zh-CN' })).toBe('zh-CN')
    expect(resolveXArticleStudioTargetLang(enArticle, { nativeLang: 'zh-CN', targetLang: 'ja' })).toBe('ja')
  })

  it('准确适配新版 x-web 长文 DOM，跳过 style、byline、顶部统计条、底部订阅卡和内嵌推文', () => {
    document.body.innerHTML = `
      <div data-app-frame>
        <main>
          <article class="flex flex-col gap-1">
            <div>
              <a href="/0xAMargheriti">Antonio Margheriti</a>
              <button type="button">显示翻译</button>
              <a data-article-part="cover" href="/0xAMargheriti/status/2135676651614667105/photo/1">
                <img src="https://pbs.twimg.com/media/cover-xweb.png" width="1200" height="480" />
              </a>
              <h1 data-article-part="title">How I Used AI to Help My Kid Get Better Grades</h1>
              <div data-article-part="byline">5 分钟阅读</div>
              <div class="xf-article-top-stats">13 29 231 589 2.6万</div>
              <div data-article-part="body">
                <style>.x-article-body { color: inherit; }</style>
                <div class="x-article-body">
                  <div>
                    <ol>
                      <li>I set up an AI tutor for my son.</li>
                      <li>I gave him two short tests at home.</li>
                    </ol>
                    <hr />
                    <h3>1. How I set up a private tutor</h3>
                    <p>You can get started with one monthly plan and a desktop app.</p>
                    <blockquote>Help me set up a place to keep my child's schoolwork.</blockquote>
                    <figure>
                      <img src="https://pbs.twimg.com/media/inline-xweb.png" width="800" height="400" />
                    </figure>
                    <div role="article" data-href="/other/status/1000000000000000001">
                      <p>Embedded tweet noise that must be ignored.</p>
                    </div>
                  </div>
                </div>
              </div>
              <section>加入 1,500 位关注者</section>
              <div>17:59 · 2026年12月23日 · 2.9万 浏览</div>
            </div>
          </article>
        </main>
      </div>
    `

    const doc = extractXArticleDocument(
      document,
      'zh-CN',
      'https://x.com/0xAMargheriti/status/2135676651614667105',
    )
    expect(doc).not.toBeNull()
    expect(doc!.authorName).toBe('Antonio Margheriti')
    expect(doc!.authorHandle).toBe('@0xAMargheriti')
    expect(doc!.coverImageUrl).toBe('https://pbs.twimg.com/media/cover-xweb.png')
    expect(detectXArticleLanguage(doc!)).toBe('en')
    expect(doc!.blocks.map((b) => b.type)).toEqual([
      'list-item',
      'list-item',
      'h3',
      'paragraph',
      'quote',
      'image',
    ])
    const allText = doc!.blocks.map((b) => b.text).join('\n')
    expect(allText).not.toContain('x-article-body')
    expect(allText).not.toContain('5 分钟阅读')
    expect(allText).not.toContain('1,500 位关注者')
    expect(allText).not.toContain('Embedded tweet noise')
  })
})

describe('XArticleManager 与 XArticleStudioOverlay', () => {
  let manager: XArticleManager | null = null

  beforeEach(() => {
    vi.restoreAllMocks()
    document.head.innerHTML = ''
    document.body.innerHTML = ''
    document.body.style.overflow = ''
    window.history.replaceState({}, '', '/poteto/status/2123159537016533493')
    vi.spyOn(TranslateExtensionClient, 'getPublicConfig').mockResolvedValue(
      toPublicTranslateConfig(DEFAULT_TRANSLATE_CONFIG),
    )
  })

  afterEach(() => {
    manager?.destroy()
    manager = null
    vi.useRealTimers()
  })

  it('挂载入口栏、打开全屏左右对照、编辑自动保存、还原译文并在重开时恢复草稿', async () => {
    mountSampleXArticleDOM()

    const draftBox: { current: XArticleDraftRecord | null } = { current: null }
    vi.spyOn(TranslateExtensionClient, 'getArticleDraft').mockImplementation(async () => draftBox.current)
    const saveSpy = vi.spyOn(TranslateExtensionClient, 'saveArticleDraft').mockImplementation(async (draft) => {
      draftBox.current = draft
    })
    const translateSpy = vi.spyOn(TranslateExtensionClient, 'translateBatchText').mockResolvedValue({
      translations: [
        '用 Grok Bot 自动化一切',
        '把自动化做好其实出人意料地难。',
        '一种思维方式',
        '它包含两个部分：一个目标和一个流程。',
      ],
    })

    manager = new XArticleManager()
    await manager.start()

    const entryBtn = document.querySelector<HTMLButtonElement>('.dualfeed-article-entry-btn')
    expect(entryBtn).not.toBeNull()
    expect(entryBtn!.textContent).toBe('左右对照')
    expect(document.querySelector('.dualfeed-article-entry-info')).toBeNull()

    entryBtn!.click()
    await flushMicrotasks()

    const overlay = document.getElementById('dualfeed-x-article-studio-overlay')
    expect(overlay).not.toBeNull()
    expect(document.body.style.overflow).toBe('hidden')
    expect(translateSpy).toHaveBeenCalledTimes(1)

    const textareas = overlay!.querySelectorAll<HTMLTextAreaElement>('.df-editor-textarea')
    expect(textareas.length).toBe(4)
    expect(textareas[0].value).toBe('用 Grok Bot 自动化一切')
    expect(textareas[1].value).toBe('把自动化做好其实出人意料地难。')

    // 悬停联动高亮
    const sourceCards = overlay!.querySelectorAll<HTMLElement>('.df-source-block')
    const targetCards = overlay!.querySelectorAll<HTMLElement>('.df-target-block')
    sourceCards[1].dispatchEvent(new MouseEvent('mouseenter', { bubbles: true }))
    expect(targetCards[1].classList.contains('is-linked-active')).toBe(true)

    // 修改并防抖自动保存
    vi.useFakeTimers()
    textareas[1].value = '把自动化做好其实非常不容易。'
    textareas[1].dispatchEvent(new Event('input', { bubbles: true }))
    vi.advanceTimersByTime(400)
    await flushMicrotasks()
    vi.useRealTimers()

    expect(saveSpy).toHaveBeenCalled()
    expect(draftBox.current?.translations['block-0']?.text).toBe('把自动化做好其实非常不容易。')
    expect(draftBox.current?.translations['block-0']?.edited).toBe(true)

    // 还原译文
    const revertBtn = Array.from(overlay!.querySelectorAll<HTMLButtonElement>('.df-mini-btn'))
      .find((btn) => btn.textContent === '还原译文')
    expect(revertBtn).toBeDefined()
    revertBtn!.click()
    expect(textareas[1].value).toBe('把自动化做好其实出人意料地难。')

    // 再次编辑并关闭，应立刻刷盘并恢复滚动
    textareas[1].value = '最终定稿译文。'
    textareas[1].dispatchEvent(new Event('input', { bubbles: true }))
    overlay!.querySelector<HTMLButtonElement>('[aria-label="关闭对照视图"]')!.click()
    await flushMicrotasks()

    expect(document.getElementById('dualfeed-x-article-studio-overlay')).toBeNull()
    expect(document.body.style.overflow).toBe('')
    expect(draftBox.current?.translations['block-0']?.text).toBe('最终定稿译文。')

    // 重开应直接复用草稿，不再重复调翻译
    translateSpy.mockClear()
    manager.openStudio()
    await flushMicrotasks()
    const reopened = document.getElementById('dualfeed-x-article-studio-overlay')!
    expect(reopened.querySelectorAll<HTMLTextAreaElement>('.df-editor-textarea')[1].value).toBe('最终定稿译文。')
    expect(translateSpy).not.toHaveBeenCalled()
  })

  it('支持切换双语对照模式并下载含修改后译文的 Markdown 文件', async () => {
    mountSampleXArticleDOM()
    vi.spyOn(TranslateExtensionClient, 'getArticleDraft').mockResolvedValue(null)
    vi.spyOn(TranslateExtensionClient, 'saveArticleDraft').mockResolvedValue(undefined)
    vi.spyOn(TranslateExtensionClient, 'translateBatchText').mockResolvedValue({
      translations: ['用 Grok Bot 自动化一切', '第一段译文', '一种思维方式', '第二段译文'],
    })

    let capturedBlob: Blob | null = null
    const origCreateObjectURL = URL.createObjectURL
    const origRevokeObjectURL = URL.revokeObjectURL
    URL.createObjectURL = vi.fn((blob: Blob | MediaSource) => {
      capturedBlob = blob as Blob
      return 'blob:mock-md'
    })
    URL.revokeObjectURL = vi.fn()

    let downloadedFilename = ''
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      downloadedFilename = this.download
    })

    try {
      manager = new XArticleManager()
      await manager.start()
      manager.openStudio()
      await flushMicrotasks()

      const overlay = document.getElementById('dualfeed-x-article-studio-overlay')!
      const textareas = overlay.querySelectorAll<HTMLTextAreaElement>('.df-editor-textarea')
      textareas[1].value = '手动润色后的第一段'
      textareas[1].dispatchEvent(new Event('input', { bubbles: true }))

      const bilingualBtn = Array.from(overlay.querySelectorAll<HTMLButtonElement>('.df-segmented-btn'))
        .find((b) => b.textContent === '双语对照')
      bilingualBtn!.click()

      overlay.querySelector<HTMLButtonElement>('.df-btn-primary')!.click()

      expect(clickSpy).toHaveBeenCalledTimes(1)
      expect(downloadedFilename).toBe('用-Grok-Bot-自动化一切-双语对照.md')
      const content = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result || ''))
        reader.onerror = () => reject(reader.error)
        reader.readAsText(capturedBlob!)
      })
      expect(content).toContain('# 用 Grok Bot 自动化一切')
      expect(content).toContain('> 原文标题：Automate Anything with Grok Bot')
      expect(content).toContain('Automation can be surprisingly hard to get right.\n\n手动润色后的第一段')
    } finally {
      URL.createObjectURL = origCreateObjectURL
      URL.revokeObjectURL = origRevokeObjectURL
    }
  })

  it('翻译失败展示行内重试，关闭 articleStudioEnabled 后移除入口栏', async () => {
    mountSampleXArticleDOM()
    vi.spyOn(TranslateExtensionClient, 'getArticleDraft').mockResolvedValue(null)
    vi.spyOn(TranslateExtensionClient, 'saveArticleDraft').mockResolvedValue(undefined)
    const translateSpy = vi.spyOn(TranslateExtensionClient, 'translateBatchText')
      .mockRejectedValueOnce(new Error('API rate limit'))
      .mockResolvedValueOnce({ translations: ['重试成功的标题'] })

    manager = new XArticleManager()
    await manager.start()
    manager.openStudio()
    await flushMicrotasks()

    const overlay = document.getElementById('dualfeed-x-article-studio-overlay')!
    expect(overlay.textContent).toContain('翻译失败：API rate limit')

    overlay.querySelector<HTMLButtonElement>('.df-error-box button')!.click()
    await flushMicrotasks()

    expect(translateSpy).toHaveBeenCalledTimes(2)
    expect(overlay.querySelector<HTMLTextAreaElement>('.df-editor-textarea')?.value).toBe('重试成功的标题')

    await manager.reloadConfig({
      ...toPublicTranslateConfig(DEFAULT_TRANSLATE_CONFIG),
      articleStudioEnabled: false,
    })
    expect(document.querySelector('.dualfeed-article-entry')).toBeNull()
    expect(document.getElementById('dualfeed-x-article-studio-overlay')).toBeNull()
  })

  it('默认母语跟随目标语言：中文长文隐藏，非中文长文显示入口，切换母语热重载立即生效', async () => {
    vi.spyOn(TranslateExtensionClient, 'getArticleDraft').mockResolvedValue(null)
    document.body.innerHTML = `
      <article>
        <div data-testid="twitterArticleReadView">
          <div data-testid="twitter-article-title">用 Agent 写自动化脚本的实践记录</div>
          <div data-testid="longformRichTextComponent">
            <div data-block="true">这篇文章分享我用 TypeScript 和 Chrome Extension 搭建本地工作流的完整步骤。</div>
          </div>
        </div>
      </article>
    `

    manager = new XArticleManager()
    await manager.start()
    expect(document.querySelector('.dualfeed-article-entry')).toBeNull()

    // 切到日文长文（非母语中文）应显示入口
    document.body.innerHTML = `
      <article>
        <div data-testid="twitterArticleReadView">
          <div data-testid="twitter-article-title">AI Agent を業務に組み込む設計メモ</div>
          <div data-testid="longformRichTextComponent">
            <div data-block="true">ローカル実行環境とテスト自動化を組み合わせる方法をまとめます。</div>
          </div>
        </div>
      </article>
    `
    manager.scanForArticle()
    expect(document.querySelector('.dualfeed-article-entry-btn')?.textContent).toBe('左右对照')

    // 切到英文长文后出现轻量入口
    mountSampleXArticleDOM()
    manager.scanForArticle()
    expect(document.querySelector('.dualfeed-article-entry-btn')?.textContent).toBe('左右对照')

    // 热切换母语为英语：英文长文入口自动移除
    await manager.reloadConfig({
      ...toPublicTranslateConfig(DEFAULT_TRANSLATE_CONFIG),
      nativeLang: 'en',
      targetLang: 'zh-CN',
    })
    expect(document.querySelector('.dualfeed-article-entry')).toBeNull()

    // 切回中文长文（非母语英语）：显示入口，打开时自动回退译为母语 en
    document.body.innerHTML = `
      <article>
        <div data-testid="twitterArticleReadView">
          <div data-testid="twitter-article-title">纯中文复盘笔记</div>
          <div data-testid="longformRichTextComponent">
            <div data-block="true">今天主要把接口和测试用例全部整理了一遍，没有发现遗留问题。</div>
          </div>
        </div>
      </article>
    `
    const translateSpy = vi.spyOn(TranslateExtensionClient, 'translateBatchText').mockResolvedValue({
      translations: ['Pure Chinese Review Notes', 'Today I organized all APIs and tests without remaining issues.'],
    })
    vi.spyOn(TranslateExtensionClient, 'saveArticleDraft').mockResolvedValue(undefined)

    manager.scanForArticle()
    expect(document.querySelector('.dualfeed-article-entry-btn')?.textContent).toBe('左右对照')

    manager.openStudio()
    await flushMicrotasks()
    expect(translateSpy).toHaveBeenCalledWith(
      expect.any(Array),
      false,
      { targetLang: 'en' },
    )
  })

  it('母语与目标语言不同时透传目标语言，草稿仅在 targetLang 匹配或旧版缺失时恢复', async () => {
    mountSampleXArticleDOM()
    const baseConfig = {
      ...toPublicTranslateConfig(DEFAULT_TRANSLATE_CONFIG),
      nativeLang: 'zh-CN',
      targetLang: 'ja',
    }
    vi.spyOn(TranslateExtensionClient, 'getPublicConfig').mockResolvedValue(baseConfig)
    vi.spyOn(TranslateExtensionClient, 'saveArticleDraft').mockResolvedValue(undefined)

    const mismatchDraft: XArticleDraftRecord = {
      version: 1,
      articleId: 'status_2123159537016533493',
      url: 'https://x.com/poteto/status/2123159537016533493',
      title: 'Automate Anything with Grok Bot',
      translatedTitle: '旧中文译文标题',
      targetLang: 'zh-CN',
      authorName: 'lauren',
      authorHandle: '@poteto',
      updatedAt: 1700000000000,
      translations: {},
    }
    const getDraftSpy = vi.spyOn(TranslateExtensionClient, 'getArticleDraft').mockResolvedValue(mismatchDraft)
    const translateSpy = vi.spyOn(TranslateExtensionClient, 'translateBatchText').mockResolvedValue({
      translations: ['Grok Bot ですべてを自動化', '自動化を正しく行うのは驚くほど難しい。', '考え方', '目標とプロセスの2つです。'],
    })

    manager = new XArticleManager()
    await manager.start(baseConfig)
    await flushMicrotasks()
    expect(document.querySelector('.dualfeed-article-entry-btn')?.textContent).toBe('左右对照')

    manager.openStudio()
    await flushMicrotasks()
    expect(translateSpy).toHaveBeenCalledWith(
      expect.any(Array),
      false,
      { targetLang: 'ja' },
    )
    const overlay = document.getElementById('dualfeed-x-article-studio-overlay')!
    expect(overlay.querySelectorAll<HTMLTextAreaElement>('.df-editor-textarea')[0].value).toBe('Grok Bot ですべてを自動化')

    // 旧版无 targetLang 草稿应兼容恢复
    getDraftSpy.mockResolvedValue({
      ...mismatchDraft,
      targetLang: undefined,
      translatedTitle: '兼容历史草稿标题',
    })
    translateSpy.mockClear()
    manager.openStudio()
    await flushMicrotasks()
    const reopened = document.getElementById('dualfeed-x-article-studio-overlay')!
    expect(reopened.querySelectorAll<HTMLTextAreaElement>('.df-editor-textarea')[0].value).toBe('兼容历史草稿标题')
  })

  it('后台消息处理器正确路由 GET_ARTICLE_DRAFT 与 SAVE_ARTICLE_DRAFT', async () => {
    const store = new Map<string, XArticleDraftRecord>()
    const deps = {
      getConfig: vi.fn().mockResolvedValue(DEFAULT_TRANSLATE_CONFIG),
      transcribeAudio: vi.fn(),
      transcribeTweet: vi.fn(),
      translateSubtitles: vi.fn(),
      translateTweetText: vi.fn(),
      translateBatchText: vi.fn(),
      getTweetTranslation: vi.fn(),
      setTweetTranslation: vi.fn(),
      clearTweetTranslations: vi.fn(),
      segmentSentences: vi.fn(),
      getSubtitlesCache: vi.fn(),
      setSubtitlesCache: vi.fn(),
      clearSubtitlesCache: vi.fn(),
      getArticleDraft: vi.fn(async (id: string) => store.get(id) || null),
      saveArticleDraft: vi.fn(async (draft: XArticleDraftRecord) => {
        store.set(draft.articleId, draft)
      }),
      deleteArticleDraft: vi.fn(async (id: string) => {
        store.delete(id)
      }),
    }

    const draft: XArticleDraftRecord = {
      version: 1,
      articleId: 'status_2123159537016533493',
      url: 'https://x.com/poteto/status/2123159537016533493',
      title: 'Automate Anything',
      translatedTitle: '自动化一切',
      authorName: 'lauren',
      authorHandle: '@poteto',
      updatedAt: 1700000000000,
      translations: {
        'block-0': { sourceHash: 'abc', text: '测试译文', edited: true },
      },
    }

    expect(await handleTranslateBackgroundMessage(
      { type: TRANSLATE_MSG.SAVE_ARTICLE_DRAFT, payload: { draft } },
      deps,
    )).toEqual({ ok: true })

    expect(await handleTranslateBackgroundMessage(
      { type: TRANSLATE_MSG.GET_ARTICLE_DRAFT, payload: { articleId: draft.articleId } },
      deps,
    )).toEqual({ ok: true, data: draft })
  })

  it('在持续 DOM 变更下替换长文 article 仍能重新挂载入口（无防抖饥饿）', async () => {
    vi.useFakeTimers()
    mountSampleXArticleDOM()
    vi.spyOn(TranslateExtensionClient, 'getArticleDraft').mockResolvedValue(null)

    manager = new XArticleManager()
    await manager.start()
    expect(document.querySelector('.dualfeed-article-entry')).not.toBeNull()

    // 模拟 React 水合重建替换整个 article
    const noise = document.createElement('div')
    document.body.appendChild(noise)
    const oldArticle = document.querySelector('article')!
    oldArticle.remove()
    expect(document.querySelector('.dualfeed-article-entry')).toBeNull()

    // 插入新 article，同时每 50ms 持续触发无关 DOM 变更
    mountSampleXArticleDOM()
    for (let i = 0; i < 6; i += 1) {
      noise.textContent = `tick-${i}`
      await Promise.resolve()
      await vi.advanceTimersByTimeAsync(50)
    }

    expect(document.querySelector('.dualfeed-article-entry')).not.toBeNull()
    vi.useRealTimers()
  })

  it('工作台浮层被外部意外移除时自动重挂并继续完成翻译，手动关闭后不再重挂', async () => {
    mountSampleXArticleDOM()
    vi.spyOn(TranslateExtensionClient, 'getArticleDraft').mockResolvedValue(null)
    vi.spyOn(TranslateExtensionClient, 'saveArticleDraft').mockResolvedValue(undefined)

    let resolveBatch!: (value: { translations: string[] }) => void
    vi.spyOn(TranslateExtensionClient, 'translateBatchText').mockReturnValueOnce(
      new Promise((resolve) => {
        resolveBatch = resolve
      }),
    )

    manager = new XArticleManager()
    await manager.start()
    manager.openStudio()
    await flushMicrotasks()

    const overlay = document.getElementById('dualfeed-x-article-studio-overlay')!
    expect(overlay).not.toBeNull()

    // 模拟 React 水合将浮层从 document.body 移除
    overlay.remove()
    await flushMicrotasks()

    const remounted = document.getElementById('dualfeed-x-article-studio-overlay')
    expect(remounted).toBe(overlay)

    // 异步翻译完成仍应写入已重挂的浮层
    resolveBatch({
      translations: ['译文标题', '第一段译文', '小标题译文', '第二段译文'],
    })
    await flushMicrotasks()
    expect(remounted!.querySelectorAll<HTMLTextAreaElement>('.df-editor-textarea')[0].value).toBe('译文标题')

    // 用户点击关闭后不再重挂
    remounted!.querySelector<HTMLButtonElement>('[aria-label="关闭对照视图"]')!.click()
    await flushMicrotasks()
    expect(document.getElementById('dualfeed-x-article-studio-overlay')).toBeNull()
  })

  it('右侧译文栏保留列表序号，忽略未译草稿并拦截未译原文展示行内重试', async () => {
    document.body.innerHTML = `
      <article>
        <div data-testid="twitterArticleReadView">
          <div data-testid="twitter-article-title">Automate Anything</div>
          <div data-testid="longformRichTextComponent">
            <ol>
              <li>First English step.</li>
              <li>Second English step.</li>
            </ol>
            <ul>
              <li>Bullet item one.</li>
            </ul>
            <p>Prompt:</p>
          </div>
        </div>
      </article>
    `
    const parsed = extractXArticleDocument(document, 'zh-CN', window.location.href)!
    const pollutedDraft: XArticleDraftRecord = {
      version: 1,
      articleId: parsed.articleId,
      url: parsed.url,
      title: parsed.title,
      translatedTitle: '自动化一切',
      targetLang: 'zh-CN',
      authorName: '',
      authorHandle: '',
      updatedAt: 1700000000000,
      translations: {
        // 未手动修改且仍为英文原文的脏草稿，应自动丢弃并重译
        'block-0': { sourceHash: parsed.blocks[0].sourceHash, text: 'First English step.', edited: false },
      },
    }
    vi.spyOn(TranslateExtensionClient, 'getArticleDraft').mockResolvedValue(pollutedDraft)
    const saveSpy = vi.spyOn(TranslateExtensionClient, 'saveArticleDraft').mockResolvedValue(undefined)
    vi.spyOn(TranslateExtensionClient, 'translateBatchText').mockResolvedValueOnce({
      translations: [
        '第一步中文译文。',
        '第二步中文译文。',
        '无序列表中文项。',
        'Prompt:', // 未成功翻译，应展示错误重试框而非标成完成
      ],
    })

    manager = new XArticleManager()
    await manager.start()
    manager.openStudio()
    await flushMicrotasks()

    const overlay = document.getElementById('dualfeed-x-article-studio-overlay')!
    const prefixes = Array.from(overlay.querySelectorAll('.df-list-prefix')).map((el) => el.textContent)
    expect(prefixes).toEqual(['1.', '2.', '-'])

    const textareas = overlay.querySelectorAll<HTMLTextAreaElement>('.df-editor-textarea')
    expect(textareas[1].value).toBe('第一步中文译文。')
    expect(overlay.querySelectorAll('.df-error-box').length).toBe(1)
    expect(overlay.textContent).toContain('模型未返回有效译文')
    expect(overlay.querySelector('.df-studio-status')?.textContent).toContain('1 段失败')

    // 重译单条列表项后，序号应依然保留
    vi.spyOn(TranslateExtensionClient, 'translateBatchText').mockResolvedValueOnce({
      translations: ['重译后的第一步。'],
    })
    const targetBlock0 = overlay.querySelector<HTMLElement>('.df-target-block[data-block-key="block-0"]')!
    const retranslateBtn = Array.from(targetBlock0.querySelectorAll<HTMLButtonElement>('.df-mini-btn'))
      .find((b) => b.textContent === '重译')!
    retranslateBtn.click()
    await flushMicrotasks()
    expect(targetBlock0.querySelector('.df-list-prefix')?.textContent).toBe('1.')
    expect(targetBlock0.querySelector<HTMLTextAreaElement>('.df-editor-textarea')?.value).toBe('重译后的第一步。')

    // 关闭时立即保存的草稿不应包含失败的 Prompt: 块
    overlay.querySelector<HTMLButtonElement>('[aria-label="关闭对照视图"]')!.click()
    await flushMicrotasks()
    const lastSaved = saveSpy.mock.calls.at(-1)?.[0]
    expect(lastSaved?.translations['block-3']).toBeUndefined()
  })
})
