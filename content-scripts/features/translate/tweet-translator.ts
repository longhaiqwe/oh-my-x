import { extractTweetId } from '../../../shared/parse-tweet'
import { closestTweet, getTweetSection } from '../../../shared/x-dom'

const TWEET_TEXT_SELECTOR = '[data-testid="tweetText"], [data-app-frame] [id$="-text"][lang]'
const TWEET_SCAN_THROTTLE_MS = 150
import { TranslateExtensionClient } from '../../../shared/translate/extension-client'
import { getExtensionRuntime, TRANSLATE_MSG } from '../../../shared/translate/messages'
import { createTranslationCopyButton } from '../../../shared/translate/translation-copy'
import {
  extractTweetText,
  shouldTranslateTweet,
} from '../../../shared/translate/tweet-text'
import { findTweetIdFromUrls } from '../../../shared/translate/x-media'
import {
  DEFAULT_TRANSLATE_CONFIG,
  toPublicTranslateConfig,
  type PublicTranslateConfig,
} from '../../../shared/translate/types'
import { ACCENT, accentAlpha } from '../../utilities/colors'
import { showTranslationToast } from './paragraph-translator'

export function extractTweetIdFromElement(el: HTMLElement): string | null {
  const article = closestTweet(el) || el.closest<HTMLElement>('article')
  const quoteCard = el.closest<HTMLElement>('[role="link"], [data-testid="quoteTweet"]')

  // 1. 若当前推文位于主推文 article 内部嵌套的引用卡片（Quote Tweet）中
  if (quoteCard && article && article.contains(quoteCard) && quoteCard !== article) {
    const quoteUrls: string[] = []
    if (quoteCard instanceof HTMLAnchorElement) {
      quoteUrls.push(quoteCard.getAttribute('href') || quoteCard.href)
    }
    quoteCard.querySelectorAll<HTMLAnchorElement>('a[href*="/status/"]').forEach((a) => {
      quoteUrls.push(a.getAttribute('href') || a.href)
    })
    const quoteId = findTweetIdFromUrls(quoteUrls)
    if (quoteId) return quoteId
    // 引用卡片中无显式 status 链接时返回 null，严禁越界向上借用主推文 ID
    return null
  }

  // 2. 普通主推文：在所属 article 内部查找，排除内层引用卡片中的链接
  if (article) {
    const ownId = extractTweetId(article)
    if (ownId && getTweetSection(article, 'text') === el) return ownId
    const timeLink = article.querySelector<HTMLAnchorElement>('time')?.closest<HTMLAnchorElement>('a[href*="/status/"]')
    if (timeLink) {
      const timeId = findTweetIdFromUrls([timeLink.getAttribute('href') || timeLink.href])
      if (timeId) return timeId
    }

    const urls: string[] = []
    article.querySelectorAll<HTMLAnchorElement>('a[href*="/status/"]').forEach((a) => {
      if (a.closest('[role="link"]') && a.closest('[role="link"]') !== article) {
        return
      }
      urls.push(a.getAttribute('href') || a.href)
    })
    const mainId = findTweetIdFromUrls(urls)
    if (mainId) return mainId
  }

  // 3. 兜底容器查找
  const fallback = el.parentElement
  if (!fallback) return null
  const fallbackUrls: string[] = []
  fallback.querySelectorAll<HTMLAnchorElement>('a[href*="/status/"]').forEach((a) => {
    fallbackUrls.push(a.getAttribute('href') || a.href)
  })
  return findTweetIdFromUrls(fallbackUrls)
}

export class TweetTranslationCard {
  private element: HTMLElement
  private container: HTMLDivElement
  private config: PublicTranslateConfig
  private tweetId: string | null = null
  private tweetText = ''
  private translatedText: string | null = null
  private isCollapsed = false
  private displayMode: 'bilingual' | 'target-only'
  private status: 'idle' | 'loading' | 'translated' | 'error' = 'idle'
  private errorMessage = ''
  private currentRequestId = 0
  private elementObserver: MutationObserver | null = null
  private contentCheckTimer: ReturnType<typeof setTimeout> | null = null

