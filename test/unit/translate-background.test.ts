import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  handleTranslateBackgroundMessage,
  isTranslateBackgroundMessage,
} from '../../shared/translate/message-handler'
import { TRANSLATE_MSG } from '../../shared/translate/messages'
import { requestSentenceSegmentation } from '../../shared/translate/segmentation-api'
import { TranslateStorageService } from '../../shared/translate/storage'
import {
  asrPermissionOrigin,
  createAsrTestAudioPayload,
  requestAudioTranscription,
  requestTweetTranscription,
  resolveTranscriptionEndpoint,
  testAsrConnection,
} from '../../shared/translate/transcription-api'
import {
  isUsableTranslation,
  parseOpenAITranslations,
  requestBatchTranslation,
  requestSubtitleTranslation,
  requestTweetTranslation,
  resolveOpenAIChatEndpoint,
} from '../../shared/translate/translation-api'
import {
  DEFAULT_TRANSLATE_CONFIG,
  OPENROUTER_WHISPER_TURBO_MODEL,
  type TranslateUserConfig,
  type XArticleDraftRecord,
} from '../../shared/translate/types'
import {
  KeyAiServiceApiKey,
  KeyAiServiceBaseUrl,
  KeyAiServiceModel,
  KeyAsrApiKey,
  KeyAsrApiKeyProvider,
  KeyAsrProvider,
  KeyTranslateModel,
  KeyTranslateNativeLang,
  KeyTranslateTargetLang,
} from '../../storage-keys'

function makeConfig(overrides: Partial<TranslateUserConfig> = {}): TranslateUserConfig {
  return {
    ...DEFAULT_TRANSLATE_CONFIG,
    apiHost: 'https://api.openai.com/v1',
    apiKey: 'sk-test-123',
    model: 'gpt-4o-mini',
    asrProvider: 'groq',
    asrApiKey: 'gsk-test-123',
    asrApiKeyProvider: 'groq',
    ...overrides,
  }
}

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

