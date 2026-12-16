/**
 * 防止 X 页内回复框与回复弹窗的底部工具栏向上滑盖输入框。
 *
 * Refactoring UI 约束说明（Workflow C 布局与层级修复）：
 * - 层级修复（§2.1 / 15-beyond-the-book layering）：取消回复框工具栏的 position: sticky 向上叠盖，
 *   恢复「回复对象 -> AI 总结 -> 输入框 -> 工具栏与回复按钮」从上到下的自然流顺序。
 * - 间距与呼吸感（§3.1 / §3.2）：聚焦展开或打开回复弹窗时，若底栏超出视口，
 *   滚动至距视口底部保留 24px（弹窗内 12px）的呼吸间距，同时确保顶部不越过 64px 顶栏安全区。
 * - 主题与色彩：不覆写任何背景色、边框色与文字色，完全继承 X 浅色/暗蓝/纯黑三套原生主题。
 */
import addStyles, { removeStyles, stylesExist } from '../utilities/addStyles'
import { findComposerEditor, findComposerRoots, queryComposerElements } from '../utilities/composer-roots'

export const REPLY_COMPOSER_VISIBILITY_STYLE_ID = 'replyComposerVisibility'

const WINDOW_HEADER_CLEARANCE = 64
const WINDOW_BOTTOM_MARGIN = 24
const DIALOG_EDGE_MARGIN = 12
const DIALOG_SETTLE_WINDOW_MS = 500

const REPLY_COMPOSER_VISIBILITY_STYLES = `
/* 防止 X 页内回复框与回复弹窗的 sticky 工具栏在视口/弹窗底部向上滑盖输入框 */
[data-testid="primaryColumn"] div:has([data-testid^="tweetTextarea"]) > div:has([data-testid="toolBar"]):not(:has([data-testid^="tweetTextarea"])),
[data-xf-inline-composer="1"] div:has([data-testid="toolBar"]):not(:has([data-testid^="tweetTextarea"])),
[data-xf-reply-composer="1"] div:has([data-testid="toolBar"]):not(:has([data-testid^="tweetTextarea"])) {
  position: relative !important;
  top: auto !important;
  bottom: auto !important;
}
`

interface DialogRevealState {
  openedAt: number
  userInteracted: boolean
  scroller?: HTMLElement | null
}

let listenersAttached = false
let pendingInlineEditors = new WeakSet<HTMLElement>()
let revealedInlineEditors = new WeakSet<HTMLElement>()
let dialogStates = new WeakMap<HTMLElement, DialogRevealState>()

export function computeRevealScrollDelta(params: {
  composerTop: number
  composerBottom: number
  viewportTop: number
  viewportBottom: number
}): number {
  const { composerTop, composerBottom, viewportTop, viewportBottom } = params
  if (composerBottom <= viewportBottom) return 0
  const needed = composerBottom - viewportBottom
  const maxWithoutHidingTop = Math.max(0, composerTop - viewportTop)
  return Math.round(Math.min(needed, maxWithoutHidingTop))
}

export function isReplyDetailPathname(pathname: string = window.location.pathname): boolean {
  if (/\/(analytics|retweets|likes|quotes)$/.test(pathname)) return false
  return /\/status\/\d+/.test(pathname) || /\/(?:i\/)?article\/\d+/.test(pathname)
}

function isReplyDialog(dialog: HTMLElement, editor: HTMLElement): boolean {
  const preview = queryComposerElements(dialog, 'article[data-testid="tweet"]')[0]
  if (!preview) return false
  return Boolean(preview.compareDocumentPosition(editor) & Node.DOCUMENT_POSITION_FOLLOWING)
}

function findScrollContainer(el: HTMLElement): HTMLElement | null {
  for (let cur = el.parentElement; cur && cur !== document.body && cur !== document.documentElement; cur = cur.parentElement) {
    const style = getComputedStyle(cur)
    const canScrollY = style.overflowY === 'auto' || style.overflowY === 'scroll'
    if (canScrollY && cur.scrollHeight > cur.clientHeight + 1) {
      return cur
    }
  }
  return null
}

function findComposerBlock(root: HTMLElement, editor: HTMLElement, toolbar: HTMLElement): HTMLElement {
  let block: HTMLElement | null = toolbar.parentElement
  while (block && block !== root && !block.contains(editor)) {
    block = block.parentElement
  }
  return block && block.contains(editor) ? block : root
}

function getComposerVerticalBounds(block: HTMLElement, editor: HTMLElement, toolbar: HTMLElement) {
  const blockRect = block.getBoundingClientRect()
  const editorRect = editor.getBoundingClientRect()
  const toolbarRect = toolbar.getBoundingClientRect()
  return {
    composerTop: Math.min(blockRect.top, editorRect.top),
    composerBottom: Math.max(blockRect.bottom, editorRect.bottom, toolbarRect.bottom),
  }
}

function scrollComposerIntoView(
  block: HTMLElement,
  editor: HTMLElement,
  toolbar: HTMLElement,
  behavior: ScrollBehavior,
): boolean {
  const scroller = findScrollContainer(block)
  const { composerTop, composerBottom } = getComposerVerticalBounds(block, editor, toolbar)

  if (scroller) {
    const scrollerRect = scroller.getBoundingClientRect()
    const delta = computeRevealScrollDelta({
      composerTop,
      composerBottom,
      viewportTop: scrollerRect.top + DIALOG_EDGE_MARGIN,
      viewportBottom: scrollerRect.bottom - DIALOG_EDGE_MARGIN,
    })
    if (delta <= 0) return false
    scroller.scrollTop += delta
    return true
  }

  const delta = computeRevealScrollDelta({
    composerTop,
    composerBottom,
    viewportTop: WINDOW_HEADER_CLEARANCE,
    viewportBottom: window.innerHeight - WINDOW_BOTTOM_MARGIN,
  })
  if (delta <= 0) return false
  window.scrollBy({ top: delta, behavior })
  return true
}

