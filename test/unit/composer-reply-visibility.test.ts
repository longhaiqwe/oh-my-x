import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  computeRevealScrollDelta,
  initReplyComposerVisibility,
  isReplyDetailPathname,
  REPLY_COMPOSER_VISIBILITY_STYLE_ID,
  resetReplyComposerVisibilityForTest,
  updateReplyComposerVisibility,
} from '../../content-scripts/options/composer-reply-visibility'
import { findComposerRoots } from '../../content-scripts/utilities/composer-roots'

function mockRect(el: Element, rect: { top: number; bottom: number; left?: number; width?: number }) {
  const height = rect.bottom - rect.top
  const left = rect.left ?? 0
  const width = rect.width ?? 600
  vi.spyOn(el, 'getBoundingClientRect').mockReturnValue({
    x: left,
    y: rect.top,
    top: rect.top,
    bottom: rect.bottom,
    left,
    right: left + width,
    width,
    height,
    toJSON: () => ({}),
  } as DOMRect)
}

function createInlineReplyDom(expanded: boolean) {
  return `
    <div data-testid="primaryColumn">
      <div class="outer-composer">
        <div class="editor-wrapper">
          <div class="collapsed-row">
            <div contenteditable="true" data-testid="tweetTextarea_0"></div>
            ${expanded ? '' : '<button data-testid="tweetButtonInline">回复</button>'}
          </div>
        </div>
        ${expanded ? `
          <div class="sticky-toolbar-wrapper">
            <div data-testid="toolBar">
              <button data-testid="tweetButtonInline">回复</button>
            </div>
          </div>
        ` : ''}
      </div>
    </div>
  `
}

function createDialogDom(kind: 'reply' | 'quote' | 'compose') {
  const preview = kind === 'reply'
    ? '<article data-testid="tweet"><div data-testid="tweetText">别人引用了你的文章</div></article>'
    : ''
  const quoteAfter = kind === 'quote'
    ? '<div role="link"><div data-testid="tweetText">被引用的文章卡片</div></div>'
    : ''
  return `
    <div role="dialog" aria-labelledby="modal-header">
      <div class="modal-scroller" style="overflow-y: auto">
        ${preview}
        <div class="composer-block">
          <div class="editor-wrapper">
            <div contenteditable="true" data-testid="tweetTextarea_0"></div>
          </div>
          ${quoteAfter}
          <div class="sticky-toolbar-wrapper">
            <div data-testid="toolBar">
              <button data-testid="tweetButton">回复</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  `
}

const originalUrl = window.location.href

