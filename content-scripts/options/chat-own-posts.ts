import { t } from '../../shared/i18n'
import addStyles, { stylesExist } from '../utilities/addStyles'
import { openOwnPostPicker } from './own-post-picker'
import { insertComposerTextarea } from '../utilities/composer-roots'

const editorSelector = 'textarea[data-testid="dm-composer-textarea"]'
const modernChatEditor = '[data-app-frame] main form:has(button[type="submit"]) textarea:not([type="search"])'

function chatComposer(editor: HTMLTextAreaElement) {
  const form = editor.closest<HTMLElement>('[data-testid="dm-composer-form"]')
  const container = editor.closest<HTMLElement>('[data-testid="dm-composer-input-container"]')
  if (form && container) return { form, container }
  if (!/^\/i\/chat(?:\/|$)/.test(location.pathname) || !editor.matches(modernChatEditor) ||
      editor.closest('[data-composer], [role="search"], [role="dialog"]')) return null
  const modernForm = editor.closest('form')
  if (!modernForm || modernForm.querySelectorAll('textarea').length !== 1 ||
      modernForm.querySelector('input[type="search"]')) return null
  return { form: modernForm, container: modernForm }
}

const inlineRowClass = 'xf-chat-own-post-inline-row'
const insetClass = 'xf-chat-own-post-button-inset'

type MountTarget = { row: HTMLElement; forceInlineRow: boolean }
type Binding = {
  route: string
  button: HTMLButtonElement
  inlineRow: HTMLElement | null
  dispose: () => void
}

const bindings = new Map<HTMLTextAreaElement, Binding>()
const shadowObservers = new Map<ShadowRoot, MutationObserver>()
let discoveryTimer: ReturnType<typeof setTimeout> | undefined

function isFlex(style: CSSStyleDeclaration) {
  return style.display === 'flex' || style.display === 'inline-flex'
}

function isGrid(style: CSSStyleDeclaration) {
  return style.display === 'grid' || style.display === 'inline-grid'
}

function isHorizontalFlex(style: CSSStyleDeclaration, allowWrap = false) {
  if (!isFlex(style)) return false
  const dir = style.flexDirection
  const wrap = style.flexWrap
  return (!dir || dir === 'row') && (allowWrap || !wrap || wrap === 'nowrap')
}

function isVerticalFlex(style: CSSStyleDeclaration) {
  return isFlex(style) && (style.flexDirection === 'column' || style.flexDirection === 'column-reverse')
}

function isScrollableY(style: CSSStyleDeclaration) {
  return style.overflowY === 'auto' || style.overflowY === 'scroll'
}

function countCssTracks(value: string) {
  let normalized = value.trim()
  if (!normalized || normalized === 'none') return 0
  while (/\([^()]*\)/.test(normalized)) normalized = normalized.replace(/\([^()]*\)/g, 'x')
  return normalized.split(/\s+/).length
}

function isMultiColumnGrid(style: CSSStyleDeclaration) {
  return isGrid(style) && countCssTracks(style.gridTemplateColumns) >= 2
}

function findLowestCommonAncestor(a: HTMLElement, b: HTMLElement, stopAt: HTMLElement): HTMLElement | null {
  const seen = new Set<HTMLElement>()
  for (let node: HTMLElement | null = a.parentElement; node; node = node === stopAt ? null : node.parentElement) {
    seen.add(node)
  }
  for (let node: HTMLElement | null = b.parentElement; node; node = node === stopAt ? null : node.parentElement) {
    if (seen.has(node)) return node
  }
  return null
}

function hasLeftInset(row: HTMLElement, container: HTMLElement): boolean {
  let total = 0
  let measured = false
  for (let node: HTMLElement | null = row; node; node = node === container ? null : node.parentElement) {
    const px = getComputedStyle(node).paddingLeft
    if (px.endsWith('px')) {
      measured = true
      total += parseFloat(px)
    }
  }
  return !measured || total >= 4
}

/**
 * Find the horizontal input row for the textarea inside `dm-composer-input-container`.
 * XChat can wrap the input row in a vertical flex column (e.g. for reply/media previews),
 * so mounting blindly into the container's direct child puts the button on a separate top row.
 */
