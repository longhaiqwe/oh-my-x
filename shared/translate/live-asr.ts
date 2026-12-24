import type { SubtitleItem } from './types'
import { SubtitleSentenceAssembler } from './transcription'

export interface RecordedAudioChunk {
  blob: Blob
  videoStart: number
  videoEnd: number
  audioDuration: number
  isFinal?: boolean
}

export type LiveASRState = 'idle' | 'listening' | 'transcribing' | 'needs-key' | 'error'

export interface LiveASRStatus {
  state: LiveASRState
  message: string
  progress?: number
}

export interface LiveASRCallbacks {
  transcribe: (chunk: RecordedAudioChunk) => Promise<SubtitleItem[]>
  onSubtitles: (items: SubtitleItem[]) => void | Promise<void>
  onPreparationComplete?: () => void | Promise<void>
  onStatus: (status: LiveASRStatus) => void
}

export interface LiveASRDependencies {
  captureAudio: (video: HTMLVideoElement) => MediaStream
  createRecorder: (stream: MediaStream, options: MediaRecorderOptions) => MediaRecorder
  chooseMimeType: () => string
  setTimer: (callback: () => void, milliseconds: number) => number
  clearTimer: (timer: number) => void
  now: () => number
}

export interface LiveASRConfig {
  asrEnabled: boolean
  hasAsrApiKey: boolean
  asrChunkSeconds: number
  waitForFirstSubtitles?: boolean
  preparationMode?: 'first-caption' | 'full-video' | 'realtime'
}

type CapturableVideo = HTMLVideoElement & {
  captureStream?: () => MediaStream
  mozCaptureStream?: () => MediaStream
}

function defaultCaptureAudio(video: HTMLVideoElement): MediaStream {
  const capturable = video as CapturableVideo
  const capture = capturable.captureStream || capturable.mozCaptureStream
  if (!capture) {
    throw new Error('当前浏览器不支持视频音轨捕获')
  }

  const source = capture.call(video)
  const audioTracks = source.getAudioTracks()
  if (audioTracks.length === 0) {
    source.getTracks().forEach((track) => track.stop())
    throw new Error('当前视频没有可捕获的音轨')
  }
  return new MediaStream(audioTracks)
}

function defaultChooseMimeType(): string {
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'video/webm;codecs=opus',
    'video/webm',
  ]
  return candidates.find((type) => MediaRecorder.isTypeSupported(type)) || ''
}

const DEFAULT_DEPENDENCIES: LiveASRDependencies = {
  captureAudio: defaultCaptureAudio,
  createRecorder: (stream, options) => new MediaRecorder(stream, options),
  chooseMimeType: defaultChooseMimeType,
  setTimer: (callback, milliseconds) => window.setTimeout(callback, milliseconds),
  clearTimer: (timer) => window.clearTimeout(timer),
  now: () => performance.now(),
}

interface ActiveRecording {
  recorder: MediaRecorder
  stream: MediaStream
  blobs: Blob[]
  videoStart: number
  videoEndAtStop: number | null
  wallStart: number
  playbackRate: number
  timer: number | null
  restartAfterStop: boolean
  endedNaturally: boolean
  timelineGeneration: number
}

interface QueuedAudioChunk extends RecordedAudioChunk {
  timelineGeneration: number
}

const MEDIA_END_EPSILON_SECONDS = 0.05
const FULL_PREPARATION_OVERLAP_SECONDS = 1.5

export class LiveASRSession {
  private activeRecording: ActiveRecording | null = null
  private pendingStart = false
  private destroyed = false
  private readonly pendingChunks: QueuedAudioChunk[] = []
  private readonly sentenceAssembler = new SubtitleSentenceAssembler()
  private processing = false
  private priming = false
  private primingStartTime = 0
  private primingMuted = false
  private primingWasPaused = false
  private primingInternalPlay = false
  private primingInternalSeekTarget: number | null = null
  private pendingInternalPauseEvents = 0
  private inactiveAfterPriming = false
  private discardedRecording: ActiveRecording | null = null
  private timelineGeneration = 0
  private primingProducedSubtitles = false
  private generatedRanges: Array<{ start: number; end: number }> = []