describe('translation-api 与 segmentation-api', () => {
  it('规范化聊天接口地址并解析带 think 标签或对象包裹的 JSON 译文', () => {
    expect(resolveOpenAIChatEndpoint('https://api.deepseek.com')).toBe('https://api.deepseek.com/v1/chat/completions')
    expect(resolveOpenAIChatEndpoint('https://api.x.ai/v1/')).toBe('https://api.x.ai/v1/chat/completions')
    expect(resolveOpenAIChatEndpoint('https://generativelanguage.googleapis.com/v1beta/openai')).toBe('https://generativelanguage.googleapis.com/v1beta/openai/chat/completions')
    expect(resolveOpenAIChatEndpoint('https://generativelanguage.googleapis.com/v1beta/openai/')).toBe('https://generativelanguage.googleapis.com/v1beta/openai/chat/completions')
    expect(resolveOpenAIChatEndpoint('http://localhost:11434/v1/chat/completions')).toBe('http://localhost:11434/v1/chat/completions')

    expect(parseOpenAITranslations('<think>reasoning</think>["你好"]')).toEqual(['你好'])
    expect(parseOpenAITranslations('{"translations":["第一段","第二段"]}')).toEqual(['第一段', '第二段'])
  })

  it('DeepSeek 官方接口禁用 thinking，本地 localhost 支持免 API Key', async () => {
    const deepseekFetcher = vi.fn().mockResolvedValue(
      jsonResponse({ choices: [{ message: { content: '["你好世界"]' } }] }),
    )
    const dsResult = await requestTweetTranslation(
      'Hello world',
      makeConfig({ apiHost: 'https://api.deepseek.com/v1', model: 'deepseek-chat' }),
      deepseekFetcher,
    )
    expect(dsResult).toBe('你好世界')
    const [, dsInit] = deepseekFetcher.mock.calls[0]
    expect(JSON.parse(String(dsInit?.body))).toMatchObject({
      thinking: { type: 'disabled' },
      response_format: { type: 'json_object' },
    })

    const localFetcher = vi.fn().mockResolvedValue(
      jsonResponse({ choices: [{ message: { content: '["本地模型译文"]' } }] }),
    )
    const localResult = await requestBatchTranslation(
      ['Local test'],
      makeConfig({ apiHost: 'http://localhost:11434/v1', apiKey: '', model: 'qwen2.5' }),
      localFetcher,
    )
    expect(localResult).toEqual(['本地模型译文'])
    const [, localInit] = localFetcher.mock.calls[0]
    expect((localInit?.headers as Record<string, string>).Authorization).toBeUndefined()
  })

  it('翻译字幕数组与调用模型语义分句接口', async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ choices: [{ message: { content: '["早上好","开始工作"]' } }] }))
      .mockResolvedValueOnce(jsonResponse({ choices: [{ message: { content: '{"lines":["Good morning.","Let us begin."]}' } }] }))

    const subs = await requestSubtitleTranslation(
      [
        { id: '1', start: 0, end: 1, text: 'Good morning' },
        { id: '2', start: 1, end: 2, text: 'Let us begin' },
      ],
      makeConfig(),
      fetcher,
    )
    expect(subs.map((s) => s.translation)).toEqual(['早上好', '开始工作'])

    const lines = await requestSentenceSegmentation('Good morning let us begin', makeConfig(), 60, fetcher)
    expect(lines).toEqual(['Good morning.', 'Let us begin.'])
  })

  it('isUsableTranslation 拦截未译回显与短标签，放行有效译文、纯符号和单个裸品牌词', () => {
    expect(isUsableTranslation('1. How I set up a private tutor', '1. How I set up a private tutor', 'zh-CN')).toBe(false)
    expect(isUsableTranslation('Prompt:', 'Prompt:', 'zh-CN')).toBe(false)
    expect(isUsableTranslation('OpenAI', 'OpenAI', 'zh-CN')).toBe(true)
    expect(isUsableTranslation('12345', '12345', 'zh-CN')).toBe(true)
    expect(isUsableTranslation('Prompt:', '提示词：', 'zh-CN')).toBe(true)
    expect(isUsableTranslation('纯中文复盘笔记内容', '纯中文复盘笔记内容', 'en')).toBe(false)
    expect(isUsableTranslation('纯中文复盘笔记内容', 'Pure Chinese review notes', 'en')).toBe(true)
  })

  it('requestBatchTranslation 自动重试缺失或原样回显的段落，并对提示词段落做逐条隔离重试', async () => {
    const texts = [
      '1. How I set up a private tutor',
      'Prompt:',
      'Help me set up a place to keep my child’s schoolwork.',
    ]
    const fetcher = vi.fn()
      .mockResolvedValueOnce(jsonResponse({
        choices: [{ message: { content: '["1. 我如何搭建私人导师","Prompt:"]' } }],
      }))
      .mockResolvedValueOnce(jsonResponse({
        choices: [{ message: { content: '["提示词：","Help me set up a place to keep my child’s schoolwork."]' } }],
      }))
      .mockResolvedValueOnce(jsonResponse({
        choices: [{ message: { content: '["帮我建立一个存放孩子作业的地方。"]' } }],
      }))

    const results = await requestBatchTranslation(texts, makeConfig(), fetcher)
    expect(results).toEqual([
      '1. 我如何搭建私人导师',
      '提示词：',
      '帮我建立一个存放孩子作业的地方。',
    ])
    expect(fetcher).toHaveBeenCalledTimes(3)
  })
})

