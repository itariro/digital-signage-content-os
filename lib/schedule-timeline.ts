import type { ScheduleRule } from './types'
import type { ClockParts } from './schedule'
import { inWindow, shiftIsoDate, toMinutes } from './schedule'

export const SCHEDULE_SNAP_MINUTES = 15
export const SCHEDULE_MAX_RULES = 24
export const DISPLAY_POLL_SECONDS = 3
export const MINUTES_PER_DAY = 24 * 60

export type CalendarDate = { year: number; month: number; day: number }

export function snapMinutes(value: number, step = SCHEDULE_SNAP_MINUTES): number {
  if (!Number.isFinite(value)) return 0
  const snapped = Math.round(value / step) * step
  return Math.max(0, Math.min(MINUTES_PER_DAY, snapped))
}

export function minutesToTime(value: number): string {
  const minutes = Math.max(0, Math.min(MINUTES_PER_DAY - 1, Math.round(value)))
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return `${String(hours).padStart(2, '0')}:${String(rest).padStart(2, '0')}`
}

/** Convert a timeline minute to HH:MM; the end of the day wraps to 00:00. */
export function ruleTimeFromMinutes(value: number): string {
  const rounded = Math.round(value)
  if (rounded <= 0 || rounded >= MINUTES_PER_DAY) return '00:00'
  return minutesToTime(rounded)
}

export function formatMinuteLabel(value: number): string {
  const minutes = ((Math.round(value) % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY
  return minutesToTime(minutes)
}

export function isValidTimezone(value: string): boolean {
  const trimmed = value.trim()
  if (!trimmed) return false
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: trimmed })
    return true
  } catch {
    return false
  }
}

export function zonedCalendarDate(date: Date, timezone: string): CalendarDate {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(date)
    const get = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? '0')
    return { year: get('year'), month: get('month'), day: get('day') }
  } catch {
    return { year: date.getFullYear(), month: date.getMonth() + 1, day: date.getDate() }
  }
}

function calendarAsUtc(date: CalendarDate): Date {
  return new Date(Date.UTC(date.year, date.month - 1, date.day, 12))
}

export function calendarWeekday(date: CalendarDate): number {
  return calendarAsUtc(date).getUTCDay()
}

export function addCalendarDays(date: CalendarDate, delta: number): CalendarDate {
  const shifted = calendarAsUtc(date)
  shifted.setUTCDate(shifted.getUTCDate() + delta)
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
  }
}

export function startOfWeek(date: CalendarDate): CalendarDate {
  return addCalendarDays(date, -calendarWeekday(date))
}

export function sameCalendarDate(a: CalendarDate, b: CalendarDate): boolean {
  return a.year === b.year && a.month === b.month && a.day === b.day
}

