import type { HlsSegmentGroup } from './hls'
import { extractAdtsAudio } from './mpeg-ts'

export const TARGET_SAMPLE_RATE = 16_000
const SEGMENT_FETCH_CONCURRENCY = 6

export interface AudioClip {
  blob: Blob
  startSeconds: number
  endSeconds: number
}

/** 16kHz 单声道 PCM WAV 编码 */
export function encodeWav(
  samples: Float32Array,
  sampleRate: number = TARGET_SAMPLE_RATE,
): Blob {
  const buffer = new ArrayBuffer(44 + samples.length * 2)
  const view = new DataView(buffer)
  const writeAscii = (offset: number, value: string) => {
    for (let index = 0; index < value.length; index += 1) {
      view.setUint8(offset + index, value.charCodeAt(index))
    }
  }

  writeAscii(0, 'RIFF')
  view.setUint32(4, 36 + samples.length * 2, true)
  writeAscii(8, 'WAVE')
  writeAscii(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  writeAscii(36, 'data')
  view.setUint32(40, samples.length * 2, true)

  let offset = 44
  for (let index = 0; index < samples.length; index += 1) {
    const clamped = Math.max(-1, Math.min(1, samples[index]))
    view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true)
    offset += 2
  }
  return new Blob([buffer], { type: 'audio/wav' })
}

async function mapWithConcurrency<Input, Output>(
  items: Input[],
  limit: number,
  worker: (item: Input, index: number) => Promise<Output>,
): Promise<Output[]> {
  const results = new Array<Output>(items.length)
  let cursor = 0

  const runners = Array.from(
    { length: Math.min(limit, items.length) },
    async () => {
      while (cursor < items.length) {
        const index = cursor
        cursor += 1
        results[index] = await worker(items[index], index)
      }
    },
  )
  await Promise.all(runners)
  return results
}

export async function fetchSegmentGroup(
  group: HlsSegmentGroup,
  fetcher: typeof fetch = fetch,
): Promise<Blob> {
  const urls = [
    ...(group.initSegmentUrl ? [group.initSegmentUrl] : []),
    ...group.segments.map((segment) => segment.url),
  ]

  const parts = await mapWithConcurrency(
    urls,
    SEGMENT_FETCH_CONCURRENCY,
    async (url) => {
      const response = await fetcher(url, { credentials: 'omit' })
      if (!response.ok) {
        throw new Error(`分片下载失败：HTTP ${response.status}`)
      }
      return response.arrayBuffer()
    },
  )

  return new Blob(parts, { type: 'application/octet-stream' })
}

type AudioContextConstructor = new (options?: AudioContextOptions) => BaseAudioContext & {
  decodeAudioData: (data: ArrayBuffer) => Promise<AudioBuffer>
  close?: () => Promise<void>
}

function audioContextConstructor(): AudioContextConstructor | null {
  const scope = globalThis as unknown as {
    AudioContext?: AudioContextConstructor
    webkitAudioContext?: AudioContextConstructor
  }
  return scope.AudioContext || scope.webkitAudioContext || null
}

async function toMonoTargetRate(buffer: AudioBuffer): Promise<Float32Array> {
  const frames = Math.ceil(buffer.duration * TARGET_SAMPLE_RATE)
  const OfflineContext = (globalThis as unknown as {
    OfflineAudioContext?: new (
      channels: number,
      length: number,
      sampleRate: number,
    ) => OfflineAudioContext
  }).OfflineAudioContext

  if (!OfflineContext || frames <= 0) {
    return buffer.getChannelData(0).slice()
  }

  const offline = new OfflineContext(1, frames, TARGET_SAMPLE_RATE)
  const source = offline.createBufferSource()
  source.buffer = buffer
  source.connect(offline.destination)
  source.start()
  const rendered = await offline.startRendering()
  return rendered.getChannelData(0).slice()
}

async function decodeToMonoSamples(source: Blob): Promise<Float32Array | null> {
  const AudioContextClass = audioContextConstructor()
  if (!AudioContextClass) return null

  const bytes = new Uint8Array(await source.arrayBuffer())
  const payload = extractAdtsAudio(bytes) || bytes

  let context: (BaseAudioContext & { close?: () => Promise<void> }) | null = null
  try {
    context = new AudioContextClass({ sampleRate: TARGET_SAMPLE_RATE })
    const decoded = await (context as BaseAudioContext & {
      decodeAudioData: (data: ArrayBuffer) => Promise<AudioBuffer>
    }).decodeAudioData(payload.buffer.slice(
      payload.byteOffset,
      payload.byteOffset + payload.byteLength,
    ) as ArrayBuffer)
    return await toMonoTargetRate(decoded)
  } catch {
    return null
  } finally {
    await context?.close?.().catch(() => {})
  }
}

export async function toRecognizableAudio(source: Blob): Promise<Blob> {
  const samples = await decodeToMonoSamples(source)
  return samples && samples.length > 0 ? encodeWav(samples) : source
}

export async function splitAudioBlob(
  source: Blob,
  maxSeconds: number,
  fallbackDurationSeconds: number,
): Promise<AudioClip[]> {
  const samples = await decodeToMonoSamples(source)
  if (!samples || samples.length === 0) {
    const fallback = Number.isFinite(fallbackDurationSeconds)
      && fallbackDurationSeconds > 0
      ? fallbackDurationSeconds
      : 0.01
    return [{ blob: source, startSeconds: 0, endSeconds: fallback }]
  }

  const perClip = Math.max(30, maxSeconds) * TARGET_SAMPLE_RATE
  const clips: AudioClip[] = []
  for (let offset = 0; offset < samples.length; offset += perClip) {
    const slice = samples.subarray(
      offset,
      Math.min(samples.length, offset + perClip),
    )
    clips.push({
      blob: encodeWav(slice),
      startSeconds: Number((offset / TARGET_SAMPLE_RATE).toFixed(3)),
      endSeconds: Number(((offset + slice.length) / TARGET_SAMPLE_RATE).toFixed(3)),
    })
  }
  return clips
}

export async function extractAudioClip(
  group: HlsSegmentGroup,
  fetcher: typeof fetch = fetch,
): Promise<AudioClip> {
  const raw = await fetchSegmentGroup(group, fetcher)
  const samples = await decodeToMonoSamples(raw)
  let maxAmplitude = 0
  if (samples) {
    for (let index = 0; index < samples.length; index += 1) {
      const magnitude = Math.abs(samples[index])
      if (magnitude > maxAmplitude) maxAmplitude = magnitude
    }
  }
  if (!samples || samples.length === 0 || maxAmplitude <= 1e-4) {
    throw new Error('无法从当前视频片段解码有效音轨')
  }
  return {
    blob: encodeWav(samples),
    startSeconds: group.startSeconds,
    endSeconds: group.endSeconds,
  }
}
