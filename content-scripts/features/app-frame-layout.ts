import type { ExtensionSettings } from '../../shared/settings'
import addStyles from '../utilities/addStyles'

// 新版 X 使用 main + aside 和两层 grid，旧版的 primaryColumn 等选择器不再匹配。
// 只匹配带右栏的主列，避免影响私信、设置、嵌套的 aside 和特殊宽度页面。
const frame = 'body:not([data-xf-account-analytics]):not([data-xf-radar]) [data-app-frame]:not(:has([data-theater-mode]))'
const shell = `${frame} > div:has(> [data-app-frame-nav])`
const columns = `${shell} > div:has(> main + aside)`
const nav = '[data-app-frame] [data-app-frame-nav]'
const rail = `${nav} > div[class*="--x-sidebar-expanded"]`

const entries = {
  exploreButton: 'a[href="/explore"], a[href="/search"]',
  notificationsButton: 'a[href="/notifications"], a[href^="/notifications/"]',
  messagesButton: 'a[href="/i/chat"], a[href^="/i/chat/"], a[href="/messages"]',
  grokButton: 'a[href="/i/grok"], a[href^="/i/grok?"], a[href="/grok"]',
  xPremiumButton: 'a[href^="/i/premium"], a[href^="/settings/premium"], a[href="/premium"]',
  bookmarksButton: 'a[href="/i/bookmarks"], a[href="/i/history"], a[href="/history"]',
  articles: 'a[href^="/compose/articles"]',
  profileButton: 'a[aria-label="个人资料"], a[aria-label="Profile" i], a[title="个人资料"], a[title="Profile" i]',
  moreMenuButton: 'nav button[aria-label^="更多"], nav button[aria-label^="More" i]',
  chatMoneyButton: 'a[href="/i/money"], a[href="/i/chatmoney"]',
  radarButton: 'a[href="/i/radar"]',
  inspirationButton: 'a[href$="/inspiration"]',
  tweetButton: 'a[href^="/compose/post"], a[href^="/compose/tweet"]',
} satisfies Partial<Record<keyof ExtensionSettings, string>>

export function applyAppFrameLayout(settings: ExtensionSettings) {
  const { timelineWidth, navigationWidth, navigationButtonsLabels } = settings
  const hideRight = settings.sidebarColumn === 'on'
  const css: string[] = []

  if (Number.isFinite(timelineWidth)) {
    // 外框和帖子列表各自有 600px 的上限，需同时覆盖。保留窄屏下的自适应布局。
    css.push(`@media (min-width: 988px) {
      ${frame}:has(> div > div > main + aside) {
        --x-main-column-width: ${timelineWidth}px !important;
        max-width: min(100%, ${timelineWidth + (hideRight ? 320 : 680)}px) !important;
      }
      ${columns} > main {
        --x-timeline-max-width: var(--x-main-column-width) !important;
        max-width: var(--x-main-column-width) !important;
      }
      ${columns} > main [class*="--x-timeline-max-width"] {
        max-width: min(100%, var(--x-main-column-width)) !important;
      }
    }`)
  }
  if (hideRight) {
    css.push(`
      ${columns} > main + aside { display: none !important; }
      @media (min-width: 988px) {
        ${shell}:has(> div > main + aside) {
          grid-template-columns: auto minmax(0, var(--x-main-column-width)) !important;
          justify-content: center !important;
        }
        ${columns} { grid-template-columns: minmax(0, 1fr) !important; }
      }
    `)
  }

  // 原生导航在折叠时为 72px；只修改展开时的宽度。
  if (Number.isFinite(navigationWidth)) {
    css.push(`@media (min-width: 1265px) {
      ${rail} { width: calc(72px + ${navigationWidth - 72}px * var(--x-sidebar-expanded, 0)) !important; }
    }`)
  }
  if (navigationButtonsLabels !== 'always') {
    const collapsed = navigationButtonsLabels === 'hover' ? ':not(:hover):not(:focus-within)' : ''
    css.push(`${rail}${collapsed} { --x-sidebar-open: 0 !important; }`)
  }

  const hidden = (Object.keys(entries) as (keyof typeof entries)[])
    .filter(key => settings[key] === 'off')
    .map(key => entries[key])
  if (hidden.length) {
    css.push(`${nav} :is(${hidden.join(', ')}) { display: none !important; }`)
  }
  addStyles('app-frame-layout', css.join('\n'))
}
