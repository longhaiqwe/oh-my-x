import { TranslateExtensionClient } from '../../../shared/translate/extension-client'
import { startManifestObserver } from '../../../shared/translate/media-probe'
import { getExtensionRuntime, TRANSLATE_MSG } from '../../../shared/translate/messages'
import type { PublicTranslateConfig } from '../../../shared/translate/types'
import { VideoDetector } from './detector'
import { PageTranslationManager } from './paragraph-translator'
import { TweetTranslationManager } from './tweet-translator'
import { XArticleManager } from './x-article-studio'

interface TranslateRuntimeState {
  videoDetector: VideoDetector
  tweetManager: TweetTranslationManager
  pageManager: PageTranslationManager
  articleManager: XArticleManager
  hotkeyListener: (e: KeyboardEvent) => void
  popstateListener: () => void
  messageListener: (message: any, sender: any, sendResponse: any) => boolean | void
}

let runtimeState: TranslateRuntimeState | null = null

function isEditableElement(el: Element | null): boolean {
  if (!el) return false
  const tag = (el.tagName || '').toUpperCase()
  if (tag === 'INPUT' || tag === 'TEXTAREA') return true
  return Boolean((el as HTMLElement).isContentEditable)
}

export async function startTranslateFeatures(): Promise<void> {
  if (runtimeState) return

  // 尽早监听性能资源列表，确保首批视频 HLS 清单能被捕获
  startManifestObserver()

  let initialConfig: PublicTranslateConfig | undefined
  try {
    initialConfig = await TranslateExtensionClient.getPublicConfig()
  } catch {
    initialConfig = undefined
  }

  const videoDetector = new VideoDetector()
  const tweetManager = new TweetTranslationManager({ bindGlobalShortcuts: false })
  const pageManager = new PageTranslationManager({ bindGlobalShortcuts: false })
  const articleManager = new XArticleManager()

  const hotkeyListener = (e: KeyboardEvent) => {
    if (isEditableElement(document.activeElement)) return
    const isKeyA = e.code === 'KeyA'
      || e.key === 'a'
      || e.key === 'A'
      || e.key === 'å'
      || e.key === 'Å'
      || e.keyCode === 65
    if (!(e.altKey || (e.metaKey && e.altKey)) || !isKeyA) return

    if (pageManager.isEnabled()) {
      e.preventDefault()
      e.stopPropagation()
      void pageManager.togglePageTranslation()
      return
    }

    if (tweetManager.isEnabled()) {
      e.preventDefault()
      e.stopPropagation()
      tweetManager.toggleAllTweets()
    }
  }

  const popstateListener = () => {
    onTranslateRouteChange()
  }

  const messageListener = (message: any, _sender: any, sendResponse: any) => {
    if (
      message?.type !== TRANSLATE_MSG.TOGGLE_PAGE_TRANSLATION
      && message?.type !== TRANSLATE_MSG.RESTORE_PAGE_TRANSLATION
      && message?.type !== TRANSLATE_MSG.SET_PAGE_DISPLAY_MODE
    ) {
      return undefined
    }

    if (message.type === TRANSLATE_MSG.TOGGLE_PAGE_TRANSLATION && !pageManager.isEnabled()) {
      if (tweetManager.isEnabled()) {
        tweetManager.toggleAllTweets()
        sendResponse?.({ ok: true, status: 'toggled-tweets' })
        return true
      }
    }

    void pageManager.handleActionMessage(message).then((res) => {
      sendResponse?.(res)
    })
    return true
  }

  window.addEventListener('keydown', hotkeyListener, true)
  window.addEventListener('popstate', popstateListener)
  const runtime = getExtensionRuntime()
  runtime?.onMessage?.addListener(messageListener as any)

  runtimeState = {
    videoDetector,
    tweetManager,
    pageManager,
    articleManager,
    hotkeyListener,
    popstateListener,
    messageListener,
  }

  videoDetector.start(initialConfig)
  await Promise.allSettled([
    tweetManager.start(initialConfig),
    pageManager.start(initialConfig),
    articleManager.start(initialConfig),
  ])
}

export async function reloadTranslateFeatures(): Promise<void> {
  if (!runtimeState) return
  let nextConfig: PublicTranslateConfig | undefined
  try {
    nextConfig = await TranslateExtensionClient.getPublicConfig()
  } catch {
    return
  }

  await Promise.allSettled([
    runtimeState.videoDetector.reloadConfig(nextConfig),
    runtimeState.tweetManager.reloadConfig(nextConfig),
    runtimeState.pageManager.reloadConfig(nextConfig),
    runtimeState.articleManager.reloadConfig(nextConfig),
  ])
}

export function onTranslateRouteChange(): void {
  if (!runtimeState) return
  runtimeState.tweetManager.scanTweets()
  runtimeState.articleManager.scanForArticle()
  runtimeState.videoDetector.scanNow()
}

export function destroyTranslateFeatures(): void {
  if (!runtimeState) return
  const current = runtimeState
  runtimeState = null

  window.removeEventListener('keydown', current.hotkeyListener, true)
  window.removeEventListener('popstate', current.popstateListener)
  const runtime = getExtensionRuntime()
  runtime?.onMessage?.removeListener?.(current.messageListener as any)

  current.videoDetector.destroy()
  current.tweetManager.destroy()
  current.pageManager.destroy()
  current.articleManager.destroy()
}