  private readonly onPlay = () => {
    if (this.inactiveAfterPriming) return
    if (this.priming) {
      if (!this.primingInternalPlay && !this.activeRecording) {
        this.pauseInternallyDuringPriming()
      }
      return
    }
    this.beginRecording()
  }

  private readonly onPause = () => {
    if (this.pendingInternalPauseEvents > 0) {
      this.pendingInternalPauseEvents -= 1
      return
    }
    if (this.video.ended) {
      this.pendingStart = false
      this.stopRecording(false, true)
      return
    }
    if (this.priming && (this.activeRecording || this.primingInternalPlay)) {
      this.cancelPrimingForUserAction(false)
      return
    }
    this.pendingStart = false
    this.stopRecording(false)
  }

  private readonly onSeeking = () => {
    if (this.priming) {
      const isInternalRewind = this.primingInternalSeekTarget !== null
        && Math.abs(this.video.currentTime - this.primingInternalSeekTarget) < 0.05
      if (isInternalRewind) {
        this.primingInternalSeekTarget = null
        return
      }
      this.cancelPrimingForUserAction(true)
      return
    }
    this.invalidateTimeline()
    this.discardedRecording = this.activeRecording
    this.pendingStart = false
    this.stopRecording(false)
  }

  private readonly onSeeked = () => {
    if (this.inactiveAfterPriming) return
    if (!this.video.paused && !this.video.ended) this.beginRecording()
  }

  private readonly onEnded = () => {
    this.pendingStart = false
    this.stopRecording(false, true)
  }

  constructor(
    private readonly video: HTMLVideoElement,
    private readonly config: LiveASRConfig,
    private readonly callbacks: LiveASRCallbacks,
    private readonly dependencies: LiveASRDependencies = DEFAULT_DEPENDENCIES,
  ) {}

  start(): void {
    if (!this.config.asrEnabled) {
      this.callbacks.onStatus({ state: 'idle', message: '语音识别已关闭' })
      return
    }
    if (!this.config.hasAsrApiKey) {
      this.callbacks.onStatus({
        state: 'needs-key',
        message: '请在扩展设置中配置语音识别 API Key',
      })
      return
    }
    if (
      this.isFullPreparation()
      && (!Number.isFinite(this.video.duration) || this.video.duration <= 0)
    ) {
      this.callbacks.onStatus({
        state: 'error',
        message: '当前视频无法确定总时长，请切换到实时生成模式',
      })
      return
    }

    this.video.addEventListener('play', this.onPlay)
    this.video.addEventListener('pause', this.onPause)
    this.video.addEventListener('seeking', this.onSeeking)
    this.video.addEventListener('seeked', this.onSeeked)
    this.video.addEventListener('ended', this.onEnded)

    if (this.config.waitForFirstSubtitles || this.isFullPreparation()) {
      this.startPriming()
      return
    }

    if (!this.video.paused && !this.video.ended) {
      this.beginRecording()
    } else {
      this.callbacks.onStatus({
        state: 'idle',
        message: '播放视频后开始生成双语字幕',
        progress: this.coverageProgress(),
      })
    }
  }

  destroy(): void {
    const primingState = this.priming
      ? {
          startTime: this.primingStartTime,
          muted: this.primingMuted,
          wasPaused: this.primingWasPaused,
        }
      : null
    this.destroyed = true
    this.priming = false
    this.pendingStart = false
    this.pendingChunks.length = 0
    this.video.removeEventListener('play', this.onPlay)
    this.video.removeEventListener('pause', this.onPause)
    this.video.removeEventListener('seeking', this.onSeeking)
    this.video.removeEventListener('seeked', this.onSeeked)
    this.video.removeEventListener('ended', this.onEnded)
    this.stopRecording(false)
    if (primingState) {
      this.video.currentTime = primingState.startTime
      this.video.muted = primingState.muted
      if (primingState.wasPaused) {
        this.video.pause()
      } else {
        void this.video.play().catch(() => {})
      }
    }
  }

