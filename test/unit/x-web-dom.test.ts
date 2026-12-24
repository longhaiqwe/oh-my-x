/// <reference types="vite/client" />
// @vitest-environment jsdom
// @vitest-environment-options {"url":"https://x.com"}

import { beforeEach, expect, it } from 'vitest'
import timeline from '../fixtures/x-web/timeline.html?raw'
import { findHoverCards, findTweets, findXWebFollowRows, getTweetAction, getTweetSection, isXWeb } from '../../shared/x-dom'
import { extractTweetId, extractTweetInfo, extractTweetTime } from '../../shared/parse-tweet'
import { getOwnHandle } from '../../shared/own-posts'
import { annotateReplyTargets, cacheReplyTargets, readReplyTarget, type TweetLink } from '../../shared/reply-target'
import { findNotificationTimeline, notificationRows, parseNotificationArticle } from '../../content-scripts/features/notification-parser'
import { extractQueryIdFromScript } from '../../shared/profile-activity-fetcher'
import { resetViewMetricsCacheForTest, setCachedViewMetricForTest, updateViewCounters } from '../../content-scripts/features/view-counter'
import { findComposerToolbar } from '../../content-scripts/utilities/composer-roots'
import { addComposerInsertLinkButton } from '../../content-scripts/options/composer'

beforeEach(() => {
  document.body.innerHTML = timeline
  history.replaceState(null, '', '/home')
  resetViewMetricsCacheForTest()
})

it('reads the owning feed post and excludes quote links and the inner article', () => {
  const posts = findTweets()
  expect(posts).toHaveLength(1)
  const [post] = posts
  expect(isXWeb()).toBe(true)
  expect(extractTweetId(post)).toBe('2000000000000000000')
  expect(extractTweetTime(post)).toBe(Number(2000000000000000000n >> 22n) + 1288834974657)
  expect(extractTweetInfo(document, post)).toMatchObject({ authorHandle: 'example', text: 'Hello 🌱' })
  expect(getTweetSection(post, 'counts')?.id).toBe('post-counts')
  expect(getTweetAction(post, 'like')?.tagName).toBe('BUTTON')
  expect(getTweetAction(post, 'like')?.getAttribute('aria-pressed')).toBe('true')
  expect(getTweetAction(post, 'bookmark')?.tagName).toBe('BUTTON')
  expect(getTweetAction(post, 'bookmark')?.getAttribute('aria-pressed')).toBe('true')
  expect(getTweetAction(post, 'reply')?.tagName).toBe('BUTTON')
  expect(getTweetAction(post, 'retweet')?.tagName).toBe('BUTTON')
  expect(getTweetAction(post, 'share')?.tagName).toBe('BUTTON')
  expect(getOwnHandle()).toBe('example')
})

it('does not add another view counter when the feed post has an inner semantic article', () => {
  const [post] = findTweets()
  post.querySelector('article')!.removeAttribute('role')
  const group = getTweetSection(post, 'counts')!
  setCachedViewMetricForTest('2000000000000000000', 1234)

  for (let pass = 0; pass < 4; pass++) updateViewCounters()
  const slots = group.querySelectorAll('[data-xf-view-count-slot]')
  expect(slots).toHaveLength(1)
  expect(slots[0].previousElementSibling?.getAttribute('data-engagement-action')).toBe('like')
  expect(slots[0].previousElementSibling?.contains(getTweetAction(post, 'like'))).toBe(true)
  expect(slots[0].querySelector('[data-xf-view-count-link]')?.getAttribute('href'))
    .toBe('/example/status/2000000000000000000/analytics')

  group.append(slots[0].cloneNode(true), slots[0].cloneNode(true))
  updateViewCounters()
  expect(group.querySelectorAll('[data-xf-view-count-slot]')).toHaveLength(1)
  expect(group.querySelector('[data-xf-view-count-slot]')).toBe(slots[0])

  const quote = document.querySelector('#post-attachments')!
  quote.insertAdjacentHTML('beforeend', '<a href="/quoted/status/1000000000000000000/analytics">Quote views</a>')
  updateViewCounters()
  expect(group.querySelector('[data-xf-view-count-slot]')).toBe(slots[0])

  group.insertAdjacentHTML('beforeend', '<a href="/example/status/2000000000000000000/analytics">Native views</a>')
  updateViewCounters()
  expect(group.querySelector('[data-xf-view-count-slot]')).toBeNull()
})

it('fills the conversation target after the owning response arrives', () => {
  history.replaceState(null, '', '/example/status/2000000000000000000')
  const cache = new Map<string, TweetLink>()
  const [post] = findTweets()
  const id = extractTweetId(post)!
  annotateReplyTargets(document, cache)
  expect(readReplyTarget(post, id)).toBeUndefined()
  cacheReplyTargets({ data: [{ rest_id: id, legacy: {
    conversation_id_str: '42', in_reply_to_status_id_str: '42', in_reply_to_screen_name: 'reply',
  } }] }, cache)
  annotateReplyTargets(document, cache)
  expect(readReplyTarget(post, id)).toEqual({ id: '42', author: 'reply' })
})

it('matches Relay persisted operation metadata in the same object', () => {
  const id = 'abcdefghijklmnopqrstuv'
  expect(extractQueryIdFromScript(`{params:{id:"${id}",name:"TweetResultByRestId"}}`, 'TweetResultByRestId')).toBe(id)
  expect(extractQueryIdFromScript(`{id:"${id}"},{name:"TweetResultByRestId"}`, 'TweetResultByRestId')).toBeNull()
})

