import { describe, expect, it } from 'vitest'
import {
  KeyAiRepostOptionA,
  KeyAiRepostOptionB,
  KeyNavigationButtonsLabels,
  KeySpamThreshold,
  KeyRadarWidth,
  KeyQuickListNavPosition,
  KeyRepliesSortOrder,
  KeyUserFollowerCount,
  SPAM_RELEVANT_KEYS,
  allSettingsKeys,
  defaultPreferences,
} from '../../storage-keys'
import { normalizeSettings } from '../../shared/settings'

describe('SPAM_RELEVANT_KEYS', () => {
  it('includes threshold changes so visible debug bars are recalculated', () => {
    expect(SPAM_RELEVANT_KEYS.has(KeySpamThreshold)).toBe(true)
  })
})

describe('storage defaults', () => {
  it('has a default value for every declared setting key and no extra defaults', () => {
    const settingKeys = new Set<string>(allSettingsKeys)
    const defaultKeys = Object.keys(defaultPreferences)

    expect(defaultKeys.sort()).toEqual([...settingKeys].sort())
  })

  it('uses valid primitive values for every default setting', () => {
    for (const [key, value] of Object.entries(defaultPreferences)) {
      if (key === KeyNavigationButtonsLabels) {
        expect(['never', 'hover', 'always']).toContain(value)
      } else if (key === KeyRadarWidth) {
        expect(['off', 'wide', 'full']).toContain(value)
      } else if (key === KeyQuickListNavPosition) {
        expect(['top', 'sidebar']).toContain(value)
      } else if (key === KeyRepliesSortOrder) {
        expect(['default', 'newest', 'oldest']).toContain(value)
      } else if (key === 'tweetFilterAction') {
        expect(['collapse', 'hide']).toContain(value)
      } else if (key === 'viralHighlightStyle') {
        expect(['border', 'background', 'both', 'none']).toContain(value)
      } else if (key === 'viralShowLevels') {
        expect(String(value).split(',')).toEqual(['potential', 'viral'])
      } else if (key === KeyUserFollowerCount) {
        expect(['all', 'list', 'off']).toContain(value)
      } else if (key === 'uiLanguage') {
        expect(['auto', 'zh-CN', 'en']).toContain(value)
      } else if (key === 'spamAiAutoScope') {
        expect(['own', 'all', 'off']).toContain(value)
      } else if (key === KeyAiRepostOptionA || key === KeyAiRepostOptionB) {
        expect(['summary', 'summary-short', 'extension', 'extension-short']).toContain(value)
      } else if (key === 'translateTweetMode') {
        expect(['bilingual', 'target-only']).toContain(value)
      } else if (key === 'translateTargetLang') {
        expect(['zh-CN', 'zh-TW', 'en', 'ja', 'ko', 'es', 'fr', 'de']).toContain(value)
      } else if (key === 'translateNativeLang') {
        expect(['auto', 'zh-CN', 'zh-TW', 'en', 'ja', 'ko', 'es', 'fr', 'de']).toContain(value)
      } else if (key === 'subtitleDisplayMode') {
        expect(['bilingual', 'target-only', 'source-only']).toContain(value)
      } else if (key === 'subtitlePreparationMode') {
        expect(['complete', 'realtime']).toContain(value)
      } else if (key === 'subtitleSourceLang') {
        expect(['auto', 'en', 'zh', 'ja', 'ko']).toContain(value)
      } else if (key === 'asrProvider') {
        expect(['groq', 'openai', 'openrouter']).toContain(value)
      } else if (
        typeof value === 'string' &&
        key !== 'spamKeywordList' &&
        key !== 'spamWhitelist' &&
        key !== 'spamBlacklist' &&
        key !== 'spamRulesEnabled' &&
        key !== 'statRatioTargetHandle' &&
        key !== 'tweetFilterKeywords' &&
        key !== 'aiServiceBaseUrl' &&
        key !== 'aiServiceApiKey' &&
        key !== 'aiServiceModel' &&
        key !== 'aiServiceProfiles' &&
        key !== 'aiRepostModel' &&
        key !== 'aiRepostCustomPrompt' &&
        key !== 'aiRepostStylePrompt' &&
        key !== 'aiRepostStyleSamples' &&
        key !== 'aiRepostStyles' &&
        key !== 'spamAiModel' &&
        key !== 'translateModel' &&
        key !== 'asrApiKey' &&
        key !== 'asrApiKeyProvider' &&
        key !== 'asrApiHost' &&
        key !== 'asrModel'
      ) {
        expect(['on', 'off']).toContain(value)
      } else {
        expect(['string', 'number', 'boolean']).toContain(typeof value)
      }
    }
  })

  it('normalizes invalid or legacy values back to typed defaults', () => {
    const settings = normalizeSettings({
      extensionStatus: true,
      timelineWidth: '900',
      navigationButtonsLabels: 'invalid',
      spamThreshold: 'bad',
    })

    expect(settings.extensionStatus).toBe('on')
    // 900 超出 [600,800] 滑块范围，被 clamp 到 800
    expect(settings.timelineWidth).toBe(800)
    expect(settings.navigationButtonsLabels).toBe(defaultPreferences.navigationButtonsLabels)
    expect(settings.spamThreshold).toBe(defaultPreferences.spamThreshold)
  })
})