function findMountTarget(editor: HTMLTextAreaElement, container: HTMLElement): MountTarget | null {
  const chain: HTMLElement[] = []
  for (let node: HTMLElement | null = editor.parentElement; node; node = node === container ? null : node.parentElement) {
    chain.push(node)
  }
  if (chain.length === 0) return null

  let horizontalRow: HTMLElement | null = null
  let scrollableRow: HTMLElement | null = null
  for (const node of chain) {
    if (node.classList.contains(inlineRowClass)) continue
    const style = getComputedStyle(node)
    if (isHorizontalFlex(style)) {
      if (!isScrollableY(style)) horizontalRow = node
      else if (!scrollableRow) scrollableRow = node
    } else if (horizontalRow && isVerticalFlex(style)) {
      break
    }
  }
  if (horizontalRow) return { row: horizontalRow, forceInlineRow: false }
  if (scrollableRow) return { row: scrollableRow, forceInlineRow: false }

  for (const node of chain) {
    if (node.classList.contains(inlineRowClass)) continue
    const style = getComputedStyle(node)
    if (isHorizontalFlex(style, true) && style.justifyContent !== 'flex-end' && style.justifyContent !== 'end') {
      return { row: node, forceInlineRow: false }
    }
  }

  for (let i = 1; i < chain.length; i++) {
    if (isMultiColumnGrid(getComputedStyle(chain[i]))) {
      const cell = chain[i - 1]
      if (!isGrid(getComputedStyle(cell))) return { row: cell, forceInlineRow: true }
    }
  }

  const lowestVerticalIdx = chain.findIndex(node => isVerticalFlex(getComputedStyle(node)))
  if (lowestVerticalIdx > 0) {
    for (let i = lowestVerticalIdx - 1; i >= 0; i--) {
      const style = getComputedStyle(chain[i])
      if (!isGrid(style) && !isVerticalFlex(style)) {
        return { row: chain[i], forceInlineRow: true }
      }
    }
  }

  const submit = container.querySelector<HTMLElement>('button[type="submit"], [data-testid="dm-composer-send-button"]')
  if (submit && !editor.contains(submit)) {
    const lca = findLowestCommonAncestor(editor, submit, container)
    if (lca && !isVerticalFlex(getComputedStyle(lca)) && !isMultiColumnGrid(getComputedStyle(lca))) {
      return { row: lca, forceInlineRow: false }
    }
  }

  const directChild = chain.length >= 2 ? chain[chain.length - 2] : chain[0]
  if (directChild === container || isVerticalFlex(getComputedStyle(directChild))) return null
  return { row: directChild, forceInlineRow: false }
}

function applyMount(button: HTMLButtonElement, container: HTMLElement, target: MountTarget, previousInlineRow: HTMLElement | null): HTMLElement | null {
  const nextInlineRow = target.forceInlineRow ? target.row : null
  if (previousInlineRow && previousInlineRow !== nextInlineRow) {
    previousInlineRow.classList.remove(inlineRowClass)
  }
  if (nextInlineRow) nextInlineRow.classList.add(inlineRowClass)
  if (button.parentElement !== target.row) target.row.prepend(button)
  button.classList.toggle(insetClass, !hasLeftInset(target.row, container))
  return nextInlineRow
}

function chatRoots(): (Document | ShadowRoot)[] {
  clearTimeout(discoveryTimer)
  discoveryTimer = undefined
  for (const [root, observer] of shadowObservers) {
    if (!root.host.isConnected) { observer.disconnect(); shadowObservers.delete(root) }
  }
  const roots: (Document | ShadowRoot)[] = [document]
  for (const host of document.querySelectorAll('[data-testid="xchatEmbedRoute"]')) {
    const root = host.shadowRoot
    if (!root) {
      // attachShadow itself does not produce a document MutationRecord.
      discoveryTimer ??= setTimeout(updateChatOwnPosts, 250)
      continue
    }
    roots.push(root)
    if (shadowObservers.has(root)) continue
    const observer = new MutationObserver(updateChatOwnPosts)
    observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled', 'readonly'] })
    shadowObservers.set(root, observer)
  }
  return roots
}