  constructor(element: HTMLElement, config: PublicTranslateConfig) {
    this.element = element
    this.config = config
    this.displayMode = config.tweetDisplayMode || 'bilingual'

    this.container = document.createElement('div')
    this.container.className = 'x-immersive-tweet-container'
    this.container.style.cssText = `
      margin-top: 6px;
      margin-bottom: 6px;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      user-select: text;
    `
  }

  init() {
    this.tweetId = extractTweetIdFromElement(this.element)
    this.tweetText = extractTweetText(this.element)

    if (!this.tweetText.trim()) {
      return
    }

    // 1. 防重保护：清理紧跟在当前推文后方的所有同类旧翻译容器
    let nextEl = this.element.nextElementSibling
    while (nextEl?.classList.contains('x-immersive-tweet-container')) {
      const toRemove = nextEl
      nextEl = nextEl.nextElementSibling
      toRemove.remove()
    }

    // 2. 语言检测：仅在推文为外语时显示翻译按钮
    const langAttr = this.element.getAttribute('lang') || this.element.closest('[lang]')?.getAttribute('lang')
    if (!shouldTranslateTweet(langAttr, this.tweetText, this.config.targetLang)) {
      return
    }

    // 3. 插入到推文文本正文的紧邻后方
    if (this.element.nextSibling) {
      this.element.parentNode?.insertBefore(this.container, this.element.nextSibling)
    } else {
      this.element.parentNode?.appendChild(this.container)
    }

    this.element.setAttribute('data-immersive-translate-attached', 'true')

    // 4. 监听该推文元素内部 DOM 变动（点击“查看全部/Show more”展开长推文）
    this.observeElement()
    this.render()

    if (this.config.tweetAutoTranslate) {
      void this.translate()
    }
  }

  private observeElement() {
    if (typeof MutationObserver === 'undefined') return
    if (this.elementObserver) {
      this.elementObserver.disconnect()
    }
    this.elementObserver = new MutationObserver(() => {
      this.scheduleContentCheck()
    })
    this.elementObserver.observe(this.element, {
      childList: true,
      characterData: true,
      subtree: true,
    })
  }

  private scheduleContentCheck() {
    if (this.contentCheckTimer) {
      clearTimeout(this.contentCheckTimer)
    }
    this.contentCheckTimer = setTimeout(() => {
      this.contentCheckTimer = null
      this.checkContentUpdate()
    }, 150)
  }

  /** 检测推文正文是否有变动（如展开全文）；若此前已翻译或正在翻译则自动重译 */
  checkContentUpdate(): boolean {
    if (!this.element.isConnected) {
      return false
    }

    const latestText = extractTweetText(this.element)
    if (!latestText.trim() || latestText === this.tweetText) {
      return false
    }

    this.tweetText = latestText
    this.tweetId = extractTweetIdFromElement(this.element)

    const langAttr = this.element.getAttribute('lang') || this.element.closest('[lang]')?.getAttribute('lang')
    if (!shouldTranslateTweet(langAttr, this.tweetText, this.config.targetLang)) {
      this.destroy()
      return true
    }

    if (this.status === 'translated' || this.status === 'loading') {
      void this.translate(false)
      return true
    }

    if (this.config.tweetAutoTranslate) {
      void this.translate(false)
      return true
    }

    this.render()
    return true
  }

  updateConfig(config: PublicTranslateConfig) {
    const previousTarget = this.config.targetLang
    const previousAuto = this.config.tweetAutoTranslate
    this.config = config
    this.displayMode = config.tweetDisplayMode || 'bilingual'
    const langAttr = this.element.getAttribute('lang') || this.element.closest('[lang]')?.getAttribute('lang')
    if (!config.tweetTranslateEnabled || !shouldTranslateTweet(langAttr, this.tweetText, this.config.targetLang)) {
      this.destroy()
      return
    }
    if (!this.container.parentNode) {
      if (this.element.nextSibling) {
        this.element.parentNode?.insertBefore(this.container, this.element.nextSibling)
      } else {
        this.element.parentNode?.appendChild(this.container)
      }
      this.element.setAttribute('data-immersive-translate-attached', 'true')
    }
    if (previousTarget !== config.targetLang && this.status === 'translated') {
      void this.translate(false)
      return
    }
    if (!previousAuto && config.tweetAutoTranslate && this.status === 'idle') {
      void this.translate(false)
      return
    }
    this.render()
  }

