import { TranslateExtensionClient } from '../../../shared/translate/extension-client'
import { getExtensionRuntime, TRANSLATE_MSG } from '../../../shared/translate/messages'
import { createTranslationCopyButton } from '../../../shared/translate/translation-copy'
import {
  attachInlineTranslation,
  extractParagraphText,
  findPageTranslatableElements,
  injectGlobalTranslationStyles,
  isElementInViewport,
  removeInlineTranslation,
  setElementDisplayMode,
} from '../../../shared/translate/paragraph-text'
import type { PublicTranslateConfig } from '../../../shared/translate/types'
import { ACCENT, accentAlpha } from '../../utilities/colors'

declare global {
  interface Window {
    __IMMERSIVE_PAGE_TRANSLATION_MANAGER__?: PageTranslationManager
    __IMMERSIVE_PARAGRAPH_MANAGER__?: PageTranslationManager
  }
}

export function showTranslationToast(
  message: string,
  type: 'info' | 'success' | 'warning' | 'error' = 'info',
  duration = 3000,
) {
  if (typeof document === 'undefined') return
  const existing = document.getElementById('dualfeed-toast-notification')
  if (existing) {
    existing.remove()
  }

  const toast = document.createElement('div')
  toast.id = 'dualfeed-toast-notification'
  toast.style.cssText = `
    position: fixed;
    top: 24px;
    left: 50%;
    transform: translateX(-50%);
    z-index: 2147483647;
    background: ${type === 'error' ? 'rgba(239, 68, 68, 0.95)' : type === 'warning' ? 'rgba(245, 158, 11, 0.95)' : type === 'success' ? 'rgba(16, 185, 129, 0.95)' : 'rgba(15, 23, 42, 0.92)'};
    color: #FFFFFF;
    border: 1px solid rgba(255, 255, 255, 0.2);
    border-radius: 9999px;
    padding: 8px 20px;
    font-size: 13px;
    font-weight: 600;
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.3);
    backdrop-filter: blur(8px);
    pointer-events: none;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    transition: opacity 0.25s ease, transform 0.25s ease;
  `
  toast.textContent = message

  const target = document.body || document.documentElement
  if (target) {
    target.appendChild(toast)
  }

  setTimeout(() => {
    toast.style.opacity = '0'
    toast.style.transform = 'translateX(-50%) translateY(-8px)'
    setTimeout(() => toast.remove(), 260)
  }, duration)
}

export class PageTranslationManager {
  private config: PublicTranslateConfig | null = null
  private status: 'idle' | 'translating' | 'translated' | 'error' = 'idle'
  private displayMode: 'bilingual' | 'target-only' = 'bilingual'
  private activeElements = new Set<HTMLElement>()
  private totalCount = 0
  private finishedCount = 0
  private errorMessage = ''
  private translationRun = 0

  private floatBallEl: HTMLElement | null = null
  private menuEl: HTMLElement | null = null
  private badgeEl: HTMLElement | null = null
  private isMenuPinned = false
  private menuTimer: ReturnType<typeof setTimeout> | null = null
  private outsideClickListener: ((e: MouseEvent) => void) | null = null
  private hotkeyListener: ((e: KeyboardEvent) => void) | null = null
  private messageListener: ((message: any, sender: any, sendResponse: any) => boolean | void) | null = null
  private isDragging = false
  private justDragged = false
  private dragPointerId: number | null = null
  private dragStartX = 0
  private dragStartY = 0
  private dragInitialLeft = 0
  private dragInitialTop = 0
  private pointerDownListener: ((e: PointerEvent) => void) | null = null
  private pointerMoveListener: ((e: PointerEvent) => void) | null = null
  private pointerUpListener: ((e: PointerEvent) => void) | null = null
  private resizeListener: (() => void) | null = null
  private readonly bindGlobalShortcuts: boolean
  private static readonly POSITION_KEY = 'dualfeed_float_ball_pos'

  constructor(options?: { bindGlobalShortcuts?: boolean }) {
    this.bindGlobalShortcuts = options?.bindGlobalShortcuts ?? true
  }

  isEnabled(): boolean {
    return Boolean(this.config?.pageParagraphTranslateEnabled)
  }

