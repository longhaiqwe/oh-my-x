import { extractTweetId } from '../parse-tweet'
import { closestTweet } from '../x-dom'
interface XVideoVariant {
  bitrate?: number
  content_type?: string
  url?: string
}

interface XMediaDetail {
  type?: string
  video_info?: {
    duration_millis?: number
    variants?: XVideoVariant[]
  }
}

export interface XTweetResult {
  id_str?: string
  mediaDetails?: XMediaDetail[]
  quoted_tweet?: XTweetResult
}

export interface XVideoMedia {
  url: string
  durationMillis: number
}

export function createSyndicationToken(tweetId: string): string {
  return ((Number(tweetId) / 1e15) * Math.PI)
    .toString(36)
    .replace(/(0+|\.)/g, '')
}

export function findTweetIdFromUrls(urls: string[]): string | null {
  for (const url of urls) {
    const match = url.match(/\/status\/(\d{8,})/)
    if (match) return match[1]
  }
  return null
}

function statusUrls(container: Element): string[] {
  const urls: string[] = []
  if (container instanceof HTMLAnchorElement) {
    urls.push(container.getAttribute('href') || container.href)
  }
  container.querySelectorAll<HTMLAnchorElement>('a[href*="/status/"]')
    .forEach((link) => urls.push(link.getAttribute('href') || link.href))
  return urls
}

export function findTweetIdForVideo(video: HTMLVideoElement): string | null {
  const directLink = video.closest<HTMLAnchorElement>('a[href*="/status/"]')
  if (directLink) {
    const directId = findTweetIdFromUrls(statusUrls(directLink))
    if (directId) return directId
  }

  const linkedCard = video.closest<HTMLElement>('[role="link"]')
  if (linkedCard) {
    const linkedId = findTweetIdFromUrls(statusUrls(linkedCard))
    if (linkedId) return linkedId
  }

  const tweet = closestTweet(video)
  const article = tweet || video.closest('article')
  return (tweet && extractTweetId(tweet)) || (article ? findTweetIdFromUrls(statusUrls(article)) : null)
}

function directVideoFromMedia(details: XMediaDetail[] = []): XVideoMedia | null {
  for (const media of details) {
    if (media.type !== 'video') continue

    const variants = (media.video_info?.variants || [])
      .filter((variant) => (
        variant.content_type === 'video/mp4'
        && typeof variant.url === 'string'
      ))
      .sort((a, b) => (a.bitrate || Number.MAX_SAFE_INTEGER)
        - (b.bitrate || Number.MAX_SAFE_INTEGER))

    if (variants[0]?.url) {
      return {
        url: variants[0].url,
        durationMillis: media.video_info?.duration_millis || 0,
      }
    }
  }
  return null
}

export function selectXVideoMedia(tweet: XTweetResult): XVideoMedia | null {
  return directVideoFromMedia(tweet.mediaDetails)
    || (tweet.quoted_tweet ? selectXVideoMedia(tweet.quoted_tweet) : null)
}