  async translate(skipCache = false) {
    const latestText = extractTweetText(this.element)
    if (latestText.trim()) {
      this.tweetText = latestText
      this.tweetId = extractTweetIdFromElement(this.element)
    }

    const requestId = ++this.currentRequestId
    this.status = 'loading'
    this.errorMessage = ''
    this.render()

    try {
      const result = await TranslateExtensionClient.translateTweetText(
        this.tweetText,
        this.tweetId || undefined,
        skipCache,
      )

      if (requestId !== this.currentRequestId) {
        return
      }

      this.translatedText = result.translation
      this.status = 'translated'
    } catch (err) {
      if (requestId !== this.currentRequestId) {
        return
      }
      this.status = 'error'
      this.errorMessage = err instanceof Error ? err.message : String(err)
    }

    this.render()
  }

  getStatus() {
    return this.status
  }

  toggleCollapse() {
    this.isCollapsed = !this.isCollapsed
    this.render()
  }

  private toggleDisplayMode() {
    this.displayMode = this.displayMode === 'bilingual' ? 'target-only' : 'bilingual'
    this.applyElementVisibility()
    this.render()
  }

  private applyElementVisibility() {
    if (this.status === 'translated' && this.displayMode === 'target-only' && !this.isCollapsed) {
      this.element.style.display = 'none'
    } else {
      this.element.style.display = ''
    }
  }