export function calendarDateIso(date: CalendarDate): string {
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.year}-${pad(date.month)}-${pad(date.day)}`
}

function isoInRange(occurrenceDate: string, rule: Pick<ScheduleRule, 'startDate' | 'endDate'>): boolean {
  if (rule.startDate && occurrenceDate < rule.startDate) return false
  if (rule.endDate && occurrenceDate > rule.endDate) return false
  return true
}

export function formatCalendarDate(
  date: CalendarDate,
  options: Intl.DateTimeFormatOptions,
  locale = 'en-US',
): string {
  return new Intl.DateTimeFormat(locale, { ...options, timeZone: 'UTC' }).format(calendarAsUtc(date))
}

export function timezoneLabel(date: Date, timezone: string): string {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      timeZoneName: 'short',
    }).formatToParts(date)
    return parts.find((part) => part.type === 'timeZoneName')?.value ?? ''
  } catch {
    return ''
  }
}

export type SchedulePiece = {
  ruleId: string
  /** Weekday column the piece is drawn on (0 = Sunday). */
  weekday: number
  startMinutes: number
  endMinutes: number
  /** True for the 00:00–end half of an overnight rule started the day before. */
  continuesFromPrevious: boolean
  /** True for the start–24:00 half of an overnight rule that finishes tomorrow. */
  continuesToNext: boolean
}

/**
 * Split a rule into the blocks that belong on one weekday column. An overnight
 * rule belongs to its start day: its tail is drawn on the following weekday as
 * a continuation piece so the displayed timeline matches `inWindow`.
 */
export function rulePiecesForWeekday(
  rule: Pick<ScheduleRule, 'id' | 'days' | 'start' | 'end' | 'startDate' | 'endDate'>,
  weekday: number,
  date?: string,
): SchedulePiece[] {
  const start = toMinutes(rule.start)
  const end = toMinutes(rule.end)
  const pieces: SchedulePiece[] = []
  const headDate = date
  const tailDate = date ? shiftIsoDate(date, -1) : undefined
  if (rule.days.includes(weekday) && (!headDate || isoInRange(headDate, rule))) {
    if (start === end) {
      pieces.push({
        ruleId: rule.id,
        weekday,
        startMinutes: 0,
        endMinutes: MINUTES_PER_DAY,
        continuesFromPrevious: false,
        continuesToNext: false,
      })
    } else if (start < end) {
      pieces.push({
        ruleId: rule.id,
        weekday,
        startMinutes: start,
        endMinutes: end,
        continuesFromPrevious: false,
        continuesToNext: false,
      })
    } else {
      pieces.push({
        ruleId: rule.id,
        weekday,
        startMinutes: start,
        endMinutes: MINUTES_PER_DAY,
        continuesFromPrevious: false,
        continuesToNext: true,
      })
    }
  }
  const previousWeekday = (weekday + 6) % 7
  if (
    start > end &&
    end > 0 &&
    rule.days.includes(previousWeekday) &&
    (!tailDate || isoInRange(tailDate, rule))
  ) {
    pieces.push({
      ruleId: rule.id,
      weekday,
      startMinutes: 0,
      endMinutes: end,
      continuesFromPrevious: true,
      continuesToNext: false,
    })
  }
  return pieces
}

export function schedulePiecesForWeekday(
  rules: ScheduleRule[],
  weekday: number,
  date?: string,
): SchedulePiece[] {
  return rules.flatMap((rule) => rulePiecesForWeekday(rule, weekday, date))
}

/** First matching rule in priority order, matching `resolveDisplay`. */
export function winningRuleAt(
  rules: ScheduleRule[],
  weekday: number,
  minutes: number,
  date?: string,
): ScheduleRule | null {
  const clock: ClockParts = date ? { day: weekday, minutes, date } : { day: weekday, minutes }
  return (
    rules.find((rule) =>
      inWindow(clock, rule.start, rule.end, rule.days, rule.startDate, rule.endDate),
    ) ?? null
  )
}

export type NextRuleChange = { ruleId: string | null; minutes: number }

/**
 * The next boundary later today where the winning rule changes. Both rule
 * starts and ends are candidates, so a higher-priority rule ending at 10:00
 * reports the lower-priority rule that takes over at 10:00.
 */
export function nextRuleChangeToday(rules: ScheduleRule[], now: ClockParts): NextRuleChange | null {
  const previousDay = (now.day + 6) % 7
  const boundaries = new Set<number>()
  for (const rule of rules) {
    const start = toMinutes(rule.start)
    const end = toMinutes(rule.end)
    if (rule.days.includes(now.day) && start > now.minutes) boundaries.add(start)
    if (rule.days.includes(now.day) && end > now.minutes) boundaries.add(end)
    if (start > end && rule.days.includes(previousDay) && end > now.minutes) boundaries.add(end)
  }
  const sorted = Array.from(boundaries).sort((a, b) => a - b)
  let current = winningRuleAt(rules, now.day, now.minutes, now.date)
  for (const minute of sorted) {
    const winner = winningRuleAt(rules, now.day, minute, now.date)
    if ((winner?.id ?? null) !== (current?.id ?? null)) {
      return { ruleId: winner?.id ?? null, minutes: minute }
    }
    current = winner
  }
  return null
}

export function ruleDurationMinutes(rule: Pick<ScheduleRule, 'start' | 'end'>): number {
  const start = toMinutes(rule.start)
  const end = toMinutes(rule.end)
  if (start === end) return MINUTES_PER_DAY
  return end > start ? end - start : MINUTES_PER_DAY - start + end
}

/** Move a rule by a snapped number of minutes, keeping its duration. */
export function moveRuleWindow(
  rule: Pick<ScheduleRule, 'start' | 'end'>,
  deltaMinutes: number,
): { start: string; end: string } {
  const duration = ruleDurationMinutes(rule)
  const configuredStart = toMinutes(rule.start)
  const rawStart = configuredStart + deltaMinutes
  const normalized = ((rawStart % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY
  const start = snapMinutes(normalized) % MINUTES_PER_DAY
  const end = (start + duration) % MINUTES_PER_DAY
  return { start: ruleTimeFromMinutes(start), end: ruleTimeFromMinutes(end) }
}

/**
 * Resize one edge of a rule to a timeline minute. Minutes equal to the other
 * edge are rejected so resizing cannot silently turn a window into a full day.
 */
export function resizeRuleWindow(
  rule: Pick<ScheduleRule, 'start' | 'end'>,
  edge: 'start' | 'end',
  minutes: number,
): { start: string; end: string } {
  const start = toMinutes(rule.start)
  const end = toMinutes(rule.end)
  if (start === end) return { start: rule.start, end: rule.end }
  const overnight = start > end
  const snapped = snapMinutes(minutes)
  let nextStart = start
  let nextEnd = end
  if (edge === 'start') {
    if (overnight) {
      // Keep the window overnight: the head must stay at least 15 minutes
      // after the tail edge, otherwise the handle would cross into a day slot.
      nextStart = Math.max(snapped, Math.min(MINUTES_PER_DAY - 15, end + SCHEDULE_SNAP_MINUTES))
      if (nextStart >= MINUTES_PER_DAY) return { start: rule.start, end: rule.end }
    } else {
      nextStart = Math.max(0, Math.min(snapped, end - SCHEDULE_SNAP_MINUTES))
    }
  } else if (overnight) {
    // Keep the tail before the start edge so it cannot become a day window.
    nextEnd = Math.min(snapped, Math.max(SCHEDULE_SNAP_MINUTES, start - SCHEDULE_SNAP_MINUTES))
  } else {
    nextEnd = Math.min(MINUTES_PER_DAY, Math.max(snapped, start + SCHEDULE_SNAP_MINUTES))
  }
  if (nextStart === start && nextEnd === end) return { start: rule.start, end: rule.end }
  const startTime = ruleTimeFromMinutes(nextStart)
  const endTime = ruleTimeFromMinutes(nextEnd)
  if (startTime === endTime) return { start: rule.start, end: rule.end }
  return { start: startTime, end: endTime }
}

/**
 * Split a multi-day rule so one day becomes its own rule while the rest stay
 * in the original priority slot. Returns null when the rule cannot be split.
 */
export function splitRuleForDay(
  rules: ScheduleRule[],
  ruleId: string,
  day: number,
  newId: string,
): ScheduleRule[] | null {
  const index = rules.findIndex((rule) => rule.id === ruleId)
  if (index < 0) return null
  const rule = rules[index]
  if (!rule.days.includes(day) || rule.days.length <= 1) return null
  const remaining: ScheduleRule = {
    ...rule,
    days: rule.days.filter((value) => value !== day),
  }
  const onlyDay: ScheduleRule = {
    ...rule,
    id: newId,
    days: [day],
  }
  return [...rules.slice(0, index), remaining, onlyDay, ...rules.slice(index + 1)]
}

export function reorderRules(rules: ScheduleRule[], from: number, to: number): ScheduleRule[] {
  if (from === to || from < 0 || to < 0 || from >= rules.length || to >= rules.length) return rules
  const next = rules.slice()
  const [moved] = next.splice(from, 1)
  next.splice(to, 0, moved)
  return next
}

/** True when a piece is covered by an earlier rule, which wins first-match. */
export function shadowedWinner(
  rules: ScheduleRule[],
  piece: SchedulePiece,
  winnerRule: ScheduleRule | null,
): ScheduleRule | null {
  if (!winnerRule || winnerRule.id === piece.ruleId) return null
  return winnerRule
}
