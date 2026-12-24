import {
  hasMatchingAsrApiKey,
  openRouterASRModel,
  type ASRProvider,
  type TranslateUserConfig,
} from './types'
import type { TranscriptionResponse } from './transcription'
import {
  createSyndicationToken,
  selectXVideoMedia,
  type XTweetResult,
  type XVideoMedia,
} from './x-media'

export interface TranscriptionFormOptions {
  model: string
  sourceLang: string
}

export interface AudioTranscriptionPayload {
  audioBase64: string
  mimeType: string
}

export interface AsrTestResult {
  provider: ASRProvider
  model: string
  durationMs: number
}

/** 生成 1 秒、16kHz、16-bit 单声道 PCM WAV 测试音频（含低振幅 440Hz 提示音，避免全静音被服务端拒收） */
export function createAsrTestAudioPayload(): AudioTranscriptionPayload {
  const sampleRate = 16000
  const numSamples = sampleRate
  const dataSize = numSamples * 2
  const buffer = new ArrayBuffer(44 + dataSize)
  const view = new DataView(buffer)
  const writeAscii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i += 1) view.setUint8(offset + i, text.charCodeAt(i))
  }

  writeAscii(0, 'RIFF')
  view.setUint32(4, 36 + dataSize, true)
  writeAscii(8, 'WAVE')
  writeAscii(12, 'fmt ')
  view.setUint32(16, 16, true) // PCM chunk size
  view.setUint16(20, 1, true) // PCM format
  view.setUint16(22, 1, true) // mono
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * 2, true) // byte rate
  view.setUint16(32, 2, true) // block align
  view.setUint16(34, 16, true) // bits per sample
  writeAscii(36, 'data')
  view.setUint32(40, dataSize, true)

  const toneStart = Math.floor(sampleRate * 0.2)
  const toneEnd = Math.floor(sampleRate * 0.5)
  const amplitude = 0.08 * 32767
  for (let i = toneStart; i < toneEnd; i += 1) {
    const sample = Math.round(Math.sin((2 * Math.PI * 440 * i) / sampleRate) * amplitude)
    view.setInt16(44 + i * 2, sample, true)
  }

  const bytes = new Uint8Array(buffer)
  let binary = ''
  const chunkSize = 4096
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    const slice = bytes.subarray(offset, offset + chunkSize)
    binary += String.fromCharCode(...slice)
  }
  return { audioBase64: btoa(binary), mimeType: 'audio/wav' }
}

export interface TweetTranscriptionResult {
  durationMillis: number
  transcription: TranscriptionResponse
}

export function resolveTranscriptionEndpoint(
  provider: ASRProvider,
  customHost?: string,
): string {
  if (provider === 'openrouter') {
    return 'https://openrouter.ai/api/v1/audio/transcriptions'
  }

  if (customHost?.trim()) {
    const host = customHost.trim().replace(/\/+$/, '')
    if (host.endsWith('/audio/transcriptions')) return host
    return host.endsWith('/v1')
      ? `${host}/audio/transcriptions`
      : `${host}/v1/audio/transcriptions`
  }

  return provider === 'openai'
    ? 'https://api.openai.com/v1/audio/transcriptions'
    : 'https://api.groq.com/openai/v1/audio/transcriptions'
}

const LOCAL_HTTP_HOSTS = ['localhost', '127.0.0.1']

/** 返回给 optional_host_permissions 使用的 ASR 主机匹配模式 */
export function asrPermissionOrigin(
  provider: ASRProvider,
  customHost?: string,
): string {
  const url = new URL(resolveTranscriptionEndpoint(provider, customHost))
  const allowed = url.protocol === 'https:' || (url.protocol === 'http:' && LOCAL_HTTP_HOSTS.includes(url.hostname))
  if (!allowed || url.username || url.password) {
    throw new Error('语音识别服务地址无效，仅支持 HTTPS 或本机 HTTP 地址')
  }
  return `${url.protocol}//${url.hostname}/*`
}

function extensionForMimeType(mimeType: string): string {
  if (mimeType.includes('ogg')) return 'ogg'
  if (mimeType.includes('wav')) return 'wav'
  if (mimeType.startsWith('video/mp4')) return 'mp4'
  if (mimeType.includes('mp4')) return 'm4a'
  return 'webm'
}

