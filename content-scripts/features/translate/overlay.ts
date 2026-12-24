import { OPEN_SETTINGS } from '../../../shared/ai-request'
import { isExtensionContextInvalidated } from '../../../shared/extension-context'
import { ASRService } from '../../../shared/translate/asr'
import { TranslateExtensionClient } from '../../../shared/translate/extension-client'
import { getExtensionRuntime } from '../../../shared/translate/messages'
import { LiveASRSession, type LiveASRStatus } from '../../../shared/translate/live-asr'
import {
  extractHlsSubtitles,
  prepareSubtitlesWithoutPlayback,
} from '../../../shared/translate/media-pipeline'
import { extractVideoMediaId } from '../../../shared/translate/media-probe'
import {
  activeSubtitlePreparation,
  trackSubtitlePreparation,
} from '../../../shared/translate/preparation-registry'
import {
  isPortraitVideo,
  segmentSubtitlesForDisplayWithResult,
  subtitleDisplayWeightLimit,
} from '../../../shared/translate/sentence-segmentation'
import {
  hasMeaningfulSubtitleText,
  MAX_SENTENCE_DISPLAY_WEIGHT,
  mergeSubtitleItems,
  segmentSubtitleItemsIntoSentences,
} from '../../../shared/translate/transcription'
import { createTranslationCopyButton } from '../../../shared/translate/translation-copy'
import {
  hasUsableSubtitleTranslation,
  TranslationService,
} from '../../../shared/translate/translator'
import {
  canSegmentSentencesWithModel,
  translationCacheKey,
  type PublicTranslateConfig,
  type SubtitleCacheRecord,
  type SubtitleItem,
  type SubtitleSegmentationMethod,
} from '../../../shared/translate/types'
import { createStableVideoId } from '../../../shared/translate/video-sites'
import { findTweetIdForVideo } from '../../../shared/translate/x-media'
import { ACCENT } from '../../utilities/colors'

interface ResponsiveSubtitleLayout {
  sourceSize: number
  targetSize: number
  boxPadding: string
  lineHeight: number
  lineGap: number
  bottomOffset: number
  maxWidthPct: number
  copyPaddingRight: number
}

interface SubtitleDragState {
  pointerId: number
  startClientX: number
  startClientY: number
  startOffsetX: number
  startOffsetY: number
  subtitleRect: DOMRect
  videoRect: DOMRect
}

const WHISPER_HALLUCINATION_PATTERN = /^(?:shh+|you|thank\s*you|thanks(?:\s+for\s+watching)?|bye|goodbye|uh+|um+|oh+|hmm+|huh|music|applause|laughter|subtitles?.*|amara\.?org|subscribe)$/iu
const IDLE_FADE_DELAY_MS = 5000
const SUBTITLE_LEAD_SECONDS = 0.22

function clamp(value: number, minimum: number, maximum: number): number {
  if (minimum > maximum) return (minimum + maximum) / 2
  return Math.min(maximum, Math.max(minimum, value))
}

function openExtensionSettings(module: string = 'settings'): void {
  const runtime = getExtensionRuntime()
  if (!runtime?.sendMessage) return
  try {
    const result = runtime.sendMessage({ type: OPEN_SETTINGS, module })
    if (result && typeof (result as Promise<unknown>).catch === 'function') {
      void (result as Promise<unknown>).catch(() => {})
    }
  } catch {
    // 扩展上下文已失效时静默忽略
  }
}

export function responsiveSubtitleLayout(
  configuredSize: number,
  videoWidth: number,
  videoHeight: number,
): ResponsiveSubtitleLayout {
  const base = Math.min(28, Math.max(14, Math.round(configuredSize)))
  const portrait = isPortraitVideo(videoWidth, videoHeight)

  if (videoWidth <= 240 || videoHeight <= 180) {
    return {
      sourceSize: Math.min(base, 12),
      targetSize: Math.min(Math.max(11, base - 1), 11),
      boxPadding: '4px 8px',
      lineHeight: 1.25,
      lineGap: 2,
      bottomOffset: 42,
      maxWidthPct: 94,
      copyPaddingRight: 28,
    }
  }

  if ((portrait && videoWidth <= 480) || videoWidth <= 420) {
    return {
      sourceSize: videoWidth <= 320 ? Math.min(base, 13) : Math.min(base, 14),
      targetSize: videoWidth <= 320 ? Math.min(Math.max(12, base - 1), 13) : Math.min(Math.max(13, base - 1), 14),
      boxPadding: '6px 10px',
      lineHeight: 1.3,
      lineGap: 3,
      bottomOffset: 56,
      maxWidthPct: 94,
      copyPaddingRight: 30,
    }
  }

  if (videoWidth <= 960 || videoHeight <= 540) {
    return {
      sourceSize: Math.min(base, videoWidth >= 600 ? 18 : 17),
      targetSize: Math.min(Math.max(14, base - 1), videoWidth >= 600 ? 17 : 16),
      boxPadding: '7px 14px',
      lineHeight: 1.32,
      lineGap: 3,
      bottomOffset: 62,
      maxWidthPct: 90,
      copyPaddingRight: 34,
    }
  }

  return {
    sourceSize: base,
    targetSize: Math.max(14, base - 1),
    boxPadding: '10px 22px',
    lineHeight: 1.4,
    lineGap: 4,
    bottomOffset: 75,
    maxWidthPct: 86,
    copyPaddingRight: 38,
  }
}

