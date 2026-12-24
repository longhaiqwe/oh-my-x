import { createApp, nextTick, type App } from 'vue'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import AiServiceCard from '../../entrypoints/popup/components/sections/AiServiceCard.vue'
import { KeyAiServiceApiKey, KeyAiServiceBaseUrl, KeyAiServiceModel, KeyAiServiceProfiles } from '../../storage-keys'
import { flushMicrotasks, portPair } from '../helpers/runtime-port'

let app: App
let root: HTMLDivElement
let request: ReturnType<typeof vi.fn>
let connect: ReturnType<typeof vi.fn>
let setStorage: ReturnType<typeof vi.fn>
let ports: ReturnType<typeof portPair>[]
beforeEach(async () => {
  ports = []
  request = vi.fn().mockResolvedValue(true)
  connect = vi.fn(() => { const pair = portPair(); ports.push(pair); return pair.client })
  setStorage = vi.fn().mockResolvedValue(undefined)
  vi.stubGlobal('browser', {
    runtime: { id: 'test-extension', connect, sendMessage: vi.fn().mockResolvedValue({ ok: true }) },
    permissions: { request },
    storage: { local: {
      get: async () => ({ [KeyAiServiceApiKey]: 'test-key', [KeyAiServiceBaseUrl]: 'https://ai.example/v1' }),
      set: setStorage,
    } },
  })
  root = document.createElement('div'); document.body.append(root)
  app = createApp(AiServiceCard); app.mount(root)
  await flushMicrotasks(); await nextTick()
})
afterEach(() => { app.unmount(); root.remove(); vi.unstubAllGlobals() })
function button(text: string) { return [...root.querySelectorAll('button')].find(el => el.textContent?.includes(text))! }

it('requests only the configured AI host directly during the click', async () => {
  button('测试连接').click()
  // No await before this assertion: permissions.request must retain the user gesture.
  expect(request).toHaveBeenCalledWith({ origins: ['https://ai.example/*'] })
  await flushMicrotasks()
  expect(connect).toHaveBeenCalledTimes(1)
})

it('does not contact the AI service after permission denial', async () => {
  request.mockResolvedValue(false)
  button('测试连接').click()
  await flushMicrotasks(); await nextTick()
  expect(root.textContent).toContain('未授权')
  expect(connect).not.toHaveBeenCalled()
})

it('allows canceling a connection test and ignores its late result', async () => {
  button('测试连接').click()
  await flushMicrotasks(); await nextTick()
  expect(button('取消')).toBeDefined()
  button('取消').click()
  await flushMicrotasks(); await nextTick()
  expect(ports[0].client.disconnect).toHaveBeenCalled()
  ports[0].client.onMessage.emit({ ok: true, model: 'late-model' })
  await flushMicrotasks(); await nextTick()
  expect(root.textContent).not.toContain('late-model')
  expect(button('测试连接').disabled).toBe(false)
})

it('disconnects when settings unmount during an active test', async () => {
  button('测试连接').click()
  await flushMicrotasks()
  app.unmount()
  expect(ports[0]?.client.disconnect).toHaveBeenCalled()
})

it('applies the xAI (Grok) preset without leaking the previous key, keeps old key in profiles, and requests api.x.ai permission', async () => {
  const xaiButton = root.querySelector<HTMLButtonElement>('[data-preset-id="xai"]')!
  expect(xaiButton.getAttribute('aria-pressed')).toBe('false')
  xaiButton.click()
  await flushMicrotasks(); await nextTick()

  expect(xaiButton.getAttribute('aria-pressed')).toBe('true')
  expect(root.querySelector<HTMLInputElement>('#ai-base-url')!.value).toBe('https://api.x.ai/v1')
  expect(root.querySelector<HTMLInputElement>('#ai-model')!.value).toBe('grok-4.20-non-reasoning-latest')
  expect(root.querySelector<HTMLInputElement>('#ai-api-key')!.value).toBe('')
  expect(root.querySelector<HTMLInputElement>('#ai-api-key')!.placeholder).toBe('xai-...')
  expect(setStorage).toHaveBeenCalledWith({
    [KeyAiServiceBaseUrl]: 'https://api.x.ai/v1',
    [KeyAiServiceApiKey]: '',
    [KeyAiServiceModel]: 'grok-4.20-non-reasoning-latest',
    [KeyAiServiceProfiles]: JSON.stringify({
      'https://ai.example/v1': { apiKey: 'test-key', model: 'gpt-4o-mini' },
    }),
  })

  const keyInput = root.querySelector<HTMLInputElement>('#ai-api-key')!
  keyInput.value = 'xai-own-key'
  keyInput.dispatchEvent(new Event('input'))
  await nextTick()

  button('测试连接').click()
  expect(request).toHaveBeenCalledWith({ origins: ['https://api.x.ai/*'] })
})

