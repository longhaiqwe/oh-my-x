/**
 * 同一个视频的字幕准备流程全页面只跑一次，避免播放器重建 video 节点时重复触发。
 */
const activePreparations = new Map<string, Promise<void>>()

export function activeSubtitlePreparation(
  videoId: string,
): Promise<void> | null {
  return activePreparations.get(videoId) || null
}

export function trackSubtitlePreparation(
  videoId: string,
  run: () => Promise<void>,
): Promise<void> {
  const existing = activePreparations.get(videoId)
  if (existing) return existing

  const preparation = run()
    .finally(() => activePreparations.delete(videoId))
  activePreparations.set(videoId, preparation)
  return preparation
}

export function clearSubtitlePreparations(): void {
  activePreparations.clear()
}
