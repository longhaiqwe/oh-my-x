import { describe, expect, it, vi } from 'vitest'
import { ASRService } from '../../shared/translate/asr'
import { encodeWav } from '../../shared/translate/audio-extract'
import {
  groupSegmentsByDuration,
  isMasterPlaylist,
  parseAudioRenditions,
  parseMediaPlaylist,
  selectAudioRendition,
  selectLowestBitrateVariant,
} from '../../shared/translate/hls'
import {
  findDirectMediaUrl,
  findManifestUrlInResourceUrls,
  findManifestUrlInText,
  probeMediaManifest,
  resetObservedManifestsForTest,
} from '../../shared/translate/media-probe'
import { extractAdtsAudio, isMpegTransportStream } from '../../shared/translate/mpeg-ts'
import {
  activeSubtitlePreparation,
  trackSubtitlePreparation,
} from '../../shared/translate/preparation-registry'
import {
  segmentSubtitlesForDisplayWithResult,
  subtitleDisplayWeightLimit,
} from '../../shared/translate/sentence-segmentation'
import {
  alignSentenceLines,
  buildTimedTranscript,
  mergeSubtitleItems,
  normalizeTranscriptionResponse,
  segmentSubtitleItemsIntoSentences,
  SubtitleSentenceAssembler,
} from '../../shared/translate/transcription'
import {
  hasUsableSubtitleTranslation,
  TranslationService,
} from '../../shared/translate/translator'
import {
  DEFAULT_TRANSLATE_CONFIG,
  toPublicTranslateConfig,
  type PublicTranslateConfig,
} from '../../shared/translate/types'
import { createStableVideoId, isVideoEligibleForSubtitles } from '../../shared/translate/video-sites'
import {
  createSyndicationToken,
  findTweetIdForVideo,
  selectXVideoMedia,
} from '../../shared/translate/x-media'

