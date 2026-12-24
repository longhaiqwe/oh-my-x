// Load the production extension in Chromium with a synthetic X page and no account.
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

const { chromium } = await import(process.env.X_WEB_PLAYWRIGHT_MODULE || 'playwright-core')
const extension = path.resolve('build/chrome-mv3')
const profile = await mkdtemp(path.join(tmpdir(), 'ohmyx-x-web-'))
const fixture = await readFile(new URL('../test/fixtures/x-web/timeline.html', import.meta.url), 'utf8')
const postId = '2000000000000000000'
const layout = fixture.replace('<main>', '<div class="feed-layout"><main>')
  .replace('</aside>', '</aside></div>')
  .replace('    <div role="article"', '    <div class="timeline-x-timeline-max-width"><div role="article"')
  .replace('      <article role="none">', '      <article>')
  .replace('</article>\n    </div>', '</article>\n    </div></div>')
let context
try {
  context = await chromium.launchPersistentContext(profile, {
    channel: 'chromium',
    ...(process.env.X_WEB_CHROMIUM ? { executablePath: process.env.X_WEB_CHROMIUM } : {}),
    headless: false,
    ignoreDefaultArgs: ['--disable-extensions'],
    args: ['--headless=new', `--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
    viewport: { width: 1440, height: 1000 },
  })
  // Never issue requests to a live account from this test.
  await context.route('**/*', async route => {
    const url = new URL(route.request().url())
    if (url.origin !== 'https://x.com') return route.abort()
    if (url.pathname.endsWith('/HomeTimeline')) {
      return route.fulfill({ json: { data: { tweetResult: { result: {
        __typename: 'Tweet', rest_id: postId, views: { count: url.searchParams.get('views') || '1234' },
        legacy: { conversation_id_str: postId, bookmark_count: 81 },
      } } } } })
    }
    if (!route.request().isNavigationRequest()) return route.abort()
    await route.fulfill({
      contentType: 'text/html; charset=utf-8',
      body: `<!doctype html><html data-theme="light"><head><style>
        body { margin: 0; }
        [data-app-frame] {
          --x-main-column-width: 600px;
          --x-fg-brand: #a33bff;
          display: grid;
          grid-template-columns: auto minmax(0, 1fr);
          max-width: 1280px;
          margin-inline: auto;
        }
        [data-app-frame-nav] { width: 256px; }
        [data-app-frame-nav] > div { width: 256px; }
        [data-app-frame-nav] nav { display: flex; flex-direction: column; padding: 12px; }
        [data-app-frame-nav] nav a { display: flex; flex-direction: row; align-items: center; height: 48px; width: 100%; }
        [data-app-frame-nav] .nav-pill { display: inline-flex; align-items: center; padding: 10px; }
        .opacity-0 { opacity: 0; }
        .feed-layout { display: grid; gap: 24px; grid-template-columns: var(--x-main-column-width) minmax(0, 1fr); }
        .feed-layout > main { min-width: 0; }
        .timeline-x-timeline-max-width {
          --x-timeline-max-width: 600px;
          width: 100%;
          max-width: var(--x-timeline-max-width);
          margin-inline: auto;
        }
        .feed-layout > aside { width: 100%; max-width: 350px; }
        .aside-stack { display: flex; flex-direction: column; gap: 16px; }
        .aside-search-sticky { position: sticky; top: 0; z-index: 10; background: #fff; }
        @media (max-width: 1264px) { [data-app-frame-nav], [data-app-frame-nav] > div { width: 88px; } }
        @media (max-width: 1023px) {
          .feed-layout { grid-template-columns: minmax(0, var(--x-main-column-width)); }
          .feed-layout > aside { display: none; }
        }
        [data-composer] { display: flex; flex-direction: column; gap: 12px; padding: 12px 16px; }
        .composer-editor-grid { display: grid; width: 100%; grid-template-columns: 1fr; }
        .composer-editor-grid > * { grid-column-start: 1; grid-row-start: 1; }
        .composer-actions-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
        .composer-toolbar-row { display: flex; align-items: center; gap: 4px; min-width: 0; flex: 1 1 0%; }
        [data-truncated-list] { display: flex; flex-direction: row; align-items: center; gap: 4px; container-type: inline-size; max-inline-size: 276px; min-width: 0; flex: 1 1 0%; }
        [data-truncated-list] > [data-truncated-item], [data-truncated-list] > [data-truncator] { display: flex; flex-shrink: 0; }
        [data-truncated-list] > [data-truncator] { display: none; }
        @container (inline-size < 76px) { [data-truncated-list] > [data-truncated-item="1"] { display: none; } }
        @container (inline-size < 116px) { [data-truncated-list] > [data-truncated-item="2"] { display: none; } }
        @container (inline-size < 156px) { [data-truncated-list] > [data-truncated-item="3"] { display: none; } }
        @container (inline-size < 196px) { [data-truncated-list] > [data-truncated-item="4"] { display: none; } }
        @container (inline-size < 236px) { [data-truncated-list] > [data-truncated-item="5"] { display: none; } }
        @container (inline-size < 276px) { [data-truncated-list] > [data-truncated-item="6"], [data-truncated-list] > [data-truncated-item="7"] { display: none; } [data-truncated-list] > [data-truncator="0"] { display: flex; } }
        .composer-scope-group { display: flex; align-items: center; gap: 4px; flex-shrink: 0; }
        [data-truncated-list] button, .composer-scope-group button { width: 36px; height: 36px; flex-shrink: 0; border: 0; padding: 0; background: transparent; }
        .composer-actions-row > button[type="submit"] { flex-shrink: 0; width: 62px; height: 36px; }
        #post-counts { display: flex; align-items: center; justify-content: space-between; }
        .flex { display: flex; }
        .inline-flex { display: inline-flex; }
        .flex-1 { flex: 1 1 0%; }
        .min-w-0 { min-width: 0; }
        .shrink-0 { flex-shrink: 0; }
        .contents { display: contents; }
        .items-center { align-items: center; }
        .justify-between { justify-content: space-between; }
        .justify-center { justify-content: center; }
        .overflow-visible { overflow: visible; }
        .overflow-hidden { overflow: hidden; }
        .h-5 { height: 20px; }
        .min-h-5 { min-height: 20px; }
        .h-9 { height: 36px; }
        .w-9 { width: 36px; }
        .px-0 { padding-left: 0; padding-right: 0; }
        .px-2\.5 { padding-left: 10px; padding-right: 10px; }
        .ps-1 { padding-left: 4px; }
        .tabular-nums { font-variant-numeric: tabular-nums; }
        .x-engagement-button {
          display: inline-flex;
          align-items: center;
          background: transparent;
          border: 0;
          padding: 0;
          color: rgb(102, 102, 102);
          font-size: 15px;
          line-height: 20px;
        }
        .x-engagement-pill { position: relative; display: flex; align-items: center; }
        .x-engagement-pill > svg { width: 18.75px; height: 18.75px; flex-shrink: 0; }
        .x-animated-count-visual { font-size: 13px; line-height: 16px; color: rgb(102, 102, 102); }
      </style></head><body>${layout}</body></html>`,
    })
  })
  const isExtensionWorker = worker => /^chrome-extension:\/\/[^/]+\/background\.js$/.test(worker.url())
  const worker = context.serviceWorkers().find(isExtensionWorker) ??
    await context.waitForEvent('serviceworker', { predicate: isExtensionWorker })
  const options = await context.newPage()
  await options.goto(new URL('/popup.html', worker.url()).href)
  await options.evaluate(settings => chrome.storage.local.set(settings), {
    timelineWidth: '760', navigationWidth: '225', tweetButton: 'off',
    radarButton: 'on', navigationButtonsLabels: 'always', viewCount: 'on',
    bookmarkCount: 'on', statRatioEnabled: 'on',
    searchFilterBar: 'on', searchDefaultLatest: 'off', scheduledSidebar: 'on', ownPostAutoSync: 'off',
  })
  const page = context.pages()[0] || await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto('https://x.com/home')
  await page.locator('[data-xf-creator-nav="radar"]').waitFor()
  await page.locator('.xf-favorites-nav').waitFor()
  const composeLink = page.locator('[data-app-frame-nav] a[href="/compose/post"]')
  await composeLink.waitFor({ state: 'hidden' })
  const frame = page.locator('[data-app-frame]')
  assert.equal(await frame.evaluate(el => getComputedStyle(el).getPropertyValue('--x-main-column-width').trim()), '760px')
  assert.equal(await page.locator('[data-app-frame-nav]').evaluate(el => getComputedStyle(el).width), '225px')
  assert.equal(await page.locator('[data-app-frame-nav] > div').evaluate(el => getComputedStyle(el).width), '225px')

  const navAlignment = await page.evaluate(() => {
    const home = document.querySelector('[data-app-frame-nav] a[href="/home"]')
    const homeLeft = home.querySelector('.nav-pill').getBoundingClientRect().left
    const check = (sel) => {
      const el = document.querySelector(sel)
      const label = el.querySelector('[data-label]')
      return {
        sel,
        flexDirection: getComputedStyle(el).flexDirection,
        pillLeftDiff: Math.abs(el.querySelector('.nav-pill').getBoundingClientRect().left - homeLeft),
        dataLabelMatches: Boolean(label && label.getAttribute('data-label') === el.getAttribute('aria-label')),
        svgCount: el.querySelectorAll('svg').length,
        hasOpacity0: Boolean(el.querySelector('.opacity-0')),
      }
    }
    return [check('.xf-favorites-nav'), check('[data-xf-creator-nav="radar"]')]
  })
  for (const item of navAlignment) {
    assert.equal(item.flexDirection, 'row', `${item.sel} should stay row-aligned`)
    assert.ok(item.pillLeftDiff <= 1, `${item.sel} pill left offset diff ${item.pillLeftDiff} > 1`)
    assert.equal(item.dataLabelMatches, true, `${item.sel} data-label mismatch`)
    assert.equal(item.svgCount, 1, `${item.sel} should keep single SVG`)
    assert.equal(item.hasOpacity0, false, `${item.sel} should not keep opacity-0`)
  }

  const widths = () => page.evaluate(() => {
    const main = document.querySelector('.feed-layout > main').getBoundingClientRect()
    const post = document.querySelector('#post-text').getBoundingClientRect()
    const sidebar = document.querySelector('.feed-layout > aside').getBoundingClientRect()
    return {
      reading: main.width,
      post: post.width,
      sidebar: sidebar.width,
      overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    }
  })
  assert.deepEqual(await widths(), { reading: 760, post: 760, sidebar: 424, overflow: false })
  await page.locator('[data-testid="xf-insert-link-presentation"]').waitFor()
  await page.locator('.xf-ai-repost-fallback-bar').waitFor()
  const checkComposerLayout = async (label) => {
    const state = await page.evaluate(() => {
      const composer = document.querySelector('[data-composer="v1"]')
      const row = composer.querySelector('.composer-toolbar-row')
      const truncated = composer.querySelector('[data-truncated-list]')
      const group = composer.querySelector('[data-testid="xf-insert-link-presentation"]')
      const grid = composer.querySelector('.composer-editor-grid')
      const fallback = composer.querySelector('.xf-ai-repost-fallback-bar')
      const submit = composer.querySelector('button[type="submit"]')
      const visibleControls = [
        ...Array.from(truncated.querySelectorAll('button')).filter(el => el.getBoundingClientRect().width > 0),
        ...Array.from(composer.querySelectorAll('.composer-scope-group button')),
        ...Array.from(group.querySelectorAll('.xf-insert-link-button')),
        submit,
      ].map((el) => {
        const r = el.getBoundingClientRect()
        return {
          name: el.getAttribute('aria-label') || el.textContent?.trim(),
          left: Math.round(r.left * 10) / 10,
          right: Math.round(r.right * 10) / 10,
          width: Math.round(r.width * 10) / 10,
        }
      })
      return {
        groupInRow: group?.parentElement === row,
        groupOutsideTruncated: !truncated.contains(group),
        fallbackOutsideGrid: Boolean(fallback && !grid.contains(fallback) && fallback.nextElementSibling === grid),
        visibleControls,
      }
    })
    assert.equal(state.groupInRow, true, `${label}: plugin buttons must mount inside .composer-toolbar-row`)
    assert.equal(state.groupOutsideTruncated, true, `${label}: plugin buttons must be outside [data-truncated-list]`)
    assert.equal(state.fallbackOutsideGrid, true, `${label}: AI summary bar must sit above .composer-editor-grid`)
    for (let i = 0; i < state.visibleControls.length - 1; i++) {
      const prev = state.visibleControls[i]
      const next = state.visibleControls[i + 1]
      assert.ok(prev.right <= next.left + 1, `${label}: overlap between ${prev.name} (${prev.right}) and ${next.name} (${next.left}): ${JSON.stringify(state.visibleControls)}`)
    }
  }
  await checkComposerLayout('composer-760px')
  await page.setViewportSize({ width: 1120, height: 1000 })
  assert.deepEqual(await widths(), { reading: 658, post: 658, sidebar: 350, overflow: false })
  await page.setViewportSize({ width: 1000, height: 1000 })
  assert.deepEqual(await widths(), { reading: 760, post: 760, sidebar: 0, overflow: false })
  await page.setViewportSize({ width: 1440, height: 1000 })
  await options.evaluate(() => chrome.storage.local.set({ timelineWidth: 800 }))
  await page.waitForFunction(() => document.querySelector('main').getBoundingClientRect().width === 800)
  assert.deepEqual(await widths(), { reading: 800, post: 800, sidebar: 391, overflow: false })
  await page.setViewportSize({ width: 1120, height: 1000 })
  await options.evaluate(() => chrome.storage.local.set({ sidebarColumn: 'on' }))
  await page.locator('.feed-layout > aside').waitFor({ state: 'hidden' })
  assert.deepEqual(await widths(), { reading: 800, post: 800, sidebar: 0, overflow: false })
  await options.evaluate(() => chrome.storage.local.set({ sidebarColumn: 'off', timelineWidth: 600 }))
  await page.locator('.feed-layout > aside').waitFor()
  assert.deepEqual(await widths(), { reading: 600, post: 600, sidebar: 350, overflow: false })
  await options.close()
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.locator('#xf-sched-side').waitFor()
  await checkComposerLayout('composer-600px')
  const schedPlacement = await page.evaluate(() => {
    const sched = document.getElementById('xf-sched-side')
    const sticky = document.querySelector('.aside-search-sticky')
    const card = document.querySelector('section.aside-card')
    return {
      insideSticky: Boolean(sticky?.contains(sched)),
      afterSticky: sched?.previousElementSibling === sticky,
      beforeCard: sched?.nextElementSibling === card,
      noOverlap: sched.getBoundingClientRect().bottom <= card.getBoundingClientRect().top + 1,
    }
  })
  assert.deepEqual(schedPlacement, { insideSticky: false, afterSticky: true, beforeCard: true, noOverlap: true })

  const editor = page.locator('[data-composer] textarea')
  await editor.fill('# Example')
  await editor.press('Control+Shift+M')
  assert.notEqual(await editor.inputValue(), '# Example')
  await editor.fill('First\nSecond')
  await editor.evaluate(el => {
    el.setSelectionRange(0, el.value.length)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await page.locator('[data-xf-composer-format="bullet"]').click()
  assert.equal(await editor.inputValue(), '• First\n• Second')

  // The preview grid changes layout while keeping the native tile order.
  await page.evaluate(() => {
    const dropzone = document.createElement('div')
    dropzone.setAttribute('data-media-upload-dropzone', '')
    const group = document.createElement('div')
    for (const id of ['first', 'second']) {
      const tile = document.createElement('div')
      tile.id = id
      const image = document.createElement('img')
      image.src = URL.createObjectURL(new Blob([], { type: 'image/png' }))
      tile.append(image)
      group.append(tile)
    }
    dropzone.append(group)
    document.querySelector('[data-composer]').append(dropzone)
  })
  const mediaGrid = page.locator('[data-xf-web-media-grid]')
  await mediaGrid.waitFor()
  assert.equal(await mediaGrid.evaluate(el => getComputedStyle(el).display), 'grid')
  assert.deepEqual(await mediaGrid.evaluate(el => [...el.children].map(tile => tile.id)), ['first', 'second'])

  await page.evaluate(() => fetch('/i/api/graphql/fixture1234567890/HomeTimeline'))
  const views = page.locator('[data-xf-view-count-link]')
  await views.waitFor()
  assert.equal(await views.getAttribute('href'), `/example/status/${postId}/analytics`)
  for (const count of [2000, 3000, 4000]) {
    await page.evaluate(value => fetch(`/i/api/graphql/fixture1234567890/HomeTimeline?views=${value}`), count)
    await page.waitForFunction(value => document.querySelector('[data-xf-view-count-link]')?.dataset.xfViewCountValue === String(value), count)
    assert.equal(await views.count(), 1)
  }

  const bookmarkCounter = page.locator('.xf-bookmark-counter')
  await bookmarkCounter.waitFor()
  assert.equal((await bookmarkCounter.textContent())?.trim(), '81')
  await page.waitForTimeout(400)
  const checkEngagementBar = async (label) => {
    const state = await page.evaluate(() => {
      const group = document.querySelector('#post-counts')
      const counters = document.querySelectorAll('.xf-bookmark-counter')
      const bmPill = group.querySelector('[data-engagement-action="bookmark"] button .x-engagement-pill')
      const rightContainer = group.lastElementChild
      const shareBtn = rightContainer.querySelector('button[data-engagement-action="share"]')
      const controls = [
        ['reply', group.querySelector('[data-engagement-action="reply"] button')],
        ['retweet', group.querySelector('[data-engagement-action="retweet"] button')],
        ['like', group.querySelector('[data-engagement-action="like"] button')],
        ['views', group.querySelector('[data-xf-view-count-link]')],
        ['grok', group.querySelector('button[aria-label="解释这个帖子"]')],
        ['bookmark', group.querySelector('[data-engagement-action="bookmark"] button')],
        ['share', shareBtn],
      ].map(([name, el]) => {
        if (!el) return { name, missing: true, groupHtml: group?.outerHTML.slice(0, 1200) }
        const r = el.getBoundingClientRect()
        return { name, left: Math.round(r.left * 10) / 10, right: Math.round(r.right * 10) / 10, width: Math.round(r.width * 10) / 10 }
      })
      return {
        counterCount: counters.length,
        counterInPill: counters.length === 1 && Boolean(bmPill?.contains(counters[0])),
        shareIsLast: rightContainer.lastElementChild === shareBtn,
        likeBadges: group.querySelectorAll('[data-engagement-action="like"] .xf-stat-ratio-badge').length,
        controls,
      }
    })
    assert.equal(state.counterCount, 1, `${label}: expected 1 bookmark counter, got ${state.counterCount}`)
    assert.equal(state.counterInPill, true, `${label}: bookmark counter must stay inside .x-engagement-pill`)
    assert.equal(state.shareIsLast, true, `${label}: share button must remain last child`)
    const missing = state.controls.filter(c => c.missing)
    assert.equal(missing.length, 0, `${label}: missing controls: ${JSON.stringify(missing)}`)
    for (let i = 0; i < state.controls.length - 1; i++) {
      const prev = state.controls[i]
      const next = state.controls[i + 1]
      assert.ok(prev.right <= next.left + 1, `${label}: overlap between ${prev.name} (${prev.right}) and ${next.name} (${next.left}): ${JSON.stringify(state.controls)}`)
    }
    return state
  }
  await checkEngagementBar('home')

  await page.evaluate(() => {
    history.pushState({}, '', '/example')
    document.querySelector('main').insertAdjacentHTML('afterbegin', '<a href="/example/verified_followers">1,000 关注者</a>')
  })
  await page.locator('[data-engagement-action="like"] .xf-stat-ratio-badge').waitFor()
  await page.waitForTimeout(400)
  const profileState = await checkEngagementBar('profile')
  assert.equal(profileState.likeBadges, 1)
  const spacingCheck = await page.evaluate(() => {
    const group = document.querySelector('#post-counts')
    const rightEdgeOf = (el) => {
      const badge = el.querySelector('.xf-stat-ratio-badge')
      const target = badge || el.querySelector('button, a') || el
      return Math.max(target.getBoundingClientRect().right, el.querySelector('button, a')?.getBoundingClientRect().right ?? 0)
    }
    const items = [
      group.querySelector('[data-engagement-action="reply"]'),
      group.querySelector('[data-engagement-action="retweet"]'),
      group.querySelector('[data-engagement-action="like"]'),
      group.querySelector('[data-xf-view-count-slot]'),
    ]
    const grokLeft = group.querySelector('button[aria-label="解释这个帖子"]').getBoundingClientRect().left
    const gaps = [
      items[1].getBoundingClientRect().left - rightEdgeOf(items[0]),
      items[2].getBoundingClientRect().left - rightEdgeOf(items[1]),
      items[3].getBoundingClientRect().left - rightEdgeOf(items[2]),
      grokLeft - rightEdgeOf(items[3]),
    ].map(v => Math.round(v * 10) / 10)
    return { gaps, spread: Math.round((Math.max(...gaps) - Math.min(...gaps)) * 10) / 10 }
  })
  assert.ok(spacingCheck.spread <= 24, `profile engagement bar spacing uneven: ${JSON.stringify(spacingCheck)}`)

  await page.evaluate(() => {
    history.pushState({}, '', '/search?q=example&f=live')
    const tabs = document.createElement('div')
    tabs.setAttribute('role', 'tablist')
    tabs.innerHTML = '<a role="tab" href="/search?q=example&f=live">Latest</a>'
    document.querySelector('main').prepend(tabs)
  })
  await page.locator('.xf-search-filters').waitFor()
  const articleStatusId = ((BigInt(Date.now() - 2 * 3600_000) - 1288834974657n) << 22n).toString()
  await page.evaluate((statusId) => {
    history.pushState({}, '', `/example/status/${statusId}`)
    document.querySelector('main').innerHTML = `
      <article>
        <a data-article-part="cover" href="/example/status/${statusId}/photo/1"></a>
        <h1 data-article-part="title">Example Article</h1>
        <div data-article-part="byline">15 分钟阅读</div>
        <div data-article-part="body"><p>Body paragraph</p></div>
        <div class="meta-row">
          <a href="/example/status/${statusId}">2 小时前</a>
          <a href="/example/status/${statusId}/analytics"><div>4,237</div><div>浏览</div></a>
        </div>
        <div role="group" aria-label="7 条回复、18 转帖、56 次点赞、83 次收藏、4237 次观看">
          <div data-engagement-action="reply"><button type="button" aria-label="7 条回复。回复"><span class="x-animated-count-visual">7</span></button></div>
          <div data-engagement-action="retweet"><button type="button" aria-label="18 次转帖。转帖" aria-pressed="false"><span class="x-animated-count-visual">18</span></button></div>
          <div data-engagement-action="like"><button type="button" aria-label="56 次点赞。点赞" aria-pressed="false"><span class="x-animated-count-visual">56</span></button></div>
          <div data-engagement-action="bookmark"><button type="button" aria-label="83 次加入书签。加入书签" aria-pressed="false"><span class="x-animated-count-visual">83</span></button></div>
        </div>
      </article>`
    const bottomLike = document.querySelector('[data-engagement-action="like"] button')
    bottomLike.addEventListener('click', () => {
      bottomLike.setAttribute('aria-pressed', 'true')
      bottomLike.setAttribute('aria-label', '57 次点赞。已点赞')
      bottomLike.querySelector('span').textContent = '57'
    })
  }, articleStatusId)
  const topStats = page.locator('.xf-article-top-stats')
  await topStats.waitFor()
  await page.locator('.xf-article-top-stats [data-stat="views"] [data-xf-viral-badge="1"]').waitFor()
  await page.locator('.meta-row a[href$="/analytics"] [data-xf-viral-badge="1"]').waitFor()
  const topStatsCheck = await page.evaluate(() => {
    const bar = document.querySelector('.xf-article-top-stats')
    return {
      afterByline: bar?.previousElementSibling?.getAttribute('data-article-part') === 'byline',
      beforeBody: bar?.nextElementSibling?.getAttribute('data-article-part') === 'body',
      values: Array.from(bar.querySelectorAll('.xf-article-top-stat-val')).map(el => el.textContent?.trim()),
      viewsHref: bar.querySelector('[data-stat="views"]')?.getAttribute('href'),
      topVelocity: bar.querySelector('[data-stat="views"] [data-xf-viral-badge="1"]')?.textContent?.trim(),
      bottomVelocity: document.querySelector('.meta-row a[href$="/analytics"] [data-xf-viral-badge="1"]')?.textContent?.trim(),
    }
  })
  assert.deepEqual(topStatsCheck.afterByline, true)
  assert.deepEqual(topStatsCheck.beforeBody, true)
  assert.deepEqual(topStatsCheck.values, ['7', '18', '56', '83', '4,237'])
  assert.equal(topStatsCheck.viewsHref, `/example/status/${articleStatusId}/analytics`)
  assert.match(topStatsCheck.topVelocity || '', /\/h$/)
  assert.equal(topStatsCheck.topVelocity, topStatsCheck.bottomVelocity)
  await topStats.locator('[data-stat="like"]').click()
  await page.waitForFunction(() => document.querySelector('.xf-article-top-stats [data-stat="like"] .xf-article-top-stat-val')?.textContent?.trim() === '57')
  assert.equal(await topStats.locator('[data-stat="views"] [data-xf-viral-badge="1"]').textContent(), topStatsCheck.topVelocity)

  await page.evaluate(() => {
    history.pushState({}, '', '/i/chat/example')
    document.querySelector('main').innerHTML = `
      <form role="search"><textarea aria-label="Search chat"></textarea></form>
      <form><div style="display:flex"><textarea aria-label="Message"></textarea></div>
      <button type="submit">Send</button></form>`
  })
  await page.locator('.xf-chat-own-post-button').waitFor()
  assert.equal(await page.locator('form[role="search"] .xf-chat-own-post-button').count(), 0)
  assert.deepEqual(errors, [])
  console.log('x-web production extension smoke passed (layout, navigation, textarea, media preview, views, bookmark counter, profile stat ratio, schedule sidebar, article top stats, SPA search, Chat)')
} finally {
  await context?.close()
  await rm(profile, { recursive: true, force: true })
}