function buildOverlayCss(bgOpacity: number, fontSize: number): string {
  const safeOpacity = Number.isFinite(bgOpacity) ? clamp(bgOpacity, 0.2, 1) : 0.85
  const safeFont = Number.isFinite(fontSize) ? Math.min(28, Math.max(14, Math.round(fontSize))) : 18
  const targetFont = Math.max(14, safeFont - 1)

  return `
    .status-badge {
      position: absolute;
      top: 12px;
      left: 12px;
      right: auto;
      max-width: calc(100% - 24px);
      box-sizing: border-box;
      background: rgba(15, 23, 42, 0.88);
      border: 1px solid rgba(255, 255, 255, 0.16);
      color: #FFFFFF;
      font-size: 12px;
      font-weight: 600;
      padding: 5px 10px 5px 12px;
      border-radius: 20px;
      box-shadow: 0 4px 14px rgba(0, 0, 0, 0.4);
      backdrop-filter: blur(8px);
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      pointer-events: auto;
      user-select: none;
      letter-spacing: 0.2px;
      display: inline-flex;
      flex-direction: column;
      transition: opacity 0.25s ease, visibility 0.25s ease;
    }
    .status-badge:hover {
      opacity: 1 !important;
      visibility: visible !important;
    }
    .status-badge.video-idle,
    .status-badge.fade-out {
      opacity: 0;
      pointer-events: none;
      visibility: hidden;
    }
    .status-badge.dismissed {
      display: none !important;
    }
    .status-badge[data-state="error"],
    .status-badge[data-state="needs-key"] {
      background: rgba(190, 24, 93, 0.92);
      border-color: rgba(255, 255, 255, 0.22);
    }
    .status-badge[data-state="error"] .status-label,
    .status-badge[data-state="needs-key"] .status-label {
      white-space: normal;
      word-break: break-word;
      line-height: 1.35;
    }
    .status-badge[data-state="ready"] {
      background: rgba(5, 150, 105, 0.92);
      border-color: rgba(255, 255, 255, 0.2);
    }
    .status-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      white-space: nowrap;
    }
    .status-label {
      display: block;
      white-space: nowrap;
    }
    .status-close-btn {
      background: transparent;
      border: none;
      color: rgba(255, 255, 255, 0.72);
      cursor: pointer;
      font-size: 14px;
      line-height: 1;
      padding: 0 0 0 2px;
      margin: 0;
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }
    .status-close-btn:hover {
      color: #FFFFFF;
    }
    .status-progress {
      width: 100%;
      height: 3px;
      margin-top: 5px;
      overflow: hidden;
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.26);
    }
    .status-progress[hidden] {
      display: none;
    }
    .status-progress-fill {
      width: 0;
      height: 100%;
      border-radius: inherit;
      background: ${ACCENT};
      transition: width 180ms ease-out;
    }

    .subtitle-box {
      position: relative;
      box-sizing: border-box;
      pointer-events: auto;
      background: rgba(15, 23, 42, ${safeOpacity});
      backdrop-filter: blur(12px);
      -webkit-backdrop-filter: blur(12px);
      border: 1px solid rgba(255, 255, 255, 0.18);
      border-radius: 10px;
      padding: var(--subtitle-box-padding, 10px 22px);
      max-width: var(--subtitle-max-width, 90%);
      text-align: center;
      box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.7), 0 8px 10px -6px rgba(0, 0, 0, 0.5);
      transition: opacity 0.08s ease-out;
      cursor: grab;
      touch-action: none;
      user-select: none;
      -webkit-user-select: none;
      will-change: transform;
    }
    .subtitle-box.has-copy {
      padding-right: var(--subtitle-copy-padding-right, 32px);
    }
    .subtitle-box .dualfeed-copy-translation--icon {
      opacity: 0.6;
      transition: opacity 0.15s ease, background-color 0.15s ease;
    }
    .subtitle-box:hover .dualfeed-copy-translation--icon,
    .subtitle-box .dualfeed-copy-translation--icon:focus-visible,
    .subtitle-box .dualfeed-copy-translation--icon[data-copy-state="copied"] {
      opacity: 1;
    }

    .line-source {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      color: #F8FAFC;
      font-size: var(--subtitle-source-size, ${safeFont}px);
      font-weight: 600;
      line-height: var(--subtitle-line-height, 1.4);
      margin-bottom: var(--subtitle-line-gap, 4px);
      overflow-wrap: break-word;
      word-break: break-word;
      text-shadow: 0 2px 4px rgba(0, 0, 0, 0.9);
    }

    .line-target {
      font-family: system-ui, -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif;
      color: #7DD3FC;
      font-size: var(--subtitle-target-size, ${targetFont}px);
      font-weight: 600;
      line-height: var(--subtitle-line-height, 1.4);
      overflow-wrap: break-word;
      word-break: break-word;
      text-shadow: 0 2px 4px rgba(0, 0, 0, 0.9);
    }
  `
}

export class SubtitleOverlay {
  private video: HTMLVideoElement
  private container: HTMLDivElement | null = null
  private shadowRoot: ShadowRoot | null = null
  private subtitleTextEl: HTMLDivElement | null = null
  private statusBadgeEl: HTMLDivElement | null = null
  private statusLabelEl: HTMLSpanElement | null = null
  private statusProgressEl: HTMLDivElement | null = null
  private statusProgressFillEl: HTMLDivElement | null = null
  private config: PublicTranslateConfig | null = null
  private rawSubtitles: SubtitleItem[] = []
  private subtitles: SubtitleItem[] = []
  private currentSubtitle: SubtitleItem | null = null
  private videoId: string
  private tweetId: string | null
  private timeUpdateHandler: (() => void) | null = null
  private playHandler: (() => void) | null = null
  private pauseHandler: (() => void) | null = null
  private fullscreenChangeHandler: (() => void) | null = null
  private hoverTarget: HTMLElement | null = null
  private animationFrameId: number | null = null
  private liveASRSession: LiveASRSession | null = null
  private destroyed = false
  private generationStarted = false
  private sourceFullyPrepared = false
  private sourceSegmentation: SubtitleSegmentationMethod | undefined
  private maxDisplayWeight = MAX_SENTENCE_DISPLAY_WEIGHT
  private lastLayoutKey = ''
  private subtitleOffset = { x: 0, y: 0 }
  private subtitleDragState: SubtitleDragState | null = null
  private statusBadgeDismissed = false
  private readyFadeTimeout: ReturnType<typeof setTimeout> | null = null
  private idleFadeTimeout: ReturnType<typeof setTimeout> | null = null
  private isPointerInsideArea = false
  private videoPointerEnterHandler: (() => void) | null = null
  private videoPointerLeaveHandler: ((event: Event) => void) | null = null

  private readonly statusClickHandler = (event: MouseEvent) => {
    if (this.statusBadgeDismissed) return
    const target = event.target as HTMLElement | null
    if (target?.closest('.status-close-btn')) return
    if (!this.config?.hasAsrApiKey && !this.hasDetectableHlsSource()) {
      openExtensionSettings('settings')
      return
    }
    const forceRegenerate = this.statusBadgeEl?.dataset.state === 'ready'
    void this.generateAISubtitles(forceRegenerate)
  }

  private readonly subtitlePointerDownHandler = (event: PointerEvent) => {
    if (!this.subtitleTextEl || event.button !== 0) return

    event.preventDefault()
    event.stopPropagation()
    this.subtitleDragState = {
      pointerId: event.pointerId,
      startClientX: event.clientX,
      startClientY: event.clientY,
      startOffsetX: this.subtitleOffset.x,
      startOffsetY: this.subtitleOffset.y,
      subtitleRect: this.subtitleTextEl.getBoundingClientRect(),
      videoRect: this.video.getBoundingClientRect(),
    }
    this.subtitleTextEl.style.cursor = 'grabbing'
    window.addEventListener('pointermove', this.subtitlePointerMoveHandler, { passive: false })
    window.addEventListener('pointerup', this.subtitlePointerUpHandler)
    window.addEventListener('pointercancel', this.subtitlePointerUpHandler)
  }

