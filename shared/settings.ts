import { normalizeRepostPresets, parseRepostStyles } from './ai-repost-presets'
import { parseAiServiceProfiles, serializeAiServiceProfiles } from './ai-service'
import {
  KeyAudienceEnabled,
  KeyNotificationCardsEnabled,
  KeyRewindEnabled, KeyRewindNav, KeyRewindOcr,
  KeyArticlesButton,
  KeyBookmarksButton,
  KeyCallsButton,
  KeyCommunitiesButton,
  KeyCreatorStudioButton,
  KeyChatMoneyButton,
  KeyExploreButton,
  KeyExtensionStatus,
  KeyUiLanguage,
  KeyGrokButton,
  KeyHomeButton,
  KeyJobsButton,
  KeyListsButton,
  KeyMessagesButton,
  KeyMoreMenuButton,
  KeyNavigationButtonsLabels,
  KeyNavigationWidth,
  KeyNotificationsButton,
  KeyProfileButton,
  KeyRadarButton,
  KeyInspirationButton,
  KeySidebarColumn,
  KeySpamBlacklist,
  KeySpamDebugMode,
  KeySpamFilterEnabled,
  KeySpamKeywordList,
  KeySpamRulesEnabled,
  KeySpamThreshold,
  KeySpamWhitelist,
  KeySpamAiEnabled,
  KeySpamAiAutoScope,
  KeySpamAiThreshold,
  KeySpamAiModel,
  KeySpamAiDailyLimit,
  KeyTimelineWidth,
  KeyTopicsButton,
  KeyTweetButton,
  KeyVerifiedOrgsButton,
  KeyXPremiumButton,
  KeyStatRatioTargetHandle,
  KeyStatRatioEnabled,
  KeyHighlightNonFollowers,
  KeyViralRadarEnabled,
  KeyViralPotentialThreshold,
  KeyViralViralThreshold,
  KeyViralShowNormalBadge,
  KeyViralEnableHighlight,
  KeyViralHighlightStyle,
  KeyViralShowLevels,
  KeyViralShowBadge,
  KeyArticleToc,
  KeyArticleTopStats,
  KeySearchDefaultLatest,
  KeySearchFilterBar,
  KeySearchAskGrok,
  KeySearchEnterGrok,
  KeySearchAiQuery,
  KeyScheduledPanorama,
  KeyScheduledSidebar,
  KeyOwnPostAutoSync,
  KeyComposerMediaGrid,
  KeyMentionByName,
  KeySelectionDraft,
  KeyRadarWidth,
  KeyTweetFilterEnabled,
  KeyTweetFilterAction,
  KeyTweetFilterKeywords,
  KeyJumpToReplies,
  KeySortRepliesByTime,
  KeyRepliesSortOrder,
  KeyAutoLikeOnReply,
  KeyFavoriteBloggersEnabled,
  KeyFavoriteBloggersNavEnabled,
  KeyQuickInteraction,
  KeyQuickInteractionDock,
  KeyUserFollowerCount,
  KeyViewCount,
  KeyBookmarkCount,
  KeyMediaDownload,
  KeyAiRepostEnabled,
  KeyAiServiceBaseUrl,
  KeyAiServiceApiKey,
  KeyAiServiceModel,
  KeyAiServiceProfiles,
  KeyAiRepostModel,
  KeyAiRepostCustomPrompt,
  KeyAiRepostStylePrompt,
  KeyAiRepostStyleSamples,
  KeyAiRepostOptionA,
  KeyAiRepostOptionB,
  KeyAiRepostStyles,
  KeyTranslateTweetEnabled,
  KeyTranslateTweetAuto,
  KeyTranslateTweetMode,
  KeyTranslateParagraphEnabled,
  KeyTranslateParagraphAuto,
  KeyTranslateArticleStudioEnabled,
  KeyTranslateTargetLang,
  KeyTranslateNativeLang,
  KeyTranslateModel,
  KeySubtitleEnabled,
  KeySubtitleDisplayMode,
  KeySubtitleAutoTranslate,
  KeySubtitlePreparationMode,
  KeySubtitleFontSize,
  KeySubtitleBgOpacity,
  KeySubtitleSourceLang,
  KeyAsrEnabled,
  KeyAsrProvider,
  KeyAsrApiKey,
  KeyAsrApiKeyProvider,
  KeyAsrApiHost,
  KeyAsrModel,
  KeyAsrChunkSeconds,
  allSettingsKeys,
  defaultPreferences,
} from '../storage-keys'
import { normalizeLanguageSetting, type LanguageSetting } from './i18n'

