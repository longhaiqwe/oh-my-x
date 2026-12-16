// 搜索筛选条的可视化时间选择浮层：快捷相对时间 + 月历区间选择 + 起止日期输入。
// Refactoring UI 约束简报：
// - 层级：唯一实心主按钮是底部「应用」（ACCENT + ACCENT_TEXT）；快捷胶囊与日历日期为次级；星期、标签、语法预览与「清除时间」为三级（fgSecondary）。
// - 间距：内边距 16px，三大区块间隔 12px + 1px 分隔线，组内 4px/8px；点击热区 >= 28px；字重仅用 400 和 600。
// - 主题：跟随 getThemeColors() 适配 X 浅色、暗蓝、纯黑三种主题，挂在 document.body 用 fixed 定位避免被顶部栏裁切。
import { t, type MessageKey } from '../../shared/i18n'
import {
  SEARCH_TIME_OPTIONS,
  buildDateRangeTokens,
  formatIsoDate,
  parseIsoDate,
  todayIsoDate,
  type SearchFilters,
} from '../../shared/search-tools'
import addStyles, { stylesExist } from '../utilities/addStyles'
import { ACCENT, ACCENT_TEXT, accentAlpha, getThemeColors } from '../utilities/colors'

const POPOVER_CLASS = 'xf-search-date-popover'
const MIN_YEAR = 2006
const POPOVER_WIDTH = 312
const VIEWPORT_GAP = 8

export interface TimeSelection {
  time: string | null
  startDate: string | null
  endDate: string | null
}

export interface DatePopoverController {
  open: (anchor: HTMLElement, current: Pick<SearchFilters, 'time' | 'startDate' | 'endDate'>) => void
  close: (restoreFocus?: boolean) => void
  isOpen: () => boolean
  syncTheme: () => void
}

