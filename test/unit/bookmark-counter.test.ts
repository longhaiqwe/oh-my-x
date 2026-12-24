import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import timeline from '../fixtures/x-web/timeline.html?raw'
import {
  applyBookmarkCountToButton,
  getContextTweetOrArticleId,
  setBookmarkCountEnabled,
  updateBookmarkCounters,
} from '../../content-scripts/features/bookmark-counter'

describe('bookmark-counter feature', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
    setBookmarkCountEnabled(true)
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('should inject bookmark count into button with svg icon', () => {
    const btn = document.createElement('button')
    btn.setAttribute('data-testid', 'bookmark')
    btn.innerHTML = `
      <div>
        <div>
          <svg><path></path></svg>
        </div>
      </div>
    `
    document.body.appendChild(btn)

    applyBookmarkCountToButton(btn, 186)

    const counter = btn.querySelector('.xf-bookmark-counter')
    expect(counter).not.toBeNull()
    expect(counter?.textContent?.trim()).toBe('186')
    expect(btn.dataset.xfBookmarkRenderedCount).toBe('186')
  })

  it('should update existing counter when count changes', () => {
    const btn = document.createElement('button')
    btn.setAttribute('data-testid', 'bookmark')
    btn.innerHTML = `
      <div>
        <div>
          <svg><path></path></svg>
        </div>
      </div>
    `
    document.body.appendChild(btn)

    applyBookmarkCountToButton(btn, 100)
    expect(btn.querySelector('.xf-bookmark-counter')?.textContent?.trim()).toBe('100')

    applyBookmarkCountToButton(btn, 250)
    expect(btn.querySelector('.xf-bookmark-counter')?.textContent?.trim()).toBe('250')
  })

  it('should hide counter when count is 0', () => {
    const btn = document.createElement('button')
    btn.setAttribute('data-testid', 'bookmark')
    btn.innerHTML = `
      <div>
        <div>
          <svg><path></path></svg>
        </div>
      </div>
    `
    document.body.appendChild(btn)

    applyBookmarkCountToButton(btn, 50)
    const counter = btn.querySelector<HTMLElement>('.xf-bookmark-counter')
    expect(counter?.style.display).not.toBe('none')

    applyBookmarkCountToButton(btn, 0)
    expect(counter?.style.display).toBe('none')
  })

  it('should extract tweet or article id from context', () => {
    const tweetArticle = document.createElement('article')
    tweetArticle.setAttribute('data-testid', 'tweet')
    tweetArticle.innerHTML = `
      <a href="/user/status/987654321">Link</a>
      <div>
        <button data-testid="bookmark">
          <div><div><svg></svg></div></div>
        </button>
      </div>
    `
    document.body.appendChild(tweetArticle)

    const btn = tweetArticle.querySelector('button')!
    expect(getContextTweetOrArticleId(btn)).toBe('987654321')
  })

  it('should extract count from aria-label during updateBookmarkCounters', () => {
    const btn = document.createElement('button')
    btn.setAttribute('data-testid', 'bookmark')
    btn.setAttribute('aria-label', '32 个书签。将帖子添加到书签')
    btn.innerHTML = `
      <div>
        <div>
          <svg><path></path></svg>
        </div>
      </div>
    `
    document.body.appendChild(btn)

    updateBookmarkCounters()

    const counter = btn.querySelector('.xf-bookmark-counter')
    expect(counter).not.toBeNull()
    expect(counter?.textContent?.trim()).toBe('32')
  })

  it('should sync style from reference like/retweet button in same group', () => {
    const group = document.createElement('div')
    group.setAttribute('role', 'group')
    group.innerHTML = `
      <button data-testid="like">
        <div>
          <div><svg></svg></div>
          <div class="ref-class" style="color: rgb(83, 100, 113); font-size: 13px;">
            <span data-testid="app-text-transition-container">
              <span style="color: rgb(83, 100, 113); font-size: 13px;">191</span>
            </span>
          </div>
        </div>
      </button>
      <button data-testid="bookmark">
        <div>
          <div><svg></svg></div>
        </div>
      </button>
    `
    document.body.appendChild(group)

    const bookmarkBtn = group.querySelector<HTMLElement>('button[data-testid="bookmark"]')!
    applyBookmarkCountToButton(bookmarkBtn, 447)

    const counter = bookmarkBtn.querySelector<HTMLElement>('.xf-bookmark-counter')
    expect(counter).not.toBeNull()
    expect(counter?.textContent?.trim()).toBe('447')
    expect(counter?.style.fontSize).toBe('13px')
    expect(counter?.style.color).toBe('rgb(83, 100, 113)')
  })

  it('should highlight with twitter blue when bookmarked', () => {
    const btn = document.createElement('button')
    btn.setAttribute('data-testid', 'bookmark')
    btn.setAttribute('aria-label', '从书签中删除')
    btn.innerHTML = `
      <div>
        <div><svg></svg></div>
      </div>
    `
    document.body.appendChild(btn)

    applyBookmarkCountToButton(btn, 448)
    const counter = btn.querySelector<HTMLElement>('.xf-bookmark-counter')
    expect(counter?.style.color).toBe('rgb(29, 155, 240)')
  })

  it('should prioritize data-xf-bookmark-count attribute during updateBookmarkCounters', () => {
    const btn = document.createElement('button')
    btn.setAttribute('data-testid', 'bookmark')
    btn.setAttribute('data-xf-bookmark-count', '447')
    btn.innerHTML = `
      <div>
        <div>
          <svg><path></path></svg>
        </div>
      </div>
    `
    document.body.appendChild(btn)

    updateBookmarkCounters()

    const counter = btn.querySelector('.xf-bookmark-counter')
    expect(counter).not.toBeNull()
    expect(counter?.textContent?.trim()).toBe('447')
  })

  it('should extract article id from article card inside profile timeline', () => {
    const tweetArticle = document.createElement('article')
    tweetArticle.setAttribute('data-testid', 'tweet')
    tweetArticle.innerHTML = `
      <div>
        <a href="/longhaiqwe123/article/184123456789">Tim Urban 顶级思维模型</a>
      </div>
      <div>
        <button data-testid="bookmark">
          <div><div><svg></svg></div></div>
        </button>
      </div>
    `
    document.body.appendChild(tweetArticle)

    const btn = tweetArticle.querySelector('button')!
    expect(getContextTweetOrArticleId(btn)).toBe('184123456789')
  })

  it('should NOT skip injection if existing native container has no text (empty placeholder)', () => {
    const btn = document.createElement('button')
    btn.setAttribute('data-testid', 'bookmark')
    btn.setAttribute('data-xf-bookmark-count', '88')
    btn.innerHTML = `
      <div>
        <div><svg></svg></div>
        <div data-testid="app-text-transition-container">
          <span></span>
        </div>
      </div>
    `
    document.body.appendChild(btn)

    updateBookmarkCounters()

    const counter = btn.querySelector('.xf-bookmark-counter')
    expect(counter).not.toBeNull()
    expect(counter?.textContent?.trim()).toBe('88')
  })

  it('should fallback to detail stats text when in tweet status detail page', () => {
    const tweetArticle = document.createElement('article')
    tweetArticle.setAttribute('data-testid', 'tweet')
    tweetArticle.innerHTML = `
      <div>
        <div class="stats-bar">
          <span><span>447</span> <span>个书签</span></span>
        </div>
        <button data-testid="bookmark">
          <div><div><svg></svg></div></div>
        </button>
      </div>
    `
    document.body.appendChild(tweetArticle)

    updateBookmarkCounters()

    const counter = tweetArticle.querySelector('.xf-bookmark-counter')
    expect(counter).not.toBeNull()
    expect(counter?.textContent?.trim()).toBe('447')
  })

  it('长文顶部不读取正文里的收藏数，原生数字后来出现时只显示一份', () => {
    document.body.innerHTML = `
      <article data-testid="tweet">
        <article data-testid="twitterArticleReadView">
          <div role="group"><button data-testid="bookmark"><div><div><svg></svg></div></div></button></div>
          <div data-testid="twitterArticleRichTextView"><span>14 个书签</span></div>
        </article>
      </article>`
    const btn = document.querySelector('button')!

    updateBookmarkCounters()
    expect(btn.textContent?.trim()).toBe('')

    btn.setAttribute('data-xf-bookmark-count', '108')
    updateBookmarkCounters()
    expect(btn.textContent?.trim()).toBe('108')

    btn.firstElementChild!.insertAdjacentHTML('beforeend', '<span data-testid="app-text-transition-container">109</span>')
    updateBookmarkCounters()
    expect(btn.textContent?.trim()).toBe('109')
  })

  it('关闭收藏量后移除已显示的数字和样式，并恢复按钮原有的内联样式', () => {
    const btn = document.createElement('button')
    btn.setAttribute('data-testid', 'bookmark')
    btn.style.width = '34px'
    btn.innerHTML = `
      <div>
        <div>
          <svg><path></path></svg>
        </div>
      </div>
    `
    document.body.appendChild(btn)

    applyBookmarkCountToButton(btn, 42)
    expect(btn.querySelector('.xf-bookmark-counter')).not.toBeNull()
    expect(btn.style.width).toBe('auto')
    expect(document.getElementById('xf-bookmark-counter-styles')).not.toBeNull()

    setBookmarkCountEnabled(false)
    expect(btn.querySelector('.xf-bookmark-counter')).toBeNull()
    expect(document.getElementById('xf-bookmark-counter-styles')).toBeNull()
    expect(btn.style.width).toBe('34px')
    expect(btn.style.display).toBe('')
    expect(btn.hasAttribute('data-xf-bookmark-styled')).toBe(false)
  })

  it('关闭期间不显示数字，点击书签也不会补画，重新打开后恢复显示', () => {
    const btn = document.createElement('button')
    btn.setAttribute('data-testid', 'bookmark')
    btn.setAttribute('aria-label', '32 个书签。将帖子添加到书签')
    btn.innerHTML = `
      <div>
        <div>
          <svg><path></path></svg>
        </div>
      </div>
    `
    document.body.appendChild(btn)

    updateBookmarkCounters()
    expect(btn.querySelector('.xf-bookmark-counter')).not.toBeNull()

    setBookmarkCountEnabled(false)
    updateBookmarkCounters()
    btn.click()
    vi.advanceTimersByTime(100)
    expect(btn.querySelector('.xf-bookmark-counter')).toBeNull()

    setBookmarkCountEnabled(true)
    updateBookmarkCounters()
    expect(btn.querySelector('.xf-bookmark-counter')?.textContent?.trim()).toBe('32')
  })

  describe('x-web engagement bar', () => {
    beforeEach(() => {
      document.body.innerHTML = timeline
    })

    it('keeps a single bookmark counter inside button pill across repeated updates', () => {
      const group = document.querySelector<HTMLElement>('#post-counts')!
      const bookmarkBtn = group.querySelector<HTMLElement>('[data-engagement-action="bookmark"] button')!
      const pill = bookmarkBtn.querySelector<HTMLElement>('.x-engagement-pill')!
      const rightContainer = group.lastElementChild as HTMLElement
      const shareBtn = rightContainer.querySelector<HTMLElement>('[data-engagement-action="share"]')!

      for (let i = 0; i < 5; i++) {
        updateBookmarkCounters()
      }

      const counters = group.querySelectorAll('.xf-bookmark-counter')
      expect(counters).toHaveLength(1)
      expect(pill.contains(counters[0])).toBe(true)
      expect(counters[0].textContent?.trim()).toBe('81')
      expect(counters[0].className.startsWith('xf-')).toBe(true)
      expect(rightContainer.lastElementChild).toBe(shareBtn)
      expect(bookmarkBtn.closest('[data-engagement-action="bookmark"]')?.getAttribute('style')).toBeNull()
      expect(rightContainer.getAttribute('style')).toBeNull()
    })

    it('removes leaked bookmark counter nodes outside the bookmark button', () => {
      const group = document.querySelector<HTMLElement>('#post-counts')!
      const rightContainer = group.lastElementChild as HTMLElement
      const leaked = document.createElement('div')
      leaked.className = 'css-146c3p1 xf-bookmark-counter'
      leaked.textContent = '5'
      rightContainer.append(leaked.cloneNode(true), leaked)

      updateBookmarkCounters()

      const counters = group.querySelectorAll('.xf-bookmark-counter')
      expect(counters).toHaveLength(1)
      expect(group.querySelector('[data-engagement-action="bookmark"] button .x-engagement-pill')?.contains(counters[0])).toBe(true)
    })

    it('does not duplicate bookmark counter on x-web detail page with native count', () => {
      const group = document.querySelector<HTMLElement>('#post-counts')!
      const pill = group.querySelector<HTMLElement>('[data-engagement-action="bookmark"] button .x-engagement-pill')!
      pill.insertAdjacentHTML('beforeend', '<span class="inline-flex tabular-nums"><span class="x-animated-count-visual">171</span></span>')
      group.setAttribute('aria-label', '105 条回复、165 转帖、1315 次点赞、171 次收藏、159580 次观看')

      updateBookmarkCounters()

      expect(group.querySelectorAll('.xf-bookmark-counter')).toHaveLength(0)
    })

    it('hides stale counter when x-web group aria-label has no bookmark count', () => {
      const group = document.querySelector<HTMLElement>('#post-counts')!
      updateBookmarkCounters()
      const counter = group.querySelector<HTMLElement>('.xf-bookmark-counter')!
      expect(counter.textContent?.trim()).toBe('81')

      group.setAttribute('aria-label', '7 条回复、18 转帖、54 次点赞')
      updateBookmarkCounters()
      expect(counter.hidden).toBe(true)
      expect(counter.style.display).toBe('none')
    })

    it('updates cleanly on click and restores cleanly when disabled', () => {
      const group = document.querySelector<HTMLElement>('#post-counts')!
      const bookmarkBtn = group.querySelector<HTMLElement>('[data-engagement-action="bookmark"] button')!
      updateBookmarkCounters()

      // 模拟取消收藏（aria-label 已更新）
      bookmarkBtn.setAttribute('aria-label', '收藏')
      bookmarkBtn.setAttribute('aria-pressed', 'false')
      group.setAttribute('aria-label', '7 条回复、18 转帖、54 次点赞、80 次收藏')
      bookmarkBtn.click()
      vi.advanceTimersByTime(60)
      expect(bookmarkBtn.querySelector('.xf-bookmark-counter')?.textContent?.trim()).toBe('80')

      // 模拟关闭收藏量
      setBookmarkCountEnabled(false)
      expect(group.querySelectorAll('.xf-bookmark-counter')).toHaveLength(0)
      expect(document.getElementById('xf-bookmark-counter-styles')).toBeNull()
      expect(group.querySelector('[data-engagement-action="bookmark"]')?.getAttribute('style')).toBeNull()
      expect(group.lastElementChild?.getAttribute('style')).toBeNull()
    })
  })
})
