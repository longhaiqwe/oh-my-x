// DOM contracts shared by the content script and the page-world interceptor.
export const X_WEB_FRAME = '[data-app-frame]'
export const X_WEB_NAV = '[data-app-frame-nav]'
export const X_WEB_HEADER = '[data-page-header]'
export const X_WEB_COMPOSER = '[data-composer]'
export const X_WEB_TWEET = '[role="article"][data-href*="/status/"]'
export const X_WEB_DETAIL_TWEET = 'article:not([role="none"]):has([data-engagement-action])'
export const LEGACY_TWEET = 'article[data-testid="tweet"]'
export const TWEET_SELECTOR = `${LEGACY_TWEET}, ${X_WEB_TWEET}, ${X_WEB_DETAIL_TWEET}`
export const NAV_SELECTOR = `nav[role="navigation"], ${X_WEB_NAV} nav`
export const PROFILE_LINK_SELECTOR = `a[data-testid="AppTabBar_Profile_Link"], ${X_WEB_NAV} a:has([data-icon="icon-person"])`
export const MAIN_SELECTOR = `[data-testid="primaryColumn"], ${X_WEB_FRAME} main`
export const SIDEBAR_SELECTOR = `[data-testid="sidebarColumn"], ${X_WEB_FRAME} aside`
export const COUNTS_SELECTOR = '[role="group"][id*="id__"]:only-child, [role="group"][id$="-counts"]'

export function isXWeb(doc: Document = document): boolean {
  return Boolean(doc.querySelector(X_WEB_FRAME))
}

export function closestTweet(node: Element | null): HTMLElement | null {
  const legacy = node?.closest<HTMLElement>(LEGACY_TWEET)
  if (legacy) return legacy.parentElement?.closest<HTMLElement>(LEGACY_TWEET) ?? legacy
  const feed = node?.closest<HTMLElement>(X_WEB_TWEET)
  if (feed) return feed.parentElement?.closest<HTMLElement>(X_WEB_TWEET) ?? feed
  return node?.closest(X_WEB_FRAME) ? node.closest<HTMLElement>(X_WEB_DETAIL_TWEET) : null
}

export function findTweets(root: ParentNode = document): HTMLElement[] {
  const doc = (root as Node).nodeType === 9 ? root as Document : root.ownerDocument
  const selector = doc && isXWeb(doc) ? TWEET_SELECTOR : LEGACY_TWEET
  return [...root.querySelectorAll<HTMLElement>(selector)].filter(tweet => closestTweet(tweet) === tweet)
}

export function getTweetSection(tweet: Element, section: 'author' | 'time' | 'text' | 'attachments' | 'counts'): HTMLElement | null {
  if (!tweet.hasAttribute('aria-labelledby') && !tweet.matches(X_WEB_TWEET) && !tweet.closest(X_WEB_FRAME)) return null
  const inner = tweet.querySelector(':scope > article[role="none"]')
  const labelledBy = tweet.getAttribute('aria-labelledby') || inner?.getAttribute('aria-labelledby')
  const labelIds = labelledBy?.split(/\s+/) ?? []
  for (const id of labelIds) {
    if (!id.endsWith(`-${section}`)) continue
    const node = tweet.querySelector<HTMLElement>(`[id="${escapeAttribute(id)}"]`)
    if (node) return node
  }
  return [...tweet.querySelectorAll<HTMLElement>(`[id$="-${section}"]`)].find(node => {
    const quoted = node.closest('[data-testid="quoteTweet"], div[role="link"][data-href*="/status/"], div[role="link"][tabindex]')
    if (quoted && tweet.contains(quoted)) return false
    const childTweet = node.closest(X_WEB_TWEET)
    return !childTweet || childTweet === tweet
  }) ?? null
}

function escapeAttribute(value: string) {
  return value.replace(/[^\w-]/g, char => `\\${char.codePointAt(0)?.toString(16)} `)
}

const legacyAction: Record<string, string> = {
  like: '[data-testid="like"], [data-testid="unlike"]',
  retweet: '[data-testid="retweet"], [data-testid="unretweet"]',
  bookmark: '[data-testid="bookmark"], [data-testid="removeBookmark"]',
  reply: '[data-testid="reply"]',
  share: '[data-testid="share"]',
}

