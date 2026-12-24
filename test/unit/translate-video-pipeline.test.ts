import { describe, expect, it, vi } from 'vitest'
import { ASRService } from '../../shared/translate/asr'
import { encodeWav } from '../../shared/translate/audio-extract'
import {
  groupSegmentsByDuration,
  isMasterPlaylist,
  parseAudioRenditions,
  parseMediaPlaylist,
  parseSubtitleRenditions,
  parseWebVtt,
  selectAudioRendition,
  selectLowestBitrateVariant,
  selectSubtitleRendition,
} from '../../shared/translate/hls'
import { prepareSubtitlesWithoutPlayback } from '../../shared/translate/media-pipeline'
import {
  extractVideoMediaId,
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

  it('优先使用视频自身的 data-xf-hls-url，按 mediaId 严格匹配清单并拒绝视频轨与字幕轨', async () => {
    resetObservedManifestsForTest()

    const directVideo = document.createElement('video')
    directVideo.setAttribute(
      'data-xf-hls-url',
      'https://video.twimg.com/amplify_video/2135551728141434881/pl/master.m3u8?tag=29',
    )
    expect(extractVideoMediaId(directVideo)).toBe('2135551728141434881')

    const directResult = await probeMediaManifest({
      video: directVideo,
      pageUrl: 'https://x.com/ItsAllPoliticss/status/2135551852569579804',
      pageHtml: '"https://video.twimg.com/amplify_video/999999/pl/master.m3u8"',
    })
    expect(directResult).toEqual({
      url: 'https://video.twimg.com/amplify_video/2135551728141434881/pl/master.m3u8?tag=29',
      kind: 'hls',
      origin: 'site-adapter',
    })

    const article = document.createElement('article')
    const thumbVideo = document.createElement('video')
    thumbVideo.poster = 'https://pbs.twimg.com/amplify_video_thumb/111222333/img/thumb.jpg'
    article.appendChild(thumbVideo)
    expect(extractVideoMediaId(thumbVideo)).toBe('111222333')

    const mismatched = await probeMediaManifest({
      video: thumbVideo,
      pageUrl: 'https://x.com/u/status/1',
      pageHtml: [
        '"https://video.twimg.com/amplify_video/444555666/pl/master.m3u8"',
        '"https://video.twimg.com/amplify_video/111222333/pl/avc1/720x1280/video.m3u8"',
        '"https://video.twimg.com/amplify_video/111222333/pl/s0/sub.m3u8"',
      ].join('\n'),
    })
    expect(mismatched).toBeNull()

    const matched = await probeMediaManifest({
      video: thumbVideo,
      pageUrl: 'https://x.com/u/status/1',
      pageHtml: [
        '"https://video.twimg.com/amplify_video/444555666/pl/master.m3u8"',
        '"https://video.twimg.com/amplify_video/111222333/pl/avc1/720x1280/video.m3u8"',
        '"https://video.twimg.com/amplify_video/111222333/pl/KzRV7IwZP.m3u8?tag=29"',
      ].join('\n'),
    })
    expect(matched?.url).toBe('https://video.twimg.com/amplify_video/111222333/pl/KzRV7IwZP.m3u8?tag=29')
  })

  it('解析 X 原生 HLS WebVTT 字幕轨并在离线管线中直接返回 hls-subtitles 而不调用 ASR', async () => {
    const masterUrl = 'https://video.twimg.com/amplify_video/2135551728141434881/pl/KzRV7IwZP.m3u8?tag=29'
    const master = [
      '#EXTM3U',
      '#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="subs",NAME="en (auto-generated)",DEFAULT=NO,FORCED=NO,URI="/amplify_video/2135551728141434881/pl/s0/sub.m3u8",LANGUAGE="en",AUTOSELECT=YES',
      '#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="subs",NAME="ja",DEFAULT=NO,FORCED=NO,URI="/amplify_video/2135551728141434881/pl/s1/ja.m3u8",LANGUAGE="ja",AUTOSELECT=NO',
      '#EXT-X-STREAM-INF:BANDWIDTH=900000,SUBTITLES="subs"',
      '/amplify_video/2135551728141434881/pl/avc1/480x852/video.m3u8',
    ].join('\n')

    const renditions = parseSubtitleRenditions(master, masterUrl)
    expect(renditions).toHaveLength(2)
    expect(selectSubtitleRendition(renditions, 'auto')?.language).toBe('en')
    expect(selectSubtitleRendition(renditions, 'ja')?.language).toBe('ja')

    const subPlaylist = [
      '#EXTM3U',
      '#EXTINF:138.3,',
      'https://video.twimg.com/subtitles/amplify_video/2135551728141434881/0/cap.vtt',
    ].join('\n')
    const vtt = [
      'WEBVTT',
      '',
      'NOTE metadata',
      '',
      '00:00.120 --> 00:02.450',
      '<X-word-ms ms="120" index="0" character_ranges="0-9">political</X-word-ms> <X-word-ms ms="500">baddies &amp; friends</X-word-ms>',
      '',
      '00:00:03.000 --> 00:00:04.200',
      '..',
    ].join('\n')

    const parsed = parseWebVtt(vtt, 'tweet_1')
    expect(parsed).toEqual([
      { id: 'tweet_1_vtt_0', start: 0.12, end: 2.45, text: 'political baddies & friends' },
    ])

    const video = document.createElement('video')
    video.setAttribute('data-xf-hls-url', masterUrl)
    const transcribe = vi.fn()
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url === masterUrl) return new Response(master, { status: 200 })
      if (url.includes('/pl/s0/sub.m3u8')) return new Response(subPlaylist, { status: 200 })
      if (url.includes('.vtt')) return new Response(vtt, { status: 200 })
      return new Response('', { status: 404 })
    }) as unknown as typeof fetch

    const result = await prepareSubtitlesWithoutPlayback({
      video,
      videoId: 'tweet_1',
      pageUrl: 'https://x.com/ItsAllPoliticss/status/2135551852569579804',
      pageHtml: '',
      config: makePublicConfig({ sourceLang: 'auto' }),
      transcribe,
      onProgress: vi.fn(),
      fetcher,
    })

    expect(result).toEqual({
      origin: 'hls-subtitles',
      items: parsed,
    })
    expect(transcribe).not.toHaveBeenCalled()
  })

  it('将 X 重叠时间戳 VTT 裁剪为严格单调区间，并在无标点长文本回退分句时切出短行', () => {
    const overlappingVtt = [
      'WEBVTT',
      '',
      '00:00:00.440 --> 00:00:01.440',
      '<X-word-ms ms=279,700 index=1>political baddies</X-word-ms>',
      '',
      '00:00:01.160 --> 00:00:02.401',
      '<X-word-ms ms=60,139,60,179>we need to talk about what has been going</X-word-ms>',
      '',
      '00:00:02.421 --> 00:00:03.441',
      'on over the last 24 hours because history has been made and everyone is watching closely right now',
    ].join('\n')

    const parsed = parseWebVtt(overlappingVtt, 'tweet_overlap')
    expect(parsed).toHaveLength(3)
    expect(parsed[0]).toEqual({
      id: 'tweet_overlap_vtt_0',
      start: 0.44,
      end: 1.16,
      text: 'political baddies',
    })
    expect(parsed[1].start).toBe(1.16)
    expect(parsed[1].end).toBe(2.401)
    for (let i = 1; i < parsed.length; i += 1) {
      expect(parsed[i].start).toBeGreaterThanOrEqual(parsed[i - 1].end)
    }

    const longNoPunct = [
      {
        id: 'raw_long',
        start: 0,
        end: 30,
        text: 'we need to talk about what has been going on over the last 24 hours because history has been made and everyone is watching Starship land right back on the launch tower in Texas today',
      },
    ]
    const segmented = segmentSubtitleItemsIntoSentences(longNoPunct, false, 28)
    expect(segmented.length).toBeGreaterThan(4)
    for (const item of segmented) {
      expect(item.end).toBeGreaterThan(item.start)
      expect(item.text.length).toBeLessThanOrEqual(28)
    }
  })

  it('利用 X 原生 X-word-ms 词级时间戳展开字幕，且衔接点优先命中下一句', () => {
    const wordTimedVtt = [
      'WEBVTT',
      '',
      '00:00:00.700 --> 00:00:04.602',
      '<X-word-ms ms=20,140,100,280,380,159,960,100,280,841 index=2 character_ranges=0-0,1-5,6-8,9-16,17-26,27-31,32-38,39-41,42-48,49-56>I grew my Twitter following from 24,000 to almost 100,000</X-word-ms>',
    ].join('\n')

    const parsed = parseWebVtt(wordTimedVtt, 'tweet_word_ms')
    expect(parsed.length).toBe(10)
    for (let i = 1; i < parsed.length; i += 1) {
      expect(parsed[i].start).toBeGreaterThanOrEqual(parsed[i - 1].end)
    }
    const fromWord = parsed.find((item) => item.text === 'from')
    expect(fromWord?.start).toBeCloseTo(1.62, 2)
    expect(fromWord!.start).toBeLessThan(1.8)

    const aligned = alignSentenceLines(
      buildTimedTranscript(parsed),
      ['I grew my Twitter following', 'from 24,000 to almost 100,000'],
      30,
    )
    expect(aligned).toHaveLength(2)
    expect(aligned![1].text.startsWith('from')).toBe(true)
    expect(aligned![1].start).toBeCloseTo(1.62, 2)
    expect(aligned![1].start).toBeLessThan(1.8)

    const adjacent = [
      { id: 'a1', start: 0, end: 1.5, text: 'First sentence' },
      { id: 'a2', start: 1.5, end: 3.0, text: 'Second sentence' },
    ]
    expect(ASRService.getCurrentSubtitle(adjacent, 1.5)?.id).toBe('a2')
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

    expect(subtitleDisplayWeightLimit(1000, 18)).toBeGreaterThanOrEqual(68)
    expect(subtitleDisplayWeightLimit(760, 18, 428)).toBeGreaterThanOrEqual(52)
    expect(subtitleDisplayWeightLimit(287, 13, 510)).toBeLessThanOrEqual(28)
    expect(subtitleDisplayWeightLimit(287, 13, 510)).toBeGreaterThanOrEqual(20)

    const punctuationOnly = normalizeTranscriptionResponse(
      {
        duration: 5,
        segments: [
          { start: 0, end: 2, text: '..' },
          { start: 2, end: 4, text: '……' },
          { start: 4, end: 5, text: 'Hello' },
        ],
      },
      { videoId: 'v_punct', videoStart: 0, videoEnd: 5, audioDuration: 5 },
    )
    expect(punctuationOnly.map((i) => i.text)).toEqual(['Hello'])
    expect(normalizeTranscriptionResponse(
      { duration: 3, text: '..' },
      { videoId: 'v_punct2', videoStart: 0, videoEnd: 3, audioDuration: 3 },
    )).toEqual([])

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
    expect(TranslationService.lastErrorMessage).toBe('')

    const failingSender = vi.fn().mockResolvedValue({ ok: false, error: 'AI HTTP 404: model not found' })
    await TranslationService.translateSubtitles(
      [{ id: '1', start: 0, end: 1, text: 'Hello world' }],
      makePublicConfig(),
      failingSender,
    )
    expect(TranslationService.lastErrorMessage).toContain('model not found')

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
