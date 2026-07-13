// Excerpt from a private production codebase — shared for portfolio review only.
// © 2026 All rights reserved. Not licensed for reuse.

/**
 * Item availability windows + shop hours — all times in Malaysia time (UTC+8,
 * no DST). Pure functions, safe to import from both server routes and client
 * components.
 *
 * An item's `availableWindows` column stores JSON like:
 *   [{"start":"08:00","end":"10:00"},{"start":"15:00","end":"17:00"}]
 * null / empty array = available all day (within shop hours).
 */

export interface TimeWindow {
  start: string // "HH:MM"
  end: string // "HH:MM"
}

const KL_OFFSET_MINUTES = 8 * 60

/** Minutes since midnight in Kuala Lumpur right now. */
export function klMinutesNow(date: Date = new Date()): number {
  const utcMinutes =
    date.getUTCHours() * 60 + date.getUTCMinutes()
  return (utcMinutes + KL_OFFSET_MINUTES) % (24 * 60)
}

/** Day of week in Kuala Lumpur right now (0 = Sunday). */
export function klDayNow(date: Date = new Date()): number {
  const klMs = date.getTime() + KL_OFFSET_MINUTES * 60000
  return new Date(klMs).getUTCDay()
}

export function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number)
  if (!Number.isFinite(h) || !Number.isFinite(m)) return NaN
  return h * 60 + m
}

/** Safely parses the availableWindows JSON column. Bad data → [] (always available). */
export function parseWindows(raw: string | null | undefined): TimeWindow[] {
  if (!raw) return []
  try {
    const data = JSON.parse(raw)
    if (!Array.isArray(data)) return []
    return data.filter(
      (w): w is TimeWindow =>
        w &&
        typeof w.start === 'string' &&
        typeof w.end === 'string' &&
        !Number.isNaN(toMinutes(w.start)) &&
        !Number.isNaN(toMinutes(w.end))
    )
  } catch {
    return []
  }
}

/** True if `minutes` falls inside any window. Empty list = always available. */
export function isWithinWindows(
  windows: TimeWindow[],
  minutes: number = klMinutesNow()
): boolean {
  if (windows.length === 0) return true
  return windows.some((w) => {
    const start = toMinutes(w.start)
    const end = toMinutes(w.end)
    if (start <= end) return minutes >= start && minutes < end
    // window crossing midnight
    return minutes >= start || minutes < end
  })
}

export interface ShopHours {
  openTime: string
  closeTime: string
  sundayCloseTime: string
}

/** True if the restaurant itself is open right now (KL time, Sunday closes early). */
export function isShopOpenNow(
  hours: Partial<ShopHours> | null | undefined,
  date: Date = new Date()
): boolean {
  const open = toMinutes(hours?.openTime || '07:00')
  const closeStr =
    klDayNow(date) === 0
      ? hours?.sundayCloseTime || '13:00'
      : hours?.closeTime || '19:00'
  const close = toMinutes(closeStr)
  const now = klMinutesNow(date)
  if (open <= close) return now >= open && now < close
  return now >= open || now < close
}

/** Today's closing time string (for error messages). */
export function shopHoursLabel(
  hours: Partial<ShopHours> | null | undefined,
  date: Date = new Date()
): string {
  const closeStr =
    klDayNow(date) === 0
      ? hours?.sundayCloseTime || '13:00'
      : hours?.closeTime || '19:00'
  return `${format12h(hours?.openTime || '07:00')} – ${format12h(closeStr)}`
}

function format12h(hhmm: string): string {
  const mins = toMinutes(hhmm)
  if (Number.isNaN(mins)) return hhmm
  const h24 = Math.floor(mins / 60)
  const m = mins % 60
  const suffix = h24 < 12 ? 'AM' : 'PM'
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12
  return m === 0 ? `${h12} ${suffix}` : `${h12}:${String(m).padStart(2, '0')} ${suffix}`
}

/** Human label: "8 AM – 10 AM · 3 PM – 5 PM". Empty windows → "" (all day). */
export function formatWindows(windows: TimeWindow[]): string {
  if (windows.length === 0) return ''
  return windows
    .map((w) => `${format12h(w.start)} – ${format12h(w.end)}`)
    .join(' · ')
}

/** Legacy fallback: items that still use the old single start/end columns. */
export function legacyWindows(
  start: string | null | undefined,
  end: string | null | undefined
): TimeWindow[] {
  if (!start || !end) return []
  return [{ start, end }]
}

// Category window presets (owner-confirmed, July 2026). The admin panel can
// override per item; these are only used by seed/update scripts and as the
// window for custom plate-builder plates (a Nasi Kandar feature).
export const WINDOWS_ROTI: TimeWindow[] = [
  { start: '08:00', end: '10:00' },
  { start: '15:00', end: '17:00' },
]
export const WINDOWS_NASI_KANDAR: TimeWindow[] = [{ start: '11:00', end: '17:00' }]
export const WINDOWS_FRIED: TimeWindow[] = [{ start: '10:00', end: '18:00' }]