function openRouterFormatForMimeType(mimeType: string): string {
  const normalized = mimeType.toLowerCase()
  if (normalized.includes('webm')) return 'webm'
  if (normalized.includes('ogg')) return 'ogg'
  if (normalized.includes('wav')) return 'wav'
  if (normalized.includes('flac')) return 'flac'
  if (normalized.includes('mpeg') || normalized.includes('mp3')) return 'mp3'
  if (normalized.includes('mp4')) return normalized.startsWith('video/') ? 'mp4' : 'm4a'
  if (normalized.includes('aac')) return 'aac'
  return 'webm'
}

function createOpenRouterTranscriptionBody(
  audioBase64: string,
  mimeType: string,
  options: TranscriptionFormOptions,
  withSegments: boolean,
): string {
  return JSON.stringify({
    model: options.model,
    input_audio: {
      data: audioBase64,
      format: openRouterFormatForMimeType(mimeType),
    },
    ...(options.sourceLang && options.sourceLang !== 'auto'
      ? { language: options.sourceLang }
      : {}),
    ...(withSegments ? { response_format: 'verbose_json' } : {}),
    temperature: 0,
  })
}

export function createTranscriptionForm(
  audio: Blob,
  options: TranscriptionFormOptions,
): FormData {
  const form = new FormData()
  const extension = extensionForMimeType(audio.type)
  form.append('file', new File([audio], `x-video-audio.${extension}`, {
    type: audio.type || 'audio/webm',
  }))
  form.append('model', options.model)
  form.append('response_format', 'verbose_json')
  form.append('timestamp_granularities[]', 'segment')
  form.append('temperature', '0')
  if (options.sourceLang && options.sourceLang !== 'auto') {
    form.append('language', options.sourceLang)
  }
  return form
}

function createUrlTranscriptionForm(
  url: string,
  options: TranscriptionFormOptions,
): FormData {
  const form = new FormData()
  form.append('url', url)
  form.append('model', options.model)
  form.append('response_format', 'verbose_json')
  form.append('timestamp_granularities[]', 'segment')
  form.append('temperature', '0')
  if (options.sourceLang && options.sourceLang !== 'auto') {
    form.append('language', options.sourceLang)
  }
  return form
}

function decodeAudio(payload: AudioTranscriptionPayload): Blob {
  const binary = atob(payload.audioBase64)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index)
  }
  return new Blob([bytes], { type: payload.mimeType || 'audio/webm' })
}

async function readProviderError(response: Response): Promise<string> {
  try {
    const data = await response.json()
    return (
      data?.error?.message
      || (typeof data?.error === 'string' ? data.error : '')
      || data?.error?.metadata?.raw
      || data?.message
      || `HTTP ${response.status}`
    )
  } catch {
    return `HTTP ${response.status}`
  }
}

