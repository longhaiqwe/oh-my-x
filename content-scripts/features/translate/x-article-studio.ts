/**
 * X 长文全屏左右对照阅读与编辑工作台
 *
 * Refactoring UI 设计约束简报（Workflow B）：
 * - 内容层级（§2.1）：
 *   1. Primary：左右独立文章框内的原文与可编辑译文（双栏等宽，悬停/聚焦双向高亮对应段落）
 *   2. Secondary：作者与出处元信息、翻译进度与自动保存状态徽章
 *   3. Tertiary：单段悬停微操作（重译 / 还原译文）、浅深主题切换、关闭
 * - 操作分级（§2.8）：
 *   - 唯一 Primary 实心主按钮：「下载 .md」（跟随 X 强调色 ACCENT / ACCENT_TEXT）
 *   - Secondary 次操作：导出模式分段切换（仅译文 / 双语对照）、「复制全文」描边按钮
 *   - Tertiary 弱操作：「重译全文」、浅/深色切换、「关闭」文字按钮
 * - 令牌刻度（§1.5 §3.2 §4.1 §4.3 §4.5）：
 *   - 间距：4 / 8 / 12 / 16 / 24 / 32px（组间 24px > 组内 8-12px）
 *   - 字号：12 / 14 / 16(行高1.75) / 18 / 20 / 26px，字重仅 400 与 600
 *   - 行宽：max-width 1320px 双栏，单栏正文区约 580px（落在 45–75 字符舒适区间）
 *   - 文本色：仅 3 级（primary / secondary / muted），浅色与深色高对比度双主题
 */

import { TranslateExtensionClient } from '../../../shared/translate/extension-client'
import { isUsableTranslation } from '../../../shared/translate/translation-api'
import {
  buildXArticleFilename,
  buildXArticleMarkdown,
  extractXArticleDocument,
  resolveXArticleStudioTargetLang,
  shouldShowXArticleStudio,
  type XArticleBlock,
  type XArticleDocument,
  type XArticleExportMode,
} from '../../../shared/translate/x-article'
import {
  DEFAULT_TRANSLATE_CONFIG,
  resolveEffectiveNativeLang,
  toPublicTranslateConfig,
  type PublicTranslateConfig,
  type XArticleDraftEntry,
  type XArticleDraftRecord,
} from '../../../shared/translate/types'
import { ACCENT, ACCENT_TEXT, accentAlpha } from '../../utilities/colors'
import { showTranslationToast } from './paragraph-translator'

const STUDIO_STYLE_ID = 'dualfeed-x-article-studio-styles'
const STUDIO_OVERLAY_ID = 'dualfeed-x-article-studio-overlay'
const ENTRY_BAR_CLASS = 'dualfeed-article-entry'
const ARTICLE_SCAN_THROTTLE_MS = 250

type BlockTranslateState = 'idle' | 'loading' | 'done' | 'error'

interface BlockRuntimeState {
  text: string
  aiText: string
  edited: boolean
  status: BlockTranslateState
  error?: string
}

function detectPageDarkTheme(): boolean {
  if (typeof window === 'undefined' || !document.body) return false
  try {
    const bg = window.getComputedStyle(document.body).backgroundColor || ''
    const match = bg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/)
    if (!match) return false
    const r = Number(match[1])
    const g = Number(match[2])
    const b = Number(match[3])
    const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255
    return luminance < 0.45
  } catch {
    return false
  }
}

