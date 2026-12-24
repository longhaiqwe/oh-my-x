import { closestTweet, MAIN_SELECTOR } from '../../shared/x-dom'
import { parseBloggerHandle } from '../../shared/favorite-bloggers'
import { ACCENT, accentAlpha, getThemeColors } from './colors'
import { getXFontFamily } from './xTypography'

const LAYOUT = 'xf-profile-name-layout'
const NAME = 'xf-profile-name-content'
const ACTIONS = 'xf-profile-name-actions'

function ensureStyles() {
  if (document.getElementById('xf-profile-actions-style')) return
  const style = document.createElement('style')
  style.id = 'xf-profile-actions-style'
  style.textContent = `
    /* §3.6：名字与操作组的间距大于组内间距；与下方 @handle / 关注了你 保持 6px 清晰留白。 */
    .${LAYOUT} { display: grid !important; grid-template-columns: minmax(0, max-content) max-content; column-gap: 10px; row-gap: 6px; align-items: center; justify-content: start; min-width: 0; max-width: 100%; }
    .${LAYOUT} > * { grid-column: 1 / -1; min-width: 0; }
    .${LAYOUT} > .${NAME} { grid-column: 1; grid-row: 1; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
    .${LAYOUT} > .${ACTIONS} { grid-column: 2; grid-row: 1; display: flex; flex-flow: row nowrap; gap: 6px; align-items: center; justify-self: start; width: max-content; }
    /* 细描边胶囊按钮，与灰底方角「关注了你」标签清晰区分。 */
    .${ACTIONS} > button { flex: none; align-self: center; width: max-content; margin: 0; box-sizing: border-box; background: var(--xf-profile-action-bg); border: 1px solid var(--xf-profile-action-border); transition: background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease; cursor: pointer; }
    .${ACTIONS} > button:hover:not(:disabled) { background: var(--xf-profile-action-hover); border-color: var(--xf-profile-action-hover-border); }
    .${ACTIONS} > button:focus-visible { outline: 2px solid ${ACCENT}; outline-offset: 2px; }
  `
  document.documentElement.append(style)
}

/** 两种入口共用尺寸与主题，不受主页和资料卡原生按钮差异影响。 */
export function styleProfileAction(button: HTMLButtonElement, reference?: Element | null) {
  const theme = getThemeColors()
  const name = button.closest(`.${LAYOUT}`)?.querySelector(`.${NAME}`)
  const pressed = button.getAttribute('aria-pressed') === 'true'
  Object.assign(button.style, {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    whiteSpace: 'nowrap',
    // §3.3：按文字和内边距定宽，改为 24px 细描边胶囊与灰底方角标签形成清晰层级。
    height: '24px',
    minHeight: '24px',
    minWidth: '0',
    padding: '0 10px',
    fontFamily: getXFontFamily(reference || name?.querySelector('h1') || name?.querySelector('span') || name?.querySelector('div') || name),
    fontSize: '12px',
    fontWeight: '600',
    lineHeight: '16px',
    borderWidth: '1px',
    borderStyle: 'solid',
    borderColor: 'var(--xf-profile-action-border)',
    borderRadius: '9999px',
    color: pressed ? ACCENT : theme.fg,
  })
  button.style.setProperty('--xf-profile-action-bg', pressed ? theme.accentBg : 'transparent')
  button.style.setProperty('--xf-profile-action-border', pressed ? accentAlpha(0.35) : theme.border)
  button.style.setProperty('--xf-profile-action-hover', pressed ? accentAlpha(0.18) : theme.hoverBg)
  button.style.setProperty('--xf-profile-action-hover-border', pressed ? accentAlpha(0.5) : theme.border)
}

const PROFILE_ROUTE_RE = /^\/([A-Za-z0-9_]{1,15})(?:\/(?:with_replies|reposts|media|highlights|articles|likes))?\/?$/

