import { describe, expect, it } from 'vitest'
import type { FrameSchedule, FrameStore, Layout, ScheduleRule } from '@/lib/types'
import {
  clockParts,
  describeDays,
  inWindow,
  resolveDisplay,
  resolveStoreTimezone,
  shiftIsoDate,
} from '@/lib/schedule'
import {
  MINUTES_PER_DAY,
  SCHEDULE_SNAP_MINUTES,
  addCalendarDays,
  calendarDateIso,
  calendarWeekday,
  formatCalendarDate,
  formatMinuteLabel,
  isValidTimezone,
  minutesToTime,
  moveRuleWindow,
  nextRuleChangeToday,
  reorderRules,
  resizeRuleWindow,
  ruleDurationMinutes,
  rulePiecesForWeekday,
  ruleTimeFromMinutes,
  schedulePiecesForWeekday,
  shadowedWinner,
  snapMinutes,
  splitRuleForDay,
  startOfWeek,
  winningRuleAt,
  zonedCalendarDate,
} from '@/lib/schedule-timeline'

function layout(id: string, name = id): Layout {
  return {
    id,
    name,
    createdAt: '2026-12-29T00:00:00.000Z',
    updatedAt: '2026-12-29T00:00:00.000Z',
    widgets: [],
    settings: {
      resolution: '1080x1920',
      background: '',
      dim: 0,
      locationName: '',
      lat: 0,
      lon: 0,
      units: 'metric',
      snap: true,
      gridSize: 20,
      albumId: null,
    },
  }
}

function rule(overrides: Partial<ScheduleRule> = {}): ScheduleRule {
  return {
    id: 'r1',
    layoutId: 'l1',
    days: [1, 2, 3, 4, 5],
    start: '09:00',
    end: '10:00',
    ...overrides,
  }
}

function store(schedule: FrameSchedule): Pick<FrameStore, 'activeId' | 'layouts' | 'schedule'> {
  return {
    activeId: 'l1',
    layouts: [layout('l1', 'Default'), layout('l2', 'Slot')],
    schedule,
  }
}

const OFF_NIGHT = { enabled: false, start: '22:30', end: '06:30', brightness: 35, warmth: 40, hideSeconds: true }

describe('schedule timeline math', () => {
  it('snaps minutes to 15-minute steps and clamps the day', () => {
    expect(SCHEDULE_SNAP_MINUTES).toBe(15)
    expect(snapMinutes(0)).toBe(0)
    expect(snapMinutes(7)).toBe(0)
    expect(snapMinutes(8)).toBe(15)
    expect(snapMinutes(1439)).toBe(MINUTES_PER_DAY)
    expect(snapMinutes(Number.NaN)).toBe(0)
  })

  it('formats timeline labels and wraps midnight for rule times', () => {
    expect(minutesToTime(0)).toBe('00:00')
    expect(minutesToTime(9 * 60 + 5)).toBe('09:05')
    expect(ruleTimeFromMinutes(1440)).toBe('00:00')
    expect(ruleTimeFromMinutes(0)).toBe('00:00')
    expect(formatMinuteLabel(1440 + 90)).toBe('01:30')
  })

  it('navigates calendar dates without local-timezone drift', () => {
    const date = { year: 2027, month: 1, day: 1 }
    expect(calendarDateIso(date)).toBe('2027-01-01')
    expect(calendarWeekday(date)).toBe(5)
    expect(calendarDateIso(addCalendarDays(date, 2))).toBe('2027-01-03')
    expect(calendarDateIso(startOfWeek(date))).toBe('2026-12-27')
    expect(calendarDateIso(addCalendarDays(date, -1))).toBe('2026-12-31')
    expect(shiftIsoDate('2027-03-01', -1)).toBe('2027-02-28')
    expect(
      formatCalendarDate(date, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }, 'en-US'),
    ).toBe('Fri, Jan 1, 2027')
  })

  it('finds the zoned calendar date and validates IANA zones', () => {
    const instant = new Date('2027-01-01T15:30:00.000Z')
    expect(zonedCalendarDate(instant, 'UTC')).toEqual({ year: 2027, month: 1, day: 1 })
    expect(zonedCalendarDate(instant, 'Australia/Melbourne')).toEqual({ year: 2027, month: 1, day: 2 })
    expect(isValidTimezone('Australia/Melbourne')).toBe(true)
    expect(isValidTimezone('Not/AZone')).toBe(false)
    expect(isValidTimezone('')).toBe(false)
  })
})

