import { startAudience } from '../content-scripts/features/audience'
import { setNotificationCardsEnabled } from '../content-scripts/features/notification-cards'
import { KeyNotificationCardsEnabled } from '../storage-keys'
import { startRewind } from '../content-scripts/features/rewind'
import { runFavoriteBloggersFeature } from '../content-scripts/features/favorite-bloggers'
import { startOwnPostSync } from '../content-scripts/options/own-post-library-client'
import { applyChangedStaticFeatures } from '../content-scripts/features/static'
import { initializeExtension } from '../content-scripts/initialize'
import {
  cleanupAllSpamArtifacts,
  invalidateSpamConfig,
  runScan,
  startSpamObserver,
  stopSpamObserver,
} from '../content-scripts/spam/scanner'
import { runViralRadar, invalidateViralRadarCache } from '../content-scripts/features/viral-radar'
import { runTweetFilter, invalidateTweetFilterCache } from '../content-scripts/features/tweet-filter'
import { dynamicFeatures, invalidateDynamicSettingsCache } from '../content-scripts/features/dynamic'
import { setMentionByNameEnabled } from '../content-scripts/features/mention-by-name'
import { setSearchToolsSettings } from '../content-scripts/features/search-tools'
import { setSearchMenuSettings } from '../content-scripts/features/search-menu'
import { runQuickListFeature } from '../content-scripts/features/quick-list'
import { reloadTranslateFeatures, startTranslateFeatures } from '../content-scripts/features/translate'
import { scanProfileActivity } from '../content-scripts/options/profile-activity'
import constructNewData from '../content-scripts/utilities/constructNewData'
import { getStorage } from '../content-scripts/utilities/storage'
import { XF_BRIDGE_MARKER } from '../shared/bridge'
import { initI18n } from '../shared/i18n'
import { mergeSettings, normalizeSettings, type ExtensionSettings } from '../shared/settings'
import {
  KeyExtensionStatus,
  KeySpamFilterEnabled,
  KeyStatRatioEnabled,
  KeyStatRatioTargetHandle,
  KeyHighlightNonFollowers,
  KeyQuickListAdderEnabled,
  KeyQuickListNavEnabled,
  KeyQuickListNavPosition,
  KeyQuickLists,
  KeyFavoriteBloggers,
  KeyFavoriteBloggersEnabled,
  KeyFavoriteBloggersNavEnabled,
  KeyJumpToReplies,
  KeySortRepliesByTime,
  KeyRepliesSortOrder,
  KeyAutoLikeOnReply,
  KeyQuickInteraction,
  KeyQuickInteractionDock,
  KeyViewCount,
  KeyBookmarkCount,
  KeyMediaDownload,
  KeyAiRepostEnabled,
  KeyComposerMediaGrid,
  KeySpamAiBotAccounts,
  KeyMentionByName,
  KeySearchDefaultLatest,
  KeySearchFilterBar,
  KeySearchAskGrok,
  KeySearchEnterGrok,
  KeySearchAiQuery,
  SPAM_RELEVANT_KEYS,
  VIRAL_RELEVANT_KEYS,
  TWEET_FILTER_RELEVANT_KEYS,
  TRANSLATE_RELEVANT_KEYS,
  allSettingsKeys,
  type SettingKey,
} from '../storage-keys'

const SETTING_KEYS = new Set<string>(allSettingsKeys)

// 通知 MAIN world 拦截器当前扩展开关状态（MAIN world 无法访问 browser.storage）
function notifyInterceptorEnabled(enabled: boolean) {
  window.postMessage(
    { type: 'XF_EXTENSION_STATUS', enabled, __xf: XF_BRIDGE_MARKER },
    '*',
  )
}

// 暴露到 window，方便控制台 / popup 触发
;(window as unknown as { xFocusCleanup?: () => number }).xFocusCleanup = () =>
  cleanupAllSpamArtifacts()