/** XChat uses a React-controlled textarea, rather than the post editor's DraftJS. */
export function updateChatOwnPosts() {
  const roots = chatRoots()
  for (const [editor, binding] of bindings) {
    if (!editor.isConnected || !binding.button.isConnected || binding.route !== location.pathname || editor.disabled || editor.readOnly) {
      binding.dispose()
      bindings.delete(editor)
      continue
    }
    const container = chatComposer(editor)?.container
    const target = container ? findMountTarget(editor, container) : null
    if (!container || !target) {
      binding.dispose()
      bindings.delete(editor)
      continue
    }
    binding.inlineRow = applyMount(binding.button, container, target, binding.inlineRow)
  }
  const selector = /^\/i\/chat(?:\/|$)/.test(location.pathname) ? `${editorSelector}, ${modernChatEditor}` : editorSelector
  for (const editor of roots.flatMap(root => Array.from(root.querySelectorAll<HTMLTextAreaElement>(selector)))) {
    if (bindings.has(editor) || editor.disabled || editor.readOnly) continue
    const context = chatComposer(editor)
    if (!context) continue
    const { form, container } = context
    const host = form?.parentElement
    if (!form || !container || !host) continue
    // Mount inside the horizontal input row; keep the search form outside the message form.
    const target = findMountTarget(editor, container)
    if (!target) continue
    const root = editor.getRootNode() as Document | ShadowRoot
    if (!stylesExist('chatOwnPosts', root)) addStyles('chatOwnPosts', `
      /* Refactoring UI: tertiary icon action on the input row (§2.8, §3.6), 4/8/32 spacing scale (§3.2). */
      .xf-chat-own-post-button{box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;align-self:flex-end;width:32px;height:32px;padding:6px;margin:0 4px 0 0;border:0;border-radius:50%;color:inherit;background:transparent;cursor:pointer}
      .${insetClass}{margin-left:8px}
      .xf-chat-own-post-button:hover{background:rgba(128,128,128,.15)}
      .xf-chat-own-post-button:focus-visible{outline:2px solid currentColor;outline-offset:2px}
      .xf-chat-own-post-button svg{width:20px;height:20px}
      .${inlineRowClass}{display:flex!important;flex-direction:row!important;flex-wrap:nowrap!important;align-items:flex-end!important}
      .${inlineRowClass}>:has(textarea),.${inlineRowClass}>textarea{flex:1 1 0%;min-width:0}
    `, root)
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'xf-chat-own-post-button'
    button.dataset.testid = 'xf-chat-own-post-button'
    button.setAttribute('aria-label', t('ownPage.title'))
    button.setAttribute('aria-expanded', 'false')
    button.title = t('composerPage.chatOwnPostsTitle')
    button.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h5"/></svg>'
    const inlineRow = applyMount(button, container, target, null)
    const route = location.pathname
    const controller = new AbortController()
    const listenerOptions = { signal: controller.signal }
    let closePicker: (() => void) | undefined
    const open = () => {
      if (editor.disabled || editor.readOnly || !editor.isConnected || location.pathname !== route) return
      if (closePicker) { root.querySelector<HTMLInputElement>('[data-testid="xf-own-post-picker"] input')?.focus(); return }
      const draft = editor.value
      const start = editor.selectionStart
      const end = editor.selectionEnd
      closePicker = openOwnPostPicker(host, button, url => {
        if (!editor.isConnected || location.pathname !== route || editor.disabled || editor.readOnly) return
        // Do not apply a stale selection if another action changed the draft while searching.
        const unchanged = editor.value === draft
        const left = editor.value.slice(0, unchanged ? start : editor.value.length)
        const right = unchanged ? editor.value.slice(end) : ''
        const insertion = `${left && !/\s$/.test(left) ? ' ' : ''}${url}${right && !/^\s/.test(right) ? ' ' : ''}`
        insertComposerTextarea(editor, insertion, unchanged ? start : editor.value.length, unchanged ? end : editor.value.length)
      }, { presentation: 'dialog', onClose: () => { closePicker = undefined } })
    }
    button.addEventListener('mousedown', event => event.preventDefault(), listenerOptions)
    button.addEventListener('click', event => { event.preventDefault(); event.stopPropagation(); open() }, listenerOptions)
    editor.addEventListener('keydown', event => {
      if (event.defaultPrevented || event.isComposing || event.keyCode === 229 || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return
      if (event.key !== '/' || editor.value !== '') return
      event.preventDefault()
      event.stopPropagation()
      open()
    }, { ...listenerOptions, capture: true })
    const binding: Binding = {
      route,
      button,
      inlineRow,
      dispose: () => {
        binding.inlineRow?.classList.remove(inlineRowClass)
        binding.inlineRow = null
        closePicker?.()
        controller.abort()
        button.remove()
      },
    }
    bindings.set(editor, binding)
  }
}