  private readonly subtitlePointerMoveHandler = (event: PointerEvent) => {
    const drag = this.subtitleDragState
    if (!drag || drag.pointerId !== event.pointerId) return

    event.preventDefault()
    event.stopPropagation()
    const desiredX = drag.startOffsetX + event.clientX - drag.startClientX
    const desiredY = drag.startOffsetY + event.clientY - drag.startClientY
    const minimumX = drag.startOffsetX + drag.videoRect.left - drag.subtitleRect.left
    const maximumX = drag.startOffsetX + drag.videoRect.right - drag.subtitleRect.right
    const minimumY = drag.startOffsetY + drag.videoRect.top - drag.subtitleRect.top
    const maximumY = drag.startOffsetY + drag.videoRect.bottom - drag.subtitleRect.bottom

    this.subtitleOffset = {
      x: clamp(desiredX, minimumX, maximumX),
      y: clamp(desiredY, minimumY, maximumY),
    }
    this.applySubtitleOffset()
  }

  private readonly subtitlePointerUpHandler = (event: PointerEvent) => {
    if (!this.subtitleDragState || this.subtitleDragState.pointerId !== event.pointerId) return

    event.preventDefault()
    event.stopPropagation()
    this.stopSubtitleDrag()
  }

  constructor(video: HTMLVideoElement, pageUrl: string = window.location.href) {
    this.video = video
    this.tweetId = findTweetIdForVideo(video)
    this.videoId = this.tweetId
      ? `tweet_${this.tweetId}`
      : createStableVideoId(video, pageUrl)
  }

  async init(initialConfig?: PublicTranslateConfig) {
    try {
      this.config = initialConfig ?? await TranslateExtensionClient.getPublicConfig()
      if (!this.config.enabled) return

      await this.activate()
    } catch (error) {
      if (isExtensionContextInvalidated(error)) {
        this.destroy()
        return
      }
      throw error
    }
  }

  async reloadConfig(nextConfig?: PublicTranslateConfig) {
    const previousConfig = this.config
    this.config = nextConfig ?? await TranslateExtensionClient.getPublicConfig()
    if (!this.config.enabled) {
      this.liveASRSession?.destroy()
      this.liveASRSession = null
      this.hide()
      return
    }
    if (!this.container) {
      await this.activate()
      return
    }
    this.refreshDisplayWeightLimit()
    this.show()
    this.updateStyles()
    this.updateDisplay()
    const translationChanged = previousConfig
      ? translationCacheKey(previousConfig) !== translationCacheKey(this.config)
      : false
    const asrChanged = Boolean(
      previousConfig
      && (
        previousConfig.hasAsrApiKey !== this.config.hasAsrApiKey
        || previousConfig.asrEnabled !== this.config.asrEnabled
        || previousConfig.asrProvider !== this.config.asrProvider
        || previousConfig.asrModel !== this.config.asrModel
        || previousConfig.sourceLang !== this.config.sourceLang
        || previousConfig.subtitlePreparationMode !== this.config.subtitlePreparationMode
      ),
    )
    if (translationChanged || asrChanged) {
      await this.loadSubtitles()
    }
  }

  private async activate() {
    if (!this.config?.enabled || this.destroyed) return
    this.refreshDisplayWeightLimit()
    if (!this.container) {
      this.createFixedShadowOverlay()
      this.bindVideoEvents()
      this.startPositionTracking()
    } else {
      this.show()
    }
    await this.loadSubtitles()
    this.updateCurrentTime(this.video.currentTime)
  }

  private createFixedShadowOverlay() {
    const old = document.getElementById(`x-sub-host-${this.videoId}`)
    if (old) old.remove()

    this.container = document.createElement('div')
    this.container.id = `x-sub-host-${this.videoId}`
    this.container.className = 'x-immersive-subtitle-host'

    // position: fixed 按视频视口坐标对齐，避免被播放器容器 overflow: hidden 裁剪
    this.container.style.cssText = `
      position: fixed;
      pointer-events: none;
      z-index: 2147483647;
      display: flex;
      flex-direction: column;
      justify-content: flex-end;
      align-items: center;
      box-sizing: border-box;
      padding-bottom: 75px;
      transition: opacity 0.2s ease;
    `

    document.body.appendChild(this.container)
    this.shadowRoot = this.container.attachShadow({ mode: 'open' })

    const style = document.createElement('style')
    style.textContent = buildOverlayCss(
      this.config?.bgOpacity ?? 0.85,
      this.config?.fontSize ?? 18,
    )

    this.statusBadgeEl = document.createElement('div')
    this.statusBadgeEl.className = 'status-badge'
    this.statusBadgeEl.dataset.state = 'loading'
    this.statusBadgeEl.style.cursor = 'pointer'
    this.statusBadgeEl.title = '点击生成或重新生成 AI 字幕'
    this.statusBadgeEl.addEventListener('click', this.statusClickHandler)

    const statusHeader = document.createElement('div')
    statusHeader.className = 'status-header'

    this.statusLabelEl = document.createElement('span')
    this.statusLabelEl.className = 'status-label'
    this.statusLabelEl.textContent = '正在检查视频字幕…'

    const closeBtn = document.createElement('button')
    closeBtn.className = 'status-close-btn'
    closeBtn.setAttribute('type', 'button')
    closeBtn.setAttribute('aria-label', '关闭提示')
    closeBtn.title = '关闭提示'
    closeBtn.innerHTML = '&times;'
    closeBtn.addEventListener('click', (event) => {
      event.preventDefault()
      event.stopPropagation()
      this.dismissStatusBadge()
    })

    statusHeader.append(this.statusLabelEl, closeBtn)

    this.statusProgressEl = document.createElement('div')
    this.statusProgressEl.className = 'status-progress'
    this.statusProgressEl.hidden = true
    this.statusProgressEl.setAttribute('role', 'progressbar')
    this.statusProgressEl.setAttribute('aria-valuemin', '0')
    this.statusProgressEl.setAttribute('aria-valuemax', '100')
    this.statusProgressFillEl = document.createElement('div')
    this.statusProgressFillEl.className = 'status-progress-fill'
    this.statusProgressEl.appendChild(this.statusProgressFillEl)
    this.statusBadgeEl.append(statusHeader, this.statusProgressEl)

    this.subtitleTextEl = document.createElement('div')
    this.subtitleTextEl.className = 'subtitle-box'
    this.subtitleTextEl.style.opacity = '0'
    this.subtitleTextEl.style.pointerEvents = 'none'
    this.subtitleTextEl.title = '拖动可调整字幕位置'
    this.subtitleTextEl.addEventListener('pointerdown', this.subtitlePointerDownHandler)

    this.shadowRoot.appendChild(style)
    this.shadowRoot.appendChild(this.statusBadgeEl)
    this.shadowRoot.appendChild(this.subtitleTextEl)
  }

  private startPositionTracking() {
    const updatePosition = () => {
      if (this.destroyed || !this.container || !this.video) return

      const rect = this.video.getBoundingClientRect()

      if (rect.width === 0 || rect.height === 0 || rect.bottom < 0 || rect.top > window.innerHeight) {
        this.container.style.opacity = '0'
      } else {
        this.container.style.opacity = '1'
        this.container.style.left = `${rect.left}px`
        this.container.style.top = `${rect.top}px`
        this.container.style.width = `${rect.width}px`
        this.container.style.height = `${rect.height}px`
        this.applyResponsiveLayout(rect.width, rect.height)
        if (this.subtitles.length > 0) {
          this.updateCurrentTime(this.video.currentTime)
        }
      }

      this.animationFrameId = requestAnimationFrame(updatePosition)
    }

    updatePosition()
  }