  async start(initialConfig?: PublicTranslateConfig) {
    if (typeof window !== 'undefined') {
      window.__IMMERSIVE_PAGE_TRANSLATION_MANAGER__ = this
      window.__IMMERSIVE_PARAGRAPH_MANAGER__ = this
    }

    injectGlobalTranslationStyles()
    if (this.bindGlobalShortcuts) {
      this.setupListeners()
    }

    try {
      this.config = initialConfig ?? await TranslateExtensionClient.getPublicConfig()
      if (this.config.tweetDisplayMode) {
        this.displayMode = this.config.tweetDisplayMode
      }
    } catch (err) {
      console.warn('[oh-my-x] Failed to load paragraph translation config:', err)
    }

    if (this.config?.pageParagraphTranslateEnabled) {
      this.renderFloatBall()
    }

    if (this.config?.pageParagraphTranslateEnabled && this.config?.pageParagraphAutoTranslate) {
      void this.translatePage()
    }
  }

  async reloadConfig(nextConfig?: PublicTranslateConfig) {
    try {
      const prevAuto = this.config?.pageParagraphAutoTranslate
      this.config = nextConfig ?? await TranslateExtensionClient.getPublicConfig()
      if (this.config.tweetDisplayMode) {
        this.displayMode = this.config.tweetDisplayMode
      }
      if (this.config.pageParagraphTranslateEnabled) {
        this.renderFloatBall()
        this.updateFloatBallUI()
        if (!prevAuto && this.config.pageParagraphAutoTranslate && this.status === 'idle') {
          void this.translatePage()
        }
      } else {
        this.removeFloatBall()
      }
    } catch {
      // ignore
    }
  }

  private setupListeners() {
    this.hotkeyListener = (e: KeyboardEvent) => {
      const activeTag = (document.activeElement?.tagName || '').toUpperCase()
      if (activeTag === 'INPUT' || activeTag === 'TEXTAREA' || (document.activeElement as HTMLElement)?.isContentEditable) {
        return
      }

      const isKeyA = e.code === 'KeyA' || e.key === 'a' || e.key === 'A' || e.key === 'å' || e.key === 'Å' || e.keyCode === 65
      if ((e.altKey || (e.metaKey && e.altKey)) && isKeyA) {
        e.preventDefault()
        e.stopPropagation()
        void this.togglePageTranslation()
      }
    }
    window.addEventListener('keydown', this.hotkeyListener, true)

    const runtime = getExtensionRuntime()
    if (runtime?.onMessage) {
      this.messageListener = (message: any, _sender: any, sendResponse: any) => {
        if (
          message?.type !== TRANSLATE_MSG.TOGGLE_PAGE_TRANSLATION
          && message?.type !== TRANSLATE_MSG.RESTORE_PAGE_TRANSLATION
          && message?.type !== TRANSLATE_MSG.SET_PAGE_DISPLAY_MODE
        ) {
          return undefined
        }
        void this.handleActionMessage(message).then((res) => {
          if (sendResponse) sendResponse(res)
        })
        return true
      }
      runtime.onMessage.addListener(this.messageListener as any)
    }
  }

  async handleActionMessage(message: any): Promise<{ ok: boolean; status?: string }> {
    if (!message || typeof message !== 'object') return { ok: false }

    if (message.type === TRANSLATE_MSG.TOGGLE_PAGE_TRANSLATION) {
      await this.togglePageTranslation()
      return { ok: true, status: this.status }
    }

    if (message.type === TRANSLATE_MSG.RESTORE_PAGE_TRANSLATION) {
      this.restorePage()
      return { ok: true, status: this.status }
    }

    if (message.type === TRANSLATE_MSG.SET_PAGE_DISPLAY_MODE) {
      const mode = message.payload?.mode
      if (mode === 'bilingual' || mode === 'target-only') {
        this.setDisplayMode(mode)
        return { ok: true, status: this.status }
      }
    }

    return { ok: false }
  }

  async togglePageTranslation() {
    if (this.status === 'translated') {
      this.restorePage()
    } else {
      await this.translatePage()
    }
  }

