/// <reference types="vite/client" />
// @vitest-environment jsdom
// @vitest-environment-options {"url":"https://x.com"}

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ARTICLE_TOP_STATS_CLASS,
  findOwnBottomControls,
  findXWebArticleForTopStats,
  readArticleTopMetrics,
  removeArticleTopStats,
  setArticleTopStatsEnabled,
  updateArticleTopStats,
} from '../../content-scripts/features/article-top-stats'
import { applyLanguageSetting } from '../../shared/i18n'

function renderXWebArticle({
  withByline = true,
  withNativeTopGroup = false,
  replies = 7,
  reposts = 18,
  likes = 56,
  bookmarks = 83,
  views = '4,237',
  liked = true,
  bookmarked = true,
}: {
  withByline?: boolean
  withNativeTopGroup?: boolean
  replies?: number
  reposts?: number
  likes?: number
  bookmarks?: number
  views?: string
  liked?: boolean
  bookmarked?: boolean
} = {}) {
  const nativeTopGroup = withNativeTopGroup
    ? `<div role="group"><button data-engagement-action="like"><span>${likes}</span></button></div>`
    : ''
  const byline = withByline ? '<div data-article-part="byline">15 分钟阅读</div>' : ''
  document.body.innerHTML = `
    <div data-app-frame>
      <main>
        <article>
          <div class="article-shell">
            <a data-article-part="cover" href="/longhaiqwe123/status/2134948353905742134/photo/1"></a>
            <h1 data-article-part="title">一文讲透帮孩子戒掉手机游戏的第一性原理</h1>
            ${byline}
            ${nativeTopGroup}
            <div data-article-part="body">
              <p>正文内容</p>
              <div role="article" data-href="/other/status/1000000000000000001">
                <a href="/other/status/1000000000000000001/analytics">999,999 浏览</a>
                <div role="group" aria-label="999 条回复、999 转帖、999 次点赞、999 次收藏">
                  <div data-engagement-action="reply"><button type="button" aria-label="999 条回复"><span>999</span></button></div>
                  <div data-engagement-action="retweet"><button type="button" aria-label="999 次转帖"><span>999</span></button></div>
                  <div data-engagement-action="like"><button type="button" aria-label="999 次点赞"><span>999</span></button></div>
                  <div data-engagement-action="bookmark"><button type="button" aria-label="999 次加入书签"><span>999</span></button></div>
                </div>
              </div>
            </div>
            <div class="meta-row">
              <span><a href="/longhaiqwe123/status/2134948353905742134">17:45 · 2026年12月21日</a></span>
              <span>·</span>
              <a href="/longhaiqwe123/status/2134948353905742134/analytics"><div>${views}</div><div>浏览</div></a>
            </div>
            <div class="counts-wrap">
              <div role="group" aria-label="${replies} 条回复、${reposts} 转帖、${likes} 次点赞、${bookmarks} 次收藏、${views.replace(/,/g, '')} 次观看">
                <div data-engagement-action="reply"><button type="button" aria-label="${replies} 条回复。回复"><span class="x-animated-count-visual">${replies}</span></button></div>
                <div data-engagement-action="retweet"><button type="button" aria-label="${reposts} 次转帖。已转帖" aria-pressed="true"><span class="x-animated-count-visual">${reposts}</span></button></div>
                <div data-engagement-action="like"><button type="button" aria-label="${likes} 次点赞。${liked ? '已点赞' : '点赞'}" aria-pressed="${liked}"><span class="x-animated-count-visual">${likes}</span></button></div>
                <div data-engagement-action="bookmark"><button type="button" aria-label="${bookmarks} 次加入书签。${bookmarked ? '已加入书签' : '加入书签'}" aria-pressed="${bookmarked}"><span class="x-animated-count-visual">${bookmarks}</span></button></div>
              </div>
            </div>
          </div>
        </article>
      </main>
    </div>
  `
}

beforeEach(() => {
  applyLanguageSetting('zh-CN')
  history.replaceState(null, '', '/longhaiqwe123/status/2134948353905742134')
  setArticleTopStatsEnabled(true)
})

afterEach(() => {
  removeArticleTopStats()
  document.body.innerHTML = ''
  vi.useRealTimers()
})