export function injectXArticleStudioStyles(doc: Document = document): void {
  if (doc.getElementById(STUDIO_STYLE_ID)) return
  const style = doc.createElement('style')
  style.id = STUDIO_STYLE_ID
  style.textContent = `
    .${ENTRY_BAR_CLASS} {
      display: flex;
      align-items: center;
      justify-content: flex-start;
      margin: 4px 0 8px;
      padding: 0;
      background: transparent;
      border: none;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
      box-sizing: border-box;
    }
    .${ENTRY_BAR_CLASS}-btn {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      flex-shrink: 0;
      padding: 4px 10px;
      border-radius: 9999px;
      border: 1px solid rgba(15, 20, 25, 0.14);
      background: transparent;
      color: #536471;
      font-size: 12px;
      font-weight: 400;
      line-height: 1.4;
      cursor: pointer;
      transition: background-color 0.15s ease, color 0.15s ease, border-color 0.15s ease;
    }
    .${ENTRY_BAR_CLASS}-btn:hover {
      background: rgba(15, 20, 25, 0.05);
      border-color: rgba(15, 20, 25, 0.24);
      color: #0F1419;
    }
    .${ENTRY_BAR_CLASS}-btn:focus-visible {
      outline: 2px solid ${accentAlpha(0.55)};
      outline-offset: 2px;
    }
    .${ENTRY_BAR_CLASS}[data-theme="dark"] .${ENTRY_BAR_CLASS}-btn {
      border-color: rgba(239, 243, 244, 0.16);
      color: #71767B;
    }
    .${ENTRY_BAR_CLASS}[data-theme="dark"] .${ENTRY_BAR_CLASS}-btn:hover {
      background: rgba(239, 243, 244, 0.08);
      border-color: rgba(239, 243, 244, 0.28);
      color: #E7E9EA;
    }
    .${ENTRY_BAR_CLASS}-icon {
      width: 13px;
      height: 13px;
      flex-shrink: 0;
      opacity: 0.78;
    }

    .dualfeed-article-studio {
      --df-bg: #F8FAFC;
      --df-surface: #FFFFFF;
      --df-surface-subtle: #F1F5F9;
      --df-border: #E2E8F0;
      --df-border-strong: #CBD5E1;
      --df-text-primary: #0F172A;
      --df-text-secondary: #475569;
      --df-text-muted: #64748B;
      --df-accent: ${ACCENT};
      --df-on-accent: ${ACCENT_TEXT};
      --df-accent-soft: ${accentAlpha(0.14)};
      --df-accent-text: ${ACCENT};
      --df-danger-bg: #FEF2F2;
      --df-danger-border: #FECACA;
      --df-danger-text: #B91C1C;
      --df-shadow-sm: 0 1px 2px rgba(15, 23, 42, 0.06);

      position: fixed;
      inset: 0;
      z-index: 2147483646;
      display: flex;
      flex-direction: column;
      background: var(--df-bg);
      color: var(--df-text-primary);
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
      box-sizing: border-box;
      -webkit-font-smoothing: antialiased;
    }
    .dualfeed-article-studio[data-theme="dark"] {
      --df-bg: #0B1120;
      --df-surface: #111827;
      --df-surface-subtle: #1E293B;
      --df-border: #1F2937;
      --df-border-strong: #334155;
      --df-text-primary: #F1F5F9;
      --df-text-secondary: #CBD5E1;
      --df-text-muted: #94A3B8;
      --df-accent: ${ACCENT};
      --df-on-accent: ${ACCENT_TEXT};
      --df-accent-soft: ${accentAlpha(0.18)};
      --df-accent-text: ${ACCENT};
      --df-danger-bg: rgba(127, 29, 29, 0.25);
      --df-danger-border: rgba(248, 113, 113, 0.35);
      --df-danger-text: #FCA5A5;
      --df-shadow-sm: 0 1px 2px rgba(0, 0, 0, 0.35);
    }
    .dualfeed-article-studio * {
      box-sizing: border-box;
    }

    .df-studio-header {
      flex-shrink: 0;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      min-height: 60px;
      padding: 8px 24px;
      background: var(--df-surface);
      border-bottom: 1px solid var(--df-border);
      box-shadow: var(--df-shadow-sm);
    }
    .df-studio-header-left {
      display: flex;
      align-items: center;
      gap: 12px;
      min-width: 0;
    }
    .df-studio-brand {
      font-size: 16px;
      font-weight: 600;
      color: var(--df-text-primary);
      white-space: nowrap;
    }
    .df-studio-status {
      font-size: 12px;
      font-weight: 400;
      color: var(--df-text-muted);
      padding: 4px 12px;
      border-radius: 9999px;
      background: var(--df-surface-subtle);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      max-width: 320px;
    }
    .df-studio-header-right {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
      justify-content: flex-end;
    }

    .df-segmented {
      display: inline-flex;
      padding: 2px;
      border-radius: 8px;
      background: var(--df-surface-subtle);
      border: 1px solid var(--df-border);
    }
    .df-segmented-btn {
      padding: 6px 12px;
      border: none;
      border-radius: 6px;
      background: transparent;
      color: var(--df-text-secondary);
      font-size: 13px;
      font-weight: 400;
      cursor: pointer;
      transition: background-color 0.15s ease, color 0.15s ease;
    }
    .df-segmented-btn[data-active="true"] {
      background: var(--df-surface);
      color: var(--df-text-primary);
      font-weight: 600;
      box-shadow: var(--df-shadow-sm);
    }

    .df-btn-primary {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 8px 16px;
      border-radius: 8px;
      border: none;
      background: var(--df-accent);
      color: var(--df-on-accent);
      font-size: 14px;
      font-weight: 600;
      line-height: 1.25;
      cursor: pointer;
      transition: filter 0.15s ease;
    }
    .df-btn-primary:hover {
      filter: brightness(0.92);
    }
    .df-btn-secondary {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 8px 12px;
      border-radius: 8px;
      border: 1px solid var(--df-border-strong);
      background: var(--df-surface);
      color: var(--df-text-primary);
      font-size: 14px;
      font-weight: 400;
      line-height: 1.25;
      cursor: pointer;
      transition: background-color 0.15s ease, border-color 0.15s ease;
    }
    .df-btn-secondary:hover {
      background: var(--df-surface-subtle);
    }
    .df-btn-tertiary {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 8px 12px;
      border-radius: 8px;
      border: none;
      background: transparent;
      color: var(--df-text-secondary);
      font-size: 14px;
      font-weight: 400;
      line-height: 1.25;
      cursor: pointer;
      transition: background-color 0.15s ease, color 0.15s ease;
    }
    .df-btn-tertiary:hover {
      background: var(--df-surface-subtle);
      color: var(--df-text-primary);
    }

    .df-studio-scroll {
      flex: 1;
      overflow-y: auto;
      padding: 24px 24px 72px;
    }
    .df-studio-container {
      max-width: 1320px;
      margin: 0 auto;
    }

    .df-meta-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 12px;
      margin-bottom: 20px;
      padding: 12px 16px;
      border-radius: 12px;
      background: var(--df-surface);
      border: 1px solid var(--df-border);
      font-size: 14px;
      color: var(--df-text-secondary);
    }
    .df-meta-author {
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .df-meta-author strong {
      color: var(--df-text-primary);
      font-weight: 600;
    }
    .df-meta-link {
      color: var(--df-accent-text);
      text-decoration: none;
      font-size: 13px;
    }
    .df-meta-link:hover {
      text-decoration: underline;
    }

    .df-cover-wrap {
      margin-bottom: 24px;
      text-align: center;
    }
    .df-cover-img {
      max-width: 100%;
      max-height: 300px;
      border-radius: 12px;
      border: 1px solid var(--df-border);
      object-fit: cover;
    }

    .df-dual-panes {
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
      gap: 24px;
      align-items: start;
    }
    .df-article-pane {
      background: var(--df-surface);
      border: 1px solid var(--df-border);
      border-radius: 12px;
      padding: 28px 32px 44px;
      box-shadow: var(--df-shadow-sm);
      min-width: 0;
    }
    .df-pane-head {
      margin-bottom: 24px;
      padding-bottom: 12px;
      border-bottom: 1px solid var(--df-border);
      font-size: 12px;
      font-weight: 600;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      color: var(--df-text-muted);
    }
    .df-pane-body {
      display: flex;
      flex-direction: column;
      gap: 12px;
    }

    .df-source-block {
      min-width: 0;
      color: var(--df-text-primary);
      white-space: pre-wrap;
      word-break: break-word;
      padding: 4px 8px;
      margin: 0 -8px;
      border-radius: 8px;
      transition: background-color 0.15s ease;
    }
    .df-target-block {
      position: relative;
      min-width: 0;
      display: flex;
      flex-direction: column;
      padding: 4px 8px;
      margin: 0 -8px;
      border-radius: 8px;
      transition: background-color 0.15s ease;
    }
    .df-source-block.is-linked-active,
    .df-target-block.is-linked-active {
      background: var(--df-accent-soft);
    }
    .df-source-block[data-block-type="title"],
    .df-target-block[data-block-type="title"] {
      margin-bottom: 12px;
    }
    .df-source-block[data-block-type="h1"],
    .df-source-block[data-block-type="h2"],
    .df-target-block[data-block-type="h1"],
    .df-target-block[data-block-type="h2"] {
      margin-top: 16px;
      margin-bottom: -4px;
    }
    .df-source-block[data-block-type="h3"],
    .df-target-block[data-block-type="h3"] {
      margin-top: 12px;
      margin-bottom: -4px;
    }

    .df-block-title {
      font-size: 26px;
      font-weight: 600;
      line-height: 1.28;
      letter-spacing: -0.015em;
    }
    .df-block-h1,
    .df-block-h2 {
      font-size: 20px;
      font-weight: 600;
      line-height: 1.35;
    }
    .df-block-h3 {
      font-size: 18px;
      font-weight: 600;
      line-height: 1.4;
    }
    .df-block-paragraph,
    .df-block-list-item {
      font-size: 16px;
      font-weight: 400;
      line-height: 1.75;
    }
    .df-block-quote {
      font-size: 16px;
      font-weight: 400;
      line-height: 1.75;
      padding-left: 16px;
      border-left: 3px solid var(--df-accent);
      color: var(--df-text-secondary);
    }

    .df-editor-textarea {
      width: 100%;
      min-height: 28px;
      padding: 4px 8px;
      margin: -4px -8px;
      border: 1px solid transparent;
      border-radius: 6px;
      background: transparent;
      color: var(--df-text-primary);
      font-family: inherit;
      resize: none;
      overflow: hidden;
      outline: none;
      transition: border-color 0.15s ease, background-color 0.15s ease;
    }
    .df-editor-textarea:focus {
      border-color: var(--df-accent);
      background: var(--df-surface);
      box-shadow: 0 0 0 3px var(--df-accent-soft);
    }
    .df-editor-textarea.df-block-quote {
      border-left: 3px solid var(--df-accent);
      padding-left: 16px;
    }
    .df-list-row {
      display: flex;
      align-items: baseline;
      gap: 6px;
      width: 100%;
      min-width: 0;
    }
    .df-list-prefix {
      flex-shrink: 0;
      color: var(--df-text-secondary);
      font-size: 16px;
      font-weight: 400;
      line-height: 1.75;
      user-select: none;
    }
    .df-list-row .df-editor-textarea {
      flex: 1;
      min-width: 0;
      width: auto;
    }

    .df-row-tools {
      position: absolute;
      top: -28px;
      right: 4px;
      display: flex;
      align-items: center;
      gap: 4px;
      padding: 2px 6px;
      border-radius: 6px;
      background: var(--df-surface);
      border: 1px solid var(--df-border);
      box-shadow: var(--df-shadow-sm);
      opacity: 0;
      pointer-events: none;
      transition: opacity 0.15s ease;
      z-index: 3;
    }
    .df-target-block:hover .df-row-tools,
    .df-target-block:focus-within .df-row-tools {
      opacity: 1;
      pointer-events: auto;
    }
    .df-edited-badge {
      font-size: 12px;
      font-weight: 600;
      color: var(--df-accent-text);
      background: var(--df-accent-soft);
      padding: 2px 8px;
      border-radius: 9999px;
    }
    .df-mini-btn {
      border: none;
      background: transparent;
      color: var(--df-text-muted);
      font-size: 12px;
      font-weight: 400;
      padding: 2px 6px;
      border-radius: 4px;
      cursor: pointer;
    }
    .df-mini-btn:hover {
      background: var(--df-surface-subtle);
      color: var(--df-text-primary);
    }

    .df-loading-placeholder {
      font-size: 14px;
      color: var(--df-text-muted);
      padding: 4px 0;
    }
    .df-error-box {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 8px 12px;
      border-radius: 8px;
      background: var(--df-danger-bg);
      border: 1px solid var(--df-danger-border);
      color: var(--df-danger-text);
      font-size: 13px;
    }

    .df-media-block {
      margin: 8px 0;
    }
    .df-code-pre {
      margin: 0;
      padding: 16px;
      border-radius: 8px;
      background: var(--df-surface-subtle);
      color: var(--df-text-primary);
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 13px;
      line-height: 1.6;
      overflow-x: auto;
      white-space: pre;
    }
    .df-inline-img {
      display: block;
      max-width: 100%;
      max-height: 360px;
      margin: 0 auto;
      border-radius: 8px;
    }

    .df-empty-state {
      max-width: 480px;
      margin: 64px auto;
      padding: 32px;
      text-align: center;
      border-radius: 12px;
      background: var(--df-surface);
      border: 1px solid var(--df-border);
    }
    .df-empty-title {
      font-size: 18px;
      font-weight: 600;
      margin: 0 0 8px;
      color: var(--df-text-primary);
    }
    .df-empty-desc {
      font-size: 14px;
      line-height: 1.6;
      margin: 0 0 20px;
      color: var(--df-text-secondary);
    }

    @media (max-width: 900px) {
      .df-studio-header {
        padding: 12px 16px;
      }
      .df-studio-scroll {
        padding: 12px 12px 48px;
      }
      .df-dual-panes {
        grid-template-columns: minmax(0, 1fr);
        gap: 16px;
      }
      .df-article-pane {
        padding: 20px 16px 28px;
      }
    }
  `
  ;(doc.head || doc.documentElement).appendChild(style)
}