  async translatePage(options?: { force?: boolean }) {
    if (this.status === 'translating') {
      return
    }

    const run = ++this.translationRun
    const targetLang = this.config?.targetLang || 'zh-CN'
    const rootEl = document.body || document.documentElement
    const candidates = findPageTranslatableElements(rootEl, targetLang)

    if (candidates.length === 0) {
      this.status = 'idle'
      showTranslationToast('当前页面未检测到可翻译的外文正文', 'warning', 2500)
      this.updateFloatBallUI('未发现需翻译的外文正文')
      setTimeout(() => this.updateFloatBallUI(), 2500)
      return
    }

    this.status = 'translating'
    this.errorMessage = ''
    this.totalCount = candidates.length
    this.finishedCount = 0
    this.updateFloatBallUI()
    showTranslationToast(`正在提取并翻译网页 (${candidates.length} 段)...`, 'info', 2000)

    const inViewport: HTMLElement[] = []
    const offscreen: HTMLElement[] = []
    for (const el of candidates) {
      if (isElementInViewport(el)) {
        inViewport.push(el)
      } else {
        offscreen.push(el)
      }
    }
    const queue = [...inViewport, ...offscreen]

    const BATCH_SIZE = 6
    const CONCURRENCY = 3
    let nextOffset = 0
    const isCurrent = () => run === this.translationRun && this.status === 'translating'
    const worker = async () => {
      while (isCurrent() && nextOffset < queue.length) {
        const offset = nextOffset
        nextOffset += BATCH_SIZE
        const batch = queue.slice(offset, offset + BATCH_SIZE)
        const batchTexts = batch.map((el) => extractParagraphText(el))
        const { translations } = await TranslateExtensionClient.translateBatchText(
          batchTexts,
          Boolean(options?.force),
        )
        if (!isCurrent()) return
        for (let j = 0; j < batch.length; j++) {
          const el = batch[j]
          const translation = translations[j] || ''
          if (translation && el.isConnected) {
            attachInlineTranslation(el, translation, this.displayMode)
            this.activeElements.add(el)
          }
        }
        this.finishedCount += batch.length
        this.updateFloatBallUI()
      }
    }

    try {
      await Promise.all(Array.from(
        { length: Math.min(CONCURRENCY, Math.ceil(queue.length / BATCH_SIZE)) },
        () => worker(),
      ))
      if (isCurrent()) {
        this.status = 'translated'
        this.updateFloatBallUI()
        showTranslationToast(`✓ 全页翻译完成 (共 ${this.totalCount} 段)`, 'success', 2500)
      }
    } catch (err) {
      if (!isCurrent()) return
      this.status = 'error'
      this.errorMessage = err instanceof Error ? err.message : String(err)
      this.updateFloatBallUI()
      showTranslationToast(`翻译失败: ${this.errorMessage}`, 'error', 4500)
    }
  }

  restorePage() {
    this.translationRun++
    if (typeof document !== 'undefined') {
      document.documentElement.removeAttribute('data-dualfeed-display-mode')
      document.body?.removeAttribute('data-dualfeed-display-mode')
    }

    const allTranslated = new Set<HTMLElement>(this.activeElements)
    if (typeof document !== 'undefined') {
      document.querySelectorAll<HTMLElement>('[data-dualfeed-translated="true"]').forEach((el) => {
        allTranslated.add(el)
      })
    }

    allTranslated.forEach((el) => {
      removeInlineTranslation(el)
    })
    this.activeElements.clear()
    this.status = 'idle'
    this.finishedCount = 0
    this.totalCount = 0
    this.updateFloatBallUI()
    showTranslationToast('已还原原始网页', 'info', 2000)
  }

  setDisplayMode(mode: 'bilingual' | 'target-only') {
    this.displayMode = mode

    if (typeof document !== 'undefined') {
      if (mode === 'target-only') {
        document.documentElement.setAttribute('data-dualfeed-display-mode', 'target-only')
        document.body?.setAttribute('data-dualfeed-display-mode', 'target-only')
      } else {
        document.documentElement.removeAttribute('data-dualfeed-display-mode')
        document.body?.removeAttribute('data-dualfeed-display-mode')
      }
    }

    const targetElements = new Set<HTMLElement>(this.activeElements)
    if (typeof document !== 'undefined') {
      document.querySelectorAll<HTMLElement>('[data-dualfeed-translated="true"]').forEach((el) => {
        targetElements.add(el)
      })
    }

    targetElements.forEach((el) => {
      setElementDisplayMode(el, mode)
    })
    this.updateFloatBallUI()
  }