  private startPriming(): void {
    this.inactiveAfterPriming = false
    this.priming = true
    this.primingStartTime = this.video.ended ? 0 : this.video.currentTime
    this.primingMuted = this.video.muted
    this.primingWasPaused = this.video.paused
    this.primingProducedSubtitles = false
    this.video.muted = true
    this.callbacks.onStatus({
      state: 'listening',
      message: this.isFullPreparation()
        ? '正在准备完整字幕 0%，完成后自动播放…'
        : '正在准备首段字幕，完成后自动播放…',
    })

    if (this.isFullPreparation()) {
      this.primingInternalSeekTarget = 0
      this.pauseInternallyDuringPriming()
      this.video.currentTime = 0
      this.primingInternalPlay = true
      void this.video.play()
        .then(() => {
          this.primingInternalPlay = false
          if (!this.destroyed && this.priming) this.beginRecording()
        })
        .catch((error) => {
          this.primingInternalPlay = false
          this.failPriming(error)
        })
      return
    }

    if (!this.video.paused && !this.video.ended) {
      this.beginRecording()
      return
    }

    if (this.video.ended) {
      this.primingInternalSeekTarget = 0
      this.video.currentTime = 0
    }
    this.primingInternalPlay = true
    void this.video.play()
      .then(() => {
        this.primingInternalPlay = false
        if (!this.destroyed && this.priming) this.beginRecording()
      })
      .catch((error) => {
        this.primingInternalPlay = false
        this.failPriming(error)
      })
  }

  private finishPriming(): void {
    if (!this.priming || this.destroyed) return
    const fullPreparation = this.isFullPreparation()
    this.primingInternalSeekTarget = this.primingStartTime
    this.video.currentTime = this.primingStartTime
    this.video.muted = this.primingMuted
    this.priming = false
    this.primingInternalSeekTarget = null
    this.inactiveAfterPriming = fullPreparation
    void this.video.play().catch((error) => {
      if (this.destroyed) return
      const message = error instanceof Error ? error.message : String(error)
      this.callbacks.onStatus({
        state: 'idle',
        message: `字幕已就绪，请手动播放：${message}`,
      })
    })
  }

  private failPriming(error: unknown): void {
    if (!this.priming || this.destroyed) return
    const shouldResumeOriginalPlayback = this.isFullPreparation()
      && !this.primingWasPaused
    this.pauseInternallyDuringPriming()
    this.video.currentTime = this.primingStartTime
    this.video.muted = this.primingMuted
    this.priming = false
    this.primingInternalSeekTarget = null
    this.inactiveAfterPriming = true
    const message = error instanceof Error ? error.message : String(error)
    this.callbacks.onStatus({
      state: 'error',
      message: this.isFullPreparation()
        ? `完整字幕准备失败：${message}`
        : `首段字幕准备失败：${message}`,
    })
    if (shouldResumeOriginalPlayback) {
      void this.video.play().catch(() => {})
    }
  }

  private continuePriming(videoTime: number): void {
    if (!this.priming || this.destroyed) return
    this.primingInternalSeekTarget = videoTime
    this.video.currentTime = videoTime
    this.primingInternalPlay = true
    void this.video.play()
      .then(() => {
        this.primingInternalPlay = false
        if (!this.destroyed && this.priming) this.beginRecording()
      })
      .catch((error) => {
        this.primingInternalPlay = false
        this.failPriming(error)
      })
  }

  private pauseInternallyDuringPriming(): void {
    if (this.video.paused) return
    this.pendingInternalPauseEvents += 1
    this.video.pause()
  }