function autoSizeTextarea(textarea: HTMLTextAreaElement): void {
  textarea.style.height = 'auto'
  const nextHeight = Math.max(textarea.scrollHeight, 28)
  textarea.style.height = `${nextHeight}px`
}

function triggerMarkdownDownload(filename: string, content: string): void {
  const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.style.display = 'none'
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text)
      return true
    } catch {
      // 降级
    }
  }
  try {
    const ta = document.createElement('textarea')
    ta.value = text
    ta.style.position = 'fixed'
    ta.style.opacity = '0'
    document.body.appendChild(ta)
    ta.select()
    const ok = document.execCommand('copy')
    ta.remove()
    return ok
  } catch {
    return false
  }
}

export class XArticleStudioOverlay {
  private article: XArticleDocument
  private onCloseCallback: () => void
  private targetLang: string
  private overlayEl: HTMLDivElement | null = null
  private statusEl: HTMLSpanElement | null = null
  private exportMode: XArticleExportMode = 'translation-only'
  private isDark: boolean
  private previousBodyOverflow = ''
  private keydownListener: ((e: KeyboardEvent) => void) | null = null

  private titleState: BlockRuntimeState
  private blockStates = new Map<string, BlockRuntimeState>()
  private sourceNodes = new Map<string, HTMLElement>()
  private targetNodes = new Map<string, HTMLElement>()

  private saveTimer: ReturnType<typeof setTimeout> | null = null
  private detachObserver: MutationObserver | null = null
  private activeRunId = 0
  private isDestroyed = false

  constructor(article: XArticleDocument, onClose: () => void, targetLang: string = 'zh-CN') {
    this.article = article
    this.onCloseCallback = onClose
    this.targetLang = targetLang
    this.isDark = detectPageDarkTheme()

    this.titleState = {
      text: article.titleTranslatable ? '' : article.title,
      aiText: article.titleTranslatable ? '' : article.title,
      edited: false,
      status: article.titleTranslatable ? 'idle' : 'done',
    }

    for (const block of article.blocks) {
      this.blockStates.set(block.id, {
        text: block.translatable ? '' : block.text,
        aiText: block.translatable ? '' : block.text,
        edited: false,
        status: block.translatable ? 'idle' : 'done',
      })
    }
  }

  async open(): Promise<void> {
    injectXArticleStudioStyles(document)

    const existing = document.getElementById(STUDIO_OVERLAY_ID)
    if (existing) {
      existing.remove()
    }

    this.previousBodyOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    await this.restoreDraftIfAvailable()

    this.mountOverlay()
    this.bindEscClose()

    void this.translateMissingBlocks(false)
  }