  getStatus() {
    return {
      status: this.status,
      displayMode: this.displayMode,
      total: this.totalCount,
      finished: this.finishedCount,
      errorMessage: this.errorMessage,
    }
  }

  private showMenu() {
    if (this.isDragging) return
    if (this.menuTimer) {
      clearTimeout(this.menuTimer)
      this.menuTimer = null
    }
    if (this.menuEl) {
      this.updateMenuPlacement()
      this.menuEl.style.display = 'flex'
      this.updateFloatBallUI()
    }
    const button = this.floatBallEl?.querySelector('.dualfeed-float-ball-btn') as HTMLElement | null
    if (button) {
      button.style.transform = 'scale(1.06)'
    }
  }

  private scheduleHideMenu(delay = 280) {
    if (this.menuTimer) {
      clearTimeout(this.menuTimer)
    }
    this.menuTimer = setTimeout(() => {
      if (!this.isMenuPinned && this.menuEl) {
        this.menuEl.style.display = 'none'
        const button = this.floatBallEl?.querySelector('.dualfeed-float-ball-btn') as HTMLElement | null
        if (button) {
          button.style.transform = 'scale(1)'
        }
      }
    }, delay)
  }

  private updateMenuPlacement() {
    if (!this.floatBallEl || !this.menuEl) return
    const rect = this.floatBallEl.getBoundingClientRect()
    const bridge = this.menuEl.querySelector('.dualfeed-menu-bridge') as HTMLElement | null

    const hasTop = Boolean(this.floatBallEl.style.top && Number.isFinite(parseFloat(this.floatBallEl.style.top)))
    const hasLeft = Boolean(this.floatBallEl.style.left && Number.isFinite(parseFloat(this.floatBallEl.style.left)))
    const currentTop = hasTop ? parseFloat(this.floatBallEl.style.top) : (rect.top || 0)
    const currentLeft = hasLeft ? parseFloat(this.floatBallEl.style.left) : (rect.left || 0)

    const isTopHalf = currentTop < 240
    if (isTopHalf) {
      this.menuEl.style.top = '52px'
      this.menuEl.style.bottom = 'auto'
      if (bridge) {
        bridge.style.top = '-16px'
        bridge.style.bottom = 'auto'
      }
    } else {
      this.menuEl.style.bottom = '52px'
      this.menuEl.style.top = 'auto'
      if (bridge) {
        bridge.style.bottom = '-16px'
        bridge.style.top = 'auto'
      }
    }

    const isLeftHalf = currentLeft < 220
    if (isLeftHalf) {
      this.menuEl.style.left = '0'
      this.menuEl.style.right = 'auto'
      if (bridge) {
        bridge.style.left = '0'
        bridge.style.right = 'auto'
      }
    } else {
      this.menuEl.style.right = '0'
      this.menuEl.style.left = 'auto'
      if (bridge) {
        bridge.style.right = '0'
        bridge.style.left = 'auto'
      }
    }
  }

  private saveFloatBallPosition() {
    if (!this.floatBallEl || typeof window === 'undefined') return
    const rect = this.floatBallEl.getBoundingClientRect()
    const winW = window.innerWidth || 1024
    const winH = window.innerHeight || 768
    const hasTop = Boolean(this.floatBallEl.style.top && Number.isFinite(parseFloat(this.floatBallEl.style.top)))
    const hasLeft = Boolean(this.floatBallEl.style.left && Number.isFinite(parseFloat(this.floatBallEl.style.left)))
    const currentLeft = hasLeft ? parseFloat(this.floatBallEl.style.left) : (rect.left || 0)
    const currentTop = hasTop ? parseFloat(this.floatBallEl.style.top) : (rect.top || 0)
    const pos = {
      ratioX: currentLeft / Math.max(1, winW),
      ratioY: currentTop / Math.max(1, winH),
    }
    try {
      localStorage.setItem(PageTranslationManager.POSITION_KEY, JSON.stringify(pos))
    } catch {
      // ignore
    }
  }