describe('article-top-stats', () => {
  it('mounts below byline and before body, ignoring embedded tweets inside body', () => {
    renderXWebArticle()

    const found = findXWebArticleForTopStats()!
    expect(found.anchor.getAttribute('data-article-part')).toBe('byline')
    const controls = findOwnBottomControls(found.article)
    expect(controls.group?.closest('[data-article-part="body"]')).toBeNull()
    expect(controls.analyticsLink?.getAttribute('href')).toBe('/longhaiqwe123/status/2134948353905742134/analytics')

    const metrics = readArticleTopMetrics(found.article, controls)
    expect(metrics.reply.display).toBe('7')
    expect(metrics.retweet.display).toBe('18')
    expect(metrics.like).toMatchObject({ count: 56, display: '56', active: true })
    expect(metrics.bookmark).toMatchObject({ count: 83, display: '83', active: true })
    expect(metrics.views).toMatchObject({
      count: 4237,
      display: '4,237',
      href: '/longhaiqwe123/status/2134948353905742134/analytics',
      timeText: '17:45 · 2026年12月21日',
    })

    for (let i = 0; i < 5; i++) updateArticleTopStats()
    const bars = document.querySelectorAll(`.${ARTICLE_TOP_STATS_CLASS}`)
    expect(bars).toHaveLength(1)
    expect(bars[0].className.startsWith('xf-')).toBe(true)
    expect(bars[0].previousElementSibling?.getAttribute('data-article-part')).toBe('byline')
    expect(bars[0].nextElementSibling?.getAttribute('data-article-part')).toBe('body')
    expect(bars[0].querySelector('[data-stat="views"]')?.getAttribute('href')).toBe('/longhaiqwe123/status/2134948353905742134/analytics')
    expect(bars[0].querySelector('[data-stat="like"]')?.classList.contains('is-active')).toBe(true)
  })

  it('forwards clicks to bottom native buttons and syncs updated state', () => {
    vi.useFakeTimers()
    renderXWebArticle({ likes: 56, liked: false, bookmarks: 83, bookmarked: false })
    updateArticleTopStats()

    const bottomLike = document.querySelector<HTMLButtonElement>('.counts-wrap [data-engagement-action="like"] button')!
    const bottomBookmark = document.querySelector<HTMLButtonElement>('.counts-wrap [data-engagement-action="bookmark"] button')!
    bottomLike.addEventListener('click', () => {
      bottomLike.setAttribute('aria-pressed', 'true')
      bottomLike.setAttribute('aria-label', '57 次点赞。已点赞')
      bottomLike.querySelector('span')!.textContent = '57'
    })
    const bookmarkSpy = vi.fn()
    bottomBookmark.addEventListener('click', bookmarkSpy)

    const topLike = document.querySelector<HTMLButtonElement>(`.${ARTICLE_TOP_STATS_CLASS} [data-stat="like"]`)!
    const topBookmark = document.querySelector<HTMLButtonElement>(`.${ARTICLE_TOP_STATS_CLASS} [data-stat="bookmark"]`)!
    topLike.click()
    topBookmark.click()
    vi.advanceTimersByTime(300)

    expect(bookmarkSpy).toHaveBeenCalledTimes(1)
    const refreshedTopLike = document.querySelector<HTMLButtonElement>(`.${ARTICLE_TOP_STATS_CLASS} [data-stat="like"]`)!
    expect(refreshedTopLike.classList.contains('is-active')).toBe(true)
    expect(refreshedTopLike.textContent?.trim()).toBe('57')
  })

  it('falls back to title anchor when byline is absent', () => {
    renderXWebArticle({ withByline: false })
    updateArticleTopStats()
    const bar = document.querySelector(`.${ARTICLE_TOP_STATS_CLASS}`)!
    expect(bar.previousElementSibling?.getAttribute('data-article-part')).toBe('title')
    expect(bar.nextElementSibling?.getAttribute('data-article-part')).toBe('body')
  })

  it('skips injection for ordinary posts or when native top group already exists', () => {
    renderXWebArticle({ withNativeTopGroup: true })
    updateArticleTopStats()
    expect(document.querySelector(`.${ARTICLE_TOP_STATS_CLASS}`)).toBeNull()

    document.body.innerHTML = `<div data-app-frame><main><article><div role="group"><button data-engagement-action="like">1</button></div></article></main></div>`
    updateArticleTopStats()
    expect(document.querySelector(`.${ARTICLE_TOP_STATS_CLASS}`)).toBeNull()
  })

  it('cleans up bar and styles when disabled', () => {
    renderXWebArticle()
    updateArticleTopStats()
    expect(document.querySelector(`.${ARTICLE_TOP_STATS_CLASS}`)).not.toBeNull()
    expect(document.getElementById('xf-style-article-top-stats')).not.toBeNull()

    setArticleTopStatsEnabled(false)
    expect(document.querySelector(`.${ARTICLE_TOP_STATS_CLASS}`)).toBeNull()
    expect(document.getElementById('xf-style-article-top-stats')).toBeNull()
  })
})
