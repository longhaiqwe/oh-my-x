import { afterEach, describe, expect, it } from 'vitest'
import { applyAppFrameLayout } from '../../content-scripts/features/app-frame-layout'
import { normalizeSettings } from '../../shared/settings'

const styleId = 'xf-style-app-frame-layout'
const css = () => document.getElementById(styleId)!.textContent!
const display = (id: string) => getComputedStyle(document.getElementById(id)!).display

describe('X app frame layout', () => {
  afterEach(() => {
    document.getElementById(styleId)?.remove()
    document.body.replaceChildren()
    document.body.removeAttribute('data-xf-radar')
    document.body.removeAttribute('data-xf-account-analytics')
  })

  it('updates both width limits and removes stale grid rules when the sidebar returns', () => {
    applyAppFrameLayout(normalizeSettings({ timelineWidth: 800, sidebarColumn: 'on' }))
    expect(css()).toContain('--x-main-column-width: 800px')
    expect(css()).toContain('--x-timeline-max-width: var(--x-main-column-width)')
    expect(css()).toContain('grid-template-columns: minmax(0, 1fr)')
    applyAppFrameLayout(normalizeSettings({ timelineWidth: 650, sidebarColumn: 'off' }))
    expect(document.querySelectorAll('#' + styleId)).toHaveLength(1)
    expect(css()).toContain('--x-main-column-width: 650px')
    expect(css()).not.toContain('grid-template-columns')
    expect(css()).not.toContain('800px')
  })

  it('only hides the sibling sidebar on regular app-frame pages', () => {
    document.body.innerHTML = `
      <div data-app-frame><div><div data-app-frame-nav></div>
        <div><main><aside id="nested"></aside></main><aside id="right"></aside></div>
      </div></div>
      <main></main><aside id="other"></aside>`
    applyAppFrameLayout(normalizeSettings({ sidebarColumn: 'on' }))
    expect(display('right')).toBe('none')
    expect(display('nested')).not.toBe('none')
    expect(display('other')).not.toBe('none')
    for (const marker of ['data-xf-radar', 'data-xf-account-analytics']) {
      document.body.setAttribute(marker, '')
      expect(display('right')).not.toBe('none')
      document.body.removeAttribute(marker)
    }
    applyAppFrameLayout(normalizeSettings({ sidebarColumn: 'off' }))
    expect(display('right')).not.toBe('none')
  })

  it('respects individual navigation toggles without hiding the composer or account switcher', () => {
    document.body.innerHTML = `
      <div data-app-frame><div data-app-frame-nav>
        <nav><a href="/i/chat" id="chat"></a><a href="/i/chatmoney" id="money"></a>
          <button aria-label="更多菜单项" id="more"></button></nav>
        <a href="/compose/post" id="post"></a><button aria-label="账号菜单" id="account"></button>
      </div><main><a href="/compose/post" id="inline"></a></main></div>`
    applyAppFrameLayout(normalizeSettings({
      messagesButton: 'off', chatMoneyButton: 'on', moreMenuButton: 'off', tweetButton: 'off',
      navigationWidth: 225, navigationButtonsLabels: 'hover',
    }))
    for (const id of ['chat', 'post', 'more']) expect(display(id)).toBe('none')
    for (const id of ['money', 'inline', 'account']) expect(display(id)).not.toBe('none')
    expect(css()).toContain('72px + 153px')
    expect(css()).toContain(':not(:hover):not(:focus-within)')
    applyAppFrameLayout(normalizeSettings({ messagesButton: 'on', navigationButtonsLabels: 'always' }))
    expect(display('chat')).not.toBe('none')
    expect(css()).not.toContain('--x-sidebar-open')
  })
})