describe('clock resolution and timezones', () => {
  it('returns calendar date with clock parts in the target timezone', () => {
    const parts = clockParts(new Date('2027-01-01T15:30:00.000Z'), 'Australia/Melbourne')
    expect(parts).toEqual({ day: 6, minutes: 2 * 60 + 30, date: '2027-01-02' })
  })

  it('resolves schedule timezone before experiences, host fallback and UTC', () => {
    expect(
      resolveStoreTimezone(
        { schedule: { timezone: 'Australia/Melbourne' }, experiences: { settings: { timezone: 'Europe/London' } } },
        'America/New_York',
      ),
    ).toBe('Australia/Melbourne')
    expect(
      resolveStoreTimezone({ schedule: {}, experiences: { settings: { timezone: 'Europe/London' } } }, 'America/New_York'),
    ).toBe('Europe/London')
    expect(resolveStoreTimezone({ schedule: {}, experiences: {} }, 'America/New_York')).toBe('America/New_York')
    expect(resolveStoreTimezone({}, undefined)).toBe('UTC')
  })

  it('matches a slot at the local wall time instead of UTC', () => {
    const melbourneNoon = clockParts(new Date('2027-01-01T01:00:00.000Z'), 'Australia/Melbourne')
    expect(melbourneNoon.minutes).toBe(12 * 60)
    const schedule: FrameSchedule = {
      enabled: true,
      rules: [rule({ layoutId: 'l2', start: '06:00', end: '18:00', days: [5] })],
      night: OFF_NIGHT,
    }
    expect(resolveDisplay(store(schedule), melbourneNoon).layout?.id).toBe('l2')
    const utcSameInstant = clockParts(new Date('2027-01-01T01:00:00.000Z'), 'UTC')
    expect(resolveDisplay(store(schedule), utcSameInstant).layout?.id).toBe('l1')
  })

  it('checks rule date ranges and keeps overnight tails on the start day', () => {
    const overnight = rule({
      id: 'night',
      layoutId: 'l2',
      days: [5],
      start: '22:00',
      end: '06:00',
      startDate: '2027-01-01',
      endDate: '2027-01-01',
    })
    const schedule: FrameSchedule = { enabled: true, rules: [overnight], night: OFF_NIGHT }
    expect(resolveDisplay(store(schedule), clockParts(new Date('2027-01-01T23:00:00Z'), 'UTC')).layout?.id).toBe('l2')
    expect(resolveDisplay(store(schedule), clockParts(new Date('2027-01-01T12:00:00Z'), 'UTC')).layout?.id).toBe('l1')
    // Saturday after midnight is still the Friday occurrence.
    expect(resolveDisplay(store(schedule), clockParts(new Date('2027-01-02T02:00:00Z'), 'UTC')).layout?.id).toBe('l2')
    // The same Saturday evening is a new occurrence outside the range.
    expect(resolveDisplay(store(schedule), clockParts(new Date('2027-01-02T23:00:00Z'), 'UTC')).layout?.id).toBe('l1')
    // Next week is outside the date range.
    expect(resolveDisplay(store(schedule), clockParts(new Date('2027-01-08T23:00:00Z'), 'UTC')).layout?.id).toBe('l1')
    expect(inWindow({ day: 1, minutes: 9 * 60, date: '2027-01-04' }, '09:00', '10:00', [1], '2027-01-04', '2027-01-04')).toBe(true)
    expect(inWindow({ day: 1, minutes: 9 * 60, date: '2027-01-05' }, '09:00', '10:00', [1], '2027-01-04', '2027-01-04')).toBe(false)
  })
})