it('applies the Gemini preset without leaking the previous key and requests generativelanguage.googleapis.com permission', async () => {
  const geminiButton = root.querySelector<HTMLButtonElement>('[data-preset-id="gemini"]')!
  expect(geminiButton.getAttribute('aria-pressed')).toBe('false')
  geminiButton.click()
  await flushMicrotasks(); await nextTick()

  expect(geminiButton.getAttribute('aria-pressed')).toBe('true')
  expect(root.querySelector<HTMLInputElement>('#ai-base-url')!.value).toBe('https://generativelanguage.googleapis.com/v1beta/openai')
  expect(root.querySelector<HTMLInputElement>('#ai-model')!.value).toBe('gemini-2.5-flash')
  expect(root.querySelector<HTMLInputElement>('#ai-api-key')!.value).toBe('')
  expect(root.querySelector<HTMLInputElement>('#ai-api-key')!.placeholder).toBe('AIza...')
  expect(setStorage).toHaveBeenCalledWith({
    [KeyAiServiceBaseUrl]: 'https://generativelanguage.googleapis.com/v1beta/openai',
    [KeyAiServiceApiKey]: '',
    [KeyAiServiceModel]: 'gemini-2.5-flash',
    [KeyAiServiceProfiles]: JSON.stringify({
      'https://ai.example/v1': { apiKey: 'test-key', model: 'gpt-4o-mini' },
    }),
  })

  const keyInput = root.querySelector<HTMLInputElement>('#ai-api-key')!
  keyInput.value = 'AIza-own-key'
  keyInput.dispatchEvent(new Event('input'))
  await nextTick()

  button('测试连接').click()
  expect(request).toHaveBeenCalledWith({ origins: ['https://generativelanguage.googleapis.com/*'] })
})

it('isolates API keys and models across OpenAI, Gemini, and manually edited hosts', async () => {
  const openaiBtn = root.querySelector<HTMLButtonElement>('[data-preset-id="openai"]')!
  const geminiBtn = root.querySelector<HTMLButtonElement>('[data-preset-id="gemini"]')!
  const baseUrlInput = root.querySelector<HTMLInputElement>('#ai-base-url')!
  const keyInput = root.querySelector<HTMLInputElement>('#ai-api-key')!
  const modelInput = root.querySelector<HTMLInputElement>('#ai-model')!

  openaiBtn.click()
  await flushMicrotasks(); await nextTick()
  expect(keyInput.value).toBe('')

  keyInput.value = 'sk-openai-key'
  keyInput.dispatchEvent(new Event('input'))
  modelInput.value = 'gpt-4.1'
  modelInput.dispatchEvent(new Event('input'))
  await nextTick()

  // 切换到 Gemini：不会带入 OpenAI 的 Key
  geminiBtn.click()
  await flushMicrotasks(); await nextTick()
  expect(keyInput.value).toBe('')
  expect(modelInput.value).toBe('gemini-2.5-flash')
  expect(openaiBtn.querySelector('.bg-success')).not.toBeNull()
  expect(geminiBtn.querySelector('.bg-success')).toBeNull()

  keyInput.value = 'AIza-gemini-key'
  keyInput.dispatchEvent(new Event('input'))
  modelInput.value = 'gemini-2.5-pro'
  modelInput.dispatchEvent(new Event('input'))
  await nextTick()

  // 切回 OpenAI：自动恢复 OpenAI 独立的 Key 和模型
  openaiBtn.click()
  await flushMicrotasks(); await nextTick()
  expect(keyInput.value).toBe('sk-openai-key')
  expect(modelInput.value).toBe('gpt-4.1')
  expect(geminiBtn.querySelector('.bg-success')).not.toBeNull()

  // 手动改到其它主机：清空输入框，绝不泄漏 OpenAI Key
  baseUrlInput.value = 'https://proxy.other.example/v1'
  baseUrlInput.dispatchEvent(new Event('input'))
  await nextTick()
  expect(keyInput.value).toBe('')

  // 改回 OpenAI 地址：恢复 OpenAI Key
  baseUrlInput.value = 'https://api.openai.com/v1'
  baseUrlInput.dispatchEvent(new Event('input'))
  await nextTick()
  expect(keyInput.value).toBe('sk-openai-key')
  expect(modelInput.value).toBe('gpt-4.1')

  // 切回 Gemini：仍保持 Gemini 独立的 Key 和模型
  geminiBtn.click()
  await flushMicrotasks(); await nextTick()
  expect(keyInput.value).toBe('AIza-gemini-key')
  expect(modelInput.value).toBe('gemini-2.5-pro')
})