  private restoreFloatBallPosition() {
    if (!this.floatBallEl || typeof window === 'undefined') return
    try {
      const saved = localStorage.getItem(PageTranslationManager.POSITION_KEY)
      if (!saved) return
      const parsed = JSON.parse(saved)
      if (!parsed || typeof parsed.ratioX !== 'number' || typeof parsed.ratioY !== 'number') return

      const winW = window.innerWidth || 1024
      const winH = window.innerHeight || 768
      const ballWidth = this.floatBallEl.offsetWidth || 44
      const ballHeight = this.floatBallEl.offsetHeight || 44
      const padding = 8

      const left = Math.min(Math.max(padding, parsed.ratioX * winW), winW - ballWidth - padding)
      const top = Math.min(Math.max(padding, parsed.ratioY * winH), winH - ballHeight - padding)

      this.floatBallEl.style.left = `${left}px`
      this.floatBallEl.style.top = `${top}px`
      this.floatBallEl.style.right = 'auto'
      this.floatBallEl.style.bottom = 'auto'
      this.updateMenuPlacement()
    } catch {
      // ignore
    }
  }

  private renderFloatBall() {
    if (this.floatBallEl || !document.body) return

    const ball = document.createElement('div')
    ball.className = 'dualfeed-float-ball'
    ball.style.cssText = `
      position: fixed;
      bottom: 28px;
      right: 28px;
      z-index: 2147483645;
      user-select: none;
      -webkit-user-select: none;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
    `

    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'dualfeed-float-ball-btn'
    button.setAttribute('title', '沉浸式双语翻译 (Alt + A) | 拖动调整位置 | 右键锁定菜单')
    button.style.cssText = `
      width: 44px;
      height: 44px;
      border-radius: 50%;
      background: rgba(15, 23, 42, 0.92);
      color: #F8FAFC;
      border: 1px solid rgba(255, 255, 255, 0.2);
      box-shadow: 0 4px 16px rgba(0, 0, 0, 0.25);
      cursor: grab;
      display: flex;
      align-items: center;
      justify-content: center;
      backdrop-filter: blur(8px);
      transition: transform 0.2s cubic-bezier(0.16, 1, 0.3, 1), box-shadow 0.2s ease;
      outline: none;
      padding: 0;
      position: relative;
      touch-action: none;
    `

    button.innerHTML = `
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="pointer-events: none;">
        <circle cx="12" cy="12" r="10"></circle>
        <line x1="2" y1="12" x2="22" y2="12"></line>
        <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"></path>
      </svg>
    `

    const badge = document.createElement('div')
    badge.className = 'dualfeed-float-ball-badge'
    badge.style.cssText = `
      position: absolute;
      top: -3px;
      right: -3px;
      min-width: 16px;
      height: 16px;
      border-radius: 8px;
      background: ${ACCENT};
      color: #FFFFFF;
      font-size: 10px;
      font-weight: 600;
      display: none;
      align-items: center;
      justify-content: center;
      padding: 0 4px;
      box-shadow: 0 2px 4px rgba(0,0,0,0.3);
      pointer-events: none;
    `
    button.appendChild(badge)
    this.badgeEl = badge

    const menu = document.createElement('div')
    menu.className = 'dualfeed-float-ball-menu'
    menu.style.cssText = `
      position: absolute;
      bottom: 52px;
      right: 0;
      width: 204px;
      background: rgba(15, 23, 42, 0.96);
      border: 1px solid rgba(255, 255, 255, 0.15);
      border-radius: 12px;
      box-shadow: 0 10px 25px rgba(0, 0, 0, 0.4);
      padding: 12px;
      backdrop-filter: blur(12px);
      display: none;
      flex-direction: column;
      gap: 10px;
      color: #F8FAFC;
      font-size: 13px;
    `

    const bridge = document.createElement('div')
    bridge.className = 'dualfeed-menu-bridge'
    bridge.style.cssText = `
      position: absolute;
      bottom: -16px;
      right: 0;
      width: 100%;
      height: 16px;
      background: transparent;
      pointer-events: auto;
    `
    menu.appendChild(bridge)

    this.pointerDownListener = (e: PointerEvent) => {
      if (e.button !== 0 || !this.floatBallEl) return

      this.dragPointerId = e.pointerId
      this.dragStartX = e.clientX
      this.dragStartY = e.clientY
      this.isDragging = false
      this.justDragged = false

      const rect = this.floatBallEl.getBoundingClientRect()
      const winW = (typeof window !== 'undefined' ? window.innerWidth : 0) || 1024
      const winH = (typeof window !== 'undefined' ? window.innerHeight : 0) || 768
      const hasTop = Boolean(this.floatBallEl.style.top && Number.isFinite(parseFloat(this.floatBallEl.style.top)))
      const hasLeft = Boolean(this.floatBallEl.style.left && Number.isFinite(parseFloat(this.floatBallEl.style.left)))
      this.dragInitialLeft = hasLeft ? parseFloat(this.floatBallEl.style.left) : (rect.left || (winW - 28 - 44))
      this.dragInitialTop = hasTop ? parseFloat(this.floatBallEl.style.top) : (rect.top || (winH - 28 - 44))

      window.addEventListener('pointermove', this.pointerMoveListener!, { passive: false })
      window.addEventListener('pointerup', this.pointerUpListener!)
      window.addEventListener('pointercancel', this.pointerUpListener!)
    }

    this.pointerMoveListener = (e: PointerEvent) => {
      if (this.dragPointerId !== null && e.pointerId !== this.dragPointerId) return
      if (!this.floatBallEl) return

      const deltaX = e.clientX - this.dragStartX
      const deltaY = e.clientY - this.dragStartY

      if (!this.isDragging) {
        if (deltaX * deltaX + deltaY * deltaY > 16) {
          this.isDragging = true
          button.style.cursor = 'grabbing'
          this.isMenuPinned = false
          if (this.menuEl) this.menuEl.style.display = 'none'
        } else {
          return
        }
      }

      e.preventDefault()

      const winW = (typeof window !== 'undefined' ? window.innerWidth : 0) || 1024
      const winH = (typeof window !== 'undefined' ? window.innerHeight : 0) || 768
      const ballWidth = this.floatBallEl.offsetWidth || 44
      const ballHeight = this.floatBallEl.offsetHeight || 44
      const padding = 8

      const targetLeft = Math.min(Math.max(padding, winW - ballWidth - padding), Math.max(padding, this.dragInitialLeft + deltaX))
      const targetTop = Math.min(Math.max(padding, winH - ballHeight - padding), Math.max(padding, this.dragInitialTop + deltaY))

      this.floatBallEl.style.left = `${targetLeft}px`
      this.floatBallEl.style.top = `${targetTop}px`
      this.floatBallEl.style.right = 'auto'
      this.floatBallEl.style.bottom = 'auto'
    }

    this.pointerUpListener = (e: PointerEvent) => {
      if (this.dragPointerId !== null && e.pointerId !== this.dragPointerId) return

      window.removeEventListener('pointermove', this.pointerMoveListener!)
      window.removeEventListener('pointerup', this.pointerUpListener!)
      window.removeEventListener('pointercancel', this.pointerUpListener!)
      this.dragPointerId = null
      button.style.cursor = 'grab'

      if (this.isDragging) {
        this.justDragged = true
        this.isDragging = false
        setTimeout(() => {
          this.justDragged = false
        }, 80)

        this.updateMenuPlacement()
        this.saveFloatBallPosition()
      }
    }

    button.addEventListener('pointerdown', this.pointerDownListener)

    this.resizeListener = () => {
      if (!this.floatBallEl) return
      const rect = this.floatBallEl.getBoundingClientRect()
      const winW = (typeof window !== 'undefined' ? window.innerWidth : 0) || 1024
      const winH = (typeof window !== 'undefined' ? window.innerHeight : 0) || 768
      const ballWidth = this.floatBallEl.offsetWidth || 44
      const ballHeight = this.floatBallEl.offsetHeight || 44
      const padding = 8

      const maxLeft = Math.max(padding, winW - ballWidth - padding)
      const maxTop = Math.max(padding, winH - ballHeight - padding)

      const currentLeft = rect.left || (parseInt(this.floatBallEl.style.left, 10) || 0)
      const currentTop = rect.top || (parseInt(this.floatBallEl.style.top, 10) || 0)

      if (currentLeft > maxLeft || currentTop > maxTop) {
        this.floatBallEl.style.left = `${Math.min(maxLeft, Math.max(padding, currentLeft))}px`
        this.floatBallEl.style.top = `${Math.min(maxTop, Math.max(padding, currentTop))}px`
        this.floatBallEl.style.right = 'auto'
        this.floatBallEl.style.bottom = 'auto'
        this.updateMenuPlacement()
      }
    }
    window.addEventListener('resize', this.resizeListener)

    button.addEventListener('click', (e) => {
      if (this.isDragging || this.justDragged) {
        e.preventDefault()
        e.stopPropagation()
        return
      }
      e.stopPropagation()
      void this.togglePageTranslation()
    })

    button.addEventListener('contextmenu', (e) => {
      e.preventDefault()
      e.stopPropagation()
      this.isMenuPinned = true
      this.showMenu()
    })

    ball.addEventListener('mouseenter', () => {
      if (this.isDragging) return
      this.showMenu()
    })
    ball.addEventListener('mouseleave', () => this.scheduleHideMenu(280))
    menu.addEventListener('mouseenter', () => {
      if (this.isDragging) return
      this.showMenu()
    })
    menu.addEventListener('mouseleave', () => this.scheduleHideMenu(280))

    this.outsideClickListener = (e: MouseEvent) => {
      const target = e.target as Node | null
      if (ball && target && !ball.contains(target)) {
        this.isMenuPinned = false
        if (this.menuEl) this.menuEl.style.display = 'none'
        button.style.transform = 'scale(1)'
      }
    }
    document.addEventListener('click', this.outsideClickListener, true)

    ball.appendChild(button)
    ball.appendChild(menu)
    document.body.appendChild(ball)

    this.floatBallEl = ball
    this.menuEl = menu
    this.restoreFloatBallPosition()
    this.updateFloatBallUI()
  }