export function tweetActionSelector(action: keyof typeof legacyAction): string {
  const newAction = action === 'retweet' ? ', [data-engagement-action="repost"]' : ''
  return `[data-engagement-action="${action}"]${newAction}, ${legacyAction[action]}`
}

export function resolveActionButton(el: HTMLElement | null): HTMLElement | null {
  if (!el) return null
  if (el.matches('button, a, [role="button"]')) return el
  return el.querySelector<HTMLElement>('button, a, [role="button"]') ?? el
}

export function getTweetAction(tweet: HTMLElement, action: keyof typeof legacyAction): HTMLElement | null {
  const selector = tweetActionSelector(action)
  const counts = getTweetSection(tweet, 'counts')
  const targeted = counts?.querySelector<HTMLElement>(selector)
  const found = targeted ?? [...tweet.querySelectorAll<HTMLElement>(selector)].find(element =>
    closestTweet(element) === tweet && !element.closest('[data-testid="quoteTweet"]'),
  ) ?? null
  return resolveActionButton(found)
}

/** Recognize a follower row only when its profile link agrees with the follow button. */
export function findXWebFollowRows(root: ParentNode = document) {
  const rows = new Map<HTMLElement, HTMLButtonElement>()
  const buttons = root.querySelectorAll<HTMLButtonElement>(
    '[data-app-frame] main button[aria-label^="Unfollow @"], [data-app-frame] main button[aria-label^="Follow @"], ' +
    '[data-app-frame] main button[aria-label^="Follow back @"], ' +
    '[data-app-frame] main button[aria-label^="取消关注 @"], [data-app-frame] main button[aria-label^="关注 @"], ' +
    '[data-app-frame] main button[aria-label^="回关 @"]',
  )
  for (const button of buttons) {
    const handle = button.getAttribute('aria-label')?.match(/@([\w]{1,15})$/)?.[1]
    if (!handle || closestTweet(button)) continue
    for (let row = button.parentElement; row && !row.matches('main, [data-page-header], [data-base-ui-portal]'); row = row.parentElement) {
      if (row.querySelector('[role="tablist"], h1, [role="article"], article')) break
      const profileLinks = [...row.querySelectorAll<HTMLAnchorElement>(`a[href="/${handle}" i]`)]
      if (!profileLinks.some(link => !closestTweet(link))) continue
      const hasOtherFollowAction = [...row.querySelectorAll('button[aria-label*="@"]')].some(other =>
        other !== button && /^(?:unfollow|follow(?: back)?|取消关注|关注|回关) @/i.test(other.getAttribute('aria-label') || ''),
      )
      if (!hasOtherFollowAction) rows.set(row, button)
      break
    }
  }
  return rows
}

/** Find legacy HoverCard popovers and x-web Base UI profile hovercards, excluding menus and dialogs. */
export function findHoverCards(root: ParentNode = document): HTMLElement[] {
  const cards: HTMLElement[] = [...root.querySelectorAll<HTMLElement>('[data-testid="HoverCard"]')]
  const seen = new Set<HTMLElement>(cards)
  for (const node of root.querySelectorAll<HTMLElement>('[data-base-ui-portal] [data-base-ui-focusable]')) {
    if (seen.has(node)) continue
    if (node.matches('[role="menu"], [role="menuitem"]') || node.querySelector('[role="menu"], [data-app-frame]')) continue
    const hasProfileLink = [...node.querySelectorAll<HTMLAnchorElement>('a[href^="/"]')].some(link =>
      /^\/[A-Za-z0-9_]{1,15}\/?$/.test(link.getAttribute('href') || ''),
    )
    if (!hasProfileLink) continue
    const hasStatsOrFollow = Boolean(
      node.querySelector('a[href$="/following"], a[href$="/followers"], a[href$="/verified_followers"], button[aria-label*="@"]'),
    )
    if (!hasStatsOrFollow) continue
    seen.add(node)
    cards.push(node)
  }
  return cards
}
