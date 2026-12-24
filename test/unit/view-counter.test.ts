import { describe, it, expect, beforeEach } from 'vitest'
import {
  getCachedTweetViews,
  hasNativeAnalyticsLink,
  resetViewMetricsCacheForTest,
  setCachedViewMetricForTest,
  setViewCountEnabled,
  updateViewCounters,
} from '../../content-scripts/features/view-counter'
import { cleanupViralRadar, runViralRadar } from '../../content-scripts/features/viral-radar'
import { addStatRatioBadges } from '../../content-scripts/options/stat-ratio'

function createRedesignedTweet({
  handle = 'duange6099',
  id = '2130902648710934691',
  viewsAttr,
  viewsTweetId,
  liked = false,
  datetime = '2026-12-15T01:00:00.000Z',
  withNativeAnalytics = false,
}: {
  handle?: string
  id?: string
  viewsAttr?: string
  viewsTweetId?: string
  liked?: boolean
  datetime?: string
  withNativeAnalytics?: boolean
} = {}) {
  const article = document.createElement('article')
  article.setAttribute('data-testid', 'tweet')
  if (viewsAttr !== undefined) article.setAttribute('data-xf-view-count', viewsAttr)
  if (viewsTweetId !== undefined) article.setAttribute('data-xf-view-tweet-id', viewsTweetId)

  article.innerHTML = `
    <div data-testid="UserAvatar-Container-${handle}"></div>
    <div data-testid="User-Name">
      <a href="/${handle}">@${handle}</a>
      <a href="/${handle}/status/${id}"><time datetime="${datetime}">2小时</time></a>
    </div>
    ${withNativeAnalytics ? `<a href="/${handle}/status/${id}/analytics" aria-label="63,889 次查看"><span>6.3万 查看</span></a>` : ''}
    <div>
      <div role="group" id="id__${id}">
        <div class="css-g5y9jx r-13awgt0">
          <button data-testid="reply" aria-label="12 回复。回复" style="color: rgb(83, 100, 113);">
            <svg></svg>
            <span data-testid="app-text-transition-container"><span style="color: rgb(83, 100, 113); font-size: 13px;">12</span></span>
          </button>
        </div>
        <div class="css-g5y9jx r-13awgt0">
          <button data-testid="retweet" aria-label="45 次转帖。转帖">45</button>
        </div>
        <div class="css-g5y9jx r-13awgt0">
          <button data-testid="${liked ? 'unlike' : 'like'}" aria-label="195 喜欢次数。喜欢" style="color: ${liked ? 'rgb(249, 24, 128)' : 'rgb(83, 100, 113)'};">195</button>
        </div>
        <div class="css-g5y9jx r-1wron08">
          <button aria-label="Grok 操作"></button>
        </div>
        <div class="css-g5y9jx r-1wron08">
          <button data-testid="bookmark" aria-label="书签"></button>
        </div>
      </div>
    </div>
  `
  return article
}