export type ToggleValue = 'on' | 'off'
export type NavigationLabelMode = 'always' | 'hover' | 'never'
export type ViralHighlightStyle = 'border' | 'background' | 'both' | 'none'
export type ViralLevels = { normal: boolean; potential: boolean; viral: boolean }
export type RadarWidthValue = 'off' | 'wide' | 'full'
export type TweetFilterAction = 'collapse' | 'hide'
export type UserFollowerCountMode = 'all' | 'list' | 'off'
/** AI 打分的自动判断范围：只我的帖子 / 所有对话页 / 不自动 */
export type SpamAiAutoScope = 'own' | 'all' | 'off'
export type TranslateTweetMode = 'bilingual' | 'target-only'
export const TRANSLATE_LANG_CODES = ['zh-CN', 'zh-TW', 'en', 'ja', 'ko', 'es', 'fr', 'de'] as const
export type TranslateTargetLang = (typeof TRANSLATE_LANG_CODES)[number]
export type TranslateNativeLang = 'auto' | TranslateTargetLang

export function isTranslateLangCode(value: unknown): value is TranslateTargetLang {
  return typeof value === 'string' && (TRANSLATE_LANG_CODES as readonly string[]).includes(value)
}
export type SubtitleDisplayMode = 'bilingual' | 'target-only' | 'source-only'
export type SubtitlePreparationModeSetting = 'complete' | 'realtime'
export type SubtitleSourceLang = 'auto' | 'en' | 'zh' | 'ja' | 'ko'
export type AsrProviderSetting = 'groq' | 'openai' | 'openrouter'

