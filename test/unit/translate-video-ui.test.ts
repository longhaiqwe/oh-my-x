import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { VideoDetector } from '../../content-scripts/features/translate/detector'
import {
  destroyTranslateFeatures,
  reloadTranslateFeatures,
  startTranslateFeatures,
} from '../../content-scripts/features/translate'
import { SubtitleOverlay } from '../../content-scripts/features/translate/overlay'
import { OPEN_SETTINGS } from '../../shared/ai-request'
import { ASRService } from '../../shared/translate/asr'
import { TranslateExtensionClient } from '../../shared/translate/extension-client'
import { TRANSLATE_MSG } from '../../shared/translate/messages'
import { TranslationService } from '../../shared/translate/translator'
import {
  DEFAULT_TRANSLATE_CONFIG,
  toPublicTranslateConfig,
  translationCacheKey,
  type PublicTranslateConfig,
  type SubtitleCacheRecord,
} from '../../shared/translate/types'

async function flushMicrotasks() {
  for (let i = 0; i < 8; i += 1) {
    await Promise.resolve()
  }
}

function makeConfig(overrides: Partial<PublicTranslateConfig> = {}): PublicTranslateConfig {
  return {
    ...toPublicTranslateConfig({
      ...DEFAULT_TRANSLATE_CONFIG,
      apiKey: 'sk-test',
      asrApiKey: 'gsk-test',
      asrApiKeyProvider: 'groq',
    }),
    ...overrides,
  }
}

function createSizedVideo(width = 800, height = 450): HTMLVideoElement {
  const video = document.createElement('video')
  Object.defineProperty(video, 'clientWidth', { value: width, configurable: true })
  Object.defineProperty(video, 'offsetHeight', { value: height, configurable: true })
  Object.defineProperty(video, 'videoWidth', { value: width, configurable: true })
  Object.defineProperty(video, 'duration', { value: 30, configurable: true })
  video.getBoundingClientRect = () => ({
    left: 100,
    top: 80,
    right: 100 + width,
    bottom: 80 + height,
    width,
    height,
    x: 100,
    y: 80,
    toJSON: () => ({}),
  })
  return video
}