  private async restoreDraftIfAvailable(): Promise<void> {
    try {
      const draft = await TranslateExtensionClient.getArticleDraft(this.article.articleId)
      if (!draft) return
      if (draft.targetLang && draft.targetLang !== this.targetLang) return

      if (draft.translatedTitle && (!draft.title || draft.title === this.article.title)) {
        const usableTitle = Boolean(draft.titleEdited)
          || !this.article.titleTranslatable
          || isUsableTranslation(this.article.title, draft.translatedTitle, this.targetLang)
        if (usableTitle) {
          this.titleState.text = draft.translatedTitle
          this.titleState.aiText = draft.aiTranslatedTitle || draft.translatedTitle
          this.titleState.edited = Boolean(draft.titleEdited)
          this.titleState.status = 'done'
        }
      }

      for (const block of this.article.blocks) {
        const entry = draft.translations?.[block.id]
        if (entry && entry.sourceHash === block.sourceHash && entry.text) {
          const usable = Boolean(entry.edited)
            || !block.translatable
            || isUsableTranslation(block.text, entry.text, this.targetLang)
          if (!usable) continue
          this.blockStates.set(block.id, {
            text: entry.text,
            aiText: entry.aiText || entry.text,
            edited: Boolean(entry.edited),
            status: 'done',
          })
        }
      }
    } catch {
      // 读取草稿失败不阻塞打开
    }
  }

  private mountOverlay(): void {
    const overlay = document.createElement('div')
    overlay.id = STUDIO_OVERLAY_ID
    overlay.className = 'dualfeed-article-studio'
    overlay.setAttribute('data-theme', this.isDark ? 'dark' : 'light')
    overlay.setAttribute('role', 'dialog')
    overlay.setAttribute('aria-modal', 'true')
    overlay.setAttribute('aria-label', 'X 长文左右对照翻译')

    const header = document.createElement('header')
    header.className = 'df-studio-header'

    const headerLeft = document.createElement('div')
    headerLeft.className = 'df-studio-header-left'

    const brand = document.createElement('span')
    brand.className = 'df-studio-brand'
    brand.textContent = 'X 长文对照'

    const statusBadge = document.createElement('span')
    statusBadge.className = 'df-studio-status'
    statusBadge.textContent = '准备就绪'
    this.statusEl = statusBadge

    headerLeft.appendChild(brand)
    headerLeft.appendChild(statusBadge)

    const headerRight = document.createElement('div')
    headerRight.className = 'df-studio-header-right'

    const retranslateBtn = document.createElement('button')
    retranslateBtn.type = 'button'
    retranslateBtn.className = 'df-btn-tertiary'
    retranslateBtn.textContent = '重译全文'
    retranslateBtn.onclick = () => {
      if (this.hasManualEdits()) {
        const confirmed = window.confirm('当前有手动修改的译文，重译全文将覆盖已修改内容，是否继续？')
        if (!confirmed) return
      }
      void this.translateMissingBlocks(true)
    }

    const themeBtn = document.createElement('button')
    themeBtn.type = 'button'
    themeBtn.className = 'df-btn-tertiary'
    themeBtn.textContent = this.isDark ? '浅色' : '深色'
    themeBtn.onclick = () => {
      this.isDark = !this.isDark
      overlay.setAttribute('data-theme', this.isDark ? 'dark' : 'light')
      themeBtn.textContent = this.isDark ? '浅色' : '深色'
    }

    const segmented = document.createElement('div')
    segmented.className = 'df-segmented'
    segmented.setAttribute('role', 'group')
    segmented.setAttribute('aria-label', '导出模式')

    const onlyBtn = document.createElement('button')
    onlyBtn.type = 'button'
    onlyBtn.className = 'df-segmented-btn'
    onlyBtn.textContent = '仅译文'
    onlyBtn.setAttribute('data-active', 'true')

    const bilingualBtn = document.createElement('button')
    bilingualBtn.type = 'button'
    bilingualBtn.className = 'df-segmented-btn'
    bilingualBtn.textContent = '双语对照'
    bilingualBtn.setAttribute('data-active', 'false')

    const updateMode = (mode: XArticleExportMode) => {
      this.exportMode = mode
      onlyBtn.setAttribute('data-active', mode === 'translation-only' ? 'true' : 'false')
      bilingualBtn.setAttribute('data-active', mode === 'bilingual' ? 'true' : 'false')
    }
    onlyBtn.onclick = () => updateMode('translation-only')
    bilingualBtn.onclick = () => updateMode('bilingual')
    segmented.appendChild(onlyBtn)
    segmented.appendChild(bilingualBtn)

    const copyBtn = document.createElement('button')
    copyBtn.type = 'button'
    copyBtn.className = 'df-btn-secondary'
    copyBtn.textContent = '复制全文'
    copyBtn.onclick = async () => {
      const markdown = this.buildCurrentMarkdown()
      const ok = await copyTextToClipboard(markdown)
      if (ok) {
        const originalLabel = copyBtn.textContent
        copyBtn.textContent = '已复制'
        setTimeout(() => {
          copyBtn.textContent = originalLabel
        }, 1600)
        showTranslationToast('已复制 Markdown 到剪贴板', 'success', 1800)
      } else {
        showTranslationToast('复制失败，请检查剪贴板权限', 'error', 2200)
      }
    }

    const downloadBtn = document.createElement('button')
    downloadBtn.type = 'button'
    downloadBtn.className = 'df-btn-primary'
    downloadBtn.textContent = '下载 .md'
    downloadBtn.onclick = () => {
      const markdown = this.buildCurrentMarkdown()
      const titleForFile = this.titleState.text.trim() || this.article.title
      const filename = buildXArticleFilename(titleForFile, this.exportMode)
      triggerMarkdownDownload(filename, markdown)
      showTranslationToast(`已下载 ${filename}`, 'success', 2200)
    }

    const closeBtn = document.createElement('button')
    closeBtn.type = 'button'
    closeBtn.className = 'df-btn-tertiary'
    closeBtn.textContent = '关闭'
    closeBtn.setAttribute('aria-label', '关闭对照视图')
    closeBtn.onclick = () => this.close()

    headerRight.appendChild(retranslateBtn)
    headerRight.appendChild(themeBtn)
    headerRight.appendChild(segmented)
    headerRight.appendChild(copyBtn)
    headerRight.appendChild(downloadBtn)
    headerRight.appendChild(closeBtn)

    header.appendChild(headerLeft)
    header.appendChild(headerRight)
    overlay.appendChild(header)

    const scrollArea = document.createElement('div')
    scrollArea.className = 'df-studio-scroll'

    const container = document.createElement('div')
    container.className = 'df-studio-container'

    if (this.article.authorName || this.article.authorHandle || this.article.url) {
      const metaBar = document.createElement('div')
      metaBar.className = 'df-meta-bar'

      const authorWrap = document.createElement('div')
      authorWrap.className = 'df-meta-author'
      if (this.article.authorName) {
        const strong = document.createElement('strong')
        strong.textContent = this.article.authorName
        authorWrap.appendChild(strong)
      }
      if (this.article.authorHandle) {
        const handleSpan = document.createElement('span')
        handleSpan.textContent = this.article.authorHandle
        authorWrap.appendChild(handleSpan)
      }
      metaBar.appendChild(authorWrap)

      if (this.article.url) {
        const link = document.createElement('a')
        link.className = 'df-meta-link'
        link.href = this.article.url
        link.target = '_blank'
        link.rel = 'noopener noreferrer'
        link.textContent = '查看 X 原文'
        metaBar.appendChild(link)
      }

      container.appendChild(metaBar)
    }

    if (this.article.coverImageUrl) {
      const coverWrap = document.createElement('div')
      coverWrap.className = 'df-cover-wrap'
      const img = document.createElement('img')
      img.className = 'df-cover-img'
      img.src = this.article.coverImageUrl
      img.alt = this.article.title || ''
      coverWrap.appendChild(img)
      container.appendChild(coverWrap)
    }

    if (!this.article.title && this.article.blocks.length === 0) {
      const empty = document.createElement('div')
      empty.className = 'df-empty-state'
      empty.innerHTML = `
        <h2 class="df-empty-title">暂未提取到长文正文</h2>
        <p class="df-empty-desc">X 长文可能仍在加载中。请返回页面确认正文已完整显示后，再次点击「左右对照翻译」。</p>
      `
      const backBtn = document.createElement('button')
      backBtn.type = 'button'
      backBtn.className = 'df-btn-primary'
      backBtn.textContent = '返回原页面'
      backBtn.onclick = () => this.close()
      empty.appendChild(backBtn)
      container.appendChild(empty)
    } else {
      const dualPanes = document.createElement('div')
      dualPanes.className = 'df-dual-panes'

      const sourcePane = document.createElement('article')
      sourcePane.className = 'df-article-pane df-pane-source'
      const sourceHead = document.createElement('div')
      sourceHead.className = 'df-pane-head'
      sourceHead.textContent = '原文'
      const sourceBody = document.createElement('div')
      sourceBody.className = 'df-pane-body'
      sourcePane.appendChild(sourceHead)
      sourcePane.appendChild(sourceBody)

      const targetPane = document.createElement('article')
      targetPane.className = 'df-article-pane df-pane-target'
      const targetHead = document.createElement('div')
      targetHead.className = 'df-pane-head'
      targetHead.textContent = '译文（点击任意段落即可修改，自动保存）'
      const targetBody = document.createElement('div')
      targetBody.className = 'df-pane-body'
      targetPane.appendChild(targetHead)
      targetPane.appendChild(targetBody)

      if (this.article.title) {
        const { sourceEl, targetEl } = this.createLinkedPair(
          '__title__',
          'title',
          this.article.title,
          this.titleState,
        )
        sourceBody.appendChild(sourceEl)
        targetBody.appendChild(targetEl)
      }

      for (const block of this.article.blocks) {
        if (block.type === 'code') {
          sourceBody.appendChild(this.createCodeBlock(block))
          targetBody.appendChild(this.createCodeBlock(block))
          continue
        }
        if (block.type === 'image') {
          sourceBody.appendChild(this.createImageBlock(block))
          targetBody.appendChild(this.createImageBlock(block))
          continue
        }
        const state = this.blockStates.get(block.id)!
        const { sourceEl, targetEl } = this.createLinkedPair(
          block.id,
          block.type,
          block.text,
          state,
          block.listPrefix,
        )
        sourceBody.appendChild(sourceEl)
        targetBody.appendChild(targetEl)
      }

      dualPanes.appendChild(sourcePane)
      dualPanes.appendChild(targetPane)
      container.appendChild(dualPanes)
    }

    scrollArea.appendChild(container)
    overlay.appendChild(scrollArea)

    document.body.appendChild(overlay)
    this.overlayEl = overlay
    this.watchOverlayDetach()

    requestAnimationFrame(() => {
      overlay.querySelectorAll<HTMLTextAreaElement>('.df-editor-textarea').forEach(autoSizeTextarea)
    })
    this.refreshStatusBadge()
  }