it('reads the detail post ID before links in the body or quote', () => {
  history.replaceState(null, '', '/example/status/2000000000000000000')
  const main = document.querySelector('main')!
  main.innerHTML = `<article aria-labelledby="detail-author detail-text detail-counts">
    <header id="detail-author"><a href="/example">Example</a></header>
    <div id="detail-text"><a href="/other/status/1000000000000000000">Other post</a></div>
    <div id="detail-counts" role="group"><button data-engagement-action="like">Like</button></div>
  </article>`
  const [post] = findTweets()
  expect(extractTweetId(post)).toBe('2000000000000000000')
  expect(getTweetAction(post, 'like')?.textContent).toBe('Like')
})

it('parses the modern mention row inside the feed without selecting the page header', () => {
  history.replaceState(null, '', '/notifications/mentions')
  const main = document.querySelector('main')!
  const post = findTweets()[0]
  post.querySelector('#post-author a')?.setAttribute('href', 'https://x.com/example')
  const feed = document.createElement('section')
  feed.setAttribute('role', 'feed')
  feed.append(post)
  main.append(feed)
  expect(location.origin).toBe('https://x.com')
  const [row] = notificationRows(feed)
  expect(row).toBe(post)
  expect(parseNotificationArticle(row)).toMatchObject({
    kind: 'reply', url: 'https://x.com/example/status/2000000000000000000',
    actors: [{ handle: 'example' }],
  })
  expect(findNotificationTimeline()).toBe(feed)
})

it('mounts composer extension buttons outside [data-truncated-list] on x-web', () => {
  const composer = document.querySelector<HTMLElement>('[data-composer="v1"]')!
  const truncatedList = composer.querySelector<HTMLElement>('[data-truncated-list]')!
  const item1 = composer.querySelector<HTMLElement>('[data-truncated-item="1"]')!
  const toolbarRow = composer.querySelector<HTMLElement>('.composer-toolbar-row')!
  const scopeGroup = composer.querySelector<HTMLElement>('.composer-scope-group')!

  // 模拟此前误挂在 [data-truncated-item="1"] 内的旧按钮组
  item1.insertAdjacentHTML('beforeend', '<div data-testid="xf-insert-link-presentation"><button class="xf-insert-link-button"></button></div>')

  expect(findComposerToolbar(composer)).toBe(toolbarRow)
  addComposerInsertLinkButton()

  const group = composer.querySelector<HTMLElement>('[data-testid="xf-insert-link-presentation"]')!
  expect(group.parentElement).toBe(toolbarRow)
  expect(truncatedList.contains(group)).toBe(false)
  expect(group.previousElementSibling).toBe(scopeGroup)
  expect(item1.querySelector('[data-testid="xf-insert-link-presentation"]')).toBeNull()
})

it('excludes the x-web profile container from follow rows while keeping list rows and Follow back buttons', () => {
  document.body.innerHTML = `<div data-app-frame>
    <main>
      <div class="profile-shell">
        <div class="profile-header">
          <a href="/kayshen_xu/photo"><img alt="@kayshen_xu" /></a>
          <button aria-label="取消关注 @kayshen_xu">正在关注</button>
          <h1>xkayshen（K 神）</h1>
          <span>@kayshen_xu</span>
          <a href="/kayshen_xu/about">加入于 2022年2月</a>
          <a href="/kayshen_xu/following">1,034 正在关注</a>
          <a href="/kayshen_xu/verified_followers">2,090 关注者</a>
        </div>
        <div role="tablist"><a role="tab" href="/kayshen_xu">帖子</a></div>
        <div class="who-to-follow-row">
          <a href="/alice">Alice</a>
          <a href="/alice">@alice</a>
          <button aria-label="关注 @alice">关注</button>
        </div>
        <div class="follow-back-row">
          <a href="/bob">Bob</a>
          <a href="/bob">@bob</a>
          <button aria-label="回关 @bob">回关</button>
        </div>
      </div>
    </main>
  </div>`

  const rows = findXWebFollowRows()
  expect(rows.size).toBe(2)
  const matched = [...rows.keys()]
  expect(matched).toContain(document.querySelector('.who-to-follow-row')!)
  expect(matched).toContain(document.querySelector('.follow-back-row')!)
  expect(matched).not.toContain(document.querySelector('.profile-shell')!)
  expect(matched).not.toContain(document.querySelector('.profile-header')!)
})

it('recognizes x-web Base UI hovercards and excludes menus', () => {
  document.body.innerHTML = `<div data-app-frame><main></main></div>
    <div data-base-ui-portal>
      <div data-base-ui-focusable id="hovercard">
        <a href="/kayshen_xu"><div>xkayshen</div></a>
        <a href="/kayshen_xu">@kayshen_xu</a>
        <a href="/kayshen_xu/following">1,034 正在关注</a>
        <a href="/kayshen_xu/verified_followers">2,090 关注者</a>
      </div>
    </div>
    <div data-base-ui-portal>
      <div data-base-ui-focusable id="menu-popup" role="menu">
        <a role="menuitem" href="/kayshen_xu">查看主页</a>
        <button aria-label="取消关注 @kayshen_xu">取消关注</button>
      </div>
    </div>
    <div data-testid="HoverCard" id="legacy-card"></div>`

  const cards = findHoverCards()
  expect(cards.map(c => c.id)).toEqual(['legacy-card', 'hovercard'])
})
