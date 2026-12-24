import type { PublicTranslateConfig } from '../../../shared/translate/types'
import { isVideoEligibleForSubtitles } from '../../../shared/translate/video-sites'
import { SubtitleOverlay } from './overlay'

const SCAN_THROTTLE_MS = 80

export class VideoDetector {
  private activeOverlays = new Map<HTMLVideoElement, SubtitleOverlay>()
  private observer: MutationObserver | null = null
  private scanTimer: ReturnType<typeof setTimeout> | null = null
  private lastScanAt = 0
  private scanPending = false
  private currentConfig: PublicTranslateConfig | undefined

  start(initialConfig?: PublicTranslateConfig) {
    this.currentConfig = initialConfig
    this.scanVideos()

    if (!this.observer && typeof MutationObserver !== 'undefined') {
      this.observer = new MutationObserver(() => {
        const now = Date.now()
        const elapsed = now - this.lastScanAt
        if (elapsed >= SCAN_THROTTLE_MS && !this.scanTimer) {
          this.scanVideos()
          return
        }
        this.scanPending = true
        if (!this.scanTimer) {
          this.scanTimer = setTimeout(() => {
            this.scanTimer = null
            if (this.scanPending) {
              this.scanPending = false
              this.scanVideos()
            }
          }, Math.max(0, SCAN_THROTTLE_MS - elapsed))
        }
      })

      this.observer.observe(document.body || document.documentElement, {
        childList: true,
        subtree: true,
      })
    }
  }

  scanNow() {
    if (this.scanTimer) {
      clearTimeout(this.scanTimer)
      this.scanTimer = null
    }
    this.scanPending = false
    this.scanVideos()
  }

  refresh() {
    this.activeOverlays.forEach((overlay) => overlay.destroy())
    this.activeOverlays.clear()
    this.scanNow()
  }

  async reloadConfig(nextConfig?: PublicTranslateConfig) {
    this.currentConfig = nextConfig
    const tasks: Promise<void>[] = []
    this.activeOverlays.forEach((overlay) => {
      tasks.push(overlay.reloadConfig(nextConfig))
    })
    await Promise.allSettled(tasks)
    this.scanNow()
  }

  private deepFindVideos(root: Node = document): HTMLVideoElement[] {
    let videos: HTMLVideoElement[] = []

    if (root instanceof Element) {
      if (root.tagName.toLowerCase() === 'video') {
        videos.push(root as HTMLVideoElement)
      }
      if (root.shadowRoot) {
        videos = videos.concat(this.deepFindVideos(root.shadowRoot))
      }
    }

    const children = root.childNodes
    for (let i = 0; i < children.length; i++) {
      const child = children[i]
      if (child.nodeType === Node.ELEMENT_NODE) {
        videos = videos.concat(this.deepFindVideos(child))
      }
    }

    return videos
  }

  private scanVideos() {
    this.lastScanAt = Date.now()
    const videos = Array.from(new Set(this.deepFindVideos(document)))

    videos.forEach((video) => {
      if (!isVideoEligibleForSubtitles(video)) return
      if (!this.activeOverlays.has(video)) {
        if (video.clientWidth > 50 || video.offsetHeight > 50 || video.videoWidth > 0) {
          const overlay = new SubtitleOverlay(video)
          this.activeOverlays.set(video, overlay)
          void overlay.init(this.currentConfig)
        }
      }
    })

    // 使用 isConnected 而非 document.contains，兼容 Shadow DOM 内的视频节点
    this.activeOverlays.forEach((overlay, video) => {
      if (!video.isConnected) {
        overlay.destroy()
        this.activeOverlays.delete(video)
      }
    })
  }

  destroy() {
    if (this.scanTimer) {
      clearTimeout(this.scanTimer)
      this.scanTimer = null
    }
    this.lastScanAt = 0
    this.scanPending = false
    if (this.observer) {
      this.observer.disconnect()
      this.observer = null
    }
    this.activeOverlays.forEach((overlay) => overlay.destroy())
    this.activeOverlays.clear()
  }
}