export interface ExtensionSettings {
  [KeyAudienceEnabled]: ToggleValue
  [KeyNotificationCardsEnabled]: ToggleValue
  [KeyRewindEnabled]: ToggleValue
  [KeyRewindNav]: ToggleValue
  [KeyRewindOcr]: ToggleValue
  [KeyExtensionStatus]: ToggleValue
  [KeyUiLanguage]: LanguageSetting
  [KeyTimelineWidth]: number
  [KeyNavigationButtonsLabels]: NavigationLabelMode
  [KeyNavigationWidth]: number
  [KeyTweetButton]: ToggleValue
  [KeyHomeButton]: ToggleValue
  [KeyExploreButton]: ToggleValue
  [KeyNotificationsButton]: ToggleValue
  [KeyMessagesButton]: ToggleValue
  [KeyCallsButton]: ToggleValue
  [KeyGrokButton]: ToggleValue
  [KeyXPremiumButton]: ToggleValue
  [KeyListsButton]: ToggleValue
  [KeyBookmarksButton]: ToggleValue
  [KeyJobsButton]: ToggleValue
  [KeyCommunitiesButton]: ToggleValue
  [KeyArticlesButton]: ToggleValue
  [KeyTopicsButton]: ToggleValue
  [KeyVerifiedOrgsButton]: ToggleValue
  [KeyProfileButton]: ToggleValue
  [KeyCreatorStudioButton]: ToggleValue
  [KeyChatMoneyButton]: ToggleValue
  [KeyMoreMenuButton]: ToggleValue
  [KeyRadarButton]: ToggleValue
  [KeyInspirationButton]: ToggleValue
  [KeySpamFilterEnabled]: ToggleValue
  [KeySpamThreshold]: number
  [KeySpamDebugMode]: ToggleValue
  [KeySpamRulesEnabled]: string
  [KeySpamKeywordList]: string
  [KeySpamWhitelist]: string
  [KeySpamBlacklist]: string
  [KeySpamAiEnabled]: ToggleValue
  [KeySpamAiAutoScope]: SpamAiAutoScope
  [KeySpamAiThreshold]: number
  [KeySpamAiModel]: string
  [KeySpamAiDailyLimit]: number
  [KeySidebarColumn]: ToggleValue
  [KeyStatRatioTargetHandle]: string
  [KeyStatRatioEnabled]: ToggleValue
  [KeyHighlightNonFollowers]: ToggleValue
  [KeyViralRadarEnabled]: ToggleValue
  [KeyViralPotentialThreshold]: number
  [KeyViralViralThreshold]: number
  [KeyViralShowNormalBadge]: ToggleValue
  [KeyViralEnableHighlight]: ToggleValue
  [KeyViralHighlightStyle]: ViralHighlightStyle
  [KeyViralShowLevels]: string
  [KeyViralShowBadge]: ToggleValue
  [KeyArticleToc]: ToggleValue
  [KeyArticleTopStats]: ToggleValue
  [KeySearchDefaultLatest]: ToggleValue
  [KeySearchFilterBar]: ToggleValue
  [KeySearchAskGrok]: ToggleValue
  [KeySearchEnterGrok]: ToggleValue
  [KeySearchAiQuery]: ToggleValue
  [KeyScheduledPanorama]: ToggleValue
  [KeyScheduledSidebar]: ToggleValue
  [KeyOwnPostAutoSync]: ToggleValue
  [KeyComposerMediaGrid]: ToggleValue
  [KeyMentionByName]: ToggleValue
  [KeySelectionDraft]: ToggleValue
  [KeyRadarWidth]: RadarWidthValue
  [KeyTweetFilterEnabled]: ToggleValue
  [KeyTweetFilterAction]: TweetFilterAction
  [KeyTweetFilterKeywords]: string
  [KeyJumpToReplies]: ToggleValue
  [KeySortRepliesByTime]: ToggleValue
  [KeyRepliesSortOrder]: 'default' | 'newest' | 'oldest'
  [KeyAutoLikeOnReply]: ToggleValue
  [KeyFavoriteBloggersEnabled]: ToggleValue
  [KeyFavoriteBloggersNavEnabled]: ToggleValue
  [KeyQuickInteraction]: ToggleValue
  [KeyQuickInteractionDock]: ToggleValue
  [KeyViewCount]: ToggleValue
  [KeyBookmarkCount]: ToggleValue
  [KeyMediaDownload]: ToggleValue
  [KeyUserFollowerCount]: UserFollowerCountMode
  [KeyAiRepostEnabled]: ToggleValue
  [KeyAiServiceBaseUrl]: string
  [KeyAiServiceApiKey]: string
  [KeyAiServiceModel]: string
  [KeyAiServiceProfiles]: string
  [KeyAiRepostModel]: string
  [KeyAiRepostCustomPrompt]: string
  [KeyAiRepostStylePrompt]: string
  [KeyAiRepostStyleSamples]: string
  [KeyAiRepostOptionA]: string
  [KeyAiRepostOptionB]: string
  [KeyAiRepostStyles]: string
  [KeyTranslateTweetEnabled]: ToggleValue
  [KeyTranslateTweetAuto]: ToggleValue
  [KeyTranslateTweetMode]: TranslateTweetMode
  [KeyTranslateParagraphEnabled]: ToggleValue
  [KeyTranslateParagraphAuto]: ToggleValue
  [KeyTranslateArticleStudioEnabled]: ToggleValue
  [KeyTranslateTargetLang]: TranslateTargetLang
  [KeyTranslateNativeLang]: TranslateNativeLang
  [KeyTranslateModel]: string
  [KeySubtitleEnabled]: ToggleValue
  [KeySubtitleDisplayMode]: SubtitleDisplayMode
  [KeySubtitleAutoTranslate]: ToggleValue
  [KeySubtitlePreparationMode]: SubtitlePreparationModeSetting
  [KeySubtitleFontSize]: number
  [KeySubtitleBgOpacity]: number
  [KeySubtitleSourceLang]: SubtitleSourceLang
  [KeyAsrEnabled]: ToggleValue
  [KeyAsrProvider]: AsrProviderSetting
  [KeyAsrApiKey]: string
  [KeyAsrApiKeyProvider]: string
  [KeyAsrApiHost]: string
  [KeyAsrModel]: string
  [KeyAsrChunkSeconds]: number
}