  private createCodeBlock(block: XArticleBlock): HTMLElement {
    const wrap = document.createElement('div')
    wrap.className = 'df-media-block'
    const pre = document.createElement('pre')
    pre.className = 'df-code-pre'
    pre.textContent = block.text
    wrap.appendChild(pre)
    return wrap
  }

  private createImageBlock(block: XArticleBlock): HTMLElement {
    const wrap = document.createElement('div')
    wrap.className = 'df-media-block'
    const img = document.createElement('img')
    img.className = 'df-inline-img'
    img.src = block.imageUrl || ''
    img.alt = block.imageAlt || ''
    wrap.appendChild(img)
    return wrap
  }

  private setLinkedHighlight(key: string, active: boolean): void {
    const sourceEl = this.sourceNodes.get(key)
    const targetEl = this.targetNodes.get(key)
    sourceEl?.classList.toggle('is-linked-active', active)
    targetEl?.classList.toggle('is-linked-active', active)
  }

  private createLinkedPair(
    key: string,
    blockType: 'title' | XArticleBlock['type'],
    sourceText: string,
    state: BlockRuntimeState,
    listPrefix?: string,
  ): { sourceEl: HTMLElement; targetEl: HTMLElement } {
    const sourceEl = document.createElement('div')
    sourceEl.className = `df-source-block df-block-${blockType}`
    sourceEl.setAttribute('data-block-key', key)
    sourceEl.setAttribute('data-block-type', blockType)
    sourceEl.textContent = listPrefix ? `${listPrefix}${sourceText}` : sourceText

    const targetEl = document.createElement('div')
    targetEl.className = 'df-target-block'
    targetEl.setAttribute('data-block-key', key)
    targetEl.setAttribute('data-block-type', blockType)
    this.renderTargetColumn(targetEl, key, blockType, sourceText, state, listPrefix)

    sourceEl.addEventListener('mouseenter', () => this.setLinkedHighlight(key, true))
    sourceEl.addEventListener('mouseleave', () => this.setLinkedHighlight(key, false))
    targetEl.addEventListener('mouseenter', () => this.setLinkedHighlight(key, true))
    targetEl.addEventListener('mouseleave', () => this.setLinkedHighlight(key, false))
    targetEl.addEventListener('focusin', () => this.setLinkedHighlight(key, true))
    targetEl.addEventListener('focusout', () => this.setLinkedHighlight(key, false))

    this.sourceNodes.set(key, sourceEl)
    this.targetNodes.set(key, targetEl)

    return { sourceEl, targetEl }
  }