export async function requestAudioTranscription(
  payload: AudioTranscriptionPayload,
  config: TranslateUserConfig,
  fetcher: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<TranscriptionResponse> {
  if (!hasMatchingAsrApiKey(config)) {
    const provider = config.asrProvider === 'openrouter'
      ? 'OpenRouter'
      : config.asrProvider === 'openai' ? 'OpenAI' : 'Groq'
    throw new Error(`当前 ${provider} 尚未配置匹配的 API Key`)
  }

  const isOpenRouter = config.asrProvider === 'openrouter'
  const endpoint = resolveTranscriptionEndpoint(
    config.asrProvider,
    config.asrApiHost,
  )
  const formOptions: TranscriptionFormOptions = {
    model: config.asrModel,
    sourceLang: config.sourceLang,
  }
  const wantsSegments = isOpenRouter
    && openRouterASRModel(config.asrModel).supportsSegments

  const send = (withSegments: boolean) => fetcher(endpoint, {
    method: 'POST',
    signal,
    credentials: 'omit',
    redirect: 'error',
    headers: {
      Authorization: `Bearer ${config.asrApiKey.trim()}`,
      ...(isOpenRouter ? { 'Content-Type': 'application/json' } : {}),
    },
    body: isOpenRouter
      ? createOpenRouterTranscriptionBody(
          payload.audioBase64,
          payload.mimeType,
          formOptions,
          withSegments,
        )
      : createTranscriptionForm(decodeAudio(payload), formOptions),
  })

  let response = await send(wantsSegments)
  if (wantsSegments && response.status === 400) {
    response = await send(false)
  }

  if (!response.ok) {
    if (isOpenRouter && response.status === 401) {
      throw new Error('OpenRouter API Key 无效或已失效，请在扩展设置中重新填写')
    }
    throw new Error(await readProviderError(response))
  }

  return response.json()
}

export async function testAsrConnection(
  config: TranslateUserConfig,
  fetcher: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<AsrTestResult> {
  const effectiveSignal = signal ?? (
    typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
      ? AbortSignal.timeout(25_000)
      : undefined
  )
  const startedAt = Date.now()
  const res = await requestAudioTranscription(
    createAsrTestAudioPayload(),
    { ...config, sourceLang: 'auto' },
    fetcher,
    effectiveSignal,
  )
  if (!res || typeof res !== 'object' || (typeof res.text !== 'string' && !Array.isArray(res.segments))) {
    throw new Error('语音识别接口返回格式无效，请检查接口地址与模型')
  }
  return {
    provider: config.asrProvider,
    model: config.asrModel,
    durationMs: Math.max(0, Date.now() - startedAt),
  }
}

export async function requestTweetTranscription(
  tweetId: string,
  config: TranslateUserConfig,
  fetcher: typeof fetch = fetch,
  fallbackMedia?: (tweetId: string) => Promise<XVideoMedia | null>,
): Promise<TweetTranscriptionResult> {
  if (!hasMatchingAsrApiKey(config)) {
    throw new Error('当前语音识别服务尚未配置匹配的 API Key')
  }
  if (config.asrProvider === 'openrouter') {
    throw new Error('OpenRouter 语音识别仅支持 WebM 分块音轨识别')
  }

  let media: XVideoMedia | null = null
  const token = createSyndicationToken(tweetId)
  const syndicationUrl = 'https://cdn.syndication.twimg.com/tweet-result'
    + `?id=${encodeURIComponent(tweetId)}&lang=en&token=${encodeURIComponent(token)}`
  const tweetResponse = await fetcher(syndicationUrl, { credentials: 'omit' })
  if (tweetResponse.ok) {
    media = selectXVideoMedia(await tweetResponse.json() as XTweetResult)
  } else if (!fallbackMedia) {
    throw new Error(`无法读取 X 视频信息：HTTP ${tweetResponse.status}`)
  }

  if (!media && fallbackMedia) {
    media = await fallbackMedia(tweetId).catch(() => null)
  }
  if (!media) {
    throw new Error('没有找到可识别的 X 视频文件')
  }

  let transcriptionBody: FormData
  if (config.asrProvider === 'openai') {
    const mediaResponse = await fetcher(media.url, { credentials: 'omit' })
    if (!mediaResponse.ok) {
      throw new Error(`无法下载 X 视频：HTTP ${mediaResponse.status}`)
    }
    const mediaBlob = await mediaResponse.blob()
    if (mediaBlob.size > 25 * 1024 * 1024) {
      throw new Error('该视频超过 OpenAI 25MB 上传限制，请改用 Groq 识别')
    }
    transcriptionBody = createTranscriptionForm(mediaBlob, {
      model: config.asrModel,
      sourceLang: config.sourceLang,
    })
  } else {
    transcriptionBody = createUrlTranscriptionForm(media.url, {
      model: config.asrModel,
      sourceLang: config.sourceLang,
    })
  }

  const transcriptionResponse = await fetcher(
    resolveTranscriptionEndpoint(config.asrProvider, config.asrApiHost),
    {
      method: 'POST',
      credentials: 'omit',
      redirect: 'error',
      headers: {
        Authorization: `Bearer ${config.asrApiKey.trim()}`,
      },
      body: transcriptionBody,
    },
  )
  if (!transcriptionResponse.ok) {
    throw new Error(await readProviderError(transcriptionResponse))
  }

  return {
    durationMillis: media.durationMillis,
    transcription: await transcriptionResponse.json(),
  }
}