  private resolveHoverTarget(): HTMLElement {
    const videoRect = this.video.getBoundingClientRect()
    const hasValidVideoRect = videoRect.width > 0 && videoRect.height > 0
    let target: HTMLElement = this.video
    let parent = this.video.parentElement
    let depth = 0
    while (
      parent
      && depth < 3
      && parent !== document.body
      && parent !== document.documentElement
    ) {
      if (!hasValidVideoRect) break
      const parentRect = parent.getBoundingClientRect()
      if (
        parentRect.width > 0
        && parentRect.height > 0
        && Math.abs(parentRect.width - videoRect.width) <= 12
        && Math.abs(parentRect.height - videoRect.height) <= 12
      ) {
        target = parent
        parent = parent.parentElement
        depth += 1
        continue
      }
      break
    }
    return target
  }

  private isNodeInsidePlayerArea(node: Node | null): boolean {
    if (!node) return false
    return Boolean(
      this.video.contains(node)
      || this.hoverTarget?.contains(node)
      || this.container?.contains(node)
      || this.statusBadgeEl?.contains(node),
    )
  }

  private clearFadeTimers() {
    if (this.readyFadeTimeout) {
      clearTimeout(this.readyFadeTimeout)
      this.readyFadeTimeout = null
    }
    if (this.idleFadeTimeout) {
      clearTimeout(this.idleFadeTimeout)
      this.idleFadeTimeout = null
    }
  }

  private scheduleIdleFade() {
    if (this.idleFadeTimeout) {
      clearTimeout(this.idleFadeTimeout)
      this.idleFadeTimeout = null
    }
    if (this.destroyed || this.statusBadgeDismissed || this.isPointerInsideArea) return
    if (this.statusBadgeEl?.dataset.state !== 'idle' || this.video.paused) return
    this.idleFadeTimeout = setTimeout(() => {
      this.idleFadeTimeout = null
      if (
        !this.destroyed
        && !this.statusBadgeDismissed
        && !this.isPointerInsideArea
        && this.statusBadgeEl?.dataset.state === 'idle'
        && !this.video.paused
      ) {
        this.statusBadgeEl.classList.add('video-idle')
      }
    }, IDLE_FADE_DELAY_MS)
  }

  private bindVideoEvents() {
    this.timeUpdateHandler = () => {
      this.updateCurrentTime(this.video.currentTime)
    }
    this.playHandler = () => {
      this.updateCurrentTime(this.video.currentTime)
      if (this.statusBadgeEl?.dataset.state === 'idle' && !this.statusBadgeDismissed) {
        this.statusBadgeEl.classList.remove('video-idle')
        this.scheduleIdleFade()
      }
    }
    this.pauseHandler = () => {
      if (this.idleFadeTimeout) {
        clearTimeout(this.idleFadeTimeout)
        this.idleFadeTimeout = null
      }
      if (!this.statusBadgeDismissed && this.statusBadgeEl?.dataset.state === 'idle') {
        this.statusBadgeEl.classList.remove('video-idle')
      }
    }
    this.fullscreenChangeHandler = () => this.syncOverlayParent()
    this.videoPointerEnterHandler = () => {
      if (this.statusBadgeDismissed || !this.statusBadgeEl) return
      this.isPointerInsideArea = true
      this.clearFadeTimers()
      this.statusBadgeEl.classList.remove('video-idle', 'fade-out')
    }
    this.videoPointerLeaveHandler = (event: Event) => {
      if (this.statusBadgeDismissed || !this.statusBadgeEl) return
      const next = (event as PointerEvent).relatedTarget as Node | null
      if (this.isNodeInsidePlayerArea(next)) return
      this.isPointerInsideArea = false
      if (this.statusBadgeEl.dataset.state === 'idle' && !this.video.paused) {
        this.statusBadgeEl.classList.add('video-idle')
      } else if (this.statusBadgeEl.dataset.state === 'ready') {
        this.statusBadgeEl.classList.add('fade-out')
      }
    }

    this.hoverTarget = this.resolveHoverTarget()
    this.video.addEventListener('timeupdate', this.timeUpdateHandler)
    this.video.addEventListener('seeked', this.timeUpdateHandler)
    this.video.addEventListener('play', this.playHandler)
    this.video.addEventListener('pause', this.pauseHandler)
    this.video.addEventListener('pointerenter', this.videoPointerEnterHandler)
    this.video.addEventListener('pointerleave', this.videoPointerLeaveHandler)
    if (this.hoverTarget !== this.video) {
      this.hoverTarget.addEventListener('pointerenter', this.videoPointerEnterHandler)
      this.hoverTarget.addEventListener('pointerleave', this.videoPointerLeaveHandler)
    }
    this.statusBadgeEl?.addEventListener('pointerenter', this.videoPointerEnterHandler)
    this.statusBadgeEl?.addEventListener('pointerleave', this.videoPointerLeaveHandler)
    document.addEventListener('fullscreenchange', this.fullscreenChangeHandler)
  }

  private syncOverlayParent() {
    if (!this.container) return

    const fullscreenElement = document.fullscreenElement
    const fullscreenContainsVideo = Boolean(
      fullscreenElement
      && (
        fullscreenElement === this.video
        || fullscreenElement.contains(this.video)
      ),
    )
    const target = fullscreenContainsVideo ? fullscreenElement : document.body

    if (target && this.container.parentElement !== target) {
      target.appendChild(this.container)
    }
  }

  private refreshDisplayWeightLimit() {
    if (!this.config) return
    const rect = this.video.getBoundingClientRect()
    const width = rect.width || this.video.clientWidth || 0
    if (width <= 0) return
    const height = rect.height
      || this.video.offsetHeight
      || (width > 0 && this.video.videoWidth > 0 && this.video.videoHeight > 0
        ? width * (this.video.videoHeight / this.video.videoWidth)
        : 0)
    const layout = responsiveSubtitleLayout(
      this.config.fontSize,
      width,
      height,
    )
    this.maxDisplayWeight = subtitleDisplayWeightLimit(width, layout.sourceSize, height)
  }

  private translationIncompleteMessage(prefix: string): string {
    const raw = TranslationService.lastErrorMessage.trim().replace(/\s+/g, ' ')
    if (!raw) return `${prefix}，请重试`
    const shortDetail = raw.length > 64 ? `${raw.slice(0, 63)}…` : raw
    return `${prefix}：${shortDetail}（点击重试）`
  }