  private render() {
    this.container.innerHTML = ''
    this.applyElementVisibility()

    if (this.status === 'idle') {
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.style.cssText = `
        display: inline-flex;
        align-items: center;
        gap: 5px;
        background: ${accentAlpha(0.08)};
        color: ${ACCENT};
        border: 1px solid ${accentAlpha(0.28)};
        border-radius: 9999px;
        padding: 3px 10px;
        font-size: 12px;
        font-weight: 600;
        cursor: pointer;
        transition: all 0.2s ease;
        line-height: 1.4;
      `
      btn.innerHTML = `
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <circle cx="12" cy="12" r="10"></circle>
          <line x1="2" y1="12" x2="22" y2="12"></line>
          <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"></path>
        </svg>
        <span>翻译推文</span>
      `
      btn.onmouseenter = () => {
        btn.style.background = accentAlpha(0.18)
        btn.style.borderColor = ACCENT
      }
      btn.onmouseleave = () => {
        btn.style.background = accentAlpha(0.08)
        btn.style.borderColor = accentAlpha(0.28)
      }
      btn.onclick = (e) => {
        e.stopPropagation()
        void this.translate()
      }
      this.container.appendChild(btn)
      return
    }

    if (this.status === 'loading') {
      const loadingBox = document.createElement('div')
      loadingBox.style.cssText = `
        display: inline-flex;
        align-items: center;
        gap: 6px;
        font-size: 12px;
        color: ${ACCENT};
        padding: 3px 8px;
      `
      loadingBox.innerHTML = `
        <span style="display:inline-block;">⏳</span>
        <span>正在翻译推文...</span>
      `
      this.container.appendChild(loadingBox)
      return
    }

    if (this.status === 'error') {
      const errorBox = document.createElement('div')
      errorBox.style.cssText = `
        display: flex;
        align-items: center;
        gap: 8px;
        background: rgba(239, 68, 68, 0.1);
        border: 1px solid rgba(239, 68, 68, 0.25);
        color: #F87171;
        border-radius: 8px;
        padding: 6px 10px;
        font-size: 12px;
      `
      errorBox.innerHTML = `
        <span style="overflow-wrap:anywhere;min-width:0;"></span>
        <button type="button" style="background:none;border:none;color:${ACCENT};cursor:pointer;text-decoration:underline;font-size:12px;padding:0;flex-shrink:0;">重试</button>
      `
      errorBox.querySelector('span')!.textContent = `翻译失败: ${this.errorMessage}`
      const retryBtn = errorBox.querySelector('button')
      if (retryBtn) {
        retryBtn.onclick = (e) => {
          e.stopPropagation()
          void this.translate(true)
        }
      }
      this.container.appendChild(errorBox)
      return
    }

    if (this.status === 'translated' && this.translatedText) {
      const card = document.createElement('div')
      card.className = 'x-immersive-translate-card'
      card.style.cssText = `
        background: rgba(120, 120, 120, 0.08);
        border: 1px solid rgba(120, 120, 120, 0.18);
        border-radius: 12px;
        padding: 10px 14px;
        box-sizing: border-box;
      `

      const header = document.createElement('div')
      header.style.cssText = `
        display: flex;
        align-items: center;
        justify-content: space-between;
        margin-bottom: ${this.isCollapsed ? '0' : '6px'};
        font-size: 12px;
        color: #94A3B8;
      `

      const title = document.createElement('div')
      title.style.cssText = `display:flex;align-items:center;gap:4px;font-weight:600;color:${ACCENT};`
      title.innerHTML = `
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <circle cx="12" cy="12" r="10"></circle>
          <line x1="2" y1="12" x2="22" y2="12"></line>
          <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"></path>
        </svg>
        <span>推文译文</span>
      `

      const actions = document.createElement('div')
      actions.style.cssText = 'display:flex;align-items:center;gap:8px;flex-wrap:wrap;'

      const modeBtn = document.createElement('button')
      modeBtn.type = 'button'
      modeBtn.style.cssText = 'background:none;border:none;color:#94A3B8;cursor:pointer;font-size:12px;padding:2px 4px;'
      modeBtn.textContent = this.displayMode === 'bilingual' ? '仅看译文' : '双语对照'
      modeBtn.onclick = (e) => {
        e.stopPropagation()
        this.toggleDisplayMode()
      }

      const retryBtn = document.createElement('button')
      retryBtn.type = 'button'
      retryBtn.style.cssText = 'background:none;border:none;color:#94A3B8;cursor:pointer;font-size:12px;padding:2px 4px;'
      retryBtn.textContent = '重译'
      retryBtn.onclick = (e) => {
        e.stopPropagation()
        void this.translate(true)
      }

      const collapseBtn = document.createElement('button')
      collapseBtn.type = 'button'
      collapseBtn.style.cssText = 'background:none;border:none;color:#94A3B8;cursor:pointer;font-size:12px;padding:2px 4px;'
      collapseBtn.textContent = this.isCollapsed ? '展开' : '收起'
      collapseBtn.onclick = (e) => {
        e.stopPropagation()
        this.toggleCollapse()
      }

      actions.appendChild(createTranslationCopyButton(() => this.translatedText || ''))
      actions.appendChild(modeBtn)
      actions.appendChild(retryBtn)
      actions.appendChild(collapseBtn)

      header.appendChild(title)
      header.appendChild(actions)
      card.appendChild(header)

      if (!this.isCollapsed) {
        const content = document.createElement('div')
        content.style.cssText = `
          font-size: 15px;
          line-height: 1.5;
          color: inherit;
          white-space: pre-wrap;
          word-break: break-word;
        `
        content.textContent = this.translatedText
        card.appendChild(content)
      }

      this.container.appendChild(card)
    }
  }

  destroy() {
    if (this.contentCheckTimer) {
      clearTimeout(this.contentCheckTimer)
      this.contentCheckTimer = null
    }
    if (this.elementObserver) {
      this.elementObserver.disconnect()
      this.elementObserver = null
    }
    this.element.style.display = ''
    this.element.removeAttribute('data-immersive-translate-attached')
    if (this.container.parentNode) {
      this.container.parentNode.removeChild(this.container)
    }
  }
}