export type SettingsPatch = Partial<Record<keyof ExtensionSettings, unknown>>

const TOGGLE_KEYS = new Set<string>([
  KeyAudienceEnabled,
  KeyNotificationCardsEnabled,
  KeyRewindEnabled, KeyRewindNav, KeyRewindOcr,
  KeyExtensionStatus,
  KeyTweetButton,
  KeyHomeButton,
  KeyExploreButton,
  KeyNotificationsButton,
  KeyMessagesButton,
  KeyCallsButton,
  KeyGrokButton,
  KeyXPremiumButton,
  KeyListsButton,
  KeyBookmarksButton,
  KeyJobsButton,
  KeyCommunitiesButton,
  KeyArticlesButton,
  KeyTopicsButton,
  KeyVerifiedOrgsButton,
  KeyProfileButton,
  KeyCreatorStudioButton,
  KeyChatMoneyButton,
  KeyMoreMenuButton,
  KeyRadarButton,
  KeyInspirationButton,
  KeySpamFilterEnabled,
  KeySpamDebugMode,
  KeySpamAiEnabled,
  KeySidebarColumn,
  KeyStatRatioEnabled,
  KeyHighlightNonFollowers,
  KeyViralRadarEnabled,
  KeyViralShowNormalBadge,
  KeyViralEnableHighlight,
  KeyViralShowBadge,
  KeyArticleToc,
  KeyArticleTopStats,
  KeySearchDefaultLatest,
  KeySearchFilterBar,
  KeySearchAskGrok,
  KeySearchEnterGrok,
  KeySearchAiQuery,
  KeyScheduledPanorama,
  KeyScheduledSidebar,
  KeyOwnPostAutoSync,
  KeyComposerMediaGrid,
  KeyMentionByName,
  KeySelectionDraft,
  KeyTweetFilterEnabled,
  KeyJumpToReplies,
  KeySortRepliesByTime,
  KeyAutoLikeOnReply,
  KeyFavoriteBloggersEnabled,
  KeyFavoriteBloggersNavEnabled,
  KeyQuickInteraction,
  KeyQuickInteractionDock,
  KeyViewCount,
  KeyBookmarkCount,
  KeyMediaDownload,
  KeyAiRepostEnabled,
  KeyTranslateTweetEnabled,
  KeyTranslateTweetAuto,
  KeyTranslateParagraphEnabled,
  KeyTranslateParagraphAuto,
  KeyTranslateArticleStudioEnabled,
  KeySubtitleEnabled,
  KeySubtitleAutoTranslate,
  KeyAsrEnabled,
])

function normalizeToggle(value: unknown, fallback: ToggleValue): ToggleValue {
  if (value === 'on' || value === true || value === 'show') return 'on'
  if (value === 'off' || value === false || value === 'hide') return 'off'
  return fallback
}

/** 数值类设置的业务范围，用于 clamp 损坏/越界的 storage 值（对齐各 UI 滑块边界） */
const NUMERIC_RANGES: Partial<Record<string, { min: number; max: number }>> = {
  [KeyTimelineWidth]: { min: 600, max: 800 },
  [KeyNavigationWidth]: { min: 200, max: 275 },
  [KeySpamThreshold]: { min: 20, max: 150 },
  [KeySpamAiThreshold]: { min: 0, max: 100 },
  [KeySpamAiDailyLimit]: { min: 0, max: 5000 },
  [KeyViralPotentialThreshold]: { min: 0, max: 50000 },
  [KeyViralViralThreshold]: { min: 0, max: 50000 },
  [KeySubtitleFontSize]: { min: 14, max: 28 },
  [KeySubtitleBgOpacity]: { min: 20, max: 100 },
  [KeyAsrChunkSeconds]: { min: 5, max: 30 },
}

function normalizeNumber(
  value: unknown,
  fallback: number,
  range?: { min: number; max: number },
): number {
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  if (!range) return n
  return Math.min(range.max, Math.max(range.min, n))
}

export function normalizeSpamAiAutoScope(value: unknown, fallback: SpamAiAutoScope = 'own'): SpamAiAutoScope {
  return value === 'own' || value === 'all' || value === 'off' ? value : fallback
}