describe('transcription-api', () => {
  it('校验 ASR 权限源地址与端点拼接', () => {
    expect(resolveTranscriptionEndpoint('groq')).toBe('https://api.groq.com/openai/v1/audio/transcriptions')
    expect(resolveTranscriptionEndpoint('openai', 'https://proxy.example.com')).toBe('https://proxy.example.com/v1/audio/transcriptions')
    expect(resolveTranscriptionEndpoint('openrouter', 'https://ignored.example.com')).toBe('https://openrouter.ai/api/v1/audio/transcriptions')

    expect(asrPermissionOrigin('groq')).toBe('https://api.groq.com/*')
    expect(asrPermissionOrigin('openai', 'http://localhost:8080/v1')).toBe('http://localhost/*')
    expect(() => asrPermissionOrigin('openai', 'http://evil.example.com/v1')).toThrow()
  })

  it('OpenRouter Whisper Turbo 支持 400 降级，X 推文支持 GraphQL 回退', async () => {
    const orFetcher = vi.fn()
      .mockResolvedValueOnce(new Response('unsupported param', { status: 400 }))
      .mockResolvedValueOnce(jsonResponse({ text: 'Hello from OpenRouter' }))

    const orResult = await requestAudioTranscription(
      { audioBase64: btoa('fake-audio'), mimeType: 'audio/wav' },
      makeConfig({
        asrProvider: 'openrouter',
        asrApiKey: 'sk-or-123',
        asrApiKeyProvider: 'openrouter',
        asrModel: OPENROUTER_WHISPER_TURBO_MODEL,
      }),
      orFetcher,
    )
    expect(orResult.text).toBe('Hello from OpenRouter')
    expect(orFetcher).toHaveBeenCalledTimes(2)

    const tweetFetcher = vi.fn()
      .mockResolvedValueOnce(new Response('not found', { status: 404 }))
      .mockResolvedValueOnce(jsonResponse({ segments: [{ start: 0, end: 3, text: 'Fallback audio works.' }] }))

    const fallbackMedia = vi.fn().mockResolvedValue({
      url: 'https://video.twimg.com/low.mp4',
      durationMillis: 3000,
    })
    const tweetRes = await requestTweetTranscription('1888888888', makeConfig(), tweetFetcher, fallbackMedia)
    expect(fallbackMedia).toHaveBeenCalledWith('1888888888')
    expect(tweetRes.durationMillis).toBe(3000)
    expect(tweetRes.transcription.segments?.[0].text).toBe('Fallback audio works.')
  })

  it('createAsrTestAudioPayload 生成合法 16kHz WAV，testAsrConnection 支持 OpenRouter 与 Groq/OpenAI 测试', async () => {
    const payload = createAsrTestAudioPayload()
    expect(payload.mimeType).toBe('audio/wav')
    const raw = atob(payload.audioBase64)
    expect(raw.slice(0, 4)).toBe('RIFF')
    expect(raw.slice(8, 12)).toBe('WAVE')
    expect(raw.length).toBe(32044)

    const orFetcher = vi.fn().mockResolvedValueOnce(jsonResponse({ text: '' }))
    const orRes = await testAsrConnection(
      makeConfig({
        asrProvider: 'openrouter',
        asrApiKey: 'sk-or-test',
        asrApiKeyProvider: 'openrouter',
        asrModel: OPENROUTER_WHISPER_TURBO_MODEL,
      }),
      orFetcher,
    )
    expect(orRes.provider).toBe('openrouter')
    expect(orRes.model).toBe(OPENROUTER_WHISPER_TURBO_MODEL)
    expect(orRes.durationMs).toBeGreaterThanOrEqual(0)
    expect(JSON.parse(String(orFetcher.mock.calls[0][1]?.body)).input_audio.format).toBe('wav')

    const groqFetcher = vi.fn().mockResolvedValueOnce(jsonResponse({ segments: [] }))
    const groqRes = await testAsrConnection(
      makeConfig({
        asrProvider: 'groq',
        asrApiKey: 'gsk-test',
        asrApiKeyProvider: 'groq',
        asrModel: 'whisper-large-v3-turbo',
      }),
      groqFetcher,
    )
    expect(groqRes.provider).toBe('groq')
    expect(groqFetcher.mock.calls[0][1]?.body).toBeInstanceOf(FormData)

    const badFetcher = vi.fn().mockResolvedValueOnce(jsonResponse({ unrelated: true }))
    await expect(testAsrConnection(makeConfig(), badFetcher)).rejects.toThrow('返回格式无效')
  })
})