  private removeFloatBall() {
    if (this.outsideClickListener) {
      document.removeEventListener('click', this.outsideClickListener, true)
      this.outsideClickListener = null
    }
    if (this.menuTimer) {
      clearTimeout(this.menuTimer)
      this.menuTimer = null
    }
    if (this.pointerMoveListener) {
      window.removeEventListener('pointermove', this.pointerMoveListener)
      this.pointerMoveListener = null
    }
    if (this.pointerUpListener) {
      window.removeEventListener('pointerup', this.pointerUpListener)
      this.pointerUpListener = null
    }
    if (this.resizeListener) {
      window.removeEventListener('resize', this.resizeListener)
      this.resizeListener = null
    }
    if (this.floatBallEl) {
      this.floatBallEl.remove()
      this.floatBallEl = null
      this.menuEl = null
      this.badgeEl = null
    }
  }

  private updateFloatBallUI(customStatusText?: string) {
    if (!this.menuEl || !this.floatBallEl) return

    if (this.badgeEl) {
      if (this.status === 'translating') {
        this.badgeEl.style.display = 'flex'
        this.badgeEl.style.background = ACCENT
        this.badgeEl.style.color = '#FFFFFF'
        this.badgeEl.textContent = '...'
      } else if (this.status === 'translated') {
        this.badgeEl.style.display = 'flex'
        this.badgeEl.style.background = '#10B981'
        this.badgeEl.style.color = '#FFFFFF'
        this.badgeEl.textContent = '✓'
      } else {
        this.badgeEl.style.display = 'none'
      }
    }

    const statusText =
      customStatusText ||
      (this.status === 'translating'
        ? `正在翻译 ${this.finishedCount}/${this.totalCount}`
        : this.status === 'translated'
          ? `已翻译 ${this.activeElements.size} 段`
          : this.status === 'error'
            ? '翻译出错'
            : '网页沉浸式翻译')

    this.menuEl.innerHTML = `
      <div style="display: flex; align-items: center; justify-content: space-between; border-bottom: 1px solid rgba(255,255,255,0.1); padding-bottom: 8px;">
        <span style="font-weight: 600; font-size: 13px;">${statusText}</span>
        <span style="font-size: 11px; color: #94A3B8;">Alt+A</span>
      </div>

      <div style="display: flex; gap: 6px;">
        <button id="dualfeed-action-toggle" type="button" style="
          flex: 1;
          padding: 6px 10px;
          border-radius: 6px;
          border: none;
          background: ${this.status === 'translated' ? 'rgba(239, 68, 68, 0.2)' : accentAlpha(0.2)};
          color: ${this.status === 'translated' ? '#F87171' : ACCENT};
          font-weight: 600;
          font-size: 12px;
          cursor: pointer;
        ">
          ${this.status === 'translated' ? '还原原文' : this.status === 'translating' ? '翻译中...' : '翻译此页'}
        </button>
      </div>

      ${
        this.status === 'translated'
          ? `
        <div style="display: flex; gap: 4px; background: rgba(0,0,0,0.35); padding: 3px; border-radius: 8px;">
          <button id="dualfeed-mode-bilingual" type="button" style="
            flex: 1; padding: 6px 8px; border-radius: 6px; border: none; font-size: 12px; font-weight: 600; cursor: pointer;
            background: ${this.displayMode === 'bilingual' ? 'rgba(255,255,255,0.18)' : 'transparent'};
            color: ${this.displayMode === 'bilingual' ? '#FFFFFF' : '#94A3B8'};
          ">双语对照</button>
          <button id="dualfeed-mode-target" type="button" style="
            flex: 1; padding: 6px 8px; border-radius: 6px; border: none; font-size: 12px; font-weight: 600; cursor: pointer;
            background: ${this.displayMode === 'target-only' ? 'rgba(255,255,255,0.18)' : 'transparent'};
            color: ${this.displayMode === 'target-only' ? '#FFFFFF' : '#94A3B8'};
          ">仅译文</button>
        </div>
      `
          : ''
      }
      <div class="dualfeed-menu-bridge" style="position: absolute; bottom: -16px; right: 0; width: 100%; height: 16px; background: transparent; pointer-events: auto;"></div>
    `

    if (this.activeElements.size > 0) {
      const copyButton = createTranslationCopyButton(() => {
        return Array.from(document.querySelectorAll<HTMLElement>('.dualfeed-inline-translation'))
          .filter((element) => this.activeElements.has(element.previousElementSibling as HTMLElement))
          .map((element) => element.querySelector('.dualfeed-translation-text')?.textContent || '')
          .filter((text) => text.trim())
          .join('\n\n')
      }, '复制本页已生成译文')
      copyButton.style.marginLeft = '0'
      copyButton.style.padding = '6px 10px'
      this.menuEl.appendChild(copyButton)
    }

    const toggleBtn = this.menuEl.querySelector('#dualfeed-action-toggle') as HTMLButtonElement | null
    toggleBtn?.addEventListener('click', (e) => {
      e.stopPropagation()
      void this.togglePageTranslation()
    })

    const bilingualBtn = this.menuEl.querySelector('#dualfeed-mode-bilingual') as HTMLButtonElement | null
    bilingualBtn?.addEventListener('click', (e) => {
      e.stopPropagation()
      this.setDisplayMode('bilingual')
      showTranslationToast('已切换为：双语对照', 'info', 1500)
    })

    const targetBtn = this.menuEl.querySelector('#dualfeed-mode-target') as HTMLButtonElement | null
    targetBtn?.addEventListener('click', (e) => {
      e.stopPropagation()
      this.setDisplayMode('target-only')
      showTranslationToast('已切换为：仅显示译文', 'info', 1500)
    })
  }

  destroy() {
    if (typeof window !== 'undefined') {
      if (window.__IMMERSIVE_PAGE_TRANSLATION_MANAGER__ === this) {
        delete window.__IMMERSIVE_PAGE_TRANSLATION_MANAGER__
      }
      if (window.__IMMERSIVE_PARAGRAPH_MANAGER__ === this) {
        delete window.__IMMERSIVE_PARAGRAPH_MANAGER__
      }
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

    this.removeFloatBall()
    this.restorePage()
  }
}

export { PageTranslationManager as ParagraphTranslationManager }