  private cancelPrimingForUserAction(preserveCurrentTime: boolean): void {
    if (!this.priming || this.destroyed) return
    this.invalidateTimeline()
    this.discardedRecording = this.activeRecording
    if (this.isFullPreparation() && !preserveCurrentTime) {
      this.primingInternalSeekTarget = this.primingStartTime
      this.video.currentTime = this.primingStartTime
    }
    this.priming = false
    this.primingInternalPlay = false
    this.primingInternalSeekTarget = null
    this.inactiveAfterPriming = true
    this.pendingStart = false
    this.video.muted = this.primingMuted
    if (!this.video.paused) this.video.pause()
    this.stopRecording(false)
    this.callbacks.onStatus({
      state: 'idle',
      message: this.isFullPreparation()
        ? '完整字幕准备已取消，请重新点击生成'
        : '首段字幕准备已取消，请重新点击生成',
    })
  }

  private beginRecording(): void {
    if (this.destroyed) return
    if (this.activeRecording) {
      if (!this.video.paused && !this.video.ended) {
        this.pendingStart = true
      }
      return
    }

    if (!this.priming && this.video.muted) {
      this.callbacks.onStatus({
        state: 'error',
        message: '视频当前处于静音状态，请先取消静音再生成字幕',
      })
      return
    }

    let stream: MediaStream | null = null
    try {
      stream = this.dependencies.captureAudio(this.video)
      const mimeType = this.dependencies.chooseMimeType()
      const recorder = this.dependencies.createRecorder(
        stream,
        mimeType ? { mimeType, audioBitsPerSecond: 64_000 } : { audioBitsPerSecond: 64_000 },
      )
      const recording: ActiveRecording = {
        recorder,
        stream,
        blobs: [],
        videoStart: this.video.currentTime,
        videoEndAtStop: null,
        wallStart: this.dependencies.now(),
        playbackRate: Math.max(0.1, this.video.playbackRate || 1),
        timer: null,
        restartAfterStop: false,
        endedNaturally: false,
        timelineGeneration: this.timelineGeneration,
      }
      this.activeRecording = recording
      this.pendingStart = false
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) recording.blobs.push(event.data)
      }
      recorder.onerror = (event) => {
        if (this.destroyed) return
        const err = (event as Event & { error?: { message?: string } }).error
        this.callbacks.onStatus({
          state: 'error',
          message: `音频录制失败：${err?.message || '未知错误'}`,
        })
      }
      recorder.onstop = () => this.handleRecordingStopped(recording)
      recorder.start()