function normalizeNavLabels(value: unknown, fallback: NavigationLabelMode): NavigationLabelMode {
  return value === 'hover' || value === 'always' || value === 'never' ? value : fallback
}

function normalizeViralHighlightStyle(value: unknown, fallback: ViralHighlightStyle): ViralHighlightStyle {
  return value === 'border' || value === 'background' || value === 'both' || value === 'none'
    ? value
    : fallback
}

const VIRAL_LEVELS = ['normal', 'potential', 'viral']

/**
 * 归一化展示级别列表：只保留合法级别、去重、保持 fixed 顺序，非法/空则回退默认。
 */
function normalizeViralLevels(value: unknown, fallback: string): string {
  const tokens = typeof value === 'string' ? value.split(',').map((s) => s.trim()).filter(Boolean) : []
  const set = new Set(tokens.filter((t) => (VIRAL_LEVELS as string[]).includes(t)))
  if (set.size === 0) return fallback
  return VIRAL_LEVELS.filter((l) => set.has(l)).join(',')
}

function normalizeString(value: unknown, fallback: string): string {
  return typeof value === 'string' ? value : fallback
}

function normalizeRadarWidth(value: unknown, fallback: RadarWidthValue): RadarWidthValue {
  return value === 'off' || value === 'wide' || value === 'full' ? value : fallback
}

function normalizeTweetFilterAction(value: unknown, fallback: TweetFilterAction): TweetFilterAction {
  return value === 'collapse' || value === 'hide' ? value : fallback
}

/**
 * 爆款雷达「展示标签级别」解析（单一事实源，content script 与 popup 共用）。
 * 优先读新键 viralShowLevels（逗号分隔）；缺失时按旧键迁移：
 *   normal        ← viralShowNormalBadge === 'on'
 *   potential/viral ← viralEnableHighlight !== 'off'
 */
export function parseViralShowLevels(data: Record<string, unknown> | undefined): ViralLevels {
  // 仅当新键真正缺失时才走旧键迁移；新键存在（含空串）则尊重用户选择，
  // 避免用户清空全部级别后，空串被当作「缺失」而重新启用旧配置。
  if (data && typeof data[KeyViralShowLevels] !== 'undefined') {
    const normalized = normalizeViralLevels(data[KeyViralShowLevels], '')
    const set = new Set(normalized.split(','))
    return {
      normal: set.has('normal'),
      potential: set.has('potential'),
      viral: set.has('viral'),
    }
  }
  return {
    normal: data?.[KeyViralShowNormalBadge] === 'on',
    potential: data?.[KeyViralEnableHighlight] !== 'off',
    viral: data?.[KeyViralEnableHighlight] !== 'off',
  }
}

/**
 * 爆款雷达「高亮样式」解析（单一事实源）。
 * 新键存在则归一化；缺失时按旧键迁移：viralEnableHighlight === 'off' → 'none'，否则 'both'。
 */
export function parseViralHighlightStyle(data: Record<string, unknown> | undefined): ViralHighlightStyle {
  if (data && typeof data[KeyViralHighlightStyle] !== 'undefined') {
    return normalizeViralHighlightStyle(data[KeyViralHighlightStyle], 'both')
  }
  return data?.[KeyViralEnableHighlight] === 'off' ? 'none' : 'both'
}

/**
 * 爆款雷达「是否展示标签」解析（默认开）。'off' 视为关闭，其余（含缺失）为开。
 */
export function parseViralShowBadge(data: Record<string, unknown> | undefined): boolean {
  return data?.[KeyViralShowBadge] !== 'off'
}