declare global {
  interface Window {
    __X_IMMERSIVE_TWEET_MANAGER__?: TweetTranslationManager
  }
}

export class TweetTranslationManager {
  private activeCards = new Map<HTMLElement, TweetTranslationCard>()
  private observer: MutationObserver | null = null
  private config: PublicTranslateConfig | null = null
  private scanTimer: ReturnType<typeof setTimeout> | null = null
  private lastScanAt = 0
  private scanPending = false
  private hotkeyListener: ((e: KeyboardEvent) => void) | null = null
  private messageListener: ((message: any, sender: any, sendResponse: any) => boolean | void) | null = null
  private readonly bindGlobalShortcuts: boolean

  constructor(options?: { bindGlobalShortcuts?: boolean }) {
    this.bindGlobalShortcuts = options?.bindGlobalShortcuts ?? true
  }

  isEnabled(): boolean {
    return Boolean(this.config?.tweetTranslateEnabled)
  }

  async start(initialConfig?: PublicTranslateConfig) {
    if (typeof window !== 'undefined') {
      if (window.__X_IMMERSIVE_TWEET_MANAGER__ && window.__X_IMMERSIVE_TWEET_MANAGER__ !== this) {
        window.__X_IMMERSIVE_TWEET_MANAGER__.destroy()
      }
      window.__X_IMMERSIVE_TWEET_MANAGER__ = this
    }

    if (this.bindGlobalShortcuts) {
      this.hotkeyListener = (e: KeyboardEvent) => {
        const activeTag = (document.activeElement?.tagName || '').toUpperCase()
        if (activeTag === 'INPUT' || activeTag === 'TEXTAREA' || (document.activeElement as HTMLElement)?.isContentEditable) {
          return
        }
        const isKeyA = e.code === 'KeyA' || e.key === 'a' || e.key === 'A' || e.key === 'å' || e.key === 'Å' || e.keyCode === 65
        if ((e.altKey || (e.metaKey && e.altKey)) && isKeyA) {
          e.preventDefault()
          e.stopPropagation()
          if (window.__IMMERSIVE_PAGE_TRANSLATION_MANAGER__?.isEnabled()) {
            void window.__IMMERSIVE_PAGE_TRANSLATION_MANAGER__.togglePageTranslation()
          } else {
            this.toggleAllTweets()
          }
        }
      }
      window.addEventListener('keydown', this.hotkeyListener, true)
    }

    const runtime = getExtensionRuntime()
    if (this.bindGlobalShortcuts && runtime?.onMessage) {
      this.messageListener = (message: any, _sender: any, sendResponse: any) => {
        if (message?.type === TRANSLATE_MSG.TOGGLE_PAGE_TRANSLATION) {
          if (window.__IMMERSIVE_PAGE_TRANSLATION_MANAGER__?.isEnabled()) {
            void window.__IMMERSIVE_PAGE_TRANSLATION_MANAGER__.togglePageTranslation()
          } else {
            this.toggleAllTweets()
          }
          if (sendResponse) sendResponse({ ok: true, status: 'toggled' })
          return true
        }
      }
      runtime.onMessage.addListener(this.messageListener as any)
    }

    try {
      this.config = initialConfig ?? await TranslateExtensionClient.getPublicConfig()
    } catch {
      this.config = toPublicTranslateConfig(DEFAULT_TRANSLATE_CONFIG)
    }

    if (!this.config.tweetTranslateEnabled) {
      return
    }

    this.ensureObserver()
    this.scanTweets()
  }