it('fetches models synchronously requesting permission, filters long lists, selects and persists a model, and clears on preset/base URL change', async () => {
  const models = [
    'gemini-2.0-flash',
    'gemini-2.0-pro',
    'gemini-2.5-flash',
    'gemini-2.5-pro',
    'gpt-4.1',
    'gpt-4o-mini',
    'o3-mini',
  ]
  root.querySelector<HTMLButtonElement>('[data-action="fetch-models"]')!.click()
  // No await before this assertion: permissions.request must retain the user gesture.
  expect(request).toHaveBeenCalledWith({ origins: ['https://ai.example/*'] })
  await flushMicrotasks(); await nextTick()

  expect(ports[0].client.postMessage).toHaveBeenCalledWith({
    type: 'XF_FETCH_AI_MODELS',
    config: { baseUrl: 'https://ai.example/v1', apiKey: 'test-key' },
  })
  ports[0].server.postMessage({ ok: true, models })
  await flushMicrotasks(); await nextTick()

  expect(root.textContent).toContain('已获取 7 个模型')
  const listbox = root.querySelector<HTMLElement>('[role="listbox"]')!
  expect(listbox.classList.contains('flex')).toBe(false)
  expect(listbox.querySelector('[role="option"]')!.classList.contains('block')).toBe(true)
  const filter = root.querySelector<HTMLInputElement>('[data-model-filter]')!
  filter.value = '2.5'
  filter.dispatchEvent(new Event('input'))
  await nextTick()

  const options = [...root.querySelectorAll<HTMLButtonElement>('[data-model-option]')]
  expect(options.map((el) => el.dataset.modelOption)).toEqual(['gemini-2.5-flash', 'gemini-2.5-pro'])

  options[1].click()
  await flushMicrotasks(); await nextTick()

  expect(root.querySelector<HTMLInputElement>('#ai-model')!.value).toBe('gemini-2.5-pro')
  expect(root.querySelector('[role="listbox"]')).toBeNull()
  expect(setStorage).toHaveBeenCalledWith({
    [KeyAiServiceBaseUrl]: 'https://ai.example/v1',
    [KeyAiServiceApiKey]: 'test-key',
    [KeyAiServiceModel]: 'gemini-2.5-pro',
    [KeyAiServiceProfiles]: JSON.stringify({
      'https://ai.example/v1': { apiKey: 'test-key', model: 'gemini-2.5-pro' },
    }),
  })

  // Re-open, then changing preset clears the loaded model list
  root.querySelector<HTMLButtonElement>('[data-action="toggle-models"]')!.click()
  await nextTick()
  expect(root.querySelector('[role="listbox"]')).not.toBeNull()
  root.querySelector<HTMLButtonElement>('[data-preset-id="openai"]')!.click()
  await flushMicrotasks(); await nextTick()
  expect(root.querySelector('[data-action="toggle-models"]')).toBeNull()

  // Enter OpenAI key, then fetch models; changing Base URL clears the loaded model list
  const keyInput = root.querySelector<HTMLInputElement>('#ai-api-key')!
  keyInput.value = 'sk-openai'
  keyInput.dispatchEvent(new Event('input'))
  await nextTick()

  root.querySelector<HTMLButtonElement>('[data-action="fetch-models"]')!.click()
  await flushMicrotasks(); await nextTick()
  ports[1].server.postMessage({ ok: true, models: ['gpt-4o-mini'] })
  await flushMicrotasks(); await nextTick()
  expect(root.querySelector('[data-action="toggle-models"]')).not.toBeNull()

  const baseUrlInput = root.querySelector<HTMLInputElement>('#ai-base-url')!
  baseUrlInput.value = 'https://other.example/v1'
  baseUrlInput.dispatchEvent(new Event('input'))
  await nextTick()
  expect(root.querySelector('[data-action="toggle-models"]')).toBeNull()
})

it('requires an API key for remote endpoints when fetching models, but allows localhost without a key', async () => {
  const apiKeyInput = root.querySelector<HTMLInputElement>('#ai-api-key')!
  apiKeyInput.value = ''
  apiKeyInput.dispatchEvent(new Event('input'))
  await nextTick()

  root.querySelector<HTMLButtonElement>('[data-action="fetch-models"]')!.click()
  await flushMicrotasks(); await nextTick()
  expect(root.textContent).toContain('请先填写 API Key')
  expect(request).not.toHaveBeenCalled()
  expect(connect).not.toHaveBeenCalled()

  const baseUrlInput = root.querySelector<HTMLInputElement>('#ai-base-url')!
  baseUrlInput.value = 'http://localhost:11434/v1'
  baseUrlInput.dispatchEvent(new Event('input'))
  await nextTick()

  root.querySelector<HTMLButtonElement>('[data-action="fetch-models"]')!.click()
  expect(request).toHaveBeenCalledWith({ origins: ['http://localhost/*'] })
  await flushMicrotasks(); await nextTick()
  expect(ports[0].client.postMessage).toHaveBeenCalledWith({
    type: 'XF_FETCH_AI_MODELS',
    config: { baseUrl: 'http://localhost:11434/v1', apiKey: '' },
  })
})
