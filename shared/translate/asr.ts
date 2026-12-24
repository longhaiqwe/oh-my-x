import type { PublicTranslateConfig, SubtitleItem, TranslateUserConfig } from './types'
import {
  defaultTranslateSendMessage,
  TRANSLATE_MSG,
  type TranslateMessageSender,
} from './messages'
import type { RecordedAudioChunk } from './live-asr'
import {
  normalizeTranscriptionResponse,
  segmentSubtitleItemsIntoSentences,
  type TranscriptionResponse,
} from './transcription'

export class ASRService {
  static async extractSubtitles(videoEl: HTMLVideoElement, _videoId: string): Promise<SubtitleItem[]> {
    const nativeSubtitles = this.extractFromTextTracks(videoEl)
    if (nativeSubtitles && nativeSubtitles.length > 0) {
      return nativeSubtitles
    }
    return []
  }

  private static extractFromTextTracks(videoEl: HTMLVideoElement): SubtitleItem[] | null {
    if (!videoEl.textTracks || videoEl.textTracks.length === 0) return null

    for (let i = 0; i < videoEl.textTracks.length; i++) {
      const track = videoEl.textTracks[i]
      if (track.cues && track.cues.length > 0) {
        const items: SubtitleItem[] = []
        for (let j = 0; j < track.cues.length; j++) {
          const cue = track.cues[j] as VTTCue
          items.push({
            id: `cue_${j}`,
            start: cue.startTime,
            end: cue.endTime,
            text: cue.text.replace(/<[^>]*>/g, '').trim(),
          })
        }
        if (items.length > 0) return segmentSubtitleItemsIntoSentences(items)
      }
    }
    return null
  }

  static async transcribeChunk(
    chunk: RecordedAudioChunk,
    videoId: string,
    _config: TranslateUserConfig | PublicTranslateConfig,
    sendMessage: TranslateMessageSender = defaultTranslateSendMessage,
  ): Promise<SubtitleItem[]> {
    const audioBase64 = await this.blobToBase64(chunk.blob)
    const response = await sendMessage({
      type: TRANSLATE_MSG.TRANSCRIBE_AUDIO,
      payload: {
        audioBase64,
        mimeType: chunk.blob.type || 'audio/webm',
      },
    })

    if (!response?.ok || !response.data) {
      throw new Error(response?.error || '语音识别服务没有返回结果')
    }

    return segmentSubtitleItemsIntoSentences(normalizeTranscriptionResponse(
      response.data as TranscriptionResponse,
      {
        videoId,
        videoStart: chunk.videoStart,
        videoEnd: chunk.videoEnd,
        audioDuration: chunk.audioDuration,
      },
    ))
  }

  static async transcribeTweet(
    tweetId: string,
    videoId: string,
    videoDuration: number,
    _config: TranslateUserConfig | PublicTranslateConfig,
    sendMessage: TranslateMessageSender = defaultTranslateSendMessage,
  ): Promise<SubtitleItem[]> {
    const response = await sendMessage({
      type: TRANSLATE_MSG.TRANSCRIBE_X_TWEET,
      payload: { tweetId },
    })

    if (!response?.ok || !response.data) {
      throw new Error(response?.error || '无法生成 X 视频字幕')
    }

    const data = response.data as {
      durationMillis?: number
      transcription?: TranscriptionResponse
    }
    if (!data.transcription) {
      throw new Error('语音识别服务没有返回字幕')
    }

    const duration = Math.max(
      0.01,
      data.durationMillis ? data.durationMillis / 1_000 : 0,
      data.transcription.duration || 0,
      videoDuration || 0,
    )
    return segmentSubtitleItemsIntoSentences(normalizeTranscriptionResponse(
      data.transcription,
      {
        videoId,
        videoStart: 0,
        videoEnd: duration,
        audioDuration: data.transcription.duration || duration,
      },
    ))
  }

  private static async blobToBase64(blob: Blob): Promise<string> {
    const bytes = new Uint8Array(await blob.arrayBuffer())
    const chunkSize = 0x8000
    let binary = ''
    for (let offset = 0; offset < bytes.length; offset += chunkSize) {
      binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize))
    }
    return btoa(binary)
  }

  static getCurrentSubtitle(subtitles: SubtitleItem[], currentTime: number): SubtitleItem | null {
    if (!subtitles || subtitles.length === 0) return null
    let matched: SubtitleItem | null = null
    for (const sub of subtitles) {
      if (currentTime >= sub.start && currentTime <= sub.end) {
        matched = sub
      }
    }
    return matched
  }
}