  private async loadSubtitles() {
    if (!this.config || this.destroyed) return
    this.refreshDisplayWeightLimit()

    this.liveASRSession?.destroy()
    this.liveASRSession = null

    const running = activeSubtitlePreparation(this.videoId)
    if (running) {
      this.setStatus('正在生成双语字幕，请稍候', 'loading')
      await running
      if (this.destroyed) return
      await this.loadSubtitles()
      return
    }

    const rawCached = await TranslateExtensionClient.getSubtitlesCache(this.videoId)
    const cached = this.hasUsableCachedSubtitles(rawCached)
      ? rawCached
      : null
    const cacheKey = translationCacheKey(this.config)
    const cacheIsFullyPrepared = this.isFullyPreparedCache(cached)
    this.sourceFullyPrepared = cacheIsFullyPrepared
    this.sourceSegmentation = cached?.segmentation
    this.rawSubtitles = segmentSubtitleItemsIntoSentences(
      cached?.source || [],
      false,
      this.maxDisplayWeight,
    )
    if (
      cacheIsFullyPrepared
      && this.rawSubtitles.length > 0
      && cached?.segmentation !== 'semantic-v1'
      && canSegmentSentencesWithModel(this.config)
    ) {
      this.setStatus('正在用 AI 重新整理完整字幕', 'loading', 80)
      if (!(await this.finalizePreparedSubtitles(
        cached?.source || this.rawSubtitles,
        cached?.mediaDuration,
      ))) return
      this.setStatus(
        this.config.autoTranslate
          ? '已加载 AI 双语字幕缓存'
          : '已加载字幕缓存',
        'ready',
        100,
      )
      return
    }

    const cachedTranslations = cached?.translations[cacheKey]
    const hasCompatibleCachedTranslations = this.hasCompatibleTranslations(
      this.rawSubtitles,
      cachedTranslations,
    )
    this.subtitles = this.config.autoTranslate
      ? hasCompatibleCachedTranslations
        ? cachedTranslations!
        : this.rawSubtitles
      : this.rawSubtitles

    if (
      this.config.autoTranslate
      && !hasCompatibleCachedTranslations
      && this.rawSubtitles.length > 0
    ) {
      const translated = await TranslationService.translateSubtitles(
        this.rawSubtitles,
        this.config,
      )
      this.subtitles = translated
      if (this.hasCompatibleTranslations(this.rawSubtitles, translated)) {
        await TranslateExtensionClient.setSubtitlesCache(
          this.videoId,
          this.rawSubtitles,
          cacheKey,
          translated,
          cacheIsFullyPrepared
            ? this.preparationMetadata(cached?.mediaDuration)
            : undefined,
        )
      }
    }
    this.currentSubtitle = null
    this.updateCurrentTime(this.video.currentTime)

    const nativeSubtitles = await ASRService.extractSubtitles(this.video, this.videoId)
    if (nativeSubtitles.length > 0) {
      if (!(await this.finalizePreparedSubtitles(nativeSubtitles))) return
      this.setStatus('已读取视频原生双语字幕', 'ready')
      return
    }

    if (this.rawSubtitles.length > 0 && cacheIsFullyPrepared) {
      if (
        this.config.autoTranslate
        && !this.hasCompatibleTranslations(this.rawSubtitles, this.subtitles)
      ) {
        const translated = await TranslationService.translateSubtitles(
          this.rawSubtitles,
          this.config,
        )
        this.subtitles = translated
        if (this.hasCompatibleTranslations(this.rawSubtitles, translated)) {
          await TranslateExtensionClient.setSubtitlesCache(
            this.videoId,
            this.rawSubtitles,
            cacheKey,
            translated,
            this.preparationMetadata(cached?.mediaDuration),
          )
        }
        this.currentSubtitle = null
        this.updateCurrentTime(this.video.currentTime)
      }
      if (
        this.config.autoTranslate
        && !this.hasCompatibleTranslations(this.rawSubtitles, this.subtitles)
      ) {
        this.setStatus(this.translationIncompleteMessage('完整字幕已缓存，但翻译尚未完成'), 'error')
        return
      }
      this.setStatus(
        this.config.autoTranslate
          ? '已加载 AI 双语字幕缓存'
          : '已加载字幕缓存',
        'ready',
      )
      return
    }

    if (!this.config.asrEnabled && !this.hasDetectableHlsSource()) {
      this.setStatus('语音识别已关闭', 'idle')
      return
    }
    if (!this.config.hasAsrApiKey && !this.hasDetectableHlsSource()) {
      this.setStatus('请在扩展设置中配置语音识别 API Key', 'needs-key')
      return
    }

    this.setStatus('点击开始生成双语字幕', 'idle')
  }

  private hasDetectableHlsSource(): boolean {
    return Boolean(
      this.video.getAttribute('data-xf-hls-url')
      || extractVideoMediaId(this.video),
    )
  }

  private async generateAISubtitles(forceRegenerate = false) {
    if (
      !this.config
      || this.destroyed
      || this.generationStarted
      || activeSubtitlePreparation(this.videoId)
      || ((!this.config.asrEnabled || !this.config.hasAsrApiKey) && !this.hasDetectableHlsSource())
    ) {
      return
    }

    await trackSubtitlePreparation(
      this.videoId,
      () => this.runSubtitleGeneration(forceRegenerate),
    )
  }