function makePublicConfig(overrides: Partial<PublicTranslateConfig> = {}): PublicTranslateConfig {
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

describe('x-media、video-sites 与 media-probe', () => {
  it('生成稳定 syndication token、从 DOM 识别 tweetId 并挑最低码率 MP4', () => {
    expect(createSyndicationToken('1800000000000000000')).toMatch(/^[0-9a-z]+$/)

    document.body.innerHTML = `
      <article>
        <a href="/demo/status/1888888888888888888"><time>now</time></a>
        <video id="v1"></video>
      </article>
      <div role="dialog">
        <textarea></textarea>
        <video id="composer-v"></video>
      </div>
    `
    const v1 = document.getElementById('v1') as HTMLVideoElement
    const composerV = document.getElementById('composer-v') as HTMLVideoElement
    expect(findTweetIdForVideo(v1)).toBe('1888888888888888888')
    expect(isVideoEligibleForSubtitles(v1)).toBe(true)
    expect(isVideoEligibleForSubtitles(composerV)).toBe(false)
    expect(createStableVideoId(v1, 'https://x.com/demo/status/1888888888888888888')).toMatch(/^site_[0-9a-f]{8}$/)

    const picked = selectXVideoMedia({
      mediaDetails: [
        {
          type: 'video',
          video_info: {
            duration_millis: 12000,
            variants: [
              { content_type: 'application/x-mpegURL', url: 'https://video.twimg.com/a.m3u8' },
              { content_type: 'video/mp4', bitrate: 2176000, url: 'https://video.twimg.com/high.mp4' },
              { content_type: 'video/mp4', bitrate: 256000, url: 'https://video.twimg.com/low.mp4' },
            ],
          },
        },
      ],
    })
    expect(picked).toEqual({
      url: 'https://video.twimg.com/low.mp4',
      durationMillis: 12000,
    })
  })

  it('从页面 HTML、资源列表与 video.src 探测媒体清单或直链文件', async () => {
    resetObservedManifestsForTest()
    const html = `
      "https://video.twimg.com/ext_tw_video/1/pl/sub.m3u8?tag=12"
      "https://video.twimg.com/ext_tw_video/1/pl/master.m3u8\\u0026tag=12"
    `
    expect(findManifestUrlInText(html)).toContain('master.m3u8')
    expect(findManifestUrlInResourceUrls([
      'https://cdn.example.com/chunk.m3u8',
      'https://cdn.example.com/playlist.m3u8',
      'https://cdn.example.com/master.m3u8',
    ])).toBe('https://cdn.example.com/master.m3u8')

    const video = document.createElement('video')
    video.src = 'https://video.twimg.com/clip.mp4?tag=12'
    expect(findDirectMediaUrl(video, 'https://x.com/home')).toBe('https://video.twimg.com/clip.mp4?tag=12')

    const blobVideo = document.createElement('video')
    blobVideo.src = 'blob:https://x.com/uuid'
    expect(findDirectMediaUrl(blobVideo, 'https://x.com/home')).toBeNull()

    const probed = await probeMediaManifest({
      pageUrl: 'https://x.com/demo/status/1',
      pageHtml: '<script>var u = "https://video.twimg.com/pl/master.m3u8";</script>',
    })
    expect(probed).toEqual({
      url: 'https://video.twimg.com/pl/master.m3u8',
      kind: 'hls',
      origin: 'site-adapter',
    })
  })
})

describe('HLS 解析、MPEG-TS 音频解包与 WAV 编码', () => {
  it('解析 master playlist 音轨与最低码率流，同源继承查询参数并按时长分组', () => {
    const master = [
      '#EXTM3U',
      '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="aud",NAME="English",LANGUAGE="en",DEFAULT=YES,URI="audio_en.m3u8"',
      '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="aud",NAME="Japanese",LANGUAGE="ja",DEFAULT=NO,URI="audio_ja.m3u8"',
      '#EXT-X-STREAM-INF:BANDWIDTH=1500000,AUDIO="aud"',
      'video_high.m3u8',
      '#EXT-X-STREAM-INF:BANDWIDTH=400000,AUDIO="aud"',
      'video_low.m3u8',
    ].join('\n')

    const baseUrl = 'https://video.twimg.com/v1/master.m3u8?token=abc'
    expect(isMasterPlaylist(master)).toBe(true)

    const renditions = parseAudioRenditions(master, baseUrl)
    expect(renditions).toHaveLength(2)
    expect(renditions[0].url).toBe('https://video.twimg.com/v1/audio_en.m3u8?token=abc')
    expect(selectAudioRendition(renditions, 'ja')?.url).toContain('audio_ja.m3u8')
    expect(selectLowestBitrateVariant(master, baseUrl)).toBe('https://video.twimg.com/v1/video_low.m3u8?token=abc')

    const media = [
      '#EXTM3U',
      '#EXT-X-MAP:URI="init.mp4"',
      '#EXTINF:15.0,',
      'seg1.m4s',
      '#EXTINF:15.0,',
      'seg2.m4s',
      '#EXTINF:15.0,',
      'seg3.m4s',
    ].join('\n')
    const parsed = parseMediaPlaylist(media, 'https://video.twimg.com/v1/audio_en.m3u8?token=abc')
    expect(parsed.initSegmentUrl).toBe('https://video.twimg.com/v1/init.mp4?token=abc')
    expect(parsed.totalSeconds).toBe(45)

    const groups = groupSegmentsByDuration(parsed, 30)
    expect(groups).toHaveLength(2)
    expect(groups[0].startSeconds).toBe(0)
    expect(groups[0].endSeconds).toBe(30)
    expect(groups[1].startSeconds).toBe(30)
    expect(groups[1].endSeconds).toBe(45)
  })

  it('从合法 MPEG-TS 包中剥离 ADTS AAC 数据，并输出正确 RIFF/WAVE 头', async () => {
    const adtsPayload = new Uint8Array([0xff, 0xf1, 0x50, 0x80, 0x01, 0x7f, 0xfc, 0x21, 0x22])
    const pesHeader = new Uint8Array([0x00, 0x00, 0x01, 0xc0, 0x00, 0x00, 0x80, 0x00, 0x00])
    const pkt1 = new Uint8Array(188)
    pkt1[0] = 0x47
    pkt1[1] = 0x41
    pkt1[2] = 0x01
    pkt1[3] = 0x10
    pkt1.set(pesHeader, 4)
    pkt1.set(adtsPayload, 4 + pesHeader.length)

    const pkt2 = new Uint8Array(188)
    pkt2[0] = 0x47
    pkt2[1] = 0x01
    pkt2[2] = 0x01
    pkt2[3] = 0x10
    pkt2.set(new Uint8Array([0x33, 0x44]), 4)

    const ts = new Uint8Array(376)
    ts.set(pkt1, 0)
    ts.set(pkt2, 188)

    expect(isMpegTransportStream(ts)).toBe(true)
    const extracted = extractAdtsAudio(ts)
    expect(extracted).not.toBeNull()
    expect(extracted![0]).toBe(0xff)
    expect(extracted![1]).toBe(0xf1)

    const wav = encodeWav(new Float32Array([0, 0.5, -0.5, 1]), 16000)
    expect(wav.type).toBe('audio/wav')
    expect(wav.size).toBe(44 + 8)
    const bytes = new Uint8Array(await wav.arrayBuffer())
    expect(String.fromCharCode(...bytes.slice(0, 4))).toBe('RIFF')
    expect(String.fromCharCode(...bytes.slice(8, 12))).toBe('WAVE')
  })
})

describe('转写规范化、分句、语义对齐、字幕翻译与并发注册表', () => {
  it('规范化 Whisper 响应、裁剪边界重复文本，并保护英文缩写不断错句', () => {
    const items = normalizeTranscriptionResponse(
      {
        segments: [
          { start: 0, end: 2.5, text: 'Dr. Smith said hello.' },
          { start: 2.5, end: 5.0, text: 'Then we shipped v2.0 today!' },
        ],
      },
      { videoId: 'v1', videoStart: 10, videoEnd: 15, audioDuration: 5 },
    )
    expect(items[0].start).toBe(10)
    expect(items[1].end).toBe(15)

    const segmented = segmentSubtitleItemsIntoSentences(items, false, 80)
    expect(segmented.map((s) => s.text)).toEqual([
      'Dr. Smith said hello.',
      'Then we shipped v2.0 today!',
    ])

    const assembler = new SubtitleSentenceAssembler(80)
    expect(assembler.push([{ id: '1', start: 0, end: 1, text: 'Hello' }])).toEqual([])
    expect(assembler.push([{ id: '2', start: 1, end: 2, text: 'world.' }]).map((s) => s.text)).toEqual(['Hello world.'])

    // 重叠片段文本重复时自动去重并后移起点
    const merged = mergeSubtitleItems(
      [{ id: 'a', start: 0, end: 3.2, text: 'hello world today' }],
      [{ id: 'b', start: 3.0, end: 5.0, text: 'world today we ship' }],
    )
    expect(merged).toHaveLength(2)
    expect(merged[1].text).toBe('we ship')
    expect(merged[1].start).toBeGreaterThan(3.0)
  })

  it('语义分句成功时对齐时间戳，模型丢词过多时回退规则分句', async () => {
    const source = [
      { id: 's1', start: 0, end: 2, text: 'We built a local extension' },
      { id: 's2', start: 2, end: 4, text: 'that translates posts quickly' },
    ]
    const transcript = buildTimedTranscript(source)
    const aligned = alignSentenceLines(transcript, ['We built a local extension', 'that translates posts quickly'], 80)
    expect(aligned).not.toBeNull()
    expect(aligned![0].start).toBe(0)
    expect(aligned![1].end).toBe(4)

    expect(subtitleDisplayWeightLimit(1000, 18)).toBeGreaterThanOrEqual(24)

    const okResult = await segmentSubtitlesForDisplayWithResult(
      source,
      makePublicConfig(),
      80,
      vi.fn().mockResolvedValue({
        ok: true,
        data: ['We built a local extension', 'that translates posts quickly'],
      }),
    )
    expect(okResult.method).toBe('semantic-v1')
    expect(okResult.items).toHaveLength(2)

    const fallbackResult = await segmentSubtitlesForDisplayWithResult(
      source,
      makePublicConfig(),
      80,
      vi.fn().mockResolvedValue({ ok: true, data: ['unrelated hallucination'] }),
    )
    expect(fallbackResult.method).toBe('rule-v1')
  })

  it('字幕翻译拒绝原文回声并自动重试，并发注册表去重同视频任务', async () => {
    expect(hasUsableSubtitleTranslation({ id: '1', start: 0, end: 1, text: 'Hello world', translation: 'Hello world' }, 'zh-CN')).toBe(false)
    expect(hasUsableSubtitleTranslation({ id: '1', start: 0, end: 1, text: 'Hello world', translation: '你好世界' }, 'zh-CN')).toBe(true)

    const sender = vi.fn()
      .mockResolvedValueOnce({ ok: true, data: [{ id: '1', start: 0, end: 1, text: 'Hello world', translation: 'Hello world' }] })
      .mockResolvedValueOnce({ ok: true, data: [{ id: '1', start: 0, end: 1, text: 'Hello world', translation: '你好世界' }] })

    const translated = await TranslationService.translateSubtitles(
      [{ id: '1', start: 0, end: 1, text: 'Hello world' }],
      makePublicConfig(),
      sender,
    )
    expect(sender).toHaveBeenCalledTimes(2)
    expect(translated[0].translation).toBe('你好世界')

    expect(ASRService.getCurrentSubtitle(translated, 0.5)?.translation).toBe('你好世界')
    expect(ASRService.getCurrentSubtitle(translated, 2.5)).toBeNull()

    let release!: () => void
    const pending = trackSubtitlePreparation('vid_1', () => new Promise<void>((r) => { release = r }))
    expect(activeSubtitlePreparation('vid_1')).toBe(pending)
    release()
    await pending
    expect(activeSubtitlePreparation('vid_1')).toBeNull()
  })
})