  private ensureObserver() {
    if (this.observer || typeof MutationObserver === 'undefined') return
    this.observer = new MutationObserver((mutations) => {
      const relevant = mutations.some((m) => {
        const el = m.target.nodeType === Node.ELEMENT_NODE ? m.target as Element : m.target.parentElement
        if (!el) return true
        return !el.closest('.x-immersive-tweet-container, .dualfeed-article-studio, .xf-jump-replies-btn, .xf-user-followers-badge, .xf-stat-ratio-badge')
      })
      if (!relevant) return

      const now = Date.now()
      const elapsed = now - this.lastScanAt
      if (elapsed >= TWEET_SCAN_THROTTLE_MS && !this.scanTimer) {
        this.scanTweets()
        return
      }
      this.scanPending = true
      if (!this.scanTimer) {
        this.scanTimer = setTimeout(() => {
          this.scanTimer = null
          if (this.scanPending) {
            this.scanPending = false
            this.scanTweets()
          }
        }, Math.max(0, TWEET_SCAN_THROTTLE_MS - elapsed))
      }
    })

    this.observer.observe(document.body || document.documentElement, {
      childList: true,
      subtree: true,
    })
  }

  toggleAllTweets() {
    this.scanTweets()
    if (this.activeCards.size === 0) {
      showTranslationToast('当前页面未检测到可翻译的外文推文', 'warning', 2000)
      return
    }
    let hasUntranslated = false
    this.activeCards.forEach((card) => {
      if (card.getStatus() !== 'translated') {
        hasUntranslated = true
      }
    })

    if (hasUntranslated) {
      showTranslationToast(`正在翻译当前信息流推文 (${this.activeCards.size} 条)...`, 'info', 2000)
      this.activeCards.forEach((card) => {
        void card.translate()
      })
    } else {
      showTranslationToast('已折叠 / 展开推文译文', 'info', 1800)
      this.activeCards.forEach((card) => {
        card.toggleCollapse()
      })
    }
  }

  async reloadConfig(nextConfig?: PublicTranslateConfig) {
    try {
      this.config = nextConfig ?? await TranslateExtensionClient.getPublicConfig()
      if (!this.config.tweetTranslateEnabled) {
        this.clearCardsAndObserver()
        return
      }
      this.ensureObserver()
      this.activeCards.forEach((card) => card.updateConfig(this.config!))
      this.scanTweets()
    } catch (err) {
      console.warn('[oh-my-x] Failed to reload tweet translation config:', err)
    }
  }

  private clearCardsAndObserver() {
    if (this.scanTimer) {
      clearTimeout(this.scanTimer)
      this.scanTimer = null
    }
    this.lastScanAt = 0
    this.scanPending = false
    if (this.observer) {
      this.observer.disconnect()
      this.observer = null
    }
    this.activeCards.forEach((card) => card.destroy())
    this.activeCards.clear()
  }

  scanTweets() {
    this.lastScanAt = Date.now()
    if (!this.config?.tweetTranslateEnabled) return

    this.activeCards.forEach((card, el) => {
      if (!el.isConnected) {
        card.destroy()
        this.activeCards.delete(el)
      }
    })

    const allContainers = document.querySelectorAll<HTMLElement>('.x-immersive-tweet-container')
    allContainers.forEach((container) => {
      const prev = container.previousElementSibling
      if (!prev || !prev.matches(TWEET_TEXT_SELECTOR) || !prev.isConnected) {
        container.remove()
      }
    })

    const tweetTextElements = document.querySelectorAll<HTMLElement>(TWEET_TEXT_SELECTOR)

    tweetTextElements.forEach((el) => {
      const existingCard = this.activeCards.get(el)
      if (existingCard) {
        existingCard.checkContentUpdate()
        return
      }

      const next = el.nextElementSibling
      if (next?.classList.contains('x-immersive-tweet-container')) {
        next.remove()
      }

      const card = new TweetTranslationCard(el, this.config!)
      this.activeCards.set(el, card)
      card.init()
    })
  }

  destroy() {
    if (typeof window !== 'undefined' && window.__X_IMMERSIVE_TWEET_MANAGER__ === this) {
      delete window.__X_IMMERSIVE_TWEET_MANAGER__
    }
    if (this.hotkeyListener) {
      window.removeEventListener('keydown', this.hotkeyListener, true)
      this.hotkeyListener = null
    }
    const runtime = getExtensionRuntime()
    if (this.messageListener && runtime?.onMessage) {
      runtime.onMessage.removeListener?.(this.messageListener as any)
      this.messageListener = null
    }
    this.clearCardsAndObserver()
  }
}