export default defineContentScript({
  matches: [
    'https://twitter.com/*',
    'https://mobile.twitter.com/*',
    'https://x.com/*',
    'https://pro.x.com/*',
  ],
  runAt: 'document_end',
  main() {
    startAudience()
    let currentSettings: ExtensionSettings | null = null

    browser.runtime.onMessage.addListener((message, _sender, sendResponse) => {
      if (message?.type === 'CLEANUP_SPAM_ARTIFACTS') {
        const remaining = cleanupAllSpamArtifacts()
        sendResponse({ ok: true, remaining })
        return true
      }
      if (message?.type === 'XF_SCAN_PROFILE_ACTIVITY') {
        void scanProfileActivity(message.days ?? 7).then((res) => {
          sendResponse(res)
        })
        return true
      }
    })

    browser.storage.onChanged.addListener(async (changes, area) => {
      if (area !== 'local') return
      const extKey = KeyExtensionStatus
      if (changes[extKey]?.newValue !== changes[extKey]?.oldValue) {
        // reload 前先通知 MAIN world，减少拦截器继续运行的窗口
        notifyInterceptorEnabled(changes[extKey]?.newValue !== 'off')
        window.location.reload()
        return
      }

      const status = await getStorage(extKey)
      if (status === 'off') return

      const changedSettingKeys = Object.keys(changes).filter((key): key is SettingKey =>
        SETTING_KEYS.has(key),
      )
      if (changedSettingKeys.length > 0) {
        const relevantChanges = Object.fromEntries(
          changedSettingKeys.map((key) => [key, changes[key]]),
        )
        const newData = constructNewData(
          relevantChanges as Parameters<typeof constructNewData>[0],
        )
        if (!currentSettings) {
          currentSettings = normalizeSettings(await getStorage([...allSettingsKeys]))
        }
        currentSettings = mergeSettings(currentSettings, newData)
        applyChangedStaticFeatures(currentSettings, changedSettingKeys)
        invalidateDynamicSettingsCache()
        if (changedSettingKeys.includes(KeyNotificationCardsEnabled)) {
          setNotificationCardsEnabled(currentSettings[KeyNotificationCardsEnabled] !== 'off')
        }

        if (
          changedSettingKeys.some(
            (k) =>
              k === KeyStatRatioEnabled ||
              k === KeyStatRatioTargetHandle ||
              k === KeyHighlightNonFollowers ||
              k === KeyJumpToReplies ||
              k === KeySortRepliesByTime ||
              k === KeyRepliesSortOrder ||
              k === KeyQuickInteraction ||
              k === KeyQuickInteractionDock ||
              k === KeyViewCount ||
              k === KeyBookmarkCount ||
              k === KeyMediaDownload,
          )
        ) {
          void dynamicFeatures.general(['tweet'])
        }

        if (changedSettingKeys.includes(KeyAiRepostEnabled) || changedSettingKeys.includes(KeyComposerMediaGrid)) {
          void dynamicFeatures.general(['composer'])
        }

        if (changedSettingKeys.includes(KeyMentionByName)) {
          setMentionByNameEnabled(currentSettings[KeyMentionByName] !== 'off')
        }

        if (changedSettingKeys.includes(KeySearchDefaultLatest) || changedSettingKeys.includes(KeySearchFilterBar)) {
          setSearchToolsSettings({
            latest: currentSettings[KeySearchDefaultLatest] !== 'off',
            filterBar: currentSettings[KeySearchFilterBar] !== 'off',
          })
        }

        if (changedSettingKeys.some((key) => key === KeySearchAskGrok || key === KeySearchEnterGrok || key === KeySearchAiQuery)) {
          setSearchMenuSettings({
            grok: currentSettings[KeySearchAskGrok] !== 'off',
            enterGrok: currentSettings[KeySearchEnterGrok] === 'on',
            ai: currentSettings[KeySearchAiQuery] !== 'off',
          })
        }
      }

      // 任意 spam 相关 key 变化时，刷新扫描
      const spamKeys = Object.keys(changes).filter((k) => SPAM_RELEVANT_KEYS.has(k))
      if (spamKeys.length) {
        // 只是标注时后台改了机器人账号列表：重扫，但不解除 AI 判断的暂停
        invalidateSpamConfig({ keepAiPause: spamKeys.every((k) => k === KeySpamAiBotAccounts) })
        if (changes[KeySpamFilterEnabled]?.newValue === 'off') {
          stopSpamObserver()
          void runScan()
        } else {
          startSpamObserver()
          void runScan() // 立即重扫已有 article，不等 MutationObserver
        }
      }

      // 任意 爆款雷达 相关 key 变化时，立即重扫
      const viralChanged = Object.keys(changes).some((k) => VIRAL_RELEVANT_KEYS.has(k))
      if (viralChanged) {
        invalidateViralRadarCache()
        void runViralRadar(true)
      }

      // 任意推文过滤相关 key 变化时，立即重扫推文
      const tweetFilterChanged = Object.keys(changes).some((k) => TWEET_FILTER_RELEVANT_KEYS.has(k))
      if (tweetFilterChanged) {
        invalidateTweetFilterCache()
        void runTweetFilter(true)
      }

      if (changes[KeyFavoriteBloggers] || changes[KeyFavoriteBloggersEnabled] || changes[KeyFavoriteBloggersNavEnabled]) {
        void runFavoriteBloggersFeature()
      }

      if (
        changes[KeyQuickListAdderEnabled] ||
        changes[KeyQuickListNavEnabled] ||
        changes[KeyQuickListNavPosition] ||
        changes[KeyQuickLists]
      ) {
        void runQuickListFeature()
      }

      if (Object.keys(changes).some((k) => TRANSLATE_RELEVANT_KEYS.has(k))) {
        void reloadTranslateFeatures()
      }
    })

    const init = async () => {
      const status = await getStorage(KeyExtensionStatus)
      const enabled = status !== 'off'
      // 通知 MAIN world：即便扩展关闭也发送，让拦截器停用
      notifyInterceptorEnabled(enabled)
      if (!enabled) return
      await initI18n()
      void startTranslateFeatures()
      await initializeExtension()
      startOwnPostSync()
      startRewind()
      currentSettings = normalizeSettings(await getStorage([...allSettingsKeys]))

      const spamEnabled = (await getStorage(KeySpamFilterEnabled)) === 'on'
      if (spamEnabled) startSpamObserver()

      void runTweetFilter()
      void runQuickListFeature()
    }

    init()
  },
})