  private async runSubtitleGeneration(forceRegenerate = false) {
    if (!this.config) return
    this.refreshDisplayWeightLimit()

    this.generationStarted = true
    const prepareCompletely = this.config.subtitlePreparationMode === 'complete'
    try {
      this.setStatus('正在生成双语字幕', 'loading', 5)
      if (
        !forceRegenerate
        && this.sourceFullyPrepared
        && this.rawSubtitles.length > 0
        && this.config.autoTranslate
        && !this.hasCompatibleTranslations(this.rawSubtitles, this.subtitles)
      ) {
        this.setStatus('正在重试翻译', 'loading', 75)
        const retryItems = this.rawSubtitles.map((source, index) => {
          const candidate = this.subtitles[index]
          return candidate
            && candidate.id === source.id
            && candidate.start === source.start
            && candidate.end === source.end
            && candidate.text === source.text
            ? candidate
            : source
        })
        this.subtitles = await TranslationService.translateSubtitles(
          retryItems,
          this.config,
        )
        this.currentSubtitle = null
        this.updateCurrentTime(this.video.currentTime)
        if (!(await this.markPreparationComplete())) return
        this.setStatus('双语字幕已生成', 'ready', 100)
        return
      }

      const nativeSubtitles = await ASRService.extractSubtitles(
        this.video,
        this.videoId,
      )
      if (nativeSubtitles.length > 0) {
        this.setStatus('正在整理并翻译字幕', 'loading', 70)
        if (!(await this.finalizePreparedSubtitles(nativeSubtitles))) return
        this.setStatus('已读取视频原生双语字幕', 'ready', 100)
        return
      }

      this.setStatus('正在检查视频内嵌字幕', 'loading', 10)
      let hlsSubtitles: SubtitleItem[] = []
      try {
        hlsSubtitles = await extractHlsSubtitles({
          video: this.video,
          videoId: this.videoId,
          pageUrl: window.location.href,
          pageHtml: document.documentElement.outerHTML,
          config: this.config,
        })
      } catch (error) {
        if (isExtensionContextInvalidated(error)) throw error
        console.warn('[oh-my-x] HLS native subtitle extraction failed:', error)
      }
      if (hlsSubtitles.length > 0) {
        this.setStatus('正在整理并翻译视频字幕', 'loading', 70)
        if (!(await this.finalizePreparedSubtitles(hlsSubtitles))) return
        this.setStatus('已读取视频原生双语字幕', 'ready', 100)
        return
      }

      if (!this.config.asrEnabled) {
        this.setStatus('语音识别已关闭', 'idle')
        return
      }
      if (!this.config.hasAsrApiKey) {
        this.setStatus('请在扩展设置中配置语音识别 API Key', 'needs-key')
        return
      }

      if (
        this.tweetId
        && prepareCompletely
        && this.config.asrProvider !== 'openrouter'
      ) {
        this.setStatus('正在识别整段视频', 'loading', 15)
        let generated: SubtitleItem[] = []
        try {
          generated = await ASRService.transcribeTweet(
            this.tweetId,
            this.videoId,
            this.video.duration,
            this.config,
          )
        } catch (error) {
          console.warn('[oh-my-x] Whole-video transcription failed, falling back to offline/live pipeline:', error)
          const message = error instanceof Error ? error.message : String(error)
          if (/(api key|unauthorized|forbidden|\b401\b|\b403\b)/i.test(message)) {
            this.setStatus(`语音识别失败：${message}`, 'error')
            return
          }
        }
        if (generated.length > 0) {
          this.setStatus('正在按语义整理并翻译完整字幕', 'loading', 75)
          if (!(await this.finalizePreparedSubtitles(generated))) return
          this.setStatus('双语字幕已生成', 'ready', 100)
          return
        }
      }

      if (prepareCompletely) {
        const offline = await this.prepareWithoutPlayback()
        if (offline !== 'unavailable') return
      }

      this.startLiveASR()
    } catch (error) {
      if (isExtensionContextInvalidated(error)) {
        this.destroy()
        return
      }
      const message = error instanceof Error ? error.message : String(error)
      this.setStatus(`字幕准备失败：${message}`, 'error')
    } finally {
      if (!this.liveASRSession) this.generationStarted = false
    }
  }

  private async prepareWithoutPlayback(): Promise<'prepared' | 'incomplete' | 'unavailable'> {
    if (!this.config || this.destroyed) return 'unavailable'

    const result = await prepareSubtitlesWithoutPlayback({
      video: this.video,
      videoId: this.videoId,
      pageUrl: window.location.href,
      pageHtml: document.documentElement.outerHTML,
      config: this.config,
      transcribe: (clip) => ASRService.transcribeChunk(
        {
          blob: clip.blob,
          videoStart: clip.startSeconds,
          videoEnd: clip.endSeconds,
          audioDuration: Math.max(0.01, clip.endSeconds - clip.startSeconds),
        },
        this.videoId,
        this.config!,
      ),
      onProgress: (percent, message) => this.setStatus(message, 'loading', percent),
      onPartialSubtitles: (items) => this.stageRawSubtitles(items),
    })

    if (!result) return 'unavailable'

    this.setStatus('正在按语义整理并翻译完整字幕', 'loading', 96)
    if (!(await this.finalizePreparedSubtitles(result.items))) return 'incomplete'

    this.setStatus('双语字幕已生成', 'ready', 100)
    return 'prepared'
  }

  private startLiveASR() {
    if (!this.config || this.destroyed) return
    this.liveASRSession?.destroy()
    this.liveASRSession = new LiveASRSession(
      this.video,
      {
        ...this.config,
        waitForFirstSubtitles: false,
        preparationMode: 'realtime',
      },
      {
        transcribe: (chunk) => ASRService.transcribeChunk(
          chunk,
          this.videoId,
          this.config!,
        ),
        onSubtitles: (items) => this.addRawSubtitles(items),
        onPreparationComplete: async () => {
          if (!(await this.finalizePreparedSubtitles(this.rawSubtitles))) {
            throw new Error('翻译尚未完成')
          }
          this.generationStarted = false
        },
        onStatus: (status) => this.handleLiveASRStatus(status),
      },
    )
    this.liveASRSession.start()
  }

  private async addRawSubtitles(items: SubtitleItem[]) {
    if (!this.config || items.length === 0) return
    const sourceItems = items.map(
      ({ translation: _translation, ...item }) => item,
    )
    const rawItems = segmentSubtitleItemsIntoSentences(
      sourceItems,
      false,
      this.maxDisplayWeight,
    )
    this.rawSubtitles = mergeSubtitleItems(this.rawSubtitles, rawItems)
    const itemsToTranslate = this.rawSubtitles.map((source, index) => {
      const candidate = this.subtitles[index]
      return candidate
        && candidate.id === source.id
        && candidate.start === source.start
        && candidate.end === source.end
        && candidate.text === source.text
        ? candidate
        : source
    })
    const translated = await TranslationService.translateSubtitles(
      itemsToTranslate,
      this.config,
    )
    this.subtitles = this.config.autoTranslate
      ? translated
      : this.rawSubtitles
    const hasCompleteTranslation = this.config.autoTranslate
      && this.hasCompatibleTranslations(this.rawSubtitles, this.subtitles)
    await TranslateExtensionClient.setSubtitlesCache(
      this.videoId,
      this.rawSubtitles,
      hasCompleteTranslation ? translationCacheKey(this.config) : undefined,
      hasCompleteTranslation ? this.subtitles : undefined,
    )
    this.currentSubtitle = null
    this.updateCurrentTime(this.video.currentTime)
  }

  private async stageRawSubtitles(items: SubtitleItem[]): Promise<void> {
    if (!this.config || items.length === 0) return
    const sourceItems = items.map(
      ({ translation: _translation, ...item }) => item,
    )
    const provisional = segmentSubtitleItemsIntoSentences(
      sourceItems,
      false,
      this.maxDisplayWeight,
    )
    this.rawSubtitles = mergeSubtitleItems(this.rawSubtitles, provisional)
    this.subtitles = this.rawSubtitles
    this.sourceSegmentation = undefined
    await TranslateExtensionClient.setSubtitlesCache(this.videoId, this.rawSubtitles)
    this.currentSubtitle = null
    this.updateCurrentTime(this.video.currentTime)
  }