describe('schedule pieces, priority and next change', () => {
  it('draws overnight rules as two joined pieces belonging to the start day', () => {
    const overnight = rule({ id: 'overnight', days: [5], start: '22:00', end: '06:00' })
    const friday = rulePiecesForWeekday(overnight, 5)
    expect(friday).toEqual([
      {
        ruleId: 'overnight',
        weekday: 5,
        startMinutes: 22 * 60,
        endMinutes: MINUTES_PER_DAY,
        continuesFromPrevious: false,
        continuesToNext: true,
      },
    ])
    const saturday = rulePiecesForWeekday(overnight, 6)
    expect(saturday).toEqual([
      {
        ruleId: 'overnight',
        weekday: 6,
        startMinutes: 0,
        endMinutes: 6 * 60,
        continuesFromPrevious: true,
        continuesToNext: false,
      },
    ])
    expect(rulePiecesForWeekday(overnight, 4)).toEqual([])
  })

  it('draws a full-day rule when start equals end', () => {
    const fullDay = rule({ id: 'fullday', days: [1], start: '00:00', end: '00:00' })
    expect(rulePiecesForWeekday(fullDay, 1)[0]).toMatchObject({
      startMinutes: 0,
      endMinutes: MINUTES_PER_DAY,
      continuesFromPrevious: false,
      continuesToNext: false,
    })
  })

  it('filters pieces by date range, including the overnight tail date', () => {
    const dated = rule({
      id: 'dated',
      days: [1, 2, 3, 4, 5],
      start: '09:00',
      end: '10:00',
      startDate: '2027-01-04',
      endDate: '2027-01-08',
    })
    expect(schedulePiecesForWeekday([dated], 1, '2027-01-04')).toHaveLength(1)
    expect(schedulePiecesForWeekday([dated], 1, '2027-01-11')).toEqual([])
    const overnight = rule({
      id: 'night',
      days: [5],
      start: '22:00',
      end: '06:00',
      startDate: '2027-01-01',
      endDate: '2027-01-01',
    })
    expect(rulePiecesForWeekday(overnight, 5, '2027-01-01')).toHaveLength(1)
    expect(rulePiecesForWeekday(overnight, 6, '2027-01-02')).toHaveLength(1)
    expect(rulePiecesForWeekday(overnight, 6, '2027-01-09')).toEqual([])
  })

  it('uses first-match priority and reports shadowing', () => {
    const first = rule({ id: 'first', layoutId: 'l1', days: [1], start: '09:00', end: '11:00' })
    const second = rule({ id: 'second', layoutId: 'l2', days: [1], start: '10:00', end: '12:00' })
    const rules = [first, second]
    expect(winningRuleAt(rules, 1, 9 * 60 + 30)?.id).toBe('first')
    expect(winningRuleAt(rules, 1, 10 * 60 + 30)?.id).toBe('first')
    expect(winningRuleAt(rules, 1, 11 * 60 + 30)?.id).toBe('second')
    const piece = rulePiecesForWeekday(second, 1)[0]
    const winner = winningRuleAt(rules, 1, piece.startMinutes)
    expect(shadowedWinner(rules, piece, winner)?.id).toBe('first')
    expect(shadowedWinner(rules, piece, winningRuleAt([second], 1, piece.startMinutes))).toBeNull()
  })

  it('finds the next winning change today and skips shadowed slots', () => {
    const day = rule({ id: 'all', layoutId: 'l1', days: [1], start: '00:00', end: '00:00' })
    const shadowed = rule({ id: 'later', layoutId: 'l2', days: [1], start: '10:00', end: '11:00' })
    expect(nextRuleChangeToday([day, shadowed], { day: 1, minutes: 8 * 60, date: '2027-01-04' })).toBeNull()
    const open = rule({ id: 'open', layoutId: 'l2', days: [1], start: '09:00', end: '10:00' })
    expect(nextRuleChangeToday([open], { day: 1, minutes: 8 * 60, date: '2027-01-04' })).toEqual({
      ruleId: 'open',
      minutes: 9 * 60,
    })
    expect(
      nextRuleChangeToday([datedRule()], { day: 1, minutes: 8 * 60, date: '2027-01-11' }),
    ).toBeNull()
  })

  it('detects a takeover when a higher-priority rule ends', () => {
    const first = rule({ id: 'a', layoutId: 'l1', days: [1], start: '09:00', end: '10:00' })
    const second = rule({ id: 'b', layoutId: 'l2', days: [1], start: '09:00', end: '11:00' })
    expect(
      nextRuleChangeToday([first, second], { day: 1, minutes: 9 * 60 + 30, date: '2027-01-04' }),
    ).toEqual({ ruleId: 'b', minutes: 10 * 60 })
    expect(
      nextRuleChangeToday([first, second], { day: 1, minutes: 10 * 60 + 30, date: '2027-01-04' }),
    ).toEqual({ ruleId: null, minutes: 11 * 60 })
  })

  it('does not emit a zero-length tail for an overnight slot ending at midnight', () => {
    const midnight = rule({ id: 'midnight', days: [5], start: '22:00', end: '00:00' })
    expect(rulePiecesForWeekday(midnight, 5)).toHaveLength(1)
    expect(rulePiecesForWeekday(midnight, 6)).toEqual([])
  })
})