describe('composer reply visibility', () => {
  beforeEach(() => {
    resetReplyComposerVisibilityForTest()
    document.head.innerHTML = ''
    document.body.innerHTML = ''
    window.history.replaceState({}, '', '/miles_mazy/status/2130822820926251082')
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      cb(0)
      return 1
    })
  })

  afterEach(() => {
    resetReplyComposerVisibilityForTest()
    document.head.innerHTML = ''
    document.body.innerHTML = ''
    window.history.replaceState({}, '', originalUrl)
    vi.restoreAllMocks()
  })

  describe('computeRevealScrollDelta', () => {
    it('returns 0 when the composer already fits inside the viewport', () => {
      expect(computeRevealScrollDelta({
        composerTop: 320,
        composerBottom: 465,
        viewportTop: 64,
        viewportBottom: 822,
      })).toBe(0)
    })

    it('scrolls down by the exact overflow amount when near the bottom edge', () => {
      expect(computeRevealScrollDelta({
        composerTop: 766,
        composerBottom: 911,
        viewportTop: 64,
        viewportBottom: 822,
      })).toBe(89)
    })

    it('clamps scroll so the top of a tall composer never scrolls above viewportTop', () => {
      expect(computeRevealScrollDelta({
        composerTop: 90,
        composerBottom: 1100,
        viewportTop: 64,
        viewportBottom: 822,
      })).toBe(26)
    })

    it('returns 0 when the composer top is already above viewportTop', () => {
      expect(computeRevealScrollDelta({
        composerTop: -40,
        composerBottom: 920,
        viewportTop: 64,
        viewportBottom: 822,
      })).toBe(0)
    })
  })

  describe('isReplyDetailPathname', () => {
    it('matches tweet and article detail pages while excluding feeds and sub-tabs', () => {
      expect(isReplyDetailPathname('/miles_mazy/status/2130822820926251082')).toBe(true)
      expect(isReplyDetailPathname('/longhaiqwe123/article/123456')).toBe(true)
      expect(isReplyDetailPathname('/i/article/123456')).toBe(true)
      expect(isReplyDetailPathname('/home')).toBe(false)
      expect(isReplyDetailPathname('/miles_mazy/status/123/quotes')).toBe(false)
      expect(isReplyDetailPathname('/miles_mazy/status/123/analytics')).toBe(false)
    })
  })

  it('injects the non-sticky reply toolbar stylesheet on init', () => {
    initReplyComposerVisibility()
    const style = document.getElementById(`xf-style-${REPLY_COMPOSER_VISIBILITY_STYLE_ID}`)
    expect(style).not.toBeNull()
    expect(style?.textContent).toContain('[data-testid="toolBar"]')
    expect(style?.textContent).toContain('position: relative !important')
    expect(style?.textContent).toContain('bottom: auto !important')
  })

  it('cleans stale data-xf-inline-composer marker when collapsed inline reply expands', () => {
    document.body.innerHTML = createInlineReplyDom(false)
    const collapsedRow = document.querySelector<HTMLElement>('.collapsed-row')!
    const outer = document.querySelector<HTMLElement>('.outer-composer')!

    expect(findComposerRoots()).toEqual([collapsedRow])
    expect(collapsedRow.dataset.xfInlineComposer).toBe('1')
    expect(outer.dataset.xfInlineComposer).toBeUndefined()

    // Simulate X expanding the inline reply composer: tweetButtonInline moves into toolBar under outer
    collapsedRow.querySelector('[data-testid="tweetButtonInline"]')?.remove()
    outer.insertAdjacentHTML('beforeend', `
      <div class="sticky-toolbar-wrapper">
        <div data-testid="toolBar"><button data-testid="tweetButtonInline">回复</button></div>
      </div>
    `)

    expect(findComposerRoots()).toEqual([outer])
    expect(outer.dataset.xfInlineComposer).toBe('1')
    expect(collapsedRow.dataset.xfInlineComposer).toBeUndefined()
  })

  it('reveals an inline reply composer once when focused and expanded near the bottom of the viewport', () => {
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 846 })
    const scrollBySpy = vi.spyOn(window, 'scrollBy').mockImplementation(() => {})

    document.body.innerHTML = createInlineReplyDom(false)
    initReplyComposerVisibility()
    updateReplyComposerVisibility()

    const outer = document.querySelector<HTMLElement>('.outer-composer')!
    const editor = document.querySelector<HTMLElement>('[data-testid="tweetTextarea_0"]')!

    // User clicks into collapsed reply box: toolBar is not mounted yet, so no premature scroll
    editor.focus()
    editor.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
    expect(scrollBySpy).not.toHaveBeenCalled()

    // X mounts expanded toolBar below editor, extending below viewport
    document.querySelector('.collapsed-row [data-testid="tweetButtonInline"]')?.remove()
    outer.insertAdjacentHTML('beforeend', `
      <div class="sticky-toolbar-wrapper">
        <div data-testid="toolBar"><button data-testid="tweetButtonInline">回复</button></div>
      </div>
    `)
    const toolbar = outer.querySelector<HTMLElement>('[data-testid="toolBar"]')!
    mockRect(outer, { top: 766, bottom: 911 })
    mockRect(editor, { top: 817, bottom: 844 })
    mockRect(toolbar, { top: 857, bottom: 911 })

    updateReplyComposerVisibility()
    expect(scrollBySpy).toHaveBeenCalledTimes(1)
    expect(scrollBySpy).toHaveBeenCalledWith({ top: 89, behavior: 'smooth' })

    // Subsequent updates during the same focus cycle do not fight user scroll
    updateReplyComposerVisibility()
    expect(scrollBySpy).toHaveBeenCalledTimes(1)

    // After focusing outside and returning, reveal works again
    editor.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: document.body }))
    editor.focus()
    editor.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
    expect(scrollBySpy).toHaveBeenCalledTimes(2)
  })

  it('does not auto-scroll the home timeline composer on /home', () => {
    window.history.replaceState({}, '', '/home')
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 846 })
    const scrollBySpy = vi.spyOn(window, 'scrollBy').mockImplementation(() => {})

    document.body.innerHTML = createInlineReplyDom(true)
    const outer = document.querySelector<HTMLElement>('.outer-composer')!
    const editor = document.querySelector<HTMLElement>('[data-testid="tweetTextarea_0"]')!
    const toolbar = outer.querySelector<HTMLElement>('[data-testid="toolBar"]')!
    mockRect(outer, { top: 766, bottom: 911 })
    mockRect(editor, { top: 817, bottom: 844 })
    mockRect(toolbar, { top: 857, bottom: 911 })

    initReplyComposerVisibility()
    editor.focus()
    editor.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
    updateReplyComposerVisibility()

    expect(scrollBySpy).not.toHaveBeenCalled()
  })

  it('marks reply dialogs, scrolls the modal scroller to reveal the composer, and leaves quote/compose dialogs untouched', () => {
    // 1. Reply dialog with preceding tweet preview
    document.body.innerHTML = createDialogDom('reply')
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!
    const scroller = dialog.querySelector<HTMLElement>('.modal-scroller')!
    const composerBlock = dialog.querySelector<HTMLElement>('.composer-block')!
    const editor = dialog.querySelector<HTMLElement>('[data-testid="tweetTextarea_0"]')!
    const toolbar = dialog.querySelector<HTMLElement>('[data-testid="toolBar"]')!

    Object.defineProperty(scroller, 'scrollHeight', { configurable: true, value: 885 })
    Object.defineProperty(scroller, 'clientHeight', { configurable: true, value: 761 })
    scroller.scrollTop = 0
    mockRect(scroller, { top: 42, bottom: 804 })
    mockRect(composerBlock, { top: 717, bottom: 927 })
    mockRect(editor, { top: 757, bottom: 871 })
    mockRect(toolbar, { top: 873, bottom: 927 })

    initReplyComposerVisibility()
    updateReplyComposerVisibility()

    expect(dialog.dataset.xfReplyComposer).toBe('1')
    expect(scroller.scrollTop).toBe(135)

    // Async height increase shortly after dialog opens (e.g. AI summary bar inserted) is compensated
    mockRect(composerBlock, { top: 582, bottom: 826 })
    mockRect(editor, { top: 656, bottom: 770 })
    mockRect(toolbar, { top: 772, bottom: 826 })
    updateReplyComposerVisibility()
    expect(scroller.scrollTop).toBe(169)

    // Once user manually scrolls the modal, further updates do not reset scrollTop
    scroller.dispatchEvent(new Event('wheel'))
    scroller.scrollTop = 40
    updateReplyComposerVisibility()
    expect(scroller.scrollTop).toBe(40)

    // 2. Quote dialog (no preceding article[data-testid="tweet"]) must NOT be marked as reply dialog
    document.body.innerHTML = createDialogDom('quote')
    const quoteDialog = document.querySelector<HTMLElement>('[role="dialog"]')!
    const quoteScroller = quoteDialog.querySelector<HTMLElement>('.modal-scroller')!
    Object.defineProperty(quoteScroller, 'scrollHeight', { configurable: true, value: 900 })
    Object.defineProperty(quoteScroller, 'clientHeight', { configurable: true, value: 700 })
    quoteScroller.scrollTop = 0
    updateReplyComposerVisibility()

    expect(quoteDialog.dataset.xfReplyComposer).toBeUndefined()
    expect(quoteScroller.scrollTop).toBe(0)
  })
})