  private async finalizePreparedSubtitles(
    items: SubtitleItem[],
    mediaDuration = this.video.duration,
  ): Promise<boolean> {
    if (!this.config || items.length === 0) return false
    this.refreshDisplayWeightLimit()
    const sourceItems = items.map(
      ({ translation: _translation, ...item }) => item,
    )
    const finalized = await segmentSubtitlesForDisplayWithResult(
      sourceItems,
      this.config,
      this.maxDisplayWeight,
    )
    this.rawSubtitles = finalized.items
    this.sourceSegmentation = finalized.method
    this.subtitles = await TranslationService.translateSubtitles(
      this.rawSubtitles,
      this.config,
    )
    if (!this.config.autoTranslate) this.subtitles = this.rawSubtitles
    const hasCompleteTranslation = this.config.autoTranslate
      && this.hasCompatibleTranslations(this.rawSubtitles, this.subtitles)
    await TranslateExtensionClient.setSubtitlesCache(
      this.videoId,
      this.rawSubtitles,
      hasCompleteTranslation ? translationCacheKey(this.config) : undefined,
      hasCompleteTranslation ? this.subtitles : undefined,
    )
    this.currentSubtitle = null
    this.updateCurrentTime(this.video.currentTime)
    return this.markPreparationComplete(mediaDuration)
  }

  private preparationMetadata(mediaDuration = this.video.duration) {
    return {
      fullyPrepared: true,
      ...(Number.isFinite(mediaDuration) && mediaDuration > 0
        ? { mediaDuration }
        : {}),
      ...(this.sourceSegmentation
        ? { segmentation: this.sourceSegmentation }
        : {}),
    }
  }

  private hasUsableCachedSubtitles(cached: SubtitleCacheRecord | null): boolean {
    if (!cached || !cached.source.some((item) => hasMeaningfulSubtitleText(item.text))) {
      return false
    }
    const knownDuration = Number.isFinite(this.video.duration) && this.video.duration > 0
      ? this.video.duration
      : Number.isFinite(cached.mediaDuration) && (cached.mediaDuration ?? 0) > 0
        ? cached.mediaDuration!
        : 0

    const nonEmptyItems = cached.source.filter((item) => hasMeaningfulSubtitleText(item.text))
    const allHallucinations = nonEmptyItems.every((item) => {
      const normalized = item.text.replace(/[^\p{L}\p{N}\s]+/gu, ' ').replace(/\s+/gu, ' ').trim()
      return WHISPER_HALLUCINATION_PATTERN.test(normalized)
    })
    if (allHallucinations && (knownDuration >= 15 || cached.source.length <= 6)) {
      return false
    }

    const meaningfulChars = nonEmptyItems.reduce((total, item) => (
      total + (item.text.match(/[\p{L}\p{N}]/gu)?.length || 0)
    ), 0)
    if (knownDuration >= 45) {
      if (meaningfulChars < Math.max(24, Math.round(knownDuration * 0.45))) return false
    } else if (knownDuration >= 20 && meaningfulChars < 12) {
      return false
    }
    return true
  }

  private isFullyPreparedCache(cached: SubtitleCacheRecord | null): boolean {
    if (!cached?.fullyPrepared || cached.source.length === 0) return false
    if (!this.hasUsableCachedSubtitles(cached)) return false

    const cachedDuration = Number(cached.mediaDuration)
    if (!Number.isFinite(cachedDuration) || cachedDuration <= 0) return true
    if (!Number.isFinite(this.video.duration) || this.video.duration <= 0) return true

    const tolerance = Math.max(2, this.video.duration * 0.01)
    return Math.abs(cachedDuration - this.video.duration) <= tolerance
  }

  private async markPreparationComplete(
    mediaDuration = this.video.duration,
  ): Promise<boolean> {
    if (!this.config || this.rawSubtitles.length === 0) return false
    const hasCompleteTranslation = this.config.autoTranslate
      && this.hasCompatibleTranslations(this.rawSubtitles, this.subtitles)
    this.sourceFullyPrepared = true
    await TranslateExtensionClient.setSubtitlesCache(
      this.videoId,
      this.rawSubtitles,
      hasCompleteTranslation ? translationCacheKey(this.config) : undefined,
      hasCompleteTranslation ? this.subtitles : undefined,
      this.preparationMetadata(mediaDuration),
    )
    if (this.config.autoTranslate && !hasCompleteTranslation) {
      this.setStatus(this.translationIncompleteMessage('字幕已识别，但翻译尚未完成'), 'error')
      return false
    }
    return true
  }

  private hasCompatibleTranslations(
    source: SubtitleItem[],
    translations: SubtitleItem[] | undefined,
  ): translations is SubtitleItem[] {
    return Boolean(
      translations
      && translations.length === source.length
      && translations.every((item, index) => (
        item.id === source[index].id
        && item.start === source[index].start
        && item.end === source[index].end
        && item.text === source[index].text
        && hasUsableSubtitleTranslation(item, this.config?.targetLang || '')
      )),
    )
  }

  private handleLiveASRStatus(status: LiveASRStatus) {
    if (status.state === 'error') this.generationStarted = false
    this.setStatus(
      status.message,
      status.state === 'listening' || status.state === 'transcribing'
        ? 'loading'
        : status.state,
      status.progress,
    )
  }

  private dismissStatusBadge() {
    this.statusBadgeDismissed = true
    if (this.statusBadgeEl) {
      this.statusBadgeEl.classList.add('dismissed')
      this.statusBadgeEl.style.display = 'none'
    }
  }

  private setStatus(message: string, state: string, progress?: number) {
    if (!this.statusBadgeEl || !this.statusLabelEl) return
    const normalizedProgress = typeof progress === 'number'
      ? Math.min(100, Math.max(0, Math.round(progress)))
      : null
    this.statusLabelEl.textContent = normalizedProgress !== null && !message.includes('%')
      ? `${message} ${normalizedProgress}%`
      : message
    this.statusBadgeEl.dataset.state = state
    if (this.statusProgressEl && this.statusProgressFillEl) {
      this.statusProgressEl.hidden = normalizedProgress === null
      if (normalizedProgress !== null) {
        this.statusProgressEl.setAttribute('aria-valuenow', String(normalizedProgress))
        this.statusProgressFillEl.style.width = `${normalizedProgress}%`
      } else {
        this.statusProgressEl.removeAttribute('aria-valuenow')
        this.statusProgressFillEl.style.width = '0%'
      }
    }

    this.clearFadeTimers()
    if (state === 'ready') {
      this.statusBadgeEl.classList.remove('fade-out', 'video-idle')
      if (!this.isPointerInsideArea) {
        this.readyFadeTimeout = setTimeout(() => {
          this.readyFadeTimeout = null
          if (
            !this.destroyed
            && !this.isPointerInsideArea
            && this.statusBadgeEl?.dataset.state === 'ready'
          ) {
            this.statusBadgeEl.classList.add('fade-out')
          }
        }, 3000)
      }
    } else if (state === 'idle') {
      this.statusBadgeEl.classList.remove('fade-out', 'video-idle')
      if (!this.video.paused && !this.isPointerInsideArea) {
        this.scheduleIdleFade()
      }
    } else {
      this.statusBadgeEl.classList.remove('fade-out', 'video-idle')
    }
  }