describe('TranslateStorageService 与 message-handler', () => {
  let localStore: Record<string, unknown>

  beforeEach(() => {
    localStore = {}
    vi.stubGlobal('browser', {
      storage: {
        local: {
          get: vi.fn(async (keys?: string | string[] | null) => {
            if (!keys) return { ...localStore }
            const list = Array.isArray(keys) ? keys : [keys]
            return Object.fromEntries(list.filter((k) => k in localStore).map((k) => [k, localStore[k]]))
          }),
          set: vi.fn(async (kv: Record<string, unknown>) => {
            Object.assign(localStore, kv)
          }),
          remove: vi.fn(async (keys: string | string[]) => {
            for (const k of Array.isArray(keys) ? keys : [keys]) delete localStore[k]
          }),
        },
      },
    })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('从 oh-my-x 公共存储投影翻译配置并管理字幕缓存、推文缓存与长文草稿', async () => {
    localStore[KeyAiServiceBaseUrl] = 'https://api.deepseek.com/v1'
    localStore[KeyAiServiceApiKey] = 'sk-shared'
    localStore[KeyAiServiceModel] = 'deepseek-chat'
    localStore[KeyTranslateModel] = 'deepseek-v3'
    localStore[KeyTranslateTargetLang] = 'ja'
    localStore[KeyTranslateNativeLang] = 'en'
    localStore[KeyAsrProvider] = 'openai'
    localStore[KeyAsrApiKey] = 'sk-asr'
    localStore[KeyAsrApiKeyProvider] = 'openai'

    const cfg = await TranslateStorageService.getConfig()
    expect(cfg.apiHost).toBe('https://api.deepseek.com/v1')
    expect(cfg.model).toBe('deepseek-v3')
    expect(cfg.targetLang).toBe('ja')
    expect(cfg.nativeLang).toBe('en')
    expect(cfg.asrProvider).toBe('openai')

    await TranslateStorageService.setSubtitlesCache(
      'vid1',
      [{ id: '1', start: 0, end: 2, text: 'Hi' }],
      'k1',
      [{ id: '1', start: 0, end: 2, text: 'Hi', translation: 'こんにちは' }],
      { fullyPrepared: true, segmentation: 'semantic-v1', mediaDuration: 20 },
    )
    const cached = await TranslateStorageService.getSubtitlesCache('vid1')
    expect(cached?.fullyPrepared).toBe(true)
    expect(cached?.translations.k1[0].translation).toBe('こんにちは')

    await TranslateStorageService.setTweetTranslation('tk1', '译文 A')
    expect(await TranslateStorageService.getTweetTranslation('tk1')).toBe('译文 A')
    await TranslateStorageService.clearTweetTranslations()
    expect(await TranslateStorageService.getTweetTranslation('tk1')).toBeNull()

    const draft: XArticleDraftRecord = {
      version: 1,
      articleId: 'article_1',
      url: 'https://x.com/i/articles/1',
      title: 'Title',
      translatedTitle: '标题',
      authorName: 'Alice',
      authorHandle: '@alice',
      updatedAt: 1,
      translations: {},
    }
    await TranslateStorageService.saveArticleDraft(draft)
    expect(await TranslateStorageService.getArticleDraft('article_1')).toEqual(draft)
    await TranslateStorageService.deleteArticleDraft('article_1')
    expect(await TranslateStorageService.getArticleDraft('article_1')).toBeNull()
  })

  it('message-handler 校验权限拦截、单条/批量缓存命中以及公开配置隐藏密钥', async () => {
    expect(isTranslateBackgroundMessage(TRANSLATE_MSG.GET_PUBLIC_CONFIG)).toBe(true)
    expect(isTranslateBackgroundMessage('UNRELATED_MSG')).toBe(false)

    const tweetCache = new Map<string, string>()
    const deps = {
      getConfig: vi.fn().mockResolvedValue(makeConfig()),
      transcribeAudio: vi.fn().mockResolvedValue({ text: 'ok' }),
      transcribeTweet: vi.fn(),
      translateSubtitles: vi.fn(),
      translateTweetText: vi.fn().mockResolvedValue('新译文'),
      translateBatchText: vi.fn().mockResolvedValue(['第二句译文']),
      getTweetTranslation: vi.fn(async (k: string) => tweetCache.get(k) ?? null),
      setTweetTranslation: vi.fn(async (k: string, v: string) => { tweetCache.set(k, v) }),
      clearTweetTranslations: vi.fn(async () => { tweetCache.clear() }),
      segmentSentences: vi.fn().mockResolvedValue(['Line 1']),
      getSubtitlesCache: vi.fn(),
      setSubtitlesCache: vi.fn(),
      clearSubtitlesCache: vi.fn(),
      getArticleDraft: vi.fn(),
      saveArticleDraft: vi.fn(),
      deleteArticleDraft: vi.fn(),
      requireHostPermission: vi.fn().mockResolvedValue(undefined),
    }

    const pub = await handleTranslateBackgroundMessage({ type: TRANSLATE_MSG.GET_PUBLIC_CONFIG }, deps)
    expect(pub?.ok).toBe(true)
    expect((pub?.data as Record<string, unknown>).apiKey).toBeUndefined()
    expect((pub?.data as Record<string, unknown>).hasApiKey).toBe(true)

    const first = await handleTranslateBackgroundMessage(
      { type: TRANSLATE_MSG.TRANSLATE_TWEET_TEXT, payload: { text: 'Hello' } },
      deps,
    )
    expect(first).toEqual({ ok: true, data: { translation: '新译文', cached: false } })
    const second = await handleTranslateBackgroundMessage(
      { type: TRANSLATE_MSG.TRANSLATE_TWEET_TEXT, payload: { text: 'Hello' } },
      deps,
    )
    expect(second).toEqual({ ok: true, data: { translation: '新译文', cached: true } })
    expect(deps.translateTweetText).toHaveBeenCalledTimes(1)

    const batch = await handleTranslateBackgroundMessage(
      { type: TRANSLATE_MSG.TRANSLATE_BATCH_TEXT, payload: { texts: ['Hello', 'World'] } },
      deps,
    )
    expect(batch).toEqual({ ok: true, data: { translations: ['新译文', '第二句译文'] } })
    expect(deps.translateBatchText).toHaveBeenCalledWith(['World'], expect.any(Object))

    deps.translateBatchText.mockClear()
    deps.translateBatchText.mockResolvedValueOnce(['Hello in EN'])
    const overrideBatch = await handleTranslateBackgroundMessage(
      {
        type: TRANSLATE_MSG.TRANSLATE_BATCH_TEXT,
        payload: { texts: ['Hello'], targetLang: 'en' },
      },
      deps,
    )
    expect(overrideBatch).toEqual({ ok: true, data: { translations: ['Hello in EN'] } })
    expect(deps.translateBatchText).toHaveBeenCalledWith(
      ['Hello'],
      expect.objectContaining({ targetLang: 'en' }),
    )

    // 非法 targetLang 应自动回退到配置中的 targetLang（命中默认缓存）
    deps.translateBatchText.mockClear()
    const invalidOverrideBatch = await handleTranslateBackgroundMessage(
      {
        type: TRANSLATE_MSG.TRANSLATE_BATCH_TEXT,
        payload: { texts: ['Hello'], targetLang: 'invalid-lang' },
      },
      deps,
    )
    expect(invalidOverrideBatch).toEqual({ ok: true, data: { translations: ['新译文'] } })
    expect(deps.translateBatchText).not.toHaveBeenCalled()

    // 命中已污染的未译原文缓存时应忽略并重新翻译；未译结果不写入缓存
    const poisonedText = 'Prompt:'
    deps.getTweetTranslation.mockImplementationOnce(async () => poisonedText)
    deps.setTweetTranslation.mockClear()
    deps.translateBatchText.mockResolvedValueOnce(['提示词：'])
    const healed = await handleTranslateBackgroundMessage(
      { type: TRANSLATE_MSG.TRANSLATE_BATCH_TEXT, payload: { texts: [poisonedText] } },
      deps,
    )
    expect(healed).toEqual({ ok: true, data: { translations: ['提示词：'] } })
    expect(deps.translateBatchText).toHaveBeenCalledWith([poisonedText], expect.any(Object))
    expect(deps.setTweetTranslation).toHaveBeenCalledWith(expect.any(String), '提示词：')

    deps.getTweetTranslation.mockImplementationOnce(async () => null)
    deps.setTweetTranslation.mockClear()
    deps.translateBatchText.mockResolvedValueOnce(['Prompt:'])
    const stillUntranslated = await handleTranslateBackgroundMessage(
      { type: TRANSLATE_MSG.TRANSLATE_BATCH_TEXT, payload: { texts: [poisonedText] } },
      deps,
    )
    expect(stillUntranslated).toEqual({ ok: true, data: { translations: [''] } })
    expect(deps.setTweetTranslation).not.toHaveBeenCalled()

    deps.requireHostPermission.mockRejectedValueOnce(new Error('未授权访问'))
    const denied = await handleTranslateBackgroundMessage(
      { type: TRANSLATE_MSG.TEST_TRANSLATION },
      deps,
    )
    expect(denied).toEqual({ ok: false, error: '未授权访问' })

    const testAsr = vi.fn().mockResolvedValue({ provider: 'openrouter', model: OPENROUTER_WHISPER_TURBO_MODEL, durationMs: 120 })
    const asrDeps = { ...deps, testAsr }
    const asrOk = await handleTranslateBackgroundMessage(
      {
        type: TRANSLATE_MSG.TEST_ASR,
        payload: {
          asrConfig: {
            provider: 'openrouter',
            apiKey: 'sk-or-form',
            apiHost: 'https://ignored.example',
            model: OPENROUTER_WHISPER_TURBO_MODEL,
          },
        },
      },
      asrDeps,
    )
    expect(asrOk).toEqual({ ok: true, data: { provider: 'openrouter', model: OPENROUTER_WHISPER_TURBO_MODEL, durationMs: 120 } })
    expect(asrDeps.requireHostPermission).toHaveBeenCalledWith('https://openrouter.ai/*', 'asr')
    expect(testAsr).toHaveBeenCalledWith(expect.objectContaining({
      asrProvider: 'openrouter',
      asrApiKey: 'sk-or-form',
      asrApiKeyProvider: 'openrouter',
      asrApiHost: '',
      asrModel: OPENROUTER_WHISPER_TURBO_MODEL,
    }))

    asrDeps.requireHostPermission.mockRejectedValueOnce(new Error('ASR 未授权'))
    const asrDenied = await handleTranslateBackgroundMessage(
      { type: TRANSLATE_MSG.TEST_ASR, payload: { asrConfig: { provider: 'groq', apiKey: 'gsk-x' } } },
      asrDeps,
    )
    expect(asrDenied).toEqual({ ok: false, error: 'ASR 未授权' })
  })
})