function ensurePopoverStyles() {
  if (stylesExist('searchDatePopover')) return
  addStyles('searchDatePopover', `
    .${POPOVER_CLASS}{position:fixed;z-index:2147483000;box-sizing:border-box;width:${POPOVER_WIDTH}px;max-width:calc(100vw - 16px);padding:16px;border:1px solid var(--xf-sf-border);border-radius:16px;background:var(--xf-sf-bg);color:var(--xf-sf-fg);box-shadow:var(--xf-sf-shadow);font-family:TwitterChirp,-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;font-size:13px;line-height:18px;display:flex;flex-direction:column;gap:12px}
    .${POPOVER_CLASS} *{box-sizing:border-box}
    .${POPOVER_CLASS}-presets{display:flex;flex-wrap:wrap;gap:6px}
    .${POPOVER_CLASS}-preset{height:28px;padding:0 10px;border:1px solid var(--xf-sf-border);border-radius:9999px;background:transparent;color:var(--xf-sf-fg);font:inherit;font-size:12px;cursor:pointer;white-space:nowrap}
    .${POPOVER_CLASS}-preset:hover{background:var(--xf-sf-hover)}
    .${POPOVER_CLASS}-preset[aria-pressed="true"]{border-color:${ACCENT};background:${accentAlpha(0.12)};color:${ACCENT};font-weight:600}
    .${POPOVER_CLASS}-preset:focus-visible,.${POPOVER_CLASS}-nav-btn:focus-visible,.${POPOVER_CLASS}-select:focus-visible,.${POPOVER_CLASS}-day:focus-visible,.${POPOVER_CLASS}-input:focus-visible,.${POPOVER_CLASS}-apply:focus-visible,.${POPOVER_CLASS}-clear:focus-visible{outline:2px solid ${ACCENT};outline-offset:1px}
    .${POPOVER_CLASS}-divider{height:1px;background:var(--xf-sf-border);margin:0}
    .${POPOVER_CLASS}-cal{display:flex;flex-direction:column;gap:8px}
    .${POPOVER_CLASS}-nav{display:flex;align-items:center;justify-content:space-between;gap:6px}
    .${POPOVER_CLASS}-nav-selects{display:flex;align-items:center;gap:6px}
    .${POPOVER_CLASS}-nav-btn{width:28px;height:28px;padding:0;border:1px solid var(--xf-sf-border);border-radius:8px;background:transparent;color:var(--xf-sf-fg);font:inherit;font-size:15px;line-height:1;display:inline-flex;align-items:center;justify-content:center;cursor:pointer}
    .${POPOVER_CLASS}-nav-btn:hover:not(:disabled){background:var(--xf-sf-hover)}
    .${POPOVER_CLASS}-nav-btn:disabled{color:var(--xf-sf-fg-secondary);cursor:not-allowed}
    .${POPOVER_CLASS}-select{height:28px;padding:0 8px;border:1px solid var(--xf-sf-border);border-radius:8px;background:transparent;color:var(--xf-sf-fg);font:inherit;font-size:13px;font-weight:600;cursor:pointer;color-scheme:var(--xf-sf-scheme)}
    .${POPOVER_CLASS}-select option{background:var(--xf-sf-bg);color:var(--xf-sf-fg)}
    .${POPOVER_CLASS}-weekdays{display:grid;grid-template-columns:repeat(7,1fr);text-align:center;color:var(--xf-sf-fg-secondary);font-size:12px;line-height:20px}
    .${POPOVER_CLASS}-grid{display:grid;grid-template-columns:repeat(7,1fr);row-gap:2px}
    .${POPOVER_CLASS}-cell{height:32px;display:flex;align-items:center;justify-content:center}
    .${POPOVER_CLASS}-day{width:100%;height:32px;padding:0;border:none;border-radius:8px;background:transparent;color:var(--xf-sf-fg);font:inherit;font-size:13px;font-variant-numeric:tabular-nums;cursor:pointer;display:inline-flex;align-items:center;justify-content:center}
    .${POPOVER_CLASS}-day:hover:not(:disabled):not([data-edge]){background:var(--xf-sf-hover)}
    .${POPOVER_CLASS}-day:disabled{color:var(--xf-sf-fg-secondary);cursor:not-allowed;opacity:0.45}
    .${POPOVER_CLASS}-day[data-today="true"]:not([data-edge]){box-shadow:inset 0 0 0 1px ${ACCENT};font-weight:600}
    .${POPOVER_CLASS}-day[data-in-range="true"]{background:${accentAlpha(0.14)};border-radius:0}
    .${POPOVER_CLASS}-day[data-in-range="true"]:hover:not(:disabled){background:${accentAlpha(0.24)}}
    .${POPOVER_CLASS}-day[data-edge="single"]{background:${ACCENT};color:${ACCENT_TEXT};font-weight:600;border-radius:8px}
    .${POPOVER_CLASS}-day[data-edge="start"]{background:${ACCENT};color:${ACCENT_TEXT};font-weight:600;border-radius:8px 0 0 8px}
    .${POPOVER_CLASS}-day[data-edge="end"]{background:${ACCENT};color:${ACCENT_TEXT};font-weight:600;border-radius:0 8px 8px 0}
    .${POPOVER_CLASS}-inputs{display:grid;grid-template-columns:1fr auto 1fr;align-items:end;gap:6px}
    .${POPOVER_CLASS}-field{display:flex;flex-direction:column;gap:4px;min-width:0}
    .${POPOVER_CLASS}-field label{font-size:12px;color:var(--xf-sf-fg-secondary);line-height:14px}
    .${POPOVER_CLASS}-input{width:100%;height:32px;padding:0 6px;border:1px solid var(--xf-sf-border);border-radius:8px;background:transparent;color:var(--xf-sf-fg);font:inherit;font-size:12px;font-variant-numeric:tabular-nums;color-scheme:var(--xf-sf-scheme)}
    .${POPOVER_CLASS}-dash{height:32px;display:inline-flex;align-items:center;color:var(--xf-sf-fg-secondary)}
    .${POPOVER_CLASS}-hint{margin:0;font-size:12px;line-height:16px;color:var(--xf-sf-fg-secondary);word-break:break-word}
    .${POPOVER_CLASS}-footer{display:flex;align-items:center;justify-content:space-between;gap:8px}
    .${POPOVER_CLASS}-clear{height:32px;padding:0 8px;border:none;border-radius:9999px;background:transparent;color:var(--xf-sf-fg-secondary);font:inherit;font-size:13px;cursor:pointer}
    .${POPOVER_CLASS}-clear:hover{background:var(--xf-sf-hover);color:var(--xf-sf-fg)}
    .${POPOVER_CLASS}-apply{height:32px;padding:0 16px;border:none;border-radius:9999px;background:${ACCENT};color:${ACCENT_TEXT};font:inherit;font-size:13px;font-weight:600;cursor:pointer}
    .${POPOVER_CLASS}-apply:disabled{opacity:0.45;cursor:not-allowed}
  `)
}