/** SPA 切页时先验证页面上的用户名，避免把旧资料的操作发给新路由用户。 */
export function getCurrentProfileActionTarget() {
  const primary = document.querySelector(MAIN_SELECTOR)
  const route = window.location.pathname.match(PROFILE_ROUTE_RE)
  const handle = parseBloggerHandle(route?.[1])
  if (!primary || !handle) return null
  const handleText = `@${handle.toLowerCase()}`

  const legacyRoot = primary.querySelector('[data-testid="UserName"]')
  if (legacyRoot && !closestTweet(legacyRoot)) {
    const matches = [...legacyRoot.querySelectorAll('span')].some(
      span => span.textContent?.trim().toLowerCase() === handleText,
    )
    return matches ? { primary, root: legacyRoot, handle } : null
  }

  const handleSpan = [...primary.querySelectorAll('span')].find(span =>
    span.textContent?.trim().toLowerCase() === handleText &&
    !closestTweet(span) &&
    !span.closest('[data-page-header], [role="tablist"], nav, aside, a[href]'),
  )
  if (!handleSpan) return null

  let fallback: Element | null = null
  for (let node = handleSpan.parentElement; node && node !== primary; node = node.parentElement) {
    if (node.querySelector('[role="tablist"], [role="article"], article')) break
    if (node.querySelector('h1')) return { primary, root: node, handle }
    if (!fallback && node.children.length >= 2) {
      const hasNameSibling = [...node.children].some(child =>
        !child.contains(handleSpan) && child.textContent?.trim() && !child.textContent.trim().startsWith('@'),
      )
      if (hasNameSibling) fallback = node
    }
  }
  return fallback ? { primary, root: fallback, handle } : null
}

/** 只移动扩展按钮：昵称与认证在左，扩展操作在右，原生用户名保持下一行。 */
export function placeProfileAction(root: Element, handle: string, button: HTMLButtonElement, order: number): boolean {
  const handleSpanMatches = [...root.querySelectorAll('span')].filter(span =>
    span.textContent?.trim().toLowerCase() === `@${handle.toLowerCase()}`,
  )
  const handleLabel = handleSpanMatches.find(span => !span.querySelector('span, a')) || handleSpanMatches[handleSpanMatches.length - 1]
  if (!handleLabel) return false
  const markedName = root.matches('[data-testid="UserName"], [data-testid="User-Name"]') ? root :
    root.querySelector('[data-testid="UserName"], [data-testid="User-Name"]')
  const nameLink = [...root.querySelectorAll('a')].findLast(link => {
    const text = link.textContent?.trim() || ''
    return (
      link.getAttribute('href')?.replace(/\/$/, '').toLowerCase() === `/${handle.toLowerCase()}` &&
      Boolean(text) && !text.startsWith('@') &&
      !link.contains(handleLabel) && !handleLabel.contains(link)
    )
  })
  const scope = markedName || nameLink || root
  const isNameCandidate = (el: Element) => {
    const text = el.textContent?.trim()
    return Boolean(text && !text.startsWith('@') && !el.contains(handleLabel) && !el.closest('button'))
  }
  const name =
    [...scope.querySelectorAll('h1')].find(isNameCandidate) ||
    [...scope.querySelectorAll('span')].find(isNameCandidate) ||
    (nameLink ? ([...nameLink.querySelectorAll('div')].find(isNameCandidate) || (isNameCandidate(nameLink) ? nameLink : undefined)) : undefined)
  if (!name) return false
  let container = name.parentElement
  while (container && root.contains(container) && (!container.contains(handleLabel) || container.closest('a, button'))) {
    container = container.parentElement
  }
  if (!container || !root.contains(container)) return false
  let branch: Element = name
  while (branch.parentElement && branch.parentElement !== container) branch = branch.parentElement
  ensureStyles()
  container.classList.add(LAYOUT)
  branch.classList.add(NAME)
  let actions = container.querySelector<HTMLElement>(`:scope > .${ACTIONS}`)
  if (!actions) {
    actions = document.createElement('div')
    actions.className = ACTIONS
  }
  if (branch.nextElementSibling !== actions) branch.insertAdjacentElement('afterend', actions)
  button.dataset.profileActionOrder = String(order)
  styleProfileAction(button, name)
  const next = [...actions.children].find(child => child !== button && Number((child as HTMLElement).dataset.profileActionOrder) > order)
  if (button.parentElement !== actions || button.nextElementSibling !== (next || null)) actions.insertBefore(button, next || null)
  return true
}

/** 单独关闭一个功能时保留另一个；最后一个按钮移除后恢复原生布局。 */
export function cleanupProfileActions(root: ParentNode = document) {
  root.querySelectorAll(`.${ACTIONS}`).forEach(group => {
    if (!group.childElementCount) group.remove()
  })
  root.querySelectorAll(`.${LAYOUT}`).forEach(container => {
    if (container.querySelector(`:scope > .${ACTIONS}`)) return
    container.classList.remove(LAYOUT)
    container.querySelectorAll(`:scope > .${NAME}`).forEach(name => name.classList.remove(NAME))
  })
}
