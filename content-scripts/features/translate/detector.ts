import type { PublicTranslateConfig } from '../../../shared/translate/types'
import { isVideoEligibleForSubtitles } from '../../../shared/translate/video-sites'
import { SubtitleOverlay } from './overlay'

export class VideoDetector {
  private activeOverlays = new Map<HTMLVideoElement, SubtitleOverlay>()
  private observer: MutationObserver | null = null
  private scanTimer: ReturnType<typeof setTimeout> | null = null
  private currentConfig: PublicTranslateConfig | undefined

  start(initialConfig?: PublicTranslateConfig) {
    this.currentConfig = initialConfig
    this.scanVideos()

    if (!this.observer && typeof MutationObserver !== 'undefined') {
      this.observer = new MutationObserver(() => {
        if (this.scanTimer) clearTimeout(this.scanTimer)
        this.scanTimer = setTimeout(() => {
          this.scanTimer = null
          this.scanVideos()
        }, 120)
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
    if (this.observer) {
      this.observer.disconnect()
      this.observer = null
    }
    this.activeOverlays.forEach((overlay) => overlay.destroy())
    this.activeOverlays.clear()
  }
}
