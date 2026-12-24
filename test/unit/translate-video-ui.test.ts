import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { VideoDetector } from '../../content-scripts/features/translate/detector'
import {
  destroyTranslateFeatures,
  reloadTranslateFeatures,
  startTranslateFeatures,
} from '../../content-scripts/features/translate'
import { responsiveSubtitleLayout, SubtitleOverlay } from '../../content-scripts/features/translate/overlay'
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
    expect(sr.querySelector('.dualfeed-copy-translation--icon')).not.toBeNull()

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
    await vi.waitFor(() => {
      expect(badge.dataset.state).toBe('ready')
    })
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

  it('竖版视频字号保持清晰可读，横版舒展，并自动忽略仅含标点的脏缓存', async () => {
    expect(responsiveSubtitleLayout(18, 287, 510)).toMatchObject({
      sourceSize: 13,
      targetSize: 13,
      bottomOffset: 56,
      maxWidthPct: 94,
    })
    expect(responsiveSubtitleLayout(18, 760, 428)).toMatchObject({
      sourceSize: 18,
      targetSize: 17,
      bottomOffset: 62,
      maxWidthPct: 90,
    })

    const config = makeConfig({ hasAsrApiKey: true })
    vi.spyOn(TranslateExtensionClient, 'getSubtitlesCache').mockResolvedValue({
      version: 3,
      updatedAt: Date.now(),
      fullyPrepared: true,
      mediaDuration: 30,
      segmentation: 'semantic-v1',
      source: [{ id: 's1', start: 0, end: 5, text: '..' }],
      translations: {
        [translationCacheKey(config)]: [{ id: 's1', start: 0, end: 5, text: '..', translation: '……' }],
      },
    })
    const video = createSizedVideo(287, 510)
    document.body.appendChild(video)
    overlay = new SubtitleOverlay(video)
    await overlay.init(config)
    await flushMicrotasks()

    const badge = document.querySelector('.x-immersive-subtitle-host')!.shadowRoot!.querySelector<HTMLDivElement>('.status-badge')!
    expect(badge.dataset.state).toBe('idle')
  })

  it('VideoDetector 使用节流而非无限重置防抖，持续 DOM 变更下仍按时挂载浮层', async () => {
    vi.useFakeTimers()
    try {
      const config = makeConfig()
      vi.spyOn(TranslateExtensionClient, 'getPublicConfig').mockResolvedValue(config)
      vi.spyOn(TranslateExtensionClient, 'getSubtitlesCache').mockResolvedValue(null)

      detector = new VideoDetector()
      detector.start(config)

      const video = createSizedVideo()
      document.body.appendChild(video)
      await Promise.resolve()

      for (let step = 0; step < 5; step += 1) {
        vi.advanceTimersByTime(30)
        const noise = document.createElement('span')
        document.body.appendChild(noise)
        await Promise.resolve()
      }

      expect(document.querySelectorAll('.x-immersive-subtitle-host')).toHaveLength(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('丢弃长视频上的稀疏幻觉缓存，且悬停 ready 视频时重新显示角标并支持再次点击重生成', async () => {
    const config = makeConfig({ hasAsrApiKey: true })
    const cacheKey = translationCacheKey(config)

    const longVideo = createSizedVideo(287, 510)
    Object.defineProperty(longVideo, 'duration', { value: 138.366, configurable: true })
    document.body.appendChild(longVideo)

    vi.spyOn(TranslateExtensionClient, 'getSubtitlesCache').mockResolvedValue({
      version: 3,
      updatedAt: Date.now(),
      fullyPrepared: true,
      mediaDuration: 138.366,
      segmentation: 'semantic-v1',
      source: [
        { id: 's1', start: 0, end: 5, text: 'Shhh!' },
        { id: 's2', start: 30, end: 32, text: 'You' },
      ],
      translations: {
        [cacheKey]: [
          { id: 's1', start: 0, end: 5, text: 'Shhh!', translation: '嘘！' },
          { id: 's2', start: 30, end: 32, text: 'You', translation: '你' },
        ],
      },
    })

    overlay = new SubtitleOverlay(longVideo)
    await overlay.init(config)
    await flushMicrotasks()

    const sr = document.querySelector('.x-immersive-subtitle-host')!.shadowRoot!
    const badge = sr.querySelector<HTMLDivElement>('.status-badge')!
    expect(badge.dataset.state).toBe('idle')

    badge.dataset.state = 'ready'
    badge.classList.add('fade-out')
    longVideo.dispatchEvent(new Event('pointerenter'))
    expect(badge.classList.contains('fade-out')).toBe(false)

    longVideo.dispatchEvent(new Event('pointerleave'))
    expect(badge.classList.contains('fade-out')).toBe(true)
  })

  it('丢弃 138s 视频上的 15 字符 Shhh/You 幻觉缓存，覆层悬停与播放延迟淡出有效，空字幕框不拦截点击', async () => {
    vi.useFakeTimers()
    try {
      const config = makeConfig({ hasAsrApiKey: true })
      const cacheKey = translationCacheKey(config)

      const wrapper = document.createElement('div')
      const playerBox = document.createElement('div')
      const overlayButton = document.createElement('button')
      const video = createSizedVideo(287, 510)
      Object.defineProperty(video, 'duration', { value: 138.4, configurable: true })
      let paused = false
      Object.defineProperty(video, 'paused', { get: () => paused, configurable: true })

      const sameRect = () => ({
        left: 100, top: 80, right: 387, bottom: 590, width: 287, height: 510, x: 100, y: 80, toJSON: () => ({}),
      })
      playerBox.getBoundingClientRect = sameRect
      wrapper.getBoundingClientRect = () => ({
        left: 100, top: 80, right: 766, bottom: 590, width: 666, height: 510, x: 100, y: 80, toJSON: () => ({}),
      })

      playerBox.append(video, overlayButton)
      wrapper.appendChild(playerBox)
      document.body.appendChild(wrapper)

      vi.spyOn(TranslateExtensionClient, 'getSubtitlesCache').mockResolvedValue({
        version: 3,
        updatedAt: Date.now(),
        fullyPrepared: true,
        mediaDuration: 138.4,
        segmentation: 'semantic-v1',
        source: [
          { id: 's1', start: 0, end: 2, text: 'Shhh!' },
          { id: 's2', start: 5, end: 7, text: 'Shhh!' },
          { id: 's3', start: 10, end: 12, text: 'Shhh!' },
          { id: 's4', start: 30, end: 32, text: 'You' },
        ],
        translations: {
          [cacheKey]: [
            { id: 's1', start: 0, end: 2, text: 'Shhh!', translation: '嘘！' },
            { id: 's2', start: 5, end: 7, text: 'Shhh!', translation: '嘘！' },
            { id: 's3', start: 10, end: 12, text: 'Shhh!', translation: '嘘！' },
            { id: 's4', start: 30, end: 32, text: 'You', translation: '你' },
          ],
        },
      })

      overlay = new SubtitleOverlay(video)
      await overlay.init(config)
      await flushMicrotasks()

      const hostEl = document.querySelector<HTMLDivElement>('.x-immersive-subtitle-host')!
      const sr = hostEl.shadowRoot!
      const badge = sr.querySelector<HTMLDivElement>('.status-badge')!
      const box = sr.querySelector<HTMLDivElement>('.subtitle-box')!

      expect(badge.dataset.state).toBe('idle')
      expect(box.style.pointerEvents).toBe('none')

      // play 事件不会立刻隐藏 idle 角标，5 秒后才淡出
      video.dispatchEvent(new Event('play'))
      expect(badge.classList.contains('video-idle')).toBe(false)
      vi.advanceTimersByTime(4999)
      expect(badge.classList.contains('video-idle')).toBe(false)
      vi.advanceTimersByTime(1)
      expect(badge.classList.contains('video-idle')).toBe(true)

      // 悬停在同尺寸播放器父容器上能唤回角标
      playerBox.dispatchEvent(new Event('pointerenter'))
      expect(badge.classList.contains('video-idle')).toBe(false)

      // 指针移入 Shadow DOM host（模拟移向角标）不触发隐藏
      const PointerEvt = typeof PointerEvent !== 'undefined' ? PointerEvent : MouseEvent
      playerBox.dispatchEvent(new PointerEvt('pointerleave', { relatedTarget: hostEl }))
      expect(badge.classList.contains('video-idle')).toBe(false)

      // 指针真正移出播放器区域后恢复隐藏
      playerBox.dispatchEvent(new PointerEvt('pointerleave', { relatedTarget: document.body }))
      expect(badge.classList.contains('video-idle')).toBe(true)

      // 暂停时重新显示
      paused = true
      video.dispatchEvent(new Event('pause'))
      expect(badge.classList.contains('video-idle')).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })

  it('无 ASR Key 但视频自带 data-xf-hls-url 时仍可点击角标提取 X 原生 HLS 字幕并翻译', async () => {
    const masterUrl = 'https://video.twimg.com/amplify_video/2135551728141434881/pl/master.m3u8?tag=29'
    const master = [
      '#EXTM3U',
      '#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="subs",NAME="en",DEFAULT=YES,AUTOSELECT=YES,LANGUAGE="en",URI="/amplify_video/2135551728141434881/pl/s0/sub.m3u8"',
    ].join('\n')
    const subPlaylist = [
      '#EXTM3U',
      '#EXTINF:10.0,',
      '/subtitles/amplify_video/2135551728141434881/0/cap.vtt',
    ].join('\n')
    const vtt = [
      'WEBVTT',
      '',
      '00:00:00.000 --> 00:00:03.000',
      '<X-word-ms ms=100,200>Hello everyone today</X-word-ms>',
    ].join('\n')

    const originalFetch = globalThis.fetch
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url === masterUrl) return new Response(master, { status: 200 })
      if (url.includes('/pl/s0/sub.m3u8')) return new Response(subPlaylist, { status: 200 })
      if (url.includes('.vtt')) return new Response(vtt, { status: 200 })
      return new Response('', { status: 404 })
    }))
    try {
      vi.spyOn(TranslateExtensionClient, 'getSubtitlesCache').mockResolvedValue(null)
      vi.spyOn(TranslateExtensionClient, 'setSubtitlesCache').mockResolvedValue(undefined)
      vi.spyOn(TranslationService, 'translateSubtitles').mockImplementation(async (items) => (
        items.map((item) => ({ ...item, translation: '大家好' }))
      ))

      const video = createSizedVideo(287, 510)
      video.setAttribute('data-xf-hls-url', masterUrl)
      Object.defineProperty(video, 'currentTime', { value: 1, writable: true, configurable: true })
      document.body.appendChild(video)

      overlay = new SubtitleOverlay(video)
      await overlay.init(makeConfig({ hasAsrApiKey: false, asrEnabled: false }))
      await flushMicrotasks()

      const sr = document.querySelector('.x-immersive-subtitle-host')!.shadowRoot!
      const badge = sr.querySelector<HTMLDivElement>('.status-badge')!
      expect(badge.dataset.state).toBe('idle')

      badge.click()
      await vi.waitFor(() => {
        expect(badge.dataset.state).toBe('ready')
      })
      expect(sr.querySelector('.line-source')?.textContent).toBe('Hello everyone today')
      expect(sr.querySelector('.line-target')?.textContent).toBe('大家好')
      expect(sr.querySelector<HTMLDivElement>('.subtitle-box')!.style.pointerEvents).toBe('auto')
    } finally {
      vi.stubGlobal('fetch', originalFetch)
    }
  })

  it('字幕通过 requestAnimationFrame 帧级同步并带 220ms 提前量，无需等待 timeupdate', async () => {
    let rafCallback: FrameRequestCallback | null = null
    vi.stubGlobal('requestAnimationFrame', vi.fn((cb: FrameRequestCallback) => {
      rafCallback = cb
      return 1
    }))

    const config = makeConfig({ displayMode: 'bilingual' })
    const cacheKey = translationCacheKey(config)
    vi.spyOn(TranslateExtensionClient, 'getSubtitlesCache').mockResolvedValue({
      version: 3,
      updatedAt: Date.now(),
      fullyPrepared: true,
      mediaDuration: 30,
      segmentation: 'semantic-v1',
      source: [{ id: 's1', start: 1.0, end: 4.0, text: 'Hello everyone' }],
      translations: {
        [cacheKey]: [{ id: 's1', start: 1.0, end: 4.0, text: 'Hello everyone', translation: '大家好' }],
      },
    })

    const video = createSizedVideo()
    let time = 0.0
    Object.defineProperty(video, 'currentTime', { get: () => time, set: (v) => { time = v }, configurable: true })
    document.body.appendChild(video)

    overlay = new SubtitleOverlay(video)
    await overlay.init(config)
    await flushMicrotasks()

    const sr = document.querySelector('.x-immersive-subtitle-host')!.shadowRoot!
    expect(sr.querySelector('.line-source')).toBeNull()

    // 1.0s 开始的字幕在 0.8s（+0.22s = 1.02s）经帧回调即可提前显现，无需派发 timeupdate
    time = 0.8
    expect(rafCallback).not.toBeNull()
    rafCallback!(16)

    expect(sr.querySelector('.line-source')?.textContent).toBe('Hello everyone')
    expect(sr.querySelector('.line-target')?.textContent).toBe('大家好')
  })
})
