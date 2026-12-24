/** 翻译 / 视频字幕 / X 长文对照统一消息类型常量 */
export const TRANSLATE_MSG = {
  GET_PUBLIC_CONFIG: 'XF_TRANSLATE_GET_CONFIG',
  TRANSLATE_SUBTITLES: 'XF_TRANSLATE_SUBTITLES',
  TRANSLATE_TWEET_TEXT: 'XF_TRANSLATE_TWEET_TEXT',
  TRANSLATE_BATCH_TEXT: 'XF_TRANSLATE_BATCH_TEXT',
  CLEAR_TWEET_CACHE: 'XF_TRANSLATE_CLEAR_TWEET_CACHE',
  SEGMENT_SUBTITLES: 'XF_TRANSLATE_SEGMENT_SUBTITLES',
  TRANSCRIBE_AUDIO: 'XF_TRANSLATE_TRANSCRIBE_AUDIO',
  TRANSCRIBE_X_TWEET: 'XF_TRANSLATE_TRANSCRIBE_X_TWEET',
  GET_SUBTITLE_CACHE: 'XF_TRANSLATE_GET_SUBTITLE_CACHE',
  SET_SUBTITLE_CACHE: 'XF_TRANSLATE_SET_SUBTITLE_CACHE',
  CLEAR_SUBTITLE_CACHE: 'XF_TRANSLATE_CLEAR_SUBTITLE_CACHE',
  GET_ARTICLE_DRAFT: 'XF_TRANSLATE_GET_ARTICLE_DRAFT',
  SAVE_ARTICLE_DRAFT: 'XF_TRANSLATE_SAVE_ARTICLE_DRAFT',
  DELETE_ARTICLE_DRAFT: 'XF_TRANSLATE_DELETE_ARTICLE_DRAFT',
  TEST_TRANSLATION: 'XF_TRANSLATE_TEST_CONNECTION',
  TEST_ASR: 'XF_TRANSLATE_TEST_ASR',
  // 内容脚本指令
  TOGGLE_PAGE_TRANSLATION: 'XF_TOGGLE_PAGE_TRANSLATION',
  RESTORE_PAGE_TRANSLATION: 'XF_RESTORE_PAGE_TRANSLATION',
  SET_PAGE_DISPLAY_MODE: 'XF_SET_PAGE_DISPLAY_MODE',
} as const

export interface TranslateMessageResponse<T = unknown> {
  ok: boolean
  data?: T
  error?: string
}

export type TranslateMessageSender = (
  message: unknown,
) => Promise<TranslateMessageResponse>

/** 安全获取 WXT/浏览器扩展 runtime（兼容测试环境的 browser 或 chrome 桩） */
export function getExtensionRuntime(): typeof browser.runtime | null {
  const scope = globalThis as unknown as {
    browser?: { runtime?: typeof browser.runtime }
    chrome?: { runtime?: typeof browser.runtime }
  }
  return scope.browser?.runtime ?? scope.chrome?.runtime ?? null
}

/** 在 WXT 运行时与测试环境下安全调用扩展 runtime.sendMessage */
export function defaultTranslateSendMessage(
  message: unknown,
): Promise<TranslateMessageResponse> {
  const runtime = getExtensionRuntime()
  if (!runtime?.sendMessage) {
    return Promise.reject(new Error('扩展通信通道不可用'))
  }
  return runtime.sendMessage(message) as Promise<TranslateMessageResponse>
}