  private renderTargetColumn(
    rightCol: HTMLElement,
    key: string,
    blockType: 'title' | XArticleBlock['type'],
    sourceText: string,
    state: BlockRuntimeState,
    listPrefix?: string,
  ): void {
    rightCol.innerHTML = ''

    if (state.status === 'loading') {
      const loading = document.createElement('div')
      loading.className = 'df-loading-placeholder'
      loading.textContent = listPrefix ? `${listPrefix}正在翻译...` : '正在翻译...'
      rightCol.appendChild(loading)
      return
    }

    if (state.status === 'error') {
      const errBox = document.createElement('div')
      errBox.className = 'df-error-box'
      const msg = document.createElement('span')
      msg.textContent = `翻译失败：${state.error || '请重试'}`
      const retry = document.createElement('button')
      retry.type = 'button'
      retry.className = 'df-btn-secondary'
      retry.textContent = '重试'
      retry.onclick = () => {
        void this.retranslateSingle(key, sourceText, blockType)
      }
      errBox.appendChild(msg)
      errBox.appendChild(retry)
      rightCol.appendChild(errBox)
      return
    }

    const textarea = document.createElement('textarea')
    textarea.className = `df-editor-textarea df-block-${blockType}`
    textarea.value = state.text || (state.status === 'idle' ? '' : sourceText)
    textarea.placeholder = '点击输入或修改译文...'
    textarea.rows = 1
    textarea.setAttribute('aria-label', key === '__title__' ? '译文标题' : `段落 ${key} 译文`)

    textarea.addEventListener('input', () => {
      autoSizeTextarea(textarea)
      state.text = textarea.value
      state.edited = state.text.trim() !== state.aiText.trim()
      this.scheduleSaveDraft()
      this.refreshRowTools(tools, key, blockType, sourceText, state, textarea)
      this.refreshStatusBadge()
    })

    const tools = document.createElement('div')
    tools.className = 'df-row-tools'
    this.refreshRowTools(tools, key, blockType, sourceText, state, textarea)

    if (listPrefix) {
      const listRow = document.createElement('div')
      listRow.className = 'df-list-row'
      const prefixEl = document.createElement('span')
      prefixEl.className = 'df-list-prefix'
      prefixEl.textContent = listPrefix.trim()
      listRow.appendChild(prefixEl)
      listRow.appendChild(textarea)
      rightCol.appendChild(listRow)
    } else {
      rightCol.appendChild(textarea)
    }
    rightCol.appendChild(tools)

    requestAnimationFrame(() => autoSizeTextarea(textarea))
  }

  private refreshRowTools(
    tools: HTMLElement,
    key: string,
    blockType: 'title' | XArticleBlock['type'],
    sourceText: string,
    state: BlockRuntimeState,
    textarea: HTMLTextAreaElement,
  ): void {
    tools.innerHTML = ''

    if (state.edited) {
      const badge = document.createElement('span')
      badge.className = 'df-edited-badge'
      badge.textContent = '已修改'
      tools.appendChild(badge)

      if (state.aiText) {
        const revertBtn = document.createElement('button')
        revertBtn.type = 'button'
        revertBtn.className = 'df-mini-btn'
        revertBtn.textContent = '还原译文'
        revertBtn.onclick = () => {
          state.text = state.aiText
          state.edited = false
          textarea.value = state.aiText
          autoSizeTextarea(textarea)
          this.scheduleSaveDraft()
          this.refreshRowTools(tools, key, blockType, sourceText, state, textarea)
          this.refreshStatusBadge()
        }
        tools.appendChild(revertBtn)
      }
    }

    const retranslateBtn = document.createElement('button')
    retranslateBtn.type = 'button'
    retranslateBtn.className = 'df-mini-btn'
    retranslateBtn.textContent = '重译'
    retranslateBtn.onclick = () => {
      void this.retranslateSingle(key, sourceText, blockType)
    }
    tools.appendChild(retranslateBtn)
  }

  private updateRowUI(key: string): void {
    const targetEl = this.targetNodes.get(key)
    if (!targetEl) return

    if (key === '__title__') {
      this.renderTargetColumn(targetEl, '__title__', 'title', this.article.title, this.titleState)
      return
    }

    const block = this.article.blocks.find((item) => item.id === key)
    const state = this.blockStates.get(key)
    if (!block || !state) return
    this.renderTargetColumn(targetEl, block.id, block.type, block.text, state, block.listPrefix)
  }

  private async retranslateSingle(
    key: string,
    sourceText: string,
    _blockType: 'title' | XArticleBlock['type'],
  ): Promise<void> {
    const state = key === '__title__' ? this.titleState : this.blockStates.get(key)
    if (!state) return

    state.status = 'loading'
    state.error = undefined
    this.updateRowUI(key)
    this.refreshStatusBadge()

    try {
      const { translations } = await TranslateExtensionClient.translateBatchText(
        [sourceText],
        true,
        { targetLang: this.targetLang },
      )
      if (this.isDestroyed) return
      const translated = (translations[0] || '').trim()
      if (!isUsableTranslation(sourceText, translated, this.targetLang)) {
        state.status = 'error'
        state.error = '模型未返回有效译文，请重试'
      } else {
        state.text = translated
        state.aiText = translated
        state.edited = false
        state.status = 'done'
        this.scheduleSaveDraft()
      }
      this.updateRowUI(key)
      this.refreshStatusBadge()
    } catch (err) {
      if (this.isDestroyed) return
      state.status = 'error'
      state.error = err instanceof Error ? err.message : String(err)
      this.updateRowUI(key)
      this.refreshStatusBadge()
    }
  }

  private async translateMissingBlocks(forceAll: boolean): Promise<void> {
    const runId = ++this.activeRunId
    const tasks: Array<{ key: string; text: string; state: BlockRuntimeState }> = []

    if (this.article.title && this.article.titleTranslatable) {
      if (forceAll || !this.titleState.text.trim()) {
        tasks.push({ key: '__title__', text: this.article.title, state: this.titleState })
      }
    }

    for (const block of this.article.blocks) {
      if (!block.translatable) continue
      const state = this.blockStates.get(block.id)
      if (!state) continue
      if (forceAll || !state.text.trim()) {
        tasks.push({ key: block.id, text: block.text, state })
      }
    }

    if (tasks.length === 0) {
      this.refreshStatusBadge()
      return
    }

    for (const task of tasks) {
      task.state.status = 'loading'
      task.state.error = undefined
      this.updateRowUI(task.key)
    }
    this.refreshStatusBadge()

    const BATCH_SIZE = 5
    const CONCURRENCY = 2
    let cursor = 0

    const worker = async () => {
      while (cursor < tasks.length) {
        if (this.isDestroyed || runId !== this.activeRunId) return
        const start = cursor
        cursor += BATCH_SIZE
        const batch = tasks.slice(start, start + BATCH_SIZE)

        try {
          const { translations } = await TranslateExtensionClient.translateBatchText(
            batch.map((item) => item.text),
            forceAll,
            { targetLang: this.targetLang },
          )
          if (this.isDestroyed || runId !== this.activeRunId) return

          batch.forEach((item, index) => {
            const translated = (translations[index] || '').trim()
            if (!isUsableTranslation(item.text, translated, this.targetLang)) {
              item.state.status = 'error'
              item.state.error = '模型未返回有效译文，请重试'
            } else {
              item.state.text = translated
              item.state.aiText = translated
              item.state.edited = false
              item.state.status = 'done'
            }
            this.updateRowUI(item.key)
          })
          this.scheduleSaveDraft()
        } catch (err) {
          if (this.isDestroyed || runId !== this.activeRunId) return
          const message = err instanceof Error ? err.message : String(err)
          batch.forEach((item) => {
            item.state.status = 'error'
            item.state.error = message
            this.updateRowUI(item.key)
          })
        }
        this.refreshStatusBadge()
      }
    }

    await Promise.all(
      Array.from({ length: Math.min(CONCURRENCY, Math.ceil(tasks.length / BATCH_SIZE)) }, worker),
    )
    this.refreshStatusBadge()
  }

