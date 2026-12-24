import { createApp, h, nextTick, provide, defineComponent, type App } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import LayoutModule from '../../entrypoints/popup/components/modules/LayoutModule.vue'
import SettingsModule from '../../entrypoints/popup/components/modules/SettingsModule.vue'
import { ModuleNavigationKey } from '../../entrypoints/popup/module-navigation'
import { SettingsSurfaceKey } from '../../entrypoints/popup/modules'
import { applyLanguageSetting } from '../../shared/i18n'
import { TRANSLATE_MSG } from '../../shared/translate/messages'
import { OPENROUTER_NEMOTRON_MODEL } from '../../shared/translate/types'
import {
  KeyAiServiceApiKey,
  KeyAiServiceBaseUrl,
  KeyAsrApiKey,
  KeyAsrApiKeyProvider,
  KeyAsrChunkSeconds,
  KeyAsrModel,
  KeyAsrProvider,
  KeySubtitleEnabled,
  KeyTranslateArticleStudioEnabled,
  KeyTranslateNativeLang,
  KeyTranslateTargetLang,
  KeyTranslateTweetEnabled,
} from '../../storage-keys'
import { event, flushMicrotasks } from '../helpers/runtime-port'

type Changes = Record<string, { oldValue?: unknown; newValue?: unknown }>
const CJK = /[一-鿿]/

let app: App | undefined
let root: HTMLDivElement
let store: Record<string, unknown>
let sendMessageMock: ReturnType<typeof vi.fn>
let permissionsRequestMock: ReturnType<typeof vi.fn>
let permissionsContainsMock: ReturnType<typeof vi.fn>

async function settle() {
  for (let i = 0; i < 4; i += 1) {
    await flushMicrotasks()
    await nextTick()
  }
}

function mountWithSurface(Component: any, surface: 'popup' | 'options' = 'options', initial: Record<string, unknown> = {}) {
  store = { ...initial }
  root = document.createElement('div')
  document.body.append(root)
  const Wrapper = defineComponent({
    setup() {
      provide(SettingsSurfaceKey, surface)
      provide(ModuleNavigationKey, vi.fn())
      return () => h(Component)
    },
  })
  app = createApp(Wrapper)
  app.mount(root)
}

function chineseLeftovers(): string[] {
  const found: string[] = []
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  let node: Node | null
  while ((node = walker.nextNode())) {
    const text = node.textContent?.trim() ?? ''
    if (text && CJK.test(text)) found.push(text)
  }
  for (const el of root.querySelectorAll('*')) {
    for (const attr of ['title', 'aria-label', 'placeholder']) {
      const value = el.getAttribute(attr)?.trim()
      if (value && CJK.test(value)) found.push(`[${attr}] ${value}`)
    }
  }
  return found
}

beforeEach(() => {
  localStorage.clear()
  const onChanged = event<(changes: Changes, area: string) => void>()
  sendMessageMock = vi.fn().mockImplementation(async (msg: { type?: string }) => {
    if (msg?.type === TRANSLATE_MSG.TEST_TRANSLATION) {
      return { ok: true, data: { translation: '你好', model: 'gpt-4o-mini' } }
    }
    return { ok: true }
  })
  permissionsRequestMock = vi.fn().mockResolvedValue(true)
  permissionsContainsMock = vi.fn().mockResolvedValue(true)

  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  vi.stubGlobal('browser', {
    runtime: {
      id: 'test-extension',
      sendMessage: sendMessageMock,
    },
    tabs: {
      query: vi.fn().mockResolvedValue([{ id: 1, url: 'https://x.com/home' }]),
      sendMessage: vi.fn().mockResolvedValue({ ok: true }),
    },
    permissions: {
      contains: permissionsContainsMock,
      request: permissionsRequestMock,
    },
    storage: {
      local: {
        get: async (keys?: string | string[] | null) => {
          if (!keys) return { ...store }
          const list = typeof keys === 'string' ? [keys] : Array.isArray(keys) ? keys : Object.keys(keys)
          return Object.fromEntries(list.filter((k) => k in store).map((k) => [k, store[k]]))
        },
        set: async (kv: Record<string, unknown>) => {
          const changes: Changes = {}
          for (const [k, v] of Object.entries(kv)) changes[k] = { oldValue: store[k], newValue: v }
          Object.assign(store, kv)
          onChanged.emit(changes, 'local')
        },
        remove: async (keys: string | string[]) => {
          for (const k of ([] as string[]).concat(keys)) delete store[k]
        },
      },
      onChanged,
    },
  })
  applyLanguageSetting('zh-CN')
})

