import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  extractTweetIdFromElement,
  TweetTranslationManager,
} from '../../content-scripts/features/translate/tweet-translator'
import { TranslateExtensionClient } from '../../shared/translate/extension-client'
import {
  extractTweetText,
  generateTweetCacheKey,
  shouldTranslateTweet,
  simpleTextHash,
} from '../../shared/translate/tweet-text'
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
    tweetTranslateEnabled: true,
    tweetAutoTranslate: false,
    tweetDisplayMode: 'bilingual',
    targetLang: 'zh-CN',
    ...overrides,
  }
}

describe('tweet-text 工具函数', () => {
  it('提取推文文本时保留 emoji alt 并剔除 Show more 链接', () => {
    const el = document.createElement('div')
    el.innerHTML = '<span>Hello world </span><img alt="🚀" src="emoji.svg" /><a data-testid="tweet-text-show-more-link" href="#">Show more</a>'
    expect(extractTweetText(el)).toBe('Hello world 🚀')
  })

  it('判断已有目标语言、纯链接和纯数字标点内容不触发翻译', () => {
    expect(shouldTranslateTweet('zh', '这是一段完整的中文测试内容，包含标点符号。', 'zh-CN')).toBe(false)
    expect(shouldTranslateTweet(null, '这是一段完整的中文测试内容，包含标点符号。', 'zh-CN')).toBe(false)
    expect(shouldTranslateTweet('en', 'https://example.com/foo @user #tag', 'zh-CN')).toBe(false)
    expect(shouldTranslateTweet('und', '12345 !!!', 'zh-CN')).toBe(false)
    expect(shouldTranslateTweet('en', 'Building reliable local-first tools for X.', 'zh-CN')).toBe(true)
  })

  it('推文缓存键包含版本号、模型、目标语言与文本哈希', () => {
    const keyA = generateTweetCacheKey('Hello world', '1800000001', 'openai:gpt-4o-mini', 'zh-CN')
    const keyB = generateTweetCacheKey('Hello world', '1800000001', 'openai:gpt-4o-mini', 'ja')
    expect(keyA).toContain('v5_')
    expect(keyA).toContain(simpleTextHash('Hello world'))
    expect(keyA).not.toBe(keyB)
  })
})

describe('TweetTranslationManager 与引用推文隔离', () => {
  let manager: TweetTranslationManager | null = null

  beforeEach(() => {
    vi.restoreAllMocks()
    document.body.innerHTML = ''
    delete window.__X_IMMERSIVE_TWEET_MANAGER__
  })

  afterEach(() => {
    manager?.destroy()
    manager = null
    vi.useRealTimers()
  })

  it('主推文与嵌套引用推文各自提取独立 ID，不借用外层主推文 ID', () => {
    document.body.innerHTML = `
      <article>
        <a href="/alice/status/1111111111"><time>1h</time></a>
        <div data-testid="tweetText" id="main">Main post text</div>
        <div role="link">
          <div data-testid="tweetText" id="quote-no-link">Quoted text without status link</div>
        </div>
        <div data-testid="quoteTweet">
          <a href="/bob/status/2222222222">link</a>
          <div data-testid="tweetText" id="quote-with-link">Quoted text with status link</div>
        </div>
      </article>
    `
    expect(extractTweetIdFromElement(document.getElementById('main')!)).toBe('1111111111')
    expect(extractTweetIdFromElement(document.getElementById('quote-no-link')!)).toBeNull()
    expect(extractTweetIdFromElement(document.getElementById('quote-with-link')!)).toBe('2222222222')
  })

  it('支持点击翻译、切换仅译文、展开长推文自动重译、快捷键防误触与关闭清理', async () => {
    document.body.innerHTML = `
      <article>
        <a href="/alice/status/1900100001"><time>2m</time></a>
        <div data-testid="tweetText" id="tw">Shipping a faster local workflow today.</div>
      </article>
      <textarea id="composer"></textarea>
    `

    const translateSpy = vi.spyOn(TranslateExtensionClient, 'translateTweetText')
      .mockResolvedValueOnce({ translation: '今天上线更快的本地工作流。', cached: false })
      .mockResolvedValueOnce({ translation: '今天上线更快的本地工作流，并且支持长文展开。', cached: false })

    vi.spyOn(TranslateExtensionClient, 'getPublicConfig').mockResolvedValue(makeConfig())

    manager = new TweetTranslationManager()
    await manager.start()

    const container = document.querySelector<HTMLElement>('.x-immersive-tweet-container')
    expect(container).not.toBeNull()

    // 焦点在输入框中按 Alt+A 不应触发翻译
    const textarea = document.getElementById('composer') as HTMLTextAreaElement
    textarea.focus()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', code: 'KeyA', altKey: true, bubbles: true }))
    await flushMicrotasks()
    expect(translateSpy).not.toHaveBeenCalled()

    // 点击卡片触发翻译
    const triggerBtn = container!.querySelector<HTMLButtonElement>('button')
    expect(triggerBtn).not.toBeNull()
    triggerBtn!.click()
    await flushMicrotasks()

    expect(translateSpy).toHaveBeenCalledTimes(1)
    expect(container!.textContent).toContain('今天上线更快的本地工作流。')

    // 切换为仅译文时隐藏原文，再切回双语对照恢复原文显示
    const tweetEl = document.getElementById('tw')!
    const modeBtn = Array.from(container!.querySelectorAll<HTMLButtonElement>('button'))
      .find((b) => b.textContent?.includes('仅看译文') || b.textContent?.includes('双语'))
    expect(modeBtn).toBeDefined()
    modeBtn!.click()
    expect(tweetEl.style.display).toBe('none')

    const restoreModeBtn = Array.from(container!.querySelectorAll<HTMLButtonElement>('button'))
      .find((b) => b.textContent?.includes('双语') || b.textContent?.includes('显示原文'))
    restoreModeBtn!.click()
    expect(tweetEl.style.display).toBe('')

    // 模拟点击「Show more」后原文变长，MutationObserver 触发防抖自动重译
    vi.useFakeTimers()
    tweetEl.textContent = 'Shipping a faster local workflow today with full expanded details.'
    await Promise.resolve()
    await vi.advanceTimersByTimeAsync(250)
    await flushMicrotasks()
    vi.useRealTimers()

    expect(translateSpy).toHaveBeenCalledTimes(2)
    expect(container!.textContent).toContain('并且支持长文展开')

    // 关闭总开关后应销毁所有译文卡片
    await manager.reloadConfig(makeConfig({ tweetTranslateEnabled: false }))
    expect(document.querySelector('.x-immersive-tweet-container')).toBeNull()
  })

  it('在持续 DOM 变更下新插入外文推文仍能挂载翻译按钮（无防抖饥饿）', async () => {
    vi.useFakeTimers()
    document.body.innerHTML = '<div id="noise"></div>'
    vi.spyOn(TranslateExtensionClient, 'getPublicConfig').mockResolvedValue(makeConfig())

    manager = new TweetTranslationManager()
    await manager.start()

    const noise = document.getElementById('noise')!
    const article = document.createElement('article')
    article.innerHTML = `
      <a href="/alice/status/1900100099"><time>1m</time></a>
      <div data-testid="tweetText">Another English post inserted during heavy mutations.</div>
    `
    document.body.appendChild(article)

    for (let i = 0; i < 5; i += 1) {
      noise.textContent = `tick-${i}`
      await Promise.resolve()
      await vi.advanceTimersByTimeAsync(50)
    }

    expect(document.querySelector('.x-immersive-tweet-container')).not.toBeNull()
    vi.useRealTimers()
  })
})