  private hasManualEdits(): boolean {
    if (this.titleState.edited) return true
    for (const state of this.blockStates.values()) {
      if (state.edited) return true
    }
    return false
  }

  private refreshStatusBadge(customMessage?: string): void {
    if (!this.statusEl) return
    if (customMessage) {
      this.statusEl.textContent = customMessage
      return
    }

    const allStates: BlockRuntimeState[] = [
      ...(this.article.titleTranslatable ? [this.titleState] : []),
      ...this.article.blocks
        .filter((block) => block.translatable)
        .map((block) => this.blockStates.get(block.id)!)
        .filter(Boolean),
    ]

    const total = allStates.length
    const loading = allStates.filter((s) => s.status === 'loading').length
    const done = allStates.filter((s) => s.status === 'done').length
    const failed = allStates.filter((s) => s.status === 'error').length
    const editedCount = (this.titleState.edited ? 1 : 0)
      + Array.from(this.blockStates.values()).filter((s) => s.edited).length

    if (loading > 0) {
      this.statusEl.textContent = `正在翻译 ${done} / ${total} 段...`
      return
    }
    if (failed > 0) {
      this.statusEl.textContent = `已译 ${done}/${total} 段，${failed} 段失败`
      return
    }
    if (editedCount > 0) {
      this.statusEl.textContent = `共 ${total} 段 · 已修改 ${editedCount} 处（自动保存）`
      return
    }
    this.statusEl.textContent = total > 0 ? `已译完 ${total} 段` : '正文就绪'
  }

  private scheduleSaveDraft(): void {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer)
    }
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null
      void this.saveDraftNow()
    }, 350)
  }

  private async saveDraftNow(): Promise<void> {
    const translations: Record<string, XArticleDraftEntry> = {}
    for (const block of this.article.blocks) {
      const state = this.blockStates.get(block.id)
      if (state && state.status === 'done' && state.text.trim()) {
        translations[block.id] = {
          sourceHash: block.sourceHash,
          text: state.text,
          aiText: state.aiText,
          edited: state.edited,
        }
      }
    }

    const titleDone = this.titleState.status === 'done'
    const record: XArticleDraftRecord = {
      version: 1,
      articleId: this.article.articleId,
      url: this.article.url,
      title: this.article.title,
      translatedTitle: titleDone ? this.titleState.text : '',
      aiTranslatedTitle: titleDone ? this.titleState.aiText : '',
      titleEdited: titleDone ? this.titleState.edited : false,
      targetLang: this.targetLang,
      authorName: this.article.authorName,
      authorHandle: this.article.authorHandle,
      updatedAt: Date.now(),
      translations,
    }

    try {
      await TranslateExtensionClient.saveArticleDraft(record)
    } catch {
      // ignore
    }
  }

  private buildCurrentMarkdown(): string {
    const blocks: Record<string, string> = {}
    for (const [id, state] of this.blockStates.entries()) {
      blocks[id] = state.text
    }
    return buildXArticleMarkdown(
      this.article,
      {
        translatedTitle: this.titleState.text,
        blocks,
      },
      this.exportMode,
    )
  }

  private watchOverlayDetach(): void {
    if (typeof MutationObserver === 'undefined' || !document.body) return
    this.detachObserver?.disconnect()
    this.detachObserver = new MutationObserver(() => {
      if (this.isDestroyed || !this.overlayEl || this.overlayEl.isConnected || !document.body) return
      document.body.appendChild(this.overlayEl)
      document.body.style.overflow = 'hidden'
    })
    this.detachObserver.observe(document.body, { childList: true })
  }

  private bindEscClose(): void {
    this.keydownListener = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      const active = document.activeElement as HTMLElement | null
      if (active && active.tagName === 'TEXTAREA' && this.overlayEl?.contains(active)) {
        active.blur()
        return
      }
      e.preventDefault()
      e.stopPropagation()
      this.close()
    }
    window.addEventListener('keydown', this.keydownListener, true)
  }

  close(): void {
    if (this.isDestroyed) return
    this.isDestroyed = true
    this.activeRunId += 1

    if (this.detachObserver) {
      this.detachObserver.disconnect()
      this.detachObserver = null
    }

    if (this.saveTimer) {
      clearTimeout(this.saveTimer)
      this.saveTimer = null
      void this.saveDraftNow()
    }

    if (this.keydownListener) {
      window.removeEventListener('keydown', this.keydownListener, true)
      this.keydownListener = null
    }

    document.body.style.overflow = this.previousBodyOverflow
    if (this.overlayEl) {
      this.overlayEl.remove()
      this.overlayEl = null
    }
    this.onCloseCallback()
  }
}

declare global {
  interface Window {
    __X_IMMERSIVE_ARTICLE_MANAGER__?: XArticleManager
  }
}

export class XArticleManager {
  private config: PublicTranslateConfig | null = null
  private observer: MutationObserver | null = null
  private scanTimer: ReturnType<typeof setTimeout> | null = null
  private lastScanAt = 0
  private scanPending = false
  private currentRoot: HTMLElement | null = null
  private currentTargetLang: string | null = null
  private entryBarEl: HTMLDivElement | null = null
  private activeStudio: XArticleStudioOverlay | null = null

  async start(initialConfig?: PublicTranslateConfig): Promise<void> {
    if (typeof window !== 'undefined') {
      if (window.__X_IMMERSIVE_ARTICLE_MANAGER__ && window.__X_IMMERSIVE_ARTICLE_MANAGER__ !== this) {
        window.__X_IMMERSIVE_ARTICLE_MANAGER__.destroy()
      }
      window.__X_IMMERSIVE_ARTICLE_MANAGER__ = this
    }

    injectXArticleStudioStyles(document)

    try {
      this.config = initialConfig ?? await TranslateExtensionClient.getPublicConfig()
    } catch {
      this.config = toPublicTranslateConfig(DEFAULT_TRANSLATE_CONFIG)
    }

    if (!this.config.articleStudioEnabled) {
      return
    }

    this.ensureObserver()
    this.scanForArticle()
  }

  async reloadConfig(nextConfig?: PublicTranslateConfig): Promise<void> {
    try {
      this.config = nextConfig ?? await TranslateExtensionClient.getPublicConfig()
      if (!this.config.articleStudioEnabled) {
        this.activeStudio?.close()
        this.activeStudio = null
        this.removeEntryBar()
        if (this.scanTimer) {
          clearTimeout(this.scanTimer)
          this.scanTimer = null
        }
        this.lastScanAt = 0
        this.scanPending = false
        if (this.observer) {
          this.observer.disconnect()
          this.observer = null
        }
        return
      }
      this.ensureObserver()
      this.scanForArticle()
    } catch {
      // ignore
    }
  }

