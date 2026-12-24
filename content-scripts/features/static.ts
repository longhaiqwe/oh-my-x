import {
  KeyArticlesButton, KeyBookmarksButton, KeyCallsButton, KeyCommunitiesButton,
  KeyCreatorStudioButton,
  KeyExploreButton, KeyGrokButton,
  KeyJobsButton, KeyListsButton, KeyMessagesButton,
  KeyNavigationButtonsLabels, KeyNavigationWidth, KeyNotificationsButton,
  KeyChatMoneyButton, KeyMoreMenuButton, KeyProfileButton,
  KeySidebarColumn,
  KeyTimelineWidth,
  KeyTopicsButton, KeyTweetButton,
  KeyVerifiedOrgsButton, KeyXPremiumButton,
  KeyRadarButton, KeyInspirationButton,
  KeyHighlightNonFollowers,
  KeyArticleToc,
  KeyArticleTopStats,
  KeyScheduledPanorama,
  KeyScheduledSidebar,
  KeyRadarWidth,
} from '../../storage-keys'
import {
  changeTweetButton,
  changeSidebarColumn,
  changeHighlightNonFollowers,
  changeArticleToc,
  changeArticleTopStats,
  changeScheduledPanorama,
  changeScheduledSidebar,
} from '../options/interface'
import {
  changeArticlesButton, changeBookmarksButton, changeCallsButton,
  changeCommunitiesButton, changeCreatorStudioButton, changeExploreButton, changeGrokButton,
  changeJobsButton, changeListsButton,
  changeMessagesButton, changeNavigationButtonsLabels, changeNavigationWidth,
  changeChatMoneyButton, changeMoreMenuButton, changeNotificationsButton, changeProfileButton,
  changeTopicsButton, changeVerifiedOrgsButton,
  changeXPremiumButton, changeRadarButton, changeInspirationButton,
} from '../options/navigation'
import {
  changeTimelineWidth,
} from '../options/timeline'
import {
  changeRadarWidth,
} from '../options/radar'
import type { ExtensionSettings } from '../../shared/settings'
import type { SettingKey } from '../../storage-keys'

type FeatureData = ExtensionSettings

export const staticFeatures: Record<string, (data: FeatureData) => void> = {
  timeline: (data) => {
    changeTimelineWidth(data[KeyTimelineWidth], data[KeySidebarColumn])
    changeTweetButton(data[KeyTweetButton], data[KeyNavigationButtonsLabels])
    changeSidebarColumn(data[KeySidebarColumn])
    changeHighlightNonFollowers(data[KeyHighlightNonFollowers])
    changeArticleToc(data[KeyArticleToc])
    changeArticleTopStats(data[KeyArticleTopStats])
    changeScheduledPanorama(data[KeyScheduledPanorama])
    changeScheduledSidebar(data[KeyScheduledPanorama], data[KeyScheduledSidebar])
    changeRadarWidth(data[KeyRadarWidth])
  },
  navigation: (data) => {
    changeNavigationButtonsLabels(data[KeyNavigationButtonsLabels])
    changeNavigationWidth(data[KeyNavigationWidth], data[KeyNavigationButtonsLabels])
  },
  sidebar: (data) => {
    changeExploreButton(data[KeyExploreButton])
    changeNotificationsButton(data[KeyNotificationsButton])
    changeMessagesButton(data[KeyMessagesButton])
    changeCallsButton(data[KeyCallsButton])
    changeBookmarksButton(data[KeyBookmarksButton])
    changeJobsButton(data[KeyJobsButton])
    changeArticlesButton(data[KeyArticlesButton])
    changeCommunitiesButton(data[KeyCommunitiesButton])
    changeTopicsButton(data[KeyTopicsButton])
    changeListsButton(data[KeyListsButton])
    changeProfileButton(data[KeyProfileButton])
    changeCreatorStudioButton(data[KeyCreatorStudioButton])
    changeChatMoneyButton(data[KeyChatMoneyButton])
    changeMoreMenuButton(data[KeyMoreMenuButton])
    changeXPremiumButton(data[KeyXPremiumButton])
    changeGrokButton(data[KeyGrokButton])
    changeVerifiedOrgsButton(data[KeyVerifiedOrgsButton])
    changeRadarButton(data[KeyRadarButton])
    changeInspirationButton(data[KeyInspirationButton])
  },
}

export function applyStaticFeatures(data: FeatureData) {
  Object.values(staticFeatures).forEach((fn) => fn(data))
}

const TIMELINE_KEYS = new Set<SettingKey>([
  KeyTimelineWidth,
  KeyNavigationButtonsLabels,
  KeyTweetButton,
  KeySidebarColumn,
  KeyHighlightNonFollowers,
  KeyArticleToc,
  KeyArticleTopStats,
  KeyScheduledPanorama,
  KeyScheduledSidebar,
  KeyRadarWidth,
])

const NAVIGATION_KEYS = new Set<SettingKey>([KeyNavigationButtonsLabels, KeyNavigationWidth])

const SIDEBAR_KEYS = new Set<SettingKey>([
  KeyExploreButton,
  KeyNotificationsButton,
  KeyMessagesButton,
  KeyCallsButton,
  KeyBookmarksButton,
  KeyJobsButton,
  KeyArticlesButton,
  KeyCommunitiesButton,
  KeyTopicsButton,
  KeyListsButton,
  KeyProfileButton,
  KeyCreatorStudioButton,
  KeyChatMoneyButton,
  KeyMoreMenuButton,
  KeyXPremiumButton,
  KeyGrokButton,
  KeyVerifiedOrgsButton,
  KeyRadarButton,
  KeyInspirationButton,
])

export function applyChangedStaticFeatures(
  data: FeatureData,
  changedKeys: Iterable<SettingKey>,
) {
  const keys = new Set(changedKeys)
  if ([...keys].some((key) => TIMELINE_KEYS.has(key))) staticFeatures.timeline(data)
  if ([...keys].some((key) => NAVIGATION_KEYS.has(key))) staticFeatures.navigation(data)
  if ([...keys].some((key) => SIDEBAR_KEYS.has(key))) staticFeatures.sidebar(data)
}