function applyThemeVars(el: HTMLElement) {
  const theme = getThemeColors()
  el.style.setProperty('--xf-sf-fg', theme.fg)
  el.style.setProperty('--xf-sf-fg-secondary', theme.fgSecondary)
  el.style.setProperty('--xf-sf-bg', theme.bg)
  el.style.setProperty('--xf-sf-border', theme.border)
  el.style.setProperty('--xf-sf-hover', theme.hoverBg)
  el.style.setProperty('--xf-sf-shadow', theme.shadow)
  el.style.setProperty('--xf-sf-scheme', theme.isDark ? 'dark' : 'light')
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate()
}

/** 周一为 0，周日为 6 */
function firstWeekdayIndex(year: number, month: number): number {
  const day = new Date(Date.UTC(year, month - 1, 1)).getUTCDay()
  return (day + 6) % 7
}

export function createDatePopover(
  onSelect: (selection: TimeSelection) => void,
  onVisibilityChange?: (open: boolean) => void,
): DatePopoverController {
  let root: HTMLElement | null = null
  let anchorEl: HTMLElement | null = null
  let currentTime: string | null = null
  let draftStart: string | null = null
  let draftEnd: string | null = null
  let hoverDate: string | null = null
  let viewYear = 2026
  let viewMonth = 1

  let presetsEl: HTMLElement | null = null
  let gridEl: HTMLElement | null = null
  let yearSelectEl: HTMLSelectElement | null = null
  let monthSelectEl: HTMLSelectElement | null = null
  let nextBtnEl: HTMLButtonElement | null = null
  let prevBtnEl: HTMLButtonElement | null = null
  let startInputEl: HTMLInputElement | null = null
  let endInputEl: HTMLInputElement | null = null
  let hintEl: HTMLElement | null = null
  let applyBtnEl: HTMLButtonElement | null = null

  function todayParts() {
    const today = todayIsoDate()
    return { today, parsed: parseIsoDate(today)! }
  }

  function effectiveRange(): { start: string | null; end: string | null } {
    if (draftStart && draftEnd) {
      return draftStart <= draftEnd
        ? { start: draftStart, end: draftEnd }
        : { start: draftEnd, end: draftStart }
    }
    if (draftStart && hoverDate) {
      return draftStart <= hoverDate
        ? { start: draftStart, end: hoverDate }
        : { start: hoverDate, end: draftStart }
    }
    return { start: draftStart, end: draftEnd }
  }

  function updateDayHighlights() {
    if (!gridEl) return
    const { start, end } = effectiveRange()
    for (const btn of gridEl.querySelectorAll<HTMLButtonElement>('button[data-date]')) {
      const iso = btn.dataset.date!
      delete btn.dataset.edge
      delete btn.dataset.inRange
      let selected = false
      if (start && end) {
        if (start === end && iso === start) {
          btn.dataset.edge = 'single'
          selected = true
        } else if (iso === start) {
          btn.dataset.edge = 'start'
          selected = true
        } else if (iso === end) {
          btn.dataset.edge = 'end'
          selected = true
        } else if (iso > start && iso < end) {
          btn.dataset.inRange = 'true'
        }
      } else if ((start && iso === start) || (end && iso === end)) {
        btn.dataset.edge = 'single'
        selected = true
      }
      btn.setAttribute('aria-selected', String(selected))
    }
  }

  function renderGrid() {
    if (!gridEl || !yearSelectEl || !monthSelectEl || !prevBtnEl || !nextBtnEl) return
    const { today, parsed: todayObj } = todayParts()
    yearSelectEl.value = String(viewYear)
    monthSelectEl.value = String(viewMonth)
    prevBtnEl.disabled = viewYear <= MIN_YEAR && viewMonth <= 1
    nextBtnEl.disabled = viewYear > todayObj.year || (viewYear === todayObj.year && viewMonth >= todayObj.month)

    const offset = firstWeekdayIndex(viewYear, viewMonth)
    const totalDays = daysInMonth(viewYear, viewMonth)
    const fragment = document.createDocumentFragment()

    for (let i = 0; i < offset; i++) {
      const empty = document.createElement('span')
      empty.className = `${POPOVER_CLASS}-cell`
      empty.setAttribute('aria-hidden', 'true')
      fragment.append(empty)
    }

    for (let day = 1; day <= totalDays; day++) {
      const iso = formatIsoDate(viewYear, viewMonth, day)
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.className = `${POPOVER_CLASS}-day`
      btn.dataset.date = iso
      btn.textContent = String(day)
      btn.setAttribute('aria-label', iso)

      const isFuture = iso > today
      btn.disabled = isFuture
      if (iso === today) btn.dataset.today = 'true'

      btn.addEventListener('click', () => onDayClick(iso))
      btn.addEventListener('mouseenter', () => {
        if (draftStart && !draftEnd && !isFuture) {
          hoverDate = iso
          updateDayHighlights()
        }
      })
      fragment.append(btn)
    }

    gridEl.replaceChildren(fragment)
    updateDayHighlights()
  }

  function renderSummary() {
    if (!startInputEl || !endInputEl || !hintEl || !applyBtnEl) return
    startInputEl.value = draftStart ?? ''
    endInputEl.value = draftEnd ?? ''
    const hasDraft = Boolean(draftStart || draftEnd)
    applyBtnEl.disabled = !hasDraft

    if (presetsEl) {
      for (const btn of presetsEl.querySelectorAll<HTMLButtonElement>('[data-preset-time]')) {
        const val = btn.dataset.presetTime || null
        const active = !hasDraft && (val === null ? !currentTime : currentTime === val)
        btn.setAttribute('aria-pressed', String(active))
      }
    }

    if (hasDraft) {
      const tokens = buildDateRangeTokens(draftStart, draftEnd)
      if (draftStart && !draftEnd) {
        hintEl.textContent = t('searchFilters.datePickEndHint')
      } else {
        hintEl.textContent = t('searchFilters.dateHint', { query: tokens.join(' ') })
      }
    } else {
      hintEl.textContent = t('searchFilters.dateEmptyHint')
    }
  }

  function onDayClick(iso: string) {
    hoverDate = null
    if (!draftStart || (draftStart && draftEnd)) {
      draftStart = iso
      draftEnd = null
    } else if (iso < draftStart) {
      draftEnd = draftStart
      draftStart = iso
    } else {
      draftEnd = iso
    }
    updateDayHighlights()
    renderSummary()
  }

  function shiftMonth(delta: number) {
    const next = new Date(Date.UTC(viewYear, viewMonth - 1 + delta, 1))
    const nextYear = next.getUTCFullYear()
    const nextMonth = next.getUTCMonth() + 1
    const { parsed: todayObj } = todayParts()
    if (nextYear < MIN_YEAR) return
    if (nextYear > todayObj.year || (nextYear === todayObj.year && nextMonth > todayObj.month)) return
    viewYear = nextYear
    viewMonth = nextMonth
    renderGrid()
  }

  function positionPopover() {
    if (!root || !anchorEl) return
    if (!anchorEl.isConnected) {
      close(false)
      return
    }
    const rect = anchorEl.getBoundingClientRect()
    const viewportWidth = window.innerWidth || 1024
    const viewportHeight = window.innerHeight || 768
    const width = Math.min(POPOVER_WIDTH, viewportWidth - VIEWPORT_GAP * 2)
    let left = rect.left
    if (left + width > viewportWidth - VIEWPORT_GAP) {
      left = Math.max(VIEWPORT_GAP, viewportWidth - width - VIEWPORT_GAP)
    }
    if (left < VIEWPORT_GAP) left = VIEWPORT_GAP

    const popHeight = root.offsetHeight || 390
    let top = rect.bottom + 6
    if (top + popHeight > viewportHeight - VIEWPORT_GAP && rect.top - popHeight - 6 >= VIEWPORT_GAP) {
      top = rect.top - popHeight - 6
    }
    root.style.left = `${Math.round(left)}px`
    root.style.top = `${Math.round(top)}px`
  }

  function onDocumentPointerDown(event: MouseEvent) {
    const target = event.target as Node | null
    if (!target || !root) return
    if (root.contains(target) || anchorEl?.contains(target)) return
    close(false)
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      close(true)
    }
  }

  function onViewportChange() {
    positionPopover()
  }

  function buildPopover(): HTMLElement {
    ensurePopoverStyles()
    const { today, parsed: todayObj } = todayParts()
    const panel = document.createElement('div')
    panel.className = POPOVER_CLASS
    panel.setAttribute('role', 'dialog')
    panel.setAttribute('aria-label', t('searchFilters.dateRangeTitle'))
    applyThemeVars(panel)

    // 1. 顶部快捷相对时间
    presetsEl = document.createElement('div')
    presetsEl.className = `${POPOVER_CLASS}-presets`
    const hasCustomRange = Boolean(draftStart || draftEnd)
    const presetItems: { value: string | null; label: MessageKey }[] = [
      { value: null, label: 'searchFilters.anyTime' },
      ...SEARCH_TIME_OPTIONS.map((value) => ({ value, label: `searchFilters.within${value}` as MessageKey })),
    ]
    for (const item of presetItems) {
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.className = `${POPOVER_CLASS}-preset`
      btn.dataset.presetTime = item.value ?? ''
      btn.textContent = t(item.label)
      const active = !hasCustomRange && (item.value === null ? !currentTime : currentTime === item.value)
      btn.setAttribute('aria-pressed', String(active))
      btn.addEventListener('click', () => {
        onSelect({ time: item.value, startDate: null, endDate: null })
        close(true)
      })
      presetsEl.append(btn)
    }
    panel.append(presetsEl)

    const divider1 = document.createElement('div')
    divider1.className = `${POPOVER_CLASS}-divider`
    panel.append(divider1)

    // 2. 中间可视化月历
    const cal = document.createElement('div')
    cal.className = `${POPOVER_CLASS}-cal`

    const nav = document.createElement('div')
    nav.className = `${POPOVER_CLASS}-nav`

    prevBtnEl = document.createElement('button')
    prevBtnEl.type = 'button'
    prevBtnEl.className = `${POPOVER_CLASS}-nav-btn`
    prevBtnEl.dataset.nav = 'prev'
    prevBtnEl.setAttribute('aria-label', t('searchFilters.prevMonth'))
    prevBtnEl.textContent = '‹'
    prevBtnEl.addEventListener('click', () => shiftMonth(-1))

    const selectsWrap = document.createElement('div')
    selectsWrap.className = `${POPOVER_CLASS}-nav-selects`

    yearSelectEl = document.createElement('select')
    yearSelectEl.className = `${POPOVER_CLASS}-select`
    yearSelectEl.dataset.role = 'cal-year'
    yearSelectEl.setAttribute('aria-label', t('searchFilters.year'))
    for (let y = todayObj.year; y >= MIN_YEAR; y--) {
      yearSelectEl.append(new Option(t('searchFilters.yearLabel', { year: String(y) }), String(y)))
    }
    yearSelectEl.addEventListener('change', () => {
      viewYear = Number(yearSelectEl!.value)
      if (viewYear === todayObj.year && viewMonth > todayObj.month) viewMonth = todayObj.month
      renderGrid()
    })

    monthSelectEl = document.createElement('select')
    monthSelectEl.className = `${POPOVER_CLASS}-select`
    monthSelectEl.dataset.role = 'cal-month'
    monthSelectEl.setAttribute('aria-label', t('searchFilters.month'))
    const monthNames = t('searchFilters.months').split(',')
    for (let m = 1; m <= 12; m++) {
      monthSelectEl.append(new Option(monthNames[m - 1] ?? String(m), String(m)))
    }
    monthSelectEl.addEventListener('change', () => {
      const m = Number(monthSelectEl!.value)
      viewMonth = viewYear === todayObj.year && m > todayObj.month ? todayObj.month : m
      renderGrid()
    })
    selectsWrap.append(yearSelectEl, monthSelectEl)

    nextBtnEl = document.createElement('button')
    nextBtnEl.type = 'button'
    nextBtnEl.className = `${POPOVER_CLASS}-nav-btn`
    nextBtnEl.dataset.nav = 'next'
    nextBtnEl.setAttribute('aria-label', t('searchFilters.nextMonth'))
    nextBtnEl.textContent = '›'
    nextBtnEl.addEventListener('click', () => shiftMonth(1))

    nav.append(prevBtnEl, selectsWrap, nextBtnEl)
    cal.append(nav)

    const weekdays = document.createElement('div')
    weekdays.className = `${POPOVER_CLASS}-weekdays`
    for (const dayLabel of t('searchFilters.weekdays').split(',')) {
      const span = document.createElement('span')
      span.textContent = dayLabel
      weekdays.append(span)
    }
    cal.append(weekdays)

    gridEl = document.createElement('div')
    gridEl.className = `${POPOVER_CLASS}-grid`
    gridEl.addEventListener('mouseleave', () => {
      if (hoverDate) {
        hoverDate = null
        updateDayHighlights()
      }
    })
    cal.append(gridEl)
    panel.append(cal)

    const divider2 = document.createElement('div')
    divider2.className = `${POPOVER_CLASS}-divider`
    panel.append(divider2)

    // 3. 起止日期输入 + 语法预览 + 操作行
    const inputs = document.createElement('div')
    inputs.className = `${POPOVER_CLASS}-inputs`

    const startField = document.createElement('div')
    startField.className = `${POPOVER_CLASS}-field`
    const startLabel = document.createElement('label')
    startLabel.htmlFor = 'xf-sf-date-start'
    startLabel.textContent = t('searchFilters.dateFrom')
    startInputEl = document.createElement('input')
    startInputEl.id = 'xf-sf-date-start'
    startInputEl.type = 'date'
    startInputEl.max = today
    startInputEl.className = `${POPOVER_CLASS}-input`
    startInputEl.dataset.role = 'date-start'
    startInputEl.addEventListener('change', () => {
      const val = startInputEl!.value.trim()
      draftStart = val && parseIsoDate(val) ? val : null
      const parsed = draftStart ? parseIsoDate(draftStart) : null
      if (parsed) {
        viewYear = parsed.year
        viewMonth = parsed.month
      }
      renderGrid()
      renderSummary()
    })
    startField.append(startLabel, startInputEl)

    const dash = document.createElement('span')
    dash.className = `${POPOVER_CLASS}-dash`
    dash.setAttribute('aria-hidden', 'true')
    dash.textContent = '–'

    const endField = document.createElement('div')
    endField.className = `${POPOVER_CLASS}-field`
    const endLabel = document.createElement('label')
    endLabel.htmlFor = 'xf-sf-date-end'
    endLabel.textContent = t('searchFilters.dateTo')
    endInputEl = document.createElement('input')
    endInputEl.id = 'xf-sf-date-end'
    endInputEl.type = 'date'
    endInputEl.max = today
    endInputEl.className = `${POPOVER_CLASS}-input`
    endInputEl.dataset.role = 'date-end'
    endInputEl.addEventListener('change', () => {
      const val = endInputEl!.value.trim()
      draftEnd = val && parseIsoDate(val) ? val : null
      const parsed = draftEnd ? parseIsoDate(draftEnd) : null
      if (parsed) {
        viewYear = parsed.year
        viewMonth = parsed.month
      }
      renderGrid()
      renderSummary()
    })
    endField.append(endLabel, endInputEl)

    inputs.append(startField, dash, endField)
    panel.append(inputs)

    hintEl = document.createElement('p')
    hintEl.className = `${POPOVER_CLASS}-hint`
    panel.append(hintEl)

    const footer = document.createElement('div')
    footer.className = `${POPOVER_CLASS}-footer`

    const clearBtn = document.createElement('button')
    clearBtn.type = 'button'
    clearBtn.className = `${POPOVER_CLASS}-clear`
    clearBtn.dataset.action = 'clear-time'
    clearBtn.textContent = t('searchFilters.clearTime')
    clearBtn.addEventListener('click', () => {
      onSelect({ time: null, startDate: null, endDate: null })
      close(true)
    })

    applyBtnEl = document.createElement('button')
    applyBtnEl.type = 'button'
    applyBtnEl.className = `${POPOVER_CLASS}-apply`
    applyBtnEl.dataset.action = 'apply-date'
    applyBtnEl.textContent = t('searchFilters.applyDate')
    applyBtnEl.addEventListener('click', () => {
      if (!draftStart && !draftEnd) return
      let start = draftStart
      let end = draftEnd
      if (start && end && start > end) [start, end] = [end, start]
      onSelect({ time: null, startDate: start, endDate: end })
      close(true)
    })

    footer.append(clearBtn, applyBtnEl)
    panel.append(footer)

    renderGrid()
    renderSummary()
    return panel
  }

  function open(anchor: HTMLElement, current: Pick<SearchFilters, 'time' | 'startDate' | 'endDate'>) {
    close(false)
    anchorEl = anchor
    currentTime = current.time
    draftStart = current.startDate
    draftEnd = current.endDate
    hoverDate = null

    const focusIso = current.startDate ?? current.endDate ?? todayIsoDate()
    const parsed = parseIsoDate(focusIso) ?? parseIsoDate(todayIsoDate())!
    viewYear = parsed.year
    viewMonth = parsed.month

    root = buildPopover()
    document.body.append(root)
    positionPopover()
    document.addEventListener('mousedown', onDocumentPointerDown, true)
    document.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('resize', onViewportChange)
    window.addEventListener('scroll', onViewportChange, true)
    onVisibilityChange?.(true)
  }

  function close(restoreFocus = false) {
    if (!root) return
    root.remove()
    root = null
    presetsEl = null
    gridEl = null
    yearSelectEl = null
    monthSelectEl = null
    nextBtnEl = null
    prevBtnEl = null
    startInputEl = null
    endInputEl = null
    hintEl = null
    applyBtnEl = null
    document.removeEventListener('mousedown', onDocumentPointerDown, true)
    document.removeEventListener('keydown', onKeyDown, true)
    window.removeEventListener('resize', onViewportChange)
    window.removeEventListener('scroll', onViewportChange, true)
    const toFocus = restoreFocus ? anchorEl : null
    anchorEl = null
    onVisibilityChange?.(false)
    if (toFocus?.isConnected) toFocus.focus()
  }

  return {
    open,
    close,
    isOpen: () => Boolean(root),
    syncTheme: () => { if (root) applyThemeVars(root) },
  }
}