      this.callbacks.onStatus({
        state: 'listening',
        message: '正在生成双语字幕',
        progress: this.coverageProgress(),
      })
      recording.timer = this.dependencies.setTimer(
        () => this.stopRecording(true),
        Math.max(5, this.config.asrChunkSeconds) * 1_000,
      )
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      stream?.getTracks().forEach((track) => track.stop())
      this.activeRecording = null
      if (this.priming) {
        this.failPriming(error)
        return
      }
      this.callbacks.onStatus({
        state: 'error',
        message: `无法获取当前视频音轨：${message}`,
      })
    }
  }

  private stopRecording(restart: boolean, endedNaturally = false): void {
    const recording = this.activeRecording
    if (!recording) return

    recording.restartAfterStop = restart
    recording.endedNaturally ||= endedNaturally
    recording.videoEndAtStop = this.video.currentTime
    if (recording.timer !== null) {
      this.dependencies.clearTimer(recording.timer)
      recording.timer = null
    }

    if (recording.recorder.state === 'recording') {
      recording.recorder.stop()
    }
  }

  private handleRecordingStopped(recording: ActiveRecording): void {
    const isPrimingChunk = this.priming
    const shouldDiscard = this.discardedRecording === recording
    if (shouldDiscard) this.discardedRecording = null
    const videoEnd = recording.videoEndAtStop ?? this.video.currentTime
    const reachedMediaEnd = recording.endedNaturally || Boolean(
      Number.isFinite(this.video.duration)
      && this.video.duration > 0
      && videoEnd >= this.video.duration - MEDIA_END_EPSILON_SECONDS,
    )
    const wallDuration = Math.max(
      0,
      (this.dependencies.now() - recording.wallStart) / 1_000,
    )
    const videoDuration = Math.max(
      0,
      (videoEnd - recording.videoStart) / recording.playbackRate,
    )
    const audioDuration = Math.max(0.01, wallDuration, videoDuration)
    const blob = new Blob(recording.blobs, {
      type: recording.recorder.mimeType || recording.blobs[0]?.type || 'audio/webm',
    })
    const shouldRestart = !isPrimingChunk
      && (recording.restartAfterStop || this.pendingStart)
      && !this.destroyed
      && !this.video.paused
      && !this.video.ended

    recording.stream.getTracks().forEach((track) => track.stop())
    if (this.activeRecording === recording) {
      this.activeRecording = null
    }
    this.pendingStart = false

    if (isPrimingChunk) {
      this.pauseInternallyDuringPriming()
      const primingPauseTime = this.isFullPreparation()
        ? videoEnd
        : this.primingStartTime
      this.primingInternalSeekTarget = primingPauseTime
      this.video.currentTime = primingPauseTime
    }

    if (!shouldDiscard && blob.size > 0 && videoEnd > recording.videoStart) {
      const chunk: QueuedAudioChunk = {
        blob,
        videoStart: recording.videoStart,
        videoEnd,
        audioDuration,
        isFinal: reachedMediaEnd,
        timelineGeneration: recording.timelineGeneration,
      }
      this.enqueueChunk(chunk)
    } else if (isPrimingChunk) {
      this.failPriming(new Error('未捕获到可识别的音频'))
    }

    if (shouldRestart && !this.video.paused && !this.video.ended) {
      this.beginRecording()
    }
  }

  private enqueueChunk(chunk: QueuedAudioChunk): void {
    if (this.destroyed) return
    this.pendingChunks.push(chunk)
    void this.drainQueue()
  }

  private async drainQueue(): Promise<void> {
    if (this.processing || this.destroyed) return
    this.processing = true
    try {
      while (!this.destroyed) {
        const chunk = this.pendingChunks.shift()
        if (!chunk) break
        if (chunk.timelineGeneration !== this.timelineGeneration) continue
        const chunkGeneration = chunk.timelineGeneration
        const isPrimingChunk = this.priming

        this.callbacks.onStatus({
          state: 'transcribing',
          message: '正在生成双语字幕',
          progress: this.coverageProgress(),
        })
        try {
          const { timelineGeneration: _timelineGeneration, ...recordedChunk } = chunk
          const transcribed = await this.callbacks.transcribe(recordedChunk)
          if (this.destroyed) break
          if (chunkGeneration !== this.timelineGeneration) continue
          const subtitles = this.sentenceAssembler.push(
            transcribed,
            Boolean(chunk.isFinal),
            this.isFullPreparation(),
          )
          if (isPrimingChunk && this.isFullPreparation()) {
            if (subtitles.length > 0) {
              await this.callbacks.onSubtitles(subtitles)
              this.primingProducedSubtitles = true
            }
            const progress = Math.min(
              100,
              Math.max(0, Math.round((chunk.videoEnd / this.video.duration) * 100)),
            )
            this.callbacks.onStatus({
              state: 'transcribing',
              message: `正在准备完整字幕 ${progress}%，识别与翻译完成后播放…`,
            })
            if (chunk.isFinal) {
              if (!this.primingProducedSubtitles) {
                this.failPriming(new Error('整段视频未识别到可用字幕'))
                continue
              }
              await this.callbacks.onPreparationComplete?.()
              if (chunkGeneration === this.timelineGeneration && this.priming) {
                this.finishPriming()
              }
            } else if (chunkGeneration === this.timelineGeneration && this.priming) {
              const nextStart = Math.max(
                chunk.videoStart + MEDIA_END_EPSILON_SECONDS,
                chunk.videoEnd - FULL_PREPARATION_OVERLAP_SECONDS,
              )
              this.continuePriming(nextStart)
            }
            continue
          }
          if (isPrimingChunk && subtitles.length === 0 && transcribed.length > 0) {
            this.callbacks.onStatus({
              state: 'transcribing',
              message: '正在等待首个完整句子…',
            })
            this.continuePriming(chunk.videoEnd)
            continue
          }
          if (isPrimingChunk && subtitles.length === 0) {
            this.failPriming(new Error('首段未识别到可用字幕'))
            continue
          }
          if (subtitles.length > 0) {
            await this.callbacks.onSubtitles(subtitles)
          }
          if (!this.isFullPreparation()) {
            this.recordGeneratedRange(chunk.videoStart, chunk.videoEnd)
          }
          const progress = this.coverageProgress()
          const fullyGenerated = this.isCoverageComplete()
          if (chunk.isFinal && fullyGenerated) {
            await this.callbacks.onPreparationComplete?.()
          }
          const statusMessage = chunk.isFinal && fullyGenerated
            ? '双语字幕生成完成'
            : chunk.isFinal
              ? `已生成 ${progress}%，未播放片段暂无字幕`
              : subtitles.length > 0
                ? '正在生成双语字幕'
                : '正在生成双语字幕，当前片段暂无语音'
          this.callbacks.onStatus({
            state: this.video.paused ? 'idle' : 'listening',
            message: statusMessage,
            progress,
          })
          if (isPrimingChunk) this.finishPriming()
        } catch (error) {
          if (this.destroyed) break
          if (isPrimingChunk) {
            this.failPriming(error)
            continue
          }
          const message = error instanceof Error ? error.message : String(error)
          this.callbacks.onStatus({
            state: 'error',
            message: `语音识别失败：${message}`,
          })
        }
      }
    } finally {
      this.processing = false
      if (!this.destroyed && this.pendingChunks.length > 0) {
        void this.drainQueue()
      }
    }
  }

  private invalidateTimeline(): void {
    this.timelineGeneration += 1
    this.sentenceAssembler.reset()
    this.pendingChunks.length = 0
  }

  private isFullPreparation(): boolean {
    return this.config.preparationMode === 'full-video'
  }

  private recordGeneratedRange(start: number, end: number): void {
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return
    const duration = Number.isFinite(this.video.duration) && this.video.duration > 0
      ? this.video.duration
      : end
    const next = {
      start: Math.max(0, Math.min(duration, start)),
      end: Math.max(0, Math.min(duration, end)),
    }
    if (next.end <= next.start) return

    const merged: Array<{ start: number; end: number }> = []
    for (const range of [...this.generatedRanges, next].sort((a, b) => a.start - b.start)) {
      const previous = merged.at(-1)
      if (!previous || range.start > previous.end + MEDIA_END_EPSILON_SECONDS) {
        merged.push({ ...range })
      } else {
        previous.end = Math.max(previous.end, range.end)
      }
    }
    this.generatedRanges = merged
  }

  private coverageProgress(): number {
    if (!Number.isFinite(this.video.duration) || this.video.duration <= 0) return 0
    const coveredSeconds = this.coveredSeconds()
    const remainingSeconds = Math.max(0, this.video.duration - coveredSeconds)
    if (remainingSeconds <= MEDIA_END_EPSILON_SECONDS) return 100
    return Math.min(
      99,
      Math.max(0, Math.round((coveredSeconds / this.video.duration) * 100)),
    )
  }

  private coveredSeconds(): number {
    return this.generatedRanges.reduce(
      (total, range) => total + Math.max(0, range.end - range.start),
      0,
    )
  }

  private isCoverageComplete(): boolean {
    return Number.isFinite(this.video.duration)
      && this.video.duration > 0
      && this.video.duration - this.coveredSeconds() <= MEDIA_END_EPSILON_SECONDS
  }
}