function isEditorFocused(editor: HTMLElement): boolean {
  const active = document.activeElement
  return Boolean(active && (active === editor || editor.contains(active)))
}

function revealInlineComposerIfReady(editor: HTMLElement) {
  if (!editor.isConnected || !pendingInlineEditors.has(editor) || revealedInlineEditors.has(editor)) return
  if (!isReplyDetailPathname(window.location.pathname)) return
  if (!isEditorFocused(editor)) return

  const root = findComposerRoots().find(
    (candidate) => candidate.dataset.xfInlineComposer === '1' && candidate.contains(editor),
  )
  if (!root) return

  const toolbar = queryComposerElements(root, '[data-testid="toolBar"]')[0]
  if (!toolbar) return

  pendingInlineEditors.delete(editor)
  revealedInlineEditors.add(editor)
  const block = findComposerBlock(root, editor, toolbar)
  scrollComposerIntoView(block, editor, toolbar, 'smooth')
}

function handleFocusIn(ev: FocusEvent) {
  const target = ev.target as HTMLElement | null
  const editor = target?.closest<HTMLElement>('[data-testid^="tweetTextarea"][contenteditable="true"]')
  if (!editor || editor.closest('[role="dialog"]')) return
  if (!isReplyDetailPathname(window.location.pathname)) return
  if (revealedInlineEditors.has(editor)) return

  pendingInlineEditors.add(editor)
  requestAnimationFrame(() => revealInlineComposerIfReady(editor))
}

function handleFocusOut(ev: FocusEvent) {
  const target = ev.target as HTMLElement | null
  const editor = target?.closest<HTMLElement>('[data-testid^="tweetTextarea"][contenteditable="true"]')
  if (!editor || editor.closest('[role="dialog"]')) return

  const related = ev.relatedTarget as Node | null
  const root = editor.closest<HTMLElement>('[data-xf-inline-composer="1"]')
  if (related && root && root.contains(related)) return

  pendingInlineEditors.delete(editor)
  revealedInlineEditors.delete(editor)
}

function ensureStyles() {
  if (!stylesExist(REPLY_COMPOSER_VISIBILITY_STYLE_ID)) {
    addStyles(REPLY_COMPOSER_VISIBILITY_STYLE_ID, REPLY_COMPOSER_VISIBILITY_STYLES)
  }
}

export function initReplyComposerVisibility() {
  ensureStyles()
  if (listenersAttached || typeof document === 'undefined') return
  listenersAttached = true
  document.addEventListener('focusin', handleFocusIn, true)
  document.addEventListener('focusout', handleFocusOut, true)
}

function trackDialogScrollerInteraction(state: DialogRevealState, scroller: HTMLElement | null) {
  if (!scroller || state.scroller === scroller) return
  state.scroller = scroller
  const markInteracted = () => {
    state.userInteracted = true
  }
  scroller.addEventListener('wheel', markInteracted, { passive: true, once: true })
  scroller.addEventListener('pointerdown', markInteracted, { passive: true, once: true })
  scroller.addEventListener('touchstart', markInteracted, { passive: true, once: true })
}

export function updateReplyComposerVisibility() {
  initReplyComposerVisibility()

  const roots = findComposerRoots()
  const activeReplyDialogs = new Set<HTMLElement>()

  for (const root of roots) {
    const editor = findComposerEditor(root)
    if (!editor) continue

    const dialog = root.closest<HTMLElement>('[role="dialog"]')
    if (dialog) {
      if (isReplyDialog(dialog, editor)) {
        dialog.dataset.xfReplyComposer = '1'
        activeReplyDialogs.add(dialog)

        const toolbar = queryComposerElements(dialog, '[data-testid="toolBar"]')[0]
        if (!toolbar) continue

        let state = dialogStates.get(dialog)
        if (!state) {
          state = { openedAt: Date.now(), userInteracted: false }
          dialogStates.set(dialog, state)
        }
        const block = findComposerBlock(dialog, editor, toolbar)
        const scroller = findScrollContainer(block)
        trackDialogScrollerInteraction(state, scroller)

        if (!state.userInteracted && Date.now() - state.openedAt <= DIALOG_SETTLE_WINDOW_MS) {
          const currentState = state
          requestAnimationFrame(() => {
            if (!dialog.isConnected || currentState.userInteracted) return
            if (Date.now() - currentState.openedAt > DIALOG_SETTLE_WINDOW_MS) return
            scrollComposerIntoView(block, editor, toolbar, 'auto')
          })
        }
      } else {
        delete dialog.dataset.xfReplyComposer
      }
      continue
    }

    if (root.dataset.xfInlineComposer === '1' && pendingInlineEditors.has(editor)) {
      requestAnimationFrame(() => revealInlineComposerIfReady(editor))
    }
  }

  for (const stale of document.querySelectorAll<HTMLElement>('[data-xf-reply-composer="1"]')) {
    if (!activeReplyDialogs.has(stale)) delete stale.dataset.xfReplyComposer
  }
}

export function resetReplyComposerVisibilityForTest() {
  if (listenersAttached && typeof document !== 'undefined') {
    document.removeEventListener('focusin', handleFocusIn, true)
    document.removeEventListener('focusout', handleFocusOut, true)
    listenersAttached = false
  }
  removeStyles(REPLY_COMPOSER_VISIBILITY_STYLE_ID)
  pendingInlineEditors = new WeakSet<HTMLElement>()
  revealedInlineEditors = new WeakSet<HTMLElement>()
  dialogStates = new WeakMap<HTMLElement, DialogRevealState>()
}