function datedRule(): ScheduleRule {
  return rule({
    id: 'dated-only',
    days: [1],
    start: '09:00',
    end: '10:00',
    startDate: '2027-01-04',
    endDate: '2027-01-04',
  })
}

describe('rule editing helpers', () => {
  it('moves rules with snapping and wraps around midnight', () => {
    expect(moveRuleWindow({ start: '09:00', end: '10:00' }, 20)).toEqual({ start: '09:15', end: '10:15' })
    expect(moveRuleWindow({ start: '23:00', end: '01:00' }, 60)).toEqual({ start: '00:00', end: '02:00' })
    expect(moveRuleWindow({ start: '09:00', end: '10:00' }, -12 * 60)).toEqual({ start: '21:00', end: '22:00' })
    expect(ruleDurationMinutes({ start: '22:00', end: '06:00' })).toBe(8 * 60)
    expect(ruleDurationMinutes({ start: '00:00', end: '00:00' })).toBe(MINUTES_PER_DAY)
  })

  it('resizes one edge and clamps crossings instead of turning overnight', () => {
    expect(resizeRuleWindow({ start: '09:00', end: '10:00' }, 'end', 10 * 60 + 20)).toEqual({
      start: '09:00',
      end: '10:15',
    })
    expect(resizeRuleWindow({ start: '09:00', end: '10:00' }, 'start', 9 * 60 + 40)).toEqual({
      start: '09:45',
      end: '10:00',
    })
    expect(resizeRuleWindow({ start: '09:00', end: '10:00' }, 'end', 9 * 60)).toEqual({
      start: '09:00',
      end: '09:15',
    })
    expect(resizeRuleWindow({ start: '09:00', end: '10:00' }, 'start', 10 * 60)).toEqual({
      start: '09:45',
      end: '10:00',
    })
    expect(resizeRuleWindow({ start: '09:00', end: '10:00' }, 'start', 11 * 60)).toEqual({
      start: '09:45',
      end: '10:00',
    })
    expect(resizeRuleWindow({ start: '09:00', end: '10:00' }, 'end', 8 * 60)).toEqual({
      start: '09:00',
      end: '09:15',
    })
    expect(resizeRuleWindow({ start: '09:00', end: '10:00' }, 'end', 24 * 60)).toEqual({
      start: '09:00',
      end: '00:00',
    })
  })

  it('keeps overnight edges on their side of midnight', () => {
    expect(resizeRuleWindow({ start: '22:00', end: '06:00' }, 'end', 23 * 60)).toEqual({
      start: '22:00',
      end: '21:45',
    })
    expect(resizeRuleWindow({ start: '22:00', end: '06:00' }, 'start', 5 * 60)).toEqual({
      start: '06:15',
      end: '06:00',
    })
  })

  it('splits only one day from a multi-day rule and keeps date bounds', () => {
    const original = rule({
      id: 'multi',
      days: [1, 2, 3],
      startDate: '2027-01-04',
      endDate: '2027-01-31',
    })
    const split = splitRuleForDay([original], 'multi', 2, 'new-id')
    expect(split?.map((entry) => ({ id: entry.id, days: entry.days }))).toEqual([
      { id: 'multi', days: [1, 3] },
      { id: 'new-id', days: [2] },
    ])
    expect(split?.[1].startDate).toBe('2027-01-04')
    expect(splitRuleForDay([original], 'multi', 2, 'x')?.[0].endDate).toBe('2027-01-31')
    expect(splitRuleForDay([original], 'multi', 5, 'x')).toBeNull()
    expect(splitRuleForDay([rule({ id: 'single', days: [1] })], 'single', 1, 'x')).toBeNull()
  })

  it('reorders priority without mutating the input', () => {
    const rules = [rule({ id: 'a' }), rule({ id: 'b' }), rule({ id: 'c' })]
    const reordered = reorderRules(rules, 2, 0)
    expect(reordered.map((entry) => entry.id)).toEqual(['c', 'a', 'b'])
    expect(rules.map((entry) => entry.id)).toEqual(['a', 'b', 'c'])
    expect(reorderRules(rules, 1, 1)).toBe(rules)
    expect(reorderRules(rules, -1, 0)).toBe(rules)
  })

  it('describes day sets for the rule list', () => {
    expect(describeDays([0, 1, 2, 3, 4, 5, 6])).toBe('Every day')
    expect(describeDays([5, 1, 2, 3, 4])).toBe('Weekdays')
    expect(describeDays([6, 0])).toBe('Weekends')
    expect(describeDays([])).toBe('No days')
  })
})
