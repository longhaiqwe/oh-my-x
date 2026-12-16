import {
  KeyAiServiceBaseUrl, KeyAiServiceApiKey, KeyAiServiceModel,
  KeyAiRepostBaseUrl, KeyAiRepostApiKey, KeyAiRepostModel, KeySpamAiModel, KeyTranslateModel,
  defaultPreferences,
} from '../storage-keys'

export const AI_SERVICE_KEYS = [KeyAiServiceBaseUrl, KeyAiServiceApiKey, KeyAiServiceModel] as const
export const AI_CONFIG_KEYS = [...AI_SERVICE_KEYS, KeyAiRepostBaseUrl, KeyAiRepostApiKey, KeyAiRepostModel, KeySpamAiModel, KeyTranslateModel]
export const MIGRATE_AI_SERVICE = 'XF_MIGRATE_AI_SERVICE'

export interface AiServicePreset {
  id: 'xai' | 'openai' | 'deepseek'
  label: string
  baseUrl: string
  model: string
  keyPlaceholder: string
}

export const AI_SERVICE_PRESETS: readonly AiServicePreset[] = [
  {
    id: 'xai',
    label: 'xAI (Grok)',
    baseUrl: 'https://api.x.ai/v1',
    model: 'grok-4.20-non-reasoning-latest',
    keyPlaceholder: 'xai-...',
  },
  {
    id: 'openai',
    label: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini',
    keyPlaceholder: 'sk-...',
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat',
    keyPlaceholder: 'sk-...',
  },
]

function normalizeBaseUrl(raw: string): string {
  return raw.trim().replace(/\/+$/, '').toLowerCase()
}

export function matchAiServicePreset(baseUrl: string): AiServicePreset | undefined {
  const normalized = normalizeBaseUrl(baseUrl)
  if (!normalized) return undefined
  return AI_SERVICE_PRESETS.find((preset) => normalizeBaseUrl(preset.baseUrl) === normalized)
}

/** Only missing keys migrate: explicitly cleared values must never revive legacy credentials. */
export function aiServiceMigrationPatch(raw: Record<string, unknown>): Record<string, string> {
  const patch: Record<string, string> = {}
  const legacy = [KeyAiRepostBaseUrl, KeyAiRepostApiKey, KeyAiRepostModel]
  AI_SERVICE_KEYS.forEach((key, i) => {
    if (raw[key] !== undefined) return
    patch[key] = typeof raw[legacy[i]] === 'string' ? raw[legacy[i]] as string : String(defaultPreferences[key])
  })
  // The previous summary model becomes the common default; both features can follow it.
  if (AI_SERVICE_KEYS.every(key => raw[key] === undefined)) patch[KeyAiRepostModel] = ''
  return patch
}

/** search（AI 转搜索语法）没有单独的模型设置，用公共默认模型 */
export function resolveAiService(raw: Record<string, unknown>, feature: 'repost' | 'score' | 'search' | 'translate') {
  const values = { ...raw, ...aiServiceMigrationPatch(raw) }
  const overrideKey = feature === 'repost'
    ? KeyAiRepostModel
    : feature === 'score'
      ? KeySpamAiModel
      : feature === 'translate'
        ? KeyTranslateModel
        : null
  const override = overrideKey ? String(values[overrideKey] ?? '').trim() : ''
  return {
    baseUrl: String(values[KeyAiServiceBaseUrl] ?? '').trim(),
    apiKey: String(values[KeyAiServiceApiKey] ?? '').trim(),
    model: override || String(values[KeyAiServiceModel] ?? '').trim(),
  }
}

// Only the background writes migrations. Settings pages wait for this before mounting,
// so an initial migration cannot overwrite a user's first edit in another context.
let migrating: Promise<void> | undefined
export function migrateAiService(): Promise<void> {
  if (!migrating) {
    migrating = (async () => {
      const raw = await browser.storage.local.get(AI_CONFIG_KEYS)
      const patch = aiServiceMigrationPatch(raw)
      if (Object.keys(patch).length) await browser.storage.local.set(patch)
    })().finally(() => { migrating = undefined })
  }
  return migrating
}