  private ensureObserver(): void {
    if (this.observer || typeof MutationObserver === 'undefined') return
    this.observer = new MutationObserver((mutations) => {
      const relevant = mutations.some((m) => {
        const el = m.target.nodeType === Node.ELEMENT_NODE ? m.target as Element : m.target.parentElement
        if (!el) return true
        return !el.closest('.dualfeed-article-studio, .dualfeed-article-entry, .xf-jump-replies-btn, .xf-user-followers-badge, .xf-stat-ratio-badge, .xf-toc-container')
      })
      if (!relevant) return

      const now = Date.now()
      const elapsed = now - this.lastScanAt
      if (elapsed >= ARTICLE_SCAN_THROTTLE_MS && !this.scanTimer) {
        this.scanForArticle()
        return
      }
      this.scanPending = true
      if (!this.scanTimer) {
        this.scanTimer = setTimeout(() => {
          this.scanTimer = null
          if (this.scanPending) {
            this.scanPending = false
            this.scanForArticle()
          }
        }, Math.max(0, ARTICLE_SCAN_THROTTLE_MS - elapsed))
      }
    })
    this.observer.observe(document.body || document.documentElement, {
      childList: true,
      subtree: true,
    })
  }

  scanForArticle(): void {
    this.lastScanAt = Date.now()
    if (this.config && !this.config.articleStudioEnabled) {
      this.removeEntryBar()
      return
    }
    const config = this.config ?? toPublicTranslateConfig(DEFAULT_TRANSLATE_CONFIG)
    const effectiveNativeLang = resolveEffectiveNativeLang(config)
    const rawArticle = extractXArticleDocument(document, config.targetLang || 'zh-CN')

    if (!rawArticle || !shouldShowXArticleStudio(rawArticle, effectiveNativeLang)) {
      this.removeEntryBar()
      return
    }

    const studioTargetLang = resolveXArticleStudioTargetLang(rawArticle, config)
    if (
      this.currentRoot === rawArticle.rootElement
      && this.entryBarEl?.isConnected
      && this.currentTargetLang === studioTargetLang
    ) {
      const btnEl = this.entryBarEl.querySelector<HTMLButtonElement>(`.${ENTRY_BAR_CLASS}-btn`)
      if (btnEl) {
        const textCount = rawArticle.blocks.filter((b) => b.type !== 'image').length
        btnEl.title = `共 ${textCount} 段 · 左右对照编辑与导出 Markdown`
      }
      return
    }

    this.removeEntryBar()
    this.currentRoot = rawArticle.rootElement
    this.currentTargetLang = studioTargetLang
    this.mountEntryBar(rawArticle, studioTargetLang)
  }

  private mountEntryBar(article: XArticleDocument, studioTargetLang: string): void {
    const bar = document.createElement('div')
    bar.className = ENTRY_BAR_CLASS
    bar.setAttribute('data-theme', detectPageDarkTheme() ? 'dark' : 'light')

    const textCount = article.blocks.filter((b) => b.type !== 'image').length

    const openBtn = document.createElement('button')
    openBtn.type = 'button'
    openBtn.className = `${ENTRY_BAR_CLASS}-btn`
    openBtn.title = `共 ${textCount} 段 · 左右对照编辑与导出 Markdown`

    const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    icon.setAttribute('class', `${ENTRY_BAR_CLASS}-icon`)
    icon.setAttribute('viewBox', '0 0 16 16')
    icon.setAttribute('fill', 'none')
    icon.setAttribute('stroke', 'currentColor')
    icon.setAttribute('stroke-width', '1.4')
    icon.setAttribute('aria-hidden', 'true')
    icon.innerHTML = '<rect x="1.5" y="2.5" width="13" height="11" rx="2"/><line x1="8" y1="2.5" x2="8" y2="13.5"/>'

    const label = document.createElement('span')
    label.className = `${ENTRY_BAR_CLASS}-label`
    label.textContent = '左右对照'

    openBtn.appendChild(icon)
    openBtn.appendChild(label)
    openBtn.addEventListener('click', (e) => {
      e.preventDefault()
      e.stopPropagation()
      this.openStudio()
    })

    bar.appendChild(openBtn)

    const titleEl = article.rootElement.querySelector<HTMLElement>(
      '[data-testid="twitter-article-title"], [data-testid="articleTitle"], [data-article-part="title"], h1',
    )
    if (titleEl && titleEl.parentElement) {
      titleEl.parentElement.insertBefore(bar, titleEl)
    } else {
      article.rootElement.insertBefore(bar, article.rootElement.firstChild)
    }

    this.entryBarEl = bar

    void TranslateExtensionClient.getArticleDraft(article.articleId)
      .then((draft) => {
        if (
          draft
          && (!draft.targetLang || draft.targetLang === studioTargetLang)
          && this.entryBarEl === bar
        ) {
          label.textContent = '继续对照'
        }
      })
      .catch(() => {
        // ignore
      })
  }

  openStudio(): void {
    if (this.activeStudio) {
      this.activeStudio.close()
    }
    const config = this.config ?? toPublicTranslateConfig(DEFAULT_TRANSLATE_CONFIG)
    const defaultTargetLang = config.targetLang || 'zh-CN'
    const rawArticle = extractXArticleDocument(document, defaultTargetLang)
    if (!rawArticle) {
      showTranslationToast('未检测到 X 长文内容', 'warning', 2200)
      return
    }
    const studioTargetLang = resolveXArticleStudioTargetLang(rawArticle, config)
    const latestArticle = studioTargetLang !== defaultTargetLang
      ? (extractXArticleDocument(document, studioTargetLang) ?? rawArticle)
      : rawArticle
    this.activeStudio = new XArticleStudioOverlay(latestArticle, () => {
      this.activeStudio = null
    }, studioTargetLang)
    void this.activeStudio.open()
  }

  private removeEntryBar(): void {
    if (this.entryBarEl) {
      this.entryBarEl.remove()
      this.entryBarEl = null
    }
    this.currentRoot = null
    this.currentTargetLang = null
  }

  destroy(): void {
    if (typeof window !== 'undefined' && window.__X_IMMERSIVE_ARTICLE_MANAGER__ === this) {
      delete window.__X_IMMERSIVE_ARTICLE_MANAGER__
    }
    if (this.scanTimer) {
      clearTimeout(this.scanTimer)
      this.scanTimer = null
    }
    this.lastScanAt = 0
    this.scanPending = false
    if (this.observer) {
      this.observer.disconnect()
      this.observer = null
    }
    if (this.activeStudio) {
      this.activeStudio.close()
      this.activeStudio = null
    }
    this.removeEntryBar()
  }
}