export function normalizeSettings(raw: Partial<Record<string, unknown>> = {}): ExtensionSettings {
  const result: Record<string, unknown> = {}

  for (const key of allSettingsKeys) {
    const fallback = defaultPreferences[key]
    const value = raw[key] ?? fallback

    if (TOGGLE_KEYS.has(key)) {
      result[key] = normalizeToggle(value, fallback as ToggleValue)
    } else if (
      key === KeyTimelineWidth ||
      key === KeyNavigationWidth ||
      key === KeySpamThreshold ||
      key === KeySpamAiThreshold ||
      key === KeySpamAiDailyLimit ||
      key === KeyViralPotentialThreshold ||
      key === KeyViralViralThreshold ||
      key === KeySubtitleFontSize ||
      key === KeySubtitleBgOpacity ||
      key === KeyAsrChunkSeconds
    ) {
      result[key] = normalizeNumber(value, fallback as number, NUMERIC_RANGES[key])
    } else if (key === KeyTranslateTweetMode) {
      result[key] = value === 'bilingual' || value === 'target-only' ? value : fallback
    } else if (key === KeyTranslateTargetLang) {
      result[key] = isTranslateLangCode(value) ? value : fallback
    } else if (key === KeyTranslateNativeLang) {
      result[key] = value === 'auto' || isTranslateLangCode(value) ? value : fallback
    } else if (key === KeySubtitleDisplayMode) {
      result[key] = value === 'bilingual' || value === 'target-only' || value === 'source-only' ? value : fallback
    } else if (key === KeySubtitlePreparationMode) {
      result[key] = value === 'complete' || value === 'realtime' ? value : fallback
    } else if (key === KeySubtitleSourceLang) {
      result[key] = value === 'auto' || value === 'en' || value === 'zh' || value === 'ja' || value === 'ko' ? value : fallback
    } else if (key === KeyAsrProvider) {
      result[key] = value === 'groq' || value === 'openai' || value === 'openrouter' ? value : fallback
    } else if (key === KeySpamAiAutoScope) {
      result[key] = normalizeSpamAiAutoScope(value, fallback as SpamAiAutoScope)
    } else if (key === KeyAiRepostOptionA || key === KeyAiRepostOptionB) {
      const selected = normalizeRepostPresets({ optionA: raw[KeyAiRepostOptionA], optionB: raw[KeyAiRepostOptionB] }, parseRepostStyles(raw[KeyAiRepostStyles]))
      result[key] = key === KeyAiRepostOptionA ? selected.optionA : selected.optionB
    } else if (key === KeyAiRepostStyles) {
      result[key] = JSON.stringify(parseRepostStyles(value))
    } else if (key === KeyAiServiceProfiles) {
      result[key] = serializeAiServiceProfiles(parseAiServiceProfiles(value))
    } else if (key === KeyUiLanguage) {
      result[key] = normalizeLanguageSetting(value)
    } else if (key === KeyNavigationButtonsLabels) {
      result[key] = normalizeNavLabels(value, fallback as NavigationLabelMode)
    } else if (key === KeyViralHighlightStyle) {
      result[key] = normalizeViralHighlightStyle(value, fallback as ViralHighlightStyle)
    } else if (key === KeyViralShowLevels) {
      result[key] = normalizeViralLevels(value, fallback as string)
    } else if (key === KeyRadarWidth) {
      result[key] = normalizeRadarWidth(value, fallback as RadarWidthValue)
    } else if (key === KeyTweetFilterAction) {
      result[key] = normalizeTweetFilterAction(value, fallback as TweetFilterAction)
    } else if (key === KeyRepliesSortOrder) {
      result[key] = value === 'default' || value === 'newest' || value === 'oldest' ? value : 'newest'
    } else if (key === KeyUserFollowerCount) {
      result[key] =
        value === 'all' || value === 'list' || value === 'off'
          ? value
          : value === 'on'
            ? 'all'
            : fallback
    } else {
      result[key] = normalizeString(value, String(fallback ?? ''))
    }
  }

  // 跨字段约束：potential 阈值必须严格小于 viral 阈值；
  // 旧版本/手动修改/损坏的 storage 可能产生非法组合，此时整体回退默认。
  if ((result[KeyViralPotentialThreshold] as number) >= (result[KeyViralViralThreshold] as number)) {
    result[KeyViralPotentialThreshold] = defaultPreferences[KeyViralPotentialThreshold]
    result[KeyViralViralThreshold] = defaultPreferences[KeyViralViralThreshold]
  }

  return result as unknown as ExtensionSettings
}

export function mergeSettings(base: ExtensionSettings, patch: SettingsPatch): ExtensionSettings {
  return normalizeSettings({ ...base, ...patch })
}