afterEach(() => {
  app?.unmount()
  app = undefined
  root?.remove()
  applyLanguageSetting('auto')
  history.replaceState(null, '', '/')
  vi.unstubAllGlobals()
})

describe('翻译、字幕与 ASR 设置界面', () => {
  it('LayoutModule 展示翻译与字幕卡片，可进入二级详情页修改目标语言并测试翻译', async () => {
    mountWithSurface(LayoutModule, 'options', {
      [KeyAiServiceBaseUrl]: 'https://api.openai.com/v1',
      [KeyAiServiceApiKey]: 'sk-valid',
      [KeyTranslateTweetEnabled]: 'on',
      [KeySubtitleEnabled]: 'on',
    })
    await settle()

    expect(root.textContent).toContain('X 沉浸式翻译与长文对照')
    expect(root.textContent).toContain('X 视频双语字幕')

    // 进入沉浸式翻译详情页
    root.querySelector<HTMLButtonElement>('[data-details-for="immersiveTranslate"]')!.click()
    await settle()
    expect(window.location.hash).toBe('#layout/translate')
    expect(root.textContent).toContain('X 长文左右对照工作台')

    // 修改目标语言后，默认「跟随目标语言」的母语首项文案应同步更新
    const nativeSelect = root.querySelector<HTMLSelectElement>('select[aria-label="母语"]')!
    expect(nativeSelect.value).toBe('auto')
    expect(nativeSelect.options[0].textContent).toBe('跟随目标语言（简体中文）')

    const select = root.querySelector<HTMLSelectElement>('select[aria-label="目标语言"]')!
    select.value = 'ja'
    select.dispatchEvent(new Event('change'))
    await settle()
    expect(store[KeyTranslateTargetLang]).toBe('ja')
    expect(nativeSelect.options[0].textContent).toBe('跟随目标语言（日语）')

    // 单独修改母语应写入存储
    nativeSelect.value = 'en'
    nativeSelect.dispatchEvent(new Event('change'))
    await settle()
    expect(store[KeyTranslateNativeLang]).toBe('en')

    // 关闭「X 长文左右对照工作台」后应隐藏母语行
    const articleToggle = root.querySelector<HTMLButtonElement>('[role="switch"][aria-label="X 长文左右对照工作台"]')!
    articleToggle.click()
    await settle()
    expect(store[KeyTranslateArticleStudioEnabled]).toBe('off')
    expect(root.querySelector('select[aria-label="母语"]')).toBeNull()

    // 点击「测试翻译」应先请求权限再发后台测试消息
    const testBtn = Array.from(root.querySelectorAll<HTMLButtonElement>('button'))
      .find((b) => b.textContent?.includes('测试翻译'))!
    testBtn.click()
    await settle()
    expect(permissionsRequestMock).toHaveBeenCalledWith({ origins: ['https://api.openai.com/*'] })
    expect(sendMessageMock).toHaveBeenCalledWith({ type: TRANSLATE_MSG.TEST_TRANSLATION })
    expect(root.textContent).toContain('测试通过：你好')

    // 返回并进入视频字幕详情页
    root.querySelector<HTMLButtonElement>('[aria-label^="返回"]')!.click()
    await settle()
    expect(window.location.hash).toBe('#layout')

    root.querySelector<HTMLButtonElement>('[data-details-for="videoSubtitles"]')!.click()
    await settle()
    expect(window.location.hash).toBe('#layout/subtitles')
    expect(root.textContent).toContain('字幕与转写行为')
    expect(root.textContent).toContain('字幕外观')
  })

  it('SettingsModule 中的 AsrServiceCard 支持切换供应商、提示密钥不匹配并授权保存', async () => {
    mountWithSurface(SettingsModule, 'options', {
      [KeyAsrProvider]: 'groq',
      [KeyAsrApiKey]: 'gsk-old-key',
      [KeyAsrApiKeyProvider]: 'groq',
    })
    await settle()

    expect(root.textContent).toContain('语音识别服务（ASR）')

    // 切换到 OpenRouter 应更新默认模型与分段时长，并提示密钥归属 Groq
    root.querySelector<HTMLButtonElement>('[data-asr-provider="openrouter"]')!.click()
    await settle()
    expect(root.textContent).toContain('当前保存的密钥属于 Groq')

    const keyInput = root.querySelector<HTMLInputElement>('#asr-api-key')!
    keyInput.value = 'sk-or-new-key'
    keyInput.dispatchEvent(new Event('input'))
    await settle()

    const saveBtn = Array.from(root.querySelectorAll<HTMLButtonElement>('button'))
      .find((b) => b.textContent?.includes('授权并保存'))!
    saveBtn.click()
    await settle()

    expect(permissionsRequestMock).toHaveBeenCalledWith({ origins: ['https://openrouter.ai/*'] })
    expect(store[KeyAsrProvider]).toBe('openrouter')
    expect(store[KeyAsrApiKey]).toBe('sk-or-new-key')
    expect(store[KeyAsrApiKeyProvider]).toBe('openrouter')
    expect(store[KeyAsrModel]).toBe(OPENROUTER_NEMOTRON_MODEL)
    expect(store[KeyAsrChunkSeconds]).toBe(5)
    expect(root.textContent).toContain('已授权并保存语音识别配置')

    // 测试连接成功：同步请求权限、发送表单配置并保存
    sendMessageMock.mockImplementationOnce(async (msg: { type?: string }) => {
      if (msg?.type === TRANSLATE_MSG.TEST_ASR) {
        return { ok: true, data: { provider: 'openrouter', model: OPENROUTER_NEMOTRON_MODEL, durationMs: 245 } }
      }
      return { ok: true }
    })
    permissionsRequestMock.mockClear()
    sendMessageMock.mockClear()
    keyInput.value = 'sk-or-tested'
    keyInput.dispatchEvent(new Event('input'))
    await settle()

    const testBtn = root.querySelector<HTMLButtonElement>('[data-action="test-asr"]')!
    testBtn.click()
    await settle()

    expect(permissionsRequestMock).toHaveBeenCalledWith({ origins: ['https://openrouter.ai/*'] })
    expect(sendMessageMock).toHaveBeenCalledWith({
      type: TRANSLATE_MSG.TEST_ASR,
      payload: {
        asrConfig: {
          provider: 'openrouter',
          apiKey: 'sk-or-tested',
          apiHost: '',
          model: OPENROUTER_NEMOTRON_MODEL,
        },
      },
    })
    expect(store[KeyAsrApiKey]).toBe('sk-or-tested')
    expect(root.textContent).toContain('连接可用')

    // 测试连接失败：提示失败且不覆盖已保存的有效 Key
    sendMessageMock.mockImplementationOnce(async () => ({ ok: false, error: 'Unauthorized' }))
    keyInput.value = 'sk-or-bad'
    keyInput.dispatchEvent(new Event('input'))
    await settle()

    testBtn.click()
    await settle()
    expect(root.textContent).toContain('测试失败：Unauthorized')
    expect(store[KeyAsrApiKey]).toBe('sk-or-tested')
  })

  it('英文界面下翻译、字幕二级详情页与 ASR 卡片均无残留中文', async () => {
    applyLanguageSetting('en')
    mountWithSurface(LayoutModule, 'options', {
      [KeyAiServiceApiKey]: 'sk-valid',
    })
    await settle()

    root.querySelector<HTMLButtonElement>('[data-details-for="immersiveTranslate"]')!.click()
    await settle()
    expect(chineseLeftovers()).toEqual([])

    root.querySelector<HTMLButtonElement>('[aria-label^="Back"]')!.click()
    await settle()

    root.querySelector<HTMLButtonElement>('[data-details-for="videoSubtitles"]')!.click()
    await settle()
    expect(chineseLeftovers()).toEqual([])

    app?.unmount()
    root.remove()

    mountWithSurface(SettingsModule, 'options', {})
    await settle()
    expect(chineseLeftovers()).toEqual([])
  })
})