describe('view-counter 与爆款雷达/数据比例联动', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
    window.history.replaceState({}, '', '/home')
    resetViewMetricsCacheForTest()
    setViewCountEnabled(true)
    cleanupViralRadar()
  })

  it('在 X 隐藏列表曝光数时，在喜欢按钮右侧补回原生风格曝光按钮，且已点赞时不染粉色', () => {
    const article = createRedesignedTweet({ viewsAttr: '41018', viewsTweetId: '2130902648710934691', liked: true })
    document.body.appendChild(article)

    const changed = updateViewCounters()
    expect(changed).toBe(true)

    const group = article.querySelector('[role="group"]')!
    const likeSlot = group.querySelector('button[data-testid="unlike"]')!.parentElement!
    const viewSlot = likeSlot.nextElementSibling as HTMLElement
    expect(viewSlot).not.toBeNull()
    expect(viewSlot.classList.contains('xf-view-count-slot')).toBe(true)
    // xf- 前缀排在最前面，保证 MutationObserver 跳过自身写入
    expect(viewSlot.className.startsWith('xf-')).toBe(true)

    const link = viewSlot.querySelector<HTMLAnchorElement>('[data-xf-view-count-link="1"]')!
    expect(link.getAttribute('href')).toBe('/duange6099/status/2130902648710934691/analytics')
    expect(link.dataset.xfViewCountValue).toBe('41018')
    expect(link.querySelector('.xf-view-count-num')?.textContent).toBe('4.1万')
    // 颜色采样优先取中性灰 reply 按钮，而不是已点赞的 unlike 按钮
    expect(link.style.color).toBe('rgb(83, 100, 113)')
  })

  it('暗黑模式下不被 X 原生 .css-146c3p1 的黑色文字覆盖，数字容器强制继承外层颜色', () => {
    const xNativeStyle = document.createElement('style')
    xNativeStyle.textContent = '.css-146c3p1 { color: rgb(0, 0, 0); display: inline; padding: 0px; }'
    document.head.appendChild(xNativeStyle)

    const article = createRedesignedTweet({ viewsAttr: '14000', viewsTweetId: '2130902648710934691' })
    const replyBtn = article.querySelector<HTMLElement>('button[data-testid="reply"]')!
    replyBtn.style.color = 'rgb(113, 118, 123)'
    replyBtn.querySelectorAll<HTMLElement>('span').forEach((s) => {
      s.style.color = 'rgb(113, 118, 123)'
    })
    document.body.appendChild(article)

    updateViewCounters()

    const link = article.querySelector<HTMLElement>('[data-xf-view-count-link="1"]')!
    const textWrap = link.querySelector<HTMLElement>('.xf-view-count-text')!
    const numSpan = link.querySelector<HTMLElement>('.xf-view-count-num')!
    const styleEl = document.getElementById('xf-view-count-styles')!

    expect(link.style.color).toBe('rgb(113, 118, 123)')
    expect(styleEl.textContent).toContain('.xf-view-count-link .xf-view-count-text')
    expect(styleEl.textContent).toContain('color: inherit !important')
    expect(window.getComputedStyle(textWrap).color).toBe('rgb(113, 118, 123)')
    expect(window.getComputedStyle(numSpan).color).toBe('rgb(113, 118, 123)')
    xNativeStyle.remove()
  })

  it('x-web 底栏注入曝光槽位时让左侧 4 项统一均分剩余空间', () => {
    const article = createRedesignedTweet({ viewsAttr: '41018', viewsTweetId: '2130902648710934691' })
    document.body.appendChild(article)
    updateViewCounters()

    const css = document.getElementById('xf-view-count-styles')!.textContent!
    expect(css).toContain('[role="group"][id$="-counts"]:has(> .xf-view-count-slot) > [data-engagement-action]')
    expect(css).toContain('flex: 1 1 auto !important;')
  })

  it('x-web 零互动推文没有数字节点时，不采样 15px 按钮本体字号，保持 13px/16px', () => {
    document.body.innerHTML = `
      <div data-app-frame>
        <div role="article" data-href="/u/status/100" data-xf-view-count="326" data-xf-view-tweet-id="100"
             aria-labelledby="zero-counts">
          <div id="zero-counts" role="group">
            <div data-engagement-action="reply"><button style="font-size: 15px; line-height: 20px; color: rgb(102, 102, 102);"><svg></svg></button></div>
            <div data-engagement-action="retweet"><button style="font-size: 15px; line-height: 20px;"><svg></svg></button></div>
            <div data-engagement-action="like"><button style="font-size: 15px; line-height: 20px;"><svg></svg></button></div>
          </div>
        </div>
      </div>`

    updateViewCounters()
    const zeroText = document.querySelector<HTMLElement>('[data-href="/u/status/100"] .xf-view-count-text')!
    expect(zeroText.style.fontSize).toBe('13px')
    expect(zeroText.style.lineHeight).toBe('16px')

    // 页面其他推文存在 13px 数字节点时直接复用该数字节点
    document.body.insertAdjacentHTML('beforeend', `
      <div id="other-counts" role="group">
        <div data-engagement-action="reply"><button style="font-size: 15px;"><span class="x-animated-count-visual" style="font-size: 13px; line-height: 16px;">1</span></button></div>
      </div>`)
    document.querySelector('[data-xf-view-count-slot]')?.remove()
    updateViewCounters()
    const zeroTextWithPeer = document.querySelector<HTMLElement>('[data-href="/u/status/100"] .xf-view-count-text')!
    expect(zeroTextWithPeer.style.fontSize).toBe('13px')
    expect(zeroTextWithPeer.style.lineHeight).toBe('16px')
  })

  it('推文已有原生浏览量入口（如详情页主帖）时不重复注入', () => {
    const article = createRedesignedTweet({ viewsAttr: '63889', withNativeAnalytics: true })
    document.body.appendChild(article)

    expect(hasNativeAnalyticsLink(article)).toBe(true)
    updateViewCounters()
    expect(article.querySelector('[data-xf-view-count-slot]')).toBeNull()
  })

  it('更新曝光数字时保留同容器里的比例徽章与流速徽章', () => {
    const article = createRedesignedTweet({ viewsAttr: '41018', viewsTweetId: '2130902648710934691' })
    document.body.appendChild(article)
    updateViewCounters()

    const textWrap = article.querySelector('.xf-view-count-text')!
    textWrap.insertAdjacentHTML('beforeend', '<span class="xf-stat-ratio-badge">良好</span><span data-xf-viral-badge="1">🚀 2万/h</span>')

    article.setAttribute('data-xf-view-count', '52300')
    updateViewCounters()

    expect(article.querySelector('.xf-view-count-num')?.textContent).toBe('5.2万')
    expect(article.querySelector('.xf-stat-ratio-badge')).not.toBeNull()
    expect(article.querySelector('[data-xf-viral-badge="1"]')).not.toBeNull()
  })

  it('虚拟列表复用 DOM 节点换成另一条推文时，不误读旧推文的 data-xf-view-count', () => {
    const article = createRedesignedTweet({
      id: '999000111',
      viewsAttr: '88888',
      viewsTweetId: '111000222', // 旧推文 ID，与当前 999000111 不一致
    })
    document.body.appendChild(article)

    expect(getCachedTweetViews(article)).toBeNull()
    updateViewCounters()
    expect(article.querySelector('[data-xf-view-count-slot]')).toBeNull()

    setCachedViewMetricForTest('999000111', 255)
    updateViewCounters()
    expect(article.querySelector('.xf-view-count-num')?.textContent).toBe('255')
  })

  it('关闭「浏览量」开关后立即清除注入槽位与样式，且爆款雷达仍可出高亮和独立流速标签', async () => {
    const now = Date.parse('2026-12-15T03:00:00.000Z')
    const origNow = Date.now
    Date.now = () => now
    try {
      const article = createRedesignedTweet({
        viewsAttr: '30000',
        viewsTweetId: '2130902648710934691',
        datetime: '2026-12-15T01:00:00.000Z', // 2 小时 3 万浏览 = 1.5万/h (viral)
      })
      document.body.appendChild(article)

      updateViewCounters()
      await runViralRadar(true)
      expect(article.querySelector('[data-xf-view-count-link="1"] [data-xf-viral-badge="1"]')?.textContent).toContain('1.5万/h')
      expect(article.getAttribute('data-xf-viral-highlight')).toBe('viral')

      // 关闭浏览量显示：清掉底栏浏览量槽位，爆款雷达自动切到独立槽位继续工作
      setViewCountEnabled(false)
      expect(article.querySelector('[data-xf-view-count-slot]')).toBeNull()
      expect(document.getElementById('xf-view-count-styles')).toBeNull()

      await runViralRadar()
      expect(article.getAttribute('data-xf-viral-highlight')).toBe('viral')
      expect(article.querySelector('[data-xf-viral-slot="1"] [data-xf-viral-badge="1"]')?.textContent).toContain('1.5万/h')

      // 重新开启浏览量显示：爆款雷达自动回到曝光按钮内并移除独立槽位
      setViewCountEnabled(true)
      updateViewCounters()
      await runViralRadar()
      expect(article.querySelector('[data-xf-viral-slot="1"]')).toBeNull()
      expect(article.querySelector('[data-xf-view-count-link="1"] [data-xf-viral-badge="1"]')?.textContent).toContain('1.5万/h')
    } finally {
      Date.now = origNow
    }
  })

  it('个人主页改版无原生曝光入口时，数据比例徽章在曝光开/关两种状态下都能正确计算', () => {
    window.history.replaceState({}, '', '/duange6099')
    document.body.innerHTML = `<a href="/duange6099/followers">10,000 关注者</a>`
    const article = createRedesignedTweet({
      handle: 'duange6099',
      id: '2130902648710934691',
      viewsAttr: '41018',
      viewsTweetId: '2130902648710934691',
    })
    document.body.appendChild(article)

    // 1. 浏览量开启：补回曝光按钮并显示曝光/粉丝比例徽章 + 点赞占曝光比例
    updateViewCounters()
    addStatRatioBadges('*')

    const viewLink = article.querySelector('[data-xf-view-count-link="1"]')!
    const viewRatioBadge = viewLink.querySelector('.xf-stat-ratio-badge')
    expect(viewRatioBadge).not.toBeNull()
    expect(viewRatioBadge?.querySelector('.xf-badge-text')?.textContent).toBe('良好')
    expect(viewRatioBadge?.querySelector('.xf-tt-sub')?.textContent).toContain('41,018')

    const likeRatioBadge = article.querySelector('button[data-testid="like"] .xf-stat-ratio-badge')!
    expect(likeRatioBadge.querySelector('.xf-tt-sub')?.textContent).toContain('占曝光 0.48%')

    // 2. 浏览量关闭：不强行画曝光按钮，但点赞徽章的悬停详情仍保留「占曝光」比例
    setViewCountEnabled(false)
    document.querySelectorAll('.xf-stat-ratio-badge').forEach((el) => el.remove())
    addStatRatioBadges('*')

    expect(article.querySelector('[data-xf-view-count-link="1"]')).toBeNull()
    const likeBadgeAfter = article.querySelector('button[data-testid="like"] .xf-stat-ratio-badge')!
    expect(likeBadgeAfter.querySelector('.xf-tt-sub')?.textContent).toContain('占曝光 0.48%')
  })

  it('详情页数字滚动动画期间不把旧新数字拼成假爆款，且后续曝光增长与时间推进会自动重算', async () => {
    const origNow = Date.now
    let currentNow = Date.parse('2026-12-16T02:31:00.000Z') // 发帖后约 11.42 小时
    Date.now = () => currentNow
    try {
      window.history.replaceState({}, '', '/author/status/2133000000000000001')
      const article = document.createElement('article')
      article.setAttribute('data-testid', 'tweet')
      article.innerHTML = `
        <div role="link">
          <a href="/quoted/status/2127327465060343811/photo/1"></a>
          <time datetime="2026-11-30T09:02:46.000Z">11月30日</time>
        </div>
        <div>
          <a href="/author/status/2133000000000000001">
            <time datetime="2026-12-15T15:06:00.000Z">下午11:06 · 2026年12月15日</time>
          </a>
          <a href="/author/status/2133000000000000001/analytics" class="css-146c3p1">
            <div class="r-1udh08x">
              <span style="position:absolute"><span><span>628</span></span></span>
              <span data-testid="app-text-transition-container"><span><span>637</span></span></span>
            </div>
            <span><span>查看</span></span>
          </a>
        </div>
        <div><div role="group" id="id__detail"><button data-testid="like">5</button></div></div>
      `
      document.body.appendChild(article)

      await runViralRadar(true)
      // 637 / 11.42h ≈ 56/h（normal），绝不能把 628+637 拼成 628637 算成 5.5万/h
      expect(article.dataset.xfViralKey?.startsWith('2133000000000000001|637|')).toBe(true)
      expect(article.getAttribute('data-xf-viral-highlight')).toBeNull()
      expect(article.querySelector('[data-xf-viral-badge="1"]')).toBeNull()

      // 原生浏览量后续增长到 2.5万（约 2.2k/h，potential），无需 force 也应立即更新
      const transition = article.querySelector<HTMLElement>('[data-testid="app-text-transition-container"]')!
      transition.innerHTML = '<span><span>2.5万</span></span>'
      await runViralRadar()
      expect(article.getAttribute('data-xf-viral-highlight')).toBe('potential')
      expect(article.querySelector('[data-xf-viral-badge="1"]')?.textContent).toBe('🚀 2.2k/h')

      // 同一标签页放置 20 小时后（共 31.42h，流速降为 796/h < 1000），再次扫描应撤掉过期潜力标签
      currentNow += 20 * 60 * 60 * 1000
      await runViralRadar()
      expect(article.getAttribute('data-xf-viral-highlight')).toBeNull()
      expect(article.querySelector('[data-xf-viral-badge="1"]')).toBeNull()
    } finally {
      Date.now = origNow
    }
  })
})
