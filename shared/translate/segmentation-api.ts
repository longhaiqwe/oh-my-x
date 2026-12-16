import {
  canSegmentSentencesWithModel,
  hasUsableTranslationAuth,
  isDeepSeekOfficialHost,
  type TranslateUserConfig,
} from './types'
import { resolveOpenAIChatEndpoint } from './translation-api'
import { chatAPIError, chatSamplingParameters } from './chat-api-utils'

type SegmentationFetcher = typeof fetch

function instructions(maxDisplayWeight: number): string {
  return 'You split a raw speech transcript into subtitle lines.\n'
    + 'Rules:\n'
    + '1. Keep the original wording, order and language. Never translate, '
    + 'summarise, reorder, add or delete words.\n'
    + '2. Every line must be a complete sentence whenever the transcript allows '
    + 'it. Only split one sentence across lines when it would otherwise be too '
    + 'long, and then split at a natural clause boundary.\n'
    + '3. Never merge two sentences into one line.\n'
    + `4. A line must not exceed ${maxDisplayWeight} display units, counting 2 `
    + 'for every CJK character and 1 for every other character, so that it fits '
    + 'on a single subtitle row.\n'
    + '5. You may fix punctuation, casing and obvious spacing, nothing else.\n'
    + 'Return only JSON of the form {"lines":["first sentence","second sentence"]}.'
}

function parseLines(content: string): string[] {
  const cleaned = content.replace(/<think>[\s\S]*?<\/think>/gi, '').trim()
  const objectMatch = cleaned.match(/\{[\s\S]*\}/)
  const arrayMatch = cleaned.match(/\[[\s\S]*\]/)
  const raw = objectMatch?.[0] || arrayMatch?.[0]
  if (!raw) return []

  const parsed = JSON.parse(raw)
  const lines = Array.isArray(parsed) ? parsed : (parsed?.lines || parsed?.translations)
  if (!Array.isArray(lines)) return []
  return lines
    .filter((line): line is string => typeof line === 'string')
    .map((line) => line.trim())
    .filter(Boolean)
}

async function segmentWithOpenAICompatible(
  text: string,
  config: TranslateUserConfig,
  maxDisplayWeight: number,
  fetcher: SegmentationFetcher,
): Promise<string[]> {
  const endpoint = resolveOpenAIChatEndpoint(config.apiHost)
  const model = config.model.trim() || 'gpt-4o-mini'
  const isDeepSeek = isDeepSeekOfficialHost(config.apiHost)
  const body: Record<string, unknown> = {
    model,
    messages: [
      { role: 'system', content: instructions(maxDisplayWeight) },
      { role: 'user', content: text },
    ],
    ...(isDeepSeek
      ? { thinking: { type: 'disabled' }, response_format: { type: 'json_object' } }
      : { ...chatSamplingParameters(model, 0), response_format: { type: 'json_object' } }),
  }

  const response = await fetcher(endpoint, {
    method: 'POST',
    credentials: 'omit',
    redirect: 'error',
    headers: {
      'Content-Type': 'application/json',
      ...(config.apiKey.trim() ? { Authorization: `Bearer ${config.apiKey.trim()}` } : {}),
    },
    body: JSON.stringify(body),
  })
  if (!response.ok) throw await chatAPIError(response, isDeepSeek ? 'DeepSeek' : 'AI', config.apiKey)

  const data = await response.json()
  return parseLines(data.choices?.[0]?.message?.content || '')
}

/** 让公共 AI 模型按语义切分转写稿；无可用配置时返回空数组回退本地规则分句 */
export async function requestSentenceSegmentation(
  text: string,
  config: TranslateUserConfig,
  maxDisplayWeight: number,
  fetcher: SegmentationFetcher = fetch,
): Promise<string[]> {
  if (!text.trim()) return []
  if (!canSegmentSentencesWithModel({
    hasApiKey: hasUsableTranslationAuth(config),
    model: config.model,
  })) {
    return []
  }

  return segmentWithOpenAICompatible(text, config, maxDisplayWeight, fetcher)
}
