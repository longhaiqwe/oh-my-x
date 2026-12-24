import { X_WEB_COMPOSER } from '../../shared/x-dom'
import selectors from '../selectors'

export const COMPOSER_TEXTAREA = `${X_WEB_COMPOSER} textarea`

export function writeComposerTextarea(editor: HTMLTextAreaElement, value: string, start = value.length, end = start) {
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set
  if (!setter || !editor.isConnected || editor.disabled || editor.readOnly) return false
  editor.focus()
  setter.call(editor, value)
  editor.setSelectionRange(start, end)
  editor.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, inputType: 'insertText' }))
  return true
}

export function insertComposerTextarea(editor: HTMLTextAreaElement, text: string, start = editor.selectionStart, end = editor.selectionEnd) {
  return writeComposerTextarea(editor, editor.value.slice(0, start) + text + editor.value.slice(end), start + text.length)
}

export function findComposerToolbar(root: Element): HTMLElement | null {
  const native = queryComposerElements(root, '[data-testid="toolBar"], [role="toolbar"]')[0]
  if (native) return queryComposerElements(native, '[role="tablist"], [data-testid="ScrollSnap-List"]')[0] ?? native
  if (!root.matches(X_WEB_COMPOSER)) return queryComposerElements(root, '[role="tablist"], [data-testid="ScrollSnap-List"]')[0] ?? null

  const truncated = queryComposerElements(root, '[data-truncated-list]')[0]
  const truncatedParent = truncated?.parentElement
  if (truncatedParent && truncatedParent !== root && !truncatedParent.querySelector('textarea, button[type="submit"]')) {
    return truncatedParent
  }

  const media = root.querySelector('[data-icon="icon-photo"], [data-icon="icon-gif"]')?.closest('button')
  const row = media?.closest('[data-truncated-item]')?.parentElement?.parentElement ?? media?.parentElement
  return row && row !== root && !row.querySelector('textarea, button[type="submit"]') ? row : null
}

/** 只查找当前弹窗的元素，避免取到嵌套的媒体编辑弹窗。 */
export function queryComposerElements(root: Element, selector: string): HTMLElement[] {
  const dialog = root.closest('[role="dialog"]')
  return [...root.querySelectorAll<HTMLElement>(selector)]
    .filter(element => element.closest('[role="dialog"]') === dialog)
}

export function findComposerEditor(root: Element): HTMLElement | null {
  return queryComposerElements(root,
    `${COMPOSER_TEXTAREA}, .DraftEditor-editorContainer [contenteditable="true"], [data-testid^="tweetTextarea"][contenteditable="true"]`
  )[0] ?? null
}

/** Inline reply composers have no dialog wrapper; find the smallest editor + publish container. */
export function findComposerRoots(): HTMLElement[] {
  // ScrollSnap-List 也用于媒体裁剪页，必须以实际发帖编辑器为准。
  const roots = new Set(Array.from(document.querySelectorAll<HTMLElement>(selectors.modalWrapper)).filter(findComposerEditor))
  const inlineRoots = new Set<HTMLElement>()
  for (const editor of document.querySelectorAll<HTMLElement>('[data-testid^="tweetTextarea"][contenteditable="true"]')) {
    if (editor.closest('[role="dialog"]')) continue
    for (let root = editor.parentElement; root && root !== document.body; root = root.parentElement) {
      // Never merge two editors, e.g. another reply or the background home composer.
      if (root.querySelectorAll('[data-testid^="tweetTextarea"][contenteditable="true"]').length > 1) break
      if (root.querySelector('[data-testid="tweetButtonInline"]')) {
        root.dataset.xfInlineComposer = '1'
        inlineRoots.add(root)
        roots.add(root)
        break
      }
    }
  }
  for (const composer of document.querySelectorAll<HTMLElement>(X_WEB_COMPOSER)) {
    if (!queryComposerElements(composer, 'textarea').length) continue
    roots.add(composer)
    if (!composer.closest('[role="dialog"]') && /^\/[^/]+\/status\/\d+/.test(location.pathname)) {
      composer.dataset.xfInlineComposer = '1'
      inlineRoots.add(composer)
    }
  }

  for (const stale of document.querySelectorAll<HTMLElement>('[data-xf-inline-composer="1"]')) {
    if (!inlineRoots.has(stale)) delete stale.dataset.xfInlineComposer
  }
  return [...roots]
}