  private updateCurrentTime(currentTime: number) {
    if (!this.config?.enabled) return

    if (this.subtitles.length === 0) {
      this.currentSubtitle = null
      this.updateDisplay()
      return
    }

    const lookupTime = Math.max(0, currentTime + SUBTITLE_LEAD_SECONDS)
    const matched = ASRService.getCurrentSubtitle(this.subtitles, lookupTime)
    if (matched !== this.currentSubtitle) {
      this.currentSubtitle = matched
      this.updateDisplay()
    }
  }

  private updateDisplay() {
    if (!this.subtitleTextEl) return

    if (!this.currentSubtitle) {
      this.subtitleTextEl.style.opacity = '0'
      this.subtitleTextEl.style.pointerEvents = 'none'
      this.subtitleTextEl.innerHTML = ''
      return
    }

    const mode = this.config?.displayMode || 'bilingual'
    const hasTranslation = Boolean(
      this.config
      && hasUsableSubtitleTranslation(this.currentSubtitle, this.config.targetLang),
    )

    let html = ''
    if (mode === 'bilingual' || mode === 'source-only') {
      html += `<div class="line-source">${this.escapeHTML(this.currentSubtitle.text)}</div>`
    }
    if ((mode === 'bilingual' || mode === 'target-only') && hasTranslation) {
      html += `<div class="line-target">${this.escapeHTML(this.currentSubtitle.translation!)}</div>`
    }

    const showCopy = Boolean(hasTranslation && mode !== 'source-only')
    this.subtitleTextEl.classList.toggle('has-copy', showCopy)
    this.subtitleTextEl.style.opacity = html ? '1' : '0'
    this.subtitleTextEl.style.pointerEvents = html ? 'auto' : 'none'
    this.subtitleTextEl.innerHTML = html
    if (showCopy) {
      const translation = this.currentSubtitle.translation!
      const copyButton = createTranslationCopyButton(() => translation, '复制当前译文', {
        variant: 'icon',
        tooltip: '复制当前译文',
      })
      copyButton.style.top = '4px'
      copyButton.style.right = '4px'
      copyButton.style.width = '22px'
      copyButton.style.height = '22px'
      copyButton.style.color = '#CBD5E1'
      this.subtitleTextEl.appendChild(copyButton)
    }
  }

  private updateStyles() {
    if (!this.shadowRoot || !this.config) return
    const styleEl = this.shadowRoot.querySelector('style')
    if (styleEl) {
      styleEl.textContent = buildOverlayCss(this.config.bgOpacity, this.config.fontSize)
    }
    this.lastLayoutKey = ''
    const rect = this.video.getBoundingClientRect()
    this.applyResponsiveLayout(rect.width, rect.height)
  }

  private applyResponsiveLayout(videoWidth: number, videoHeight: number) {
    if (!this.container || !this.config) return
    const layout = responsiveSubtitleLayout(
      this.config.fontSize,
      videoWidth,
      videoHeight,
    )
    const key = `${layout.sourceSize}|${layout.targetSize}|${layout.boxPadding}|${layout.lineHeight}|${layout.lineGap}|${layout.bottomOffset}|${layout.maxWidthPct}|${layout.copyPaddingRight}`
    if (key === this.lastLayoutKey) return
    this.lastLayoutKey = key
    this.container.style.paddingBottom = `${layout.bottomOffset}px`
    this.container.style.setProperty('--subtitle-source-size', `${layout.sourceSize}px`)
    this.container.style.setProperty('--subtitle-target-size', `${layout.targetSize}px`)
    this.container.style.setProperty('--subtitle-box-padding', layout.boxPadding)
    this.container.style.setProperty('--subtitle-line-height', `${layout.lineHeight}`)
    this.container.style.setProperty('--subtitle-line-gap', `${layout.lineGap}px`)
    this.container.style.setProperty('--subtitle-max-width', `${layout.maxWidthPct}%`)
    this.container.style.setProperty('--subtitle-copy-padding-right', `${layout.copyPaddingRight}px`)
  }

  private applySubtitleOffset() {
    if (!this.subtitleTextEl) return
    this.subtitleTextEl.style.transform = `translate3d(${this.subtitleOffset.x}px, ${this.subtitleOffset.y}px, 0)`
  }

  private stopSubtitleDrag() {
    this.subtitleDragState = null
    if (this.subtitleTextEl) {
      this.subtitleTextEl.style.cursor = 'grab'
    }
    window.removeEventListener('pointermove', this.subtitlePointerMoveHandler)
    window.removeEventListener('pointerup', this.subtitlePointerUpHandler)
    window.removeEventListener('pointercancel', this.subtitlePointerUpHandler)
  }

  private hide() {
    if (this.container) this.container.style.display = 'none'
  }

  private show() {
    if (this.container) this.container.style.display = 'flex'
  }

  private escapeHTML(str: string): string {
    return str.replace(
      /[&<>'"]/g,
      (tag) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '\'': '&#39;', '"': '&quot;' }[tag] || tag),
    )
  }

  destroy() {
    this.destroyed = true
    this.liveASRSession?.destroy()
    this.liveASRSession = null
    this.clearFadeTimers()
    if (this.animationFrameId !== null) {
      cancelAnimationFrame(this.animationFrameId)
      this.animationFrameId = null
    }
    if (this.timeUpdateHandler) {
      this.video.removeEventListener('timeupdate', this.timeUpdateHandler)
      this.video.removeEventListener('seeked', this.timeUpdateHandler)
    }
    if (this.playHandler) {
      this.video.removeEventListener('play', this.playHandler)
    }
    if (this.pauseHandler) {
      this.video.removeEventListener('pause', this.pauseHandler)
    }
    if (this.videoPointerEnterHandler) {
      this.video.removeEventListener('pointerenter', this.videoPointerEnterHandler)
      if (this.hoverTarget && this.hoverTarget !== this.video) {
        this.hoverTarget.removeEventListener('pointerenter', this.videoPointerEnterHandler)
      }
      this.statusBadgeEl?.removeEventListener('pointerenter', this.videoPointerEnterHandler)
    }
    if (this.videoPointerLeaveHandler) {
      this.video.removeEventListener('pointerleave', this.videoPointerLeaveHandler)
      if (this.hoverTarget && this.hoverTarget !== this.video) {
        this.hoverTarget.removeEventListener('pointerleave', this.videoPointerLeaveHandler)
      }
      this.statusBadgeEl?.removeEventListener('pointerleave', this.videoPointerLeaveHandler)
    }
    this.hoverTarget = null
    if (this.fullscreenChangeHandler) {
      document.removeEventListener('fullscreenchange', this.fullscreenChangeHandler)
    }
    this.stopSubtitleDrag()
    if (this.container && this.container.parentNode) {
      this.container.parentNode.removeChild(this.container)
    }
    this.statusBadgeEl?.removeEventListener('click', this.statusClickHandler)
    this.subtitleTextEl?.removeEventListener('pointerdown', this.subtitlePointerDownHandler)
  }
}