describe('VideoDetector 与 SubtitleOverlay', () => {
  let detector: VideoDetector | null = null
  let overlay: SubtitleOverlay | null = null

  beforeEach(() => {
    vi.restoreAllMocks()
    document.body.innerHTML = ''
    vi.stubGlobal('requestAnimationFrame', vi.fn(() => 1))
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
  })

  afterEach(() => {
    overlay?.destroy()
    overlay = null
    detector?.destroy()
    detector = null
    destroyTranslateFeatures()
    vi.unstubAllGlobals()
  })

  it('VideoDetector 穿透 Shadow DOM 发现视频，忽略发帖弹窗预览并在断开连接时销毁浮层', async () => {
    const config = makeConfig()
    vi.spyOn(TranslateExtensionClient, 'getPublicConfig').mockResolvedValue(config)
    vi.spyOn(TranslateExtensionClient, 'getSubtitlesCache').mockResolvedValue(null)

    const host = document.createElement('div')
    const shadow = host.attachShadow({ mode: 'open' })
    const shadowVideo = createSizedVideo()
    shadow.appendChild(shadowVideo)

    const dialog = document.createElement('div')
    dialog.setAttribute('role', 'dialog')
    const composerTextarea = document.createElement('textarea')
    const previewVideo = createSizedVideo()
    dialog.append(composerTextarea, previewVideo)

    document.body.append(host, dialog)

    detector = new VideoDetector()
    detector.start(config)
    await flushMicrotasks()

    expect(document.querySelectorAll('.x-immersive-subtitle-host')).toHaveLength(1)

    shadowVideo.remove()
    detector.scanNow()
    expect(document.querySelectorAll('.x-immersive-subtitle-host')).toHaveLength(0)
  })

  it('SubtitleOverlay 复用 v3 缓存渲染双语/仅译文/仅原文模式，并支持拖拽限位', async () => {
    const config = makeConfig({ displayMode: 'bilingual' })
    const cacheKey = translationCacheKey(config)
    const cachedRecord: SubtitleCacheRecord = {
      version: 3,
      updatedAt: Date.now(),
      fullyPrepared: true,
      mediaDuration: 30,
      segmentation: 'semantic-v1',
      source: [{ id: 's1', start: 0, end: 10, text: 'Hello everyone' }],
      translations: {
        [cacheKey]: [{ id: 's1', start: 0, end: 10, text: 'Hello everyone', translation: '大家好' }],
      },
    }

    vi.spyOn(TranslateExtensionClient, 'getPublicConfig').mockResolvedValue(config)
    vi.spyOn(TranslateExtensionClient, 'getSubtitlesCache').mockResolvedValue(cachedRecord)

    const article = document.createElement('article')
    article.innerHTML = '<a href="/u/status/1555666000"><time>1m</time></a>'
    const video = createSizedVideo()
    Object.defineProperty(video, 'currentTime', { value: 2, writable: true, configurable: true })
    article.appendChild(video)
    document.body.appendChild(article)

    overlay = new SubtitleOverlay(video)
    await overlay.init(config)
    await flushMicrotasks()

    const hostEl = document.getElementById('x-sub-host-tweet_1555666000')
    expect(hostEl).not.toBeNull()
    const sr = hostEl!.shadowRoot!
    expect(sr.querySelector('.line-source')?.textContent).toBe('Hello everyone')
    expect(sr.querySelector('.line-target')?.textContent).toBe('大家好')
    expect(sr.querySelector('.dualfeed-copy-translation')).not.toBeNull()

    await overlay.reloadConfig(makeConfig({ displayMode: 'target-only' }))
    expect(sr.querySelector('.line-source')).toBeNull()
    expect(sr.querySelector('.line-target')?.textContent).toBe('大家好')

    await overlay.reloadConfig(makeConfig({ displayMode: 'source-only' }))
    expect(sr.querySelector('.line-source')?.textContent).toBe('Hello everyone')
    expect(sr.querySelector('.line-target')).toBeNull()

    const box = sr.querySelector<HTMLDivElement>('.subtitle-box')!
    box.getBoundingClientRect = () => ({
      left: 300, top: 400, right: 600, bottom: 450,
      width: 300, height: 50, x: 300, y: 400, toJSON: () => ({}),
    })
    const PointerEvt = typeof PointerEvent !== 'undefined' ? PointerEvent : MouseEvent
    box.dispatchEvent(new PointerEvt('pointerdown', { button: 0, clientX: 400, clientY: 420, bubbles: true }))
    window.dispatchEvent(new PointerEvt('pointermove', { clientX: 460, clientY: 390, bubbles: true }))
    window.dispatchEvent(new PointerEvt('pointerup', { bubbles: true }))
    expect(box.style.transform).toContain('translate3d(60px, -30px, 0)')
  })

  it('缺少 ASR Key 时点击状态角标向后台发送 OPEN_SETTINGS；有 Key 时点击触发整段推文转写', async () => {
    const sendMessage = vi.fn().mockResolvedValue({ ok: true })
    vi.stubGlobal('browser', {
      runtime: { sendMessage, onMessage: { addListener: vi.fn(), removeListener: vi.fn() } },
    })
    vi.spyOn(TranslateExtensionClient, 'getSubtitlesCache').mockResolvedValue(null)
    vi.spyOn(TranslateExtensionClient, 'setSubtitlesCache').mockResolvedValue(undefined)

    const article = document.createElement('article')
    article.innerHTML = '<a href="/u/status/1777888000"><time>1m</time></a>'
    const video = createSizedVideo()
    article.appendChild(video)
    document.body.appendChild(article)

    overlay = new SubtitleOverlay(video)
    await overlay.init(makeConfig({ hasAsrApiKey: false }))
    await flushMicrotasks()

    const sr = document.getElementById('x-sub-host-tweet_1777888000')!.shadowRoot!
    const badge = sr.querySelector<HTMLDivElement>('.status-badge')!
    expect(badge.dataset.state).toBe('needs-key')
    badge.click()
    expect(sendMessage).toHaveBeenCalledWith({ type: OPEN_SETTINGS, module: 'settings' })

    vi.spyOn(ASRService, 'transcribeTweet').mockResolvedValue([
      { id: 't1', start: 0, end: 5, text: 'Welcome back.' },
    ])
    vi.spyOn(TranslationService, 'translateSubtitles').mockResolvedValue([
      { id: 't1', start: 0, end: 5, text: 'Welcome back.', translation: '欢迎回来。' },
    ])

    await overlay.reloadConfig(makeConfig({ hasAsrApiKey: true, hasApiKey: false }))
    await flushMicrotasks()
    expect(badge.dataset.state).toBe('idle')

    badge.click()
    await flushMicrotasks()
    expect(badge.dataset.state).toBe('ready')
  })

  it('总控入口统一响应 Alt+A 与 TOGGLE_PAGE_TRANSLATION 消息并在关闭浮动球时兜底翻译推文', async () => {
    let messageListener: ((msg: any, sender: any, sendResponse: any) => boolean | void) | null = null
    vi.stubGlobal('browser', {
      runtime: {
        sendMessage: vi.fn().mockResolvedValue({ ok: true }),
        onMessage: {
          addListener: (fn: any) => { messageListener = fn },
          removeListener: () => { messageListener = null },
        },
      },
    })

    document.body.innerHTML = `
      <article>
        <a href="/demo/status/1424242420"><time>1m</time></a>
        <div data-testid="tweetText">One unified shortcut should not fire twice.</div>
      </article>
    `

    const config = makeConfig({
      tweetTranslateEnabled: true,
      pageParagraphTranslateEnabled: false,
      enabled: false,
    })
    vi.spyOn(TranslateExtensionClient, 'getPublicConfig').mockResolvedValue(config)
    const tweetSpy = vi.spyOn(TranslateExtensionClient, 'translateTweetText')
      .mockResolvedValue({ translation: '统一快捷键不会重复触发。', cached: false })

    await startTranslateFeatures()
    await flushMicrotasks()

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', code: 'KeyA', altKey: true, bubbles: true }))
    await flushMicrotasks()
    expect(tweetSpy).toHaveBeenCalledTimes(1)

    expect(messageListener).not.toBeNull()
    const sendResponse = vi.fn()
    messageListener!({ type: TRANSLATE_MSG.TOGGLE_PAGE_TRANSLATION }, {}, sendResponse)
    expect(sendResponse).toHaveBeenCalledWith({ ok: true, status: 'toggled-tweets' })

    vi.spyOn(TranslateExtensionClient, 'getPublicConfig').mockResolvedValue(
      makeConfig({ tweetTranslateEnabled: false, pageParagraphTranslateEnabled: false, enabled: false }),
    )
    await reloadTranslateFeatures()
    expect(document.querySelector('.x-immersive-tweet-container')).toBeNull()
  })
})
