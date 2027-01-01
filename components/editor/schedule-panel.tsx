'use client'

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import { nanoid } from 'nanoid'
import { toast } from 'sonner'
import {
  ArrowDown,
  ArrowUp,
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  GripVertical,
  LayoutTemplate,
  Monitor,
  MoonStar,
  Plus,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react'
import type {
  Experiences,
  FrameSchedule,
  Layout,
  NightMode,
  ScheduleRule,
} from '@/lib/types'
import { FRAME_HEIGHT, FRAME_WIDTH } from '@/lib/types'
import {
  DAY_LABELS,
  DEFAULT_SCHEDULE,
  clockParts,
  describeDays,
  resolveDisplay,
  resolveStoreTimezone,
  toMinutes,
} from '@/lib/schedule'
import {
  DISPLAY_POLL_SECONDS,
  MINUTES_PER_DAY,
  SCHEDULE_MAX_RULES,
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
  rulePiecesForWeekday,
  ruleTimeFromMinutes,
  sameCalendarDate,
  schedulePiecesForWeekday,
  snapMinutes,
  startOfWeek,
  timezoneLabel,
  winningRuleAt,
  zonedCalendarDate,
  type CalendarDate,
  type SchedulePiece,
} from '@/lib/schedule-timeline'
import type { Frame, FrameType } from './frame-switcher'
import type { FrameOutputSummary } from '@/lib/frame-output'
import { fetchFreshDisplayLink } from '@/lib/display-link'
import { consoleViewHref } from '@/lib/console/view'
import { FrameScene } from '@/components/frame/frame-scene'
import { useLiveData } from './widget-preview'
import { cn } from '@/lib/utils'
import { buttonVariants } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import {
  EditorButton,
  IconButton,
  Section,
  Segmented,
  SelectField,
  SliderField,
  TimeField,
  ToggleField,
} from './controls'

const WEEK_HOUR_HEIGHT = 48
const GRID_HEIGHT = 24 * WEEK_HOUR_HEIGHT
const GANTT_HOUR_WIDTH = 72
const TIMELINE_WIDTH = 24 * GANTT_HOUR_WIDTH
const DAY_ROW_HEIGHT = 68
const DAY_LABEL_WIDTH = 220
const WEEKDAY_LETTERS = ['S', 'M', 'T', 'W', 'T', 'F', 'S']
const VIEW_OPTIONS: { value: ScheduleView; label: string }[] = [
  { value: 'week', label: 'Week' },
  { value: 'day', label: 'Day' },
]
const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6]

type ScheduleView = 'week' | 'day'
type DragAxis = 'x' | 'y'

type SurfaceRect = { left: number; top: number; width: number; height: number }

type CreateDrag = {
  kind: 'create'
  pointerId: number
  axis: DragAxis
  rect: SurfaceRect
  day: number
  anchorMinutes: number
  startMinutes: number
  endMinutes: number
  moved: boolean
}

type MoveDrag = {
  kind: 'move'
  pointerId: number
  axis: DragAxis
  rect: SurfaceRect
  day: number
  ruleId: string
  pieceKey: string
  originMinutes: number
  deltaMinutes: number
  pieceStart: number
  pieceEnd: number
  moved: boolean
}

type ResizeDrag = {
  kind: 'resize'
  pointerId: number
  axis: DragAxis
  rect: SurfaceRect
  day: number
  ruleId: string
  pieceKey: string
  edge: 'start' | 'end'
  pieceStart: number
  pieceEnd: number
  minutes: number
}

type DragState = CreateDrag | MoveDrag | ResizeDrag

type RuleFields = {
  layoutId: string
  days: number[]
  start: string
  end: string
  startDate?: string
  endDate?: string
  note?: string
}

type RuleForm = {
  id: string | null
  layoutId: string
  days: number[]
  start: string
  end: string
  startDate: string
  endDate: string
  note: string
  editingDay: number | null
  error: string | null
}

type DayRow = {
  id: string
  name: string
  type?: FrameType
  wallLabel: string | null
  layoutName: string | null
  layouts: { id: string; name: string }[]
  schedule: FrameSchedule
  timezone: string
  editable: boolean
  output: FrameOutputSummary | null
}

type PendingDebounce = {
  timer: ReturnType<typeof setTimeout>
  next: FrameSchedule
  before: FrameSchedule
  message: string
  save: (schedule: FrameSchedule) => Promise<void>
}

function normalizeSchedule(input: FrameSchedule | null | undefined): FrameSchedule {
  const raw = input ?? DEFAULT_SCHEDULE
  const rules = Array.isArray(raw.rules)
    ? raw.rules.map((rule) => ({
        id: rule.id,
        layoutId: rule.layoutId,
        days: [...rule.days].sort((a, b) => a - b),
        start: rule.start,
        end: rule.end,
        ...(rule.startDate?.trim() ? { startDate: rule.startDate.trim() } : {}),
        ...(rule.endDate?.trim() ? { endDate: rule.endDate.trim() } : {}),
        ...(rule.note?.trim() ? { note: rule.note } : {}),
      }))
    : []
  const night: NightMode = { ...DEFAULT_SCHEDULE.night, ...(raw.night ?? {}) }
  const timezone = raw.timezone?.trim()
  return {
    enabled: Boolean(raw.enabled),
    ...(timezone ? { timezone } : {}),
    rules,
    night,
  }
}

function serializeSchedule(schedule: FrameSchedule): string {
  return JSON.stringify(normalizeSchedule(schedule))
}

function buildRule(id: string, fields: RuleFields): ScheduleRule {
  return {
    id,
    layoutId: fields.layoutId,
    days: [...fields.days].sort((a, b) => a - b),
    start: fields.start,
    end: fields.end,
    ...(fields.startDate?.trim() ? { startDate: fields.startDate.trim() } : {}),
    ...(fields.endDate?.trim() ? { endDate: fields.endDate.trim() } : {}),
    ...(fields.note?.trim() ? { note: fields.note.trim().slice(0, 300) } : {}),
  }
}

function ruleDateLabel(rule: Pick<ScheduleRule, 'startDate' | 'endDate'>): string | null {
  const start = rule.startDate?.trim()
  const end = rule.endDate?.trim()
  if (!start && !end) return null
  if (start && end) return start === end ? start : `${start} → ${end}`
  if (start) return `From ${start}`
  return `Until ${end}`
}

function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const parsed = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
}

function formatRange(startMinutes: number, endMinutes: number): string {
  const start = formatMinuteLabel(startMinutes)
  const end = endMinutes >= MINUTES_PER_DAY ? '24:00' : formatMinuteLabel(endMinutes)
  if (startMinutes === 0 && endMinutes >= MINUTES_PER_DAY) return 'All day'
  return `${start}–${end}`
}

function minutesAtPoint(rect: SurfaceRect, axis: DragAxis, clientX: number, clientY: number): number {
  if (axis === 'y') {
    if (rect.height <= 0) return 0
    return ((clientY - rect.top) / rect.height) * MINUTES_PER_DAY
  }
  if (rect.width <= 0) return 0
  return ((clientX - rect.left) / rect.width) * MINUTES_PER_DAY
}

function nightPieces(night: NightMode, weekday: number): SchedulePiece[] {
  if (!night.enabled) return []
  return rulePiecesForWeekday(
    { id: 'night', days: ALL_DAYS, start: night.start, end: night.end },
    weekday,
  )
}

function uncoveredIntervals(
  rules: ScheduleRule[],
  weekday: number,
  date?: string,
): { start: number; end: number }[] {
  const pieces = schedulePiecesForWeekday(rules, weekday, date).toSorted(
    (a, b) => a.startMinutes - b.startMinutes || a.endMinutes - b.endMinutes,
  )
  const intervals: { start: number; end: number }[] = []
  let cursor = 0
  for (const piece of pieces) {
    if (piece.startMinutes > cursor) {
      intervals.push({ start: cursor, end: piece.startMinutes })
    }
    cursor = Math.max(cursor, piece.endMinutes)
  }
  if (cursor < MINUTES_PER_DAY) intervals.push({ start: cursor, end: MINUTES_PER_DAY })
  return intervals
}

function supportedTimezones(): string[] {
  try {
    const intl = Intl as unknown as { supportedValuesOf?: (key: string) => string[] }
    return intl.supportedValuesOf?.('timeZone') ?? []
  } catch {
    return []
  }
}

export type SchedulePanelProps = {
  schedule: FrameSchedule
  layouts: Layout[]
  activeId: string | null
  now: Date | null
  onSave: (schedule: FrameSchedule) => Promise<void>
  /** Host fallback timezone (sqlite kiosk); undefined on a hosted console. */
  timezone?: string | null
  experiences?: Experiences
  frameId?: string
  frameName?: string
  layoutName?: string
  frames?: Frame[]
  output?: FrameOutputSummary | null
  onOpenExperiences?: () => void
  embedded?: boolean
}

function LayoutThumb({ layout, className }: { layout?: Layout | null; className?: string }) {
  const widgets = layout?.widgets ?? []
  return (
    <div
      className={cn('relative overflow-hidden rounded-sm border border-border bg-muted/60', className)}
      aria-hidden
    >
      {widgets.length > 0 ? (
        <div className="absolute inset-0">
          {widgets.slice(0, 10).map((widget) => (
            <span
              key={widget.id}
              className="absolute rounded-[1px]"
              style={{
                left: `${Math.max(0, Math.min(100, (widget.x / FRAME_WIDTH) * 100))}%`,
                top: `${Math.max(0, Math.min(100, (widget.y / FRAME_HEIGHT) * 100))}%`,
                width: `${Math.max(4, Math.min(100, (widget.w / FRAME_WIDTH) * 100))}%`,
                height: `${Math.max(4, Math.min(100, (widget.h / FRAME_HEIGHT) * 100))}%`,
                backgroundColor: widget.style.bgOpacity > 0 ? widget.style.bg : widget.style.color,
                opacity: 0.75,
              }}
            />
          ))}
        </div>
      ) : (
        <div className="flex h-full w-full items-center justify-center gap-1 text-[8px] font-medium uppercase tracking-wide text-muted-foreground">
          <LayoutTemplate className="size-3" />
          <span>Preview</span>
        </div>
      )}
    </div>
  )
}

type ScheduleBlockProps = {
  rule: ScheduleRule
  piece: SchedulePiece
  layout?: Layout | null
  layoutName: string
  active: boolean
  next: boolean
  shadowedBy: string | null
  enabled: boolean
  editable: boolean
  compact: boolean
  axis: DragAxis
  style: CSSProperties
  className?: string
  allowMove: boolean
  allowResizeStart: boolean
  allowResizeEnd: boolean
  showThumb: boolean
  showNote: boolean
  href?: string
  onPointerDown?: (event: ReactPointerEvent<HTMLDivElement>) => void
  onResizeStart?: (event: ReactPointerEvent<HTMLDivElement>, edge: 'start' | 'end') => void
  onOpen?: () => void
  onDelete?: () => void
}

function ScheduleBlock({
  rule,
  piece,
  layout,
  layoutName,
  active,
  next,
  shadowedBy,
  enabled,
  editable,
  compact,
  axis,
  style,
  className,
  allowMove,
  allowResizeStart,
  allowResizeEnd,
  showThumb,
  showNote,
  href,
  onPointerDown,
  onResizeStart,
  onOpen,
  onDelete,
}: ScheduleBlockProps) {
  const range = formatRange(piece.startMinutes, piece.endMinutes)
  const dateLabel = ruleDateLabel(rule)
  const stateLabel = !enabled ? 'Schedule off' : active ? 'Now' : next ? 'Next' : shadowedBy ? `Shadowed by ${shadowedBy}` : 'Scheduled'
  const title = shadowedBy
    ? `Shadowed by ${shadowedBy} (${layoutName} · ${range}${dateLabel ? ` · ${dateLabel}` : ''})`
    : `${layoutName} · ${range}${dateLabel ? ` · ${dateLabel}` : ''} · ${stateLabel}${rule.note ? ` · ${rule.note}` : ''}`
  const ariaLabel = `${layoutName} ${range}${dateLabel ? ` ${dateLabel}` : ''}. ${stateLabel}.${piece.continuesFromPrevious ? ' Continues from previous day.' : ''}${piece.continuesToNext ? ' Continues overnight.' : ''}`
  const stateClass = !enabled
    ? 'border-dashed border-border bg-muted/50 text-muted-foreground opacity-80'
    : active
      ? 'border-primary border-2 bg-card text-card-foreground ring-1 ring-primary/25'
      : shadowedBy
        ? 'schedule-shadowed border-dashed border-border bg-card/80 text-muted-foreground opacity-85'
        : next
          ? 'border-primary/60 bg-accent text-accent-foreground'
          : 'border-border bg-card text-card-foreground'
  const baseClass = cn(
    'group absolute z-10 flex overflow-hidden rounded-md border p-1.5 text-left shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
    compact && 'items-center gap-2 px-2 py-1',
    piece.continuesFromPrevious && 'rounded-t-none',
    piece.continuesToNext && 'rounded-b-none',
    stateClass,
    editable && allowMove && 'cursor-grab active:cursor-grabbing',
    className,
  )

  const content = compact ? (
    <>
      {showThumb && <LayoutThumb layout={layout} className="hidden h-9 w-14 shrink-0 sm:block" />}
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <div className="flex items-center gap-1.5">
          <span className="truncate text-[11px] font-semibold leading-tight">{layoutName}</span>
          {active && <Badge className="h-4 px-1.5 text-[9px] uppercase">Now</Badge>}
          {next && (
            <Badge
              variant="secondary"
              className="h-4 border border-primary/30 bg-background/70 px-1.5 text-[9px] uppercase text-primary"
            >
              Next
            </Badge>
          )}
        </div>
        <span className="truncate font-mono text-[10px] leading-none text-muted-foreground">{range}</span>
      </div>
    </>
  ) : (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-0.5 overflow-hidden">
      <div className="flex items-start justify-between gap-1">
        <span className="truncate text-[11px] font-semibold leading-tight">{layoutName}</span>
        <span className="flex shrink-0 items-center gap-1">
          {active && <Badge className="h-4 px-1.5 text-[9px] uppercase">Now</Badge>}
          {next && (
            <Badge
              variant="secondary"
              className="h-4 border border-primary/30 bg-background/70 px-1.5 text-[9px] uppercase text-primary"
            >
              Next
            </Badge>
          )}
        </span>
      </div>
      <span className="truncate font-mono text-[10px] leading-none text-muted-foreground">{range}</span>
      {piece.continuesFromPrevious && (
        <span className="truncate text-[9px] uppercase tracking-wide text-muted-foreground">
          from previous day
        </span>
      )}
      {piece.continuesToNext && (
        <span className="truncate text-[9px] uppercase tracking-wide text-muted-foreground">
          continues overnight
        </span>
      )}
      {showThumb && <LayoutThumb layout={layout} className="mt-1 h-9 w-full shrink-0" />}
      {showNote && rule.note && (
        <span className="mt-auto truncate text-[10px] text-muted-foreground">{rule.note}</span>
      )}
    </div>
  )

  const shadowLabel = shadowedBy ? (
    <span className="pointer-events-none absolute inset-x-1 top-1 z-30 hidden truncate rounded bg-popover px-1.5 py-0.5 text-[9px] font-medium text-popover-foreground shadow-sm group-hover:block group-focus-visible:block">
      Shadowed by {shadowedBy}
    </span>
  ) : null

  const handles = editable ? (
    <>
      {allowResizeStart && (
        <div
          aria-hidden
          onPointerDown={(event) => {
            event.stopPropagation()
            onResizeStart?.(event, 'start')
          }}
          onClick={(event) => event.stopPropagation()}
          className={cn(
            'absolute z-20 bg-transparent hover:bg-primary/30',
            axis === 'y' ? 'inset-x-0 top-0 h-1.5 cursor-ns-resize' : 'inset-y-0 left-0 w-1.5 cursor-ew-resize',
          )}
        />
      )}
      {allowResizeEnd && (
        <div
          aria-hidden
          onPointerDown={(event) => {
            event.stopPropagation()
            onResizeStart?.(event, 'end')
          }}
          onClick={(event) => event.stopPropagation()}
          className={cn(
            'absolute z-20 bg-transparent hover:bg-primary/30',
            axis === 'y'
              ? 'inset-x-0 bottom-0 h-1.5 cursor-ns-resize'
              : 'inset-y-0 right-0 w-1.5 cursor-ew-resize',
          )}
        />
      )}
    </>
  ) : null

  if (href) {
    return (
      <a
        href={href}
        title={title}
        aria-label={ariaLabel}
        className={baseClass}
        style={style}
      >
        {content}
        {shadowLabel}
      </a>
    )
  }

  return (
    <div
      role={editable ? 'button' : 'group'}
      tabIndex={editable || shadowedBy ? 0 : undefined}
      aria-label={ariaLabel}
      title={title}
      className={baseClass}
      style={style}
      onPointerDown={editable && allowMove ? onPointerDown : undefined}
      onClick={
        editable && !allowMove
          ? (event) => {
              event.stopPropagation()
              onOpen?.()
            }
          : undefined
      }
      onKeyDown={
        editable
          ? (event: ReactKeyboardEvent<HTMLDivElement>) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault()
                event.stopPropagation()
                onOpen?.()
              } else if ((event.key === 'Delete' || event.key === 'Backspace') && onDelete) {
                event.preventDefault()
                event.stopPropagation()
                onDelete()
              }
            }
          : undefined
      }
    >
      {content}
      {shadowLabel}
      {handles}
    </div>
  )
}

export function SchedulePanel({
  schedule,
  layouts,
  activeId,
  now,
  onSave,
  timezone,
  experiences,
  frameId,
  frameName,
  layoutName,
  frames,
  output,
  onOpenExperiences,
  embedded = false,
}: SchedulePanelProps) {
  const { weather } = useLiveData()
  const activeFrameId = frameId ?? frames?.[0]?.id ?? 'home'
  const activeFrame = useMemo(
    () => frames?.find((frame) => frame.id === activeFrameId) ?? null,
    [frames, activeFrameId],
  )
  const initialTimezone =
    schedule.timezone?.trim() ||
    experiences?.settings?.timezone?.trim() ||
    timezone ||
    'UTC'
  const [draft, setDraft] = useState<FrameSchedule>(() => normalizeSchedule(schedule))
  const [viewMode, setViewMode] = useState<ScheduleView>('week')
  const [cursorDate, setCursorDate] = useState<CalendarDate | null>(() =>
    now ? zonedCalendarDate(now, initialTimezone) : null,
  )
  const [form, setForm] = useState<RuleForm | null>(null)
  const [timezoneOpen, setTimezoneOpen] = useState(false)
  const [tzInput, setTzInput] = useState(schedule.timezone ?? '')
  const [tzError, setTzError] = useState('')
  const [dragPreview, setDragPreview] = useState<DragState | null>(null)
  const [dragRuleIndex, setDragRuleIndex] = useState<number | null>(null)
  const [showNightOverlay, setShowNightOverlay] = useState(true)
  const [dayMessage, setDayMessage] = useState('')
  const draftRef = useRef(draft)
  const onSaveRef = useRef(onSave)
  useEffect(() => {
    onSaveRef.current = onSave
  }, [onSave])
  const lastLocalSerializedRef = useRef(serializeSchedule(normalizeSchedule(schedule)))
  const prevFrameRef = useRef(activeFrameId)
  const frameGenerationRef = useRef(0)
  const confirmedSchedulesRef = useRef<Map<string, FrameSchedule>>(new Map())
  const ownSaveSnapshotsRef = useRef<Set<string>>(new Set())
  const saveSeqRef = useRef(0)
  const saveChainRef = useRef<Promise<void>>(Promise.resolve())
  const debounceRef = useRef<PendingDebounce | null>(null)
  const dragRef = useRef<DragState | null>(null)
  const weekScrollRef = useRef<HTMLDivElement>(null)
  const dayScrollRef = useRef<HTMLDivElement>(null)
  const weekScrolledRef = useRef('')
  const dayScrolledRef = useRef('')
  const timezoneOptions = useMemo(() => supportedTimezones(), [])

  const fallbackTimezone = timezone ?? 'UTC'
  const effectiveTimezone = useMemo(
    () => resolveStoreTimezone({ schedule: draft, experiences }, fallbackTimezone),
    [draft, experiences, fallbackTimezone],
  )
  const activeLayoutMap = useMemo(
    () => new Map(layouts.map((layout) => [layout.id, layout])),
    [layouts],
  )
  const layoutNameFor = useCallback(
    (id: string) => layouts.find((layout) => layout.id === id)?.name ?? id,
    [layouts],
  )
  const defaultLayout = useMemo(
    () => layouts.find((layout) => layout.id === activeId) ?? layouts[0] ?? null,
    [layouts, activeId],
  )
  const defaultLayoutName = layoutName ?? defaultLayout?.name ?? 'On frame layout'

  const applyDraft = useCallback((next: FrameSchedule) => {
    const normalized = normalizeSchedule(next)
    draftRef.current = normalized
    lastLocalSerializedRef.current = serializeSchedule(normalized)
    setDraft(normalized)
  }, [])

  const enqueueSave = useCallback(
    (save: (next: FrameSchedule) => Promise<void>, next: FrameSchedule): Promise<void> => {
      const task = () => save(next)
      const result = saveChainRef.current.then(task, task)
      saveChainRef.current = result.then(() => undefined, () => undefined)
      return result
    },
    [],
  )

  const commitRef = useRef<
    (next: FrameSchedule, message: string, opts?: { before?: FrameSchedule; undoable?: boolean }) => void
  >(() => {})
  const commit = useCallback(
    (nextInput: FrameSchedule, message: string, opts?: { before?: FrameSchedule; undoable?: boolean }) => {
      if (debounceRef.current) {
        clearTimeout(debounceRef.current.timer)
        debounceRef.current = null
      }
      const before = opts?.before ?? draftRef.current
      const next = normalizeSchedule(nextInput)
      const serializedNext = serializeSchedule(next)
      const generation = frameGenerationRef.current
      const targetFrameId = activeFrameId
      ownSaveSnapshotsRef.current.add(serializedNext)
      applyDraft(next)
      const seq = (saveSeqRef.current += 1)
      const undoable = opts?.undoable !== false
      const save = (next: FrameSchedule) => onSave(next)
      void enqueueSave(save, next).then(
        () => {
          confirmedSchedulesRef.current.set(targetFrameId, next)
          if (generation !== frameGenerationRef.current) return
          if (seq === saveSeqRef.current && message) {
            toast.success(
              message,
              undoable
                ? {
                    action: {
                      label: 'Undo',
                      onClick: () => {
                        if (generation !== frameGenerationRef.current) {
                          toast.error('This change belongs to another frame.')
                          return
                        }
                        if (serializeSchedule(draftRef.current) !== serializedNext) {
                          toast.error('The schedule changed after that edit, so it can no longer be undone.')
                          return
                        }
                        commitRef.current(before, 'Change undone', { undoable: false })
                      },
                    },
                  }
                : undefined,
            )
          }
        },
        (error) => {
          ownSaveSnapshotsRef.current.delete(serializedNext)
          if (generation !== frameGenerationRef.current) return
          if (seq === saveSeqRef.current) {
            const confirmed = confirmedSchedulesRef.current.get(targetFrameId)
            applyDraft(confirmed ?? before)
            toast.error(error instanceof Error ? error.message : 'Could not save schedule')
          }
        },
      )
    },
    [activeFrameId, applyDraft, enqueueSave, onSave],
  )
  commitRef.current = commit

  const updateNightSlider = useCallback(
    (night: NightMode, message: string) => {
      const current = draftRef.current
      const next = normalizeSchedule({ ...current, night })
      const pending = debounceRef.current
      const before = pending?.before ?? current
      if (pending) clearTimeout(pending.timer)
      applyDraft(next)
      const timer = setTimeout(() => {
        const latest = debounceRef.current
        debounceRef.current = null
        if (latest) commitRef.current(latest.next, latest.message, { before: latest.before })
      }, 350)
      debounceRef.current = { timer, next, before, message, save: onSaveRef.current }
    },
    [applyDraft],
  )

  useEffect(() => {
    const normalized = normalizeSchedule(schedule)
    const serialized = serializeSchedule(normalized)
    const frameChanged = prevFrameRef.current !== activeFrameId
    if (!frameChanged && ownSaveSnapshotsRef.current.has(serialized)) {
      ownSaveSnapshotsRef.current.delete(serialized)
      return
    }
    if (!frameChanged && serialized === lastLocalSerializedRef.current) {
      if (!confirmedSchedulesRef.current.has(activeFrameId)) {
        confirmedSchedulesRef.current.set(activeFrameId, normalized)
      }
      return
    }
    if (frameChanged) {
      const pending = debounceRef.current
      if (pending) {
        clearTimeout(pending.timer)
        debounceRef.current = null
        void enqueueSave(pending.save, pending.next).catch(() => {})
      }
      frameGenerationRef.current += 1
      ownSaveSnapshotsRef.current.clear()
      saveSeqRef.current += 1
      prevFrameRef.current = activeFrameId
    } else if (debounceRef.current) {
      clearTimeout(debounceRef.current.timer)
      debounceRef.current = null
    }
    dragRef.current = null
    setDragPreview(null)
    setForm(null)
    setDayMessage('')
    confirmedSchedulesRef.current.set(activeFrameId, normalized)
    applyDraft(normalized)
    setTzInput(normalized.timezone ?? '')
    setTzError('')
  }, [schedule, activeFrameId, applyDraft, enqueueSave])

  useEffect(
    () => () => {
      frameGenerationRef.current += 1
      const pending = debounceRef.current
      if (pending) {
        clearTimeout(pending.timer)
        debounceRef.current = null
        void enqueueSave(pending.save, pending.next).catch(() => {})
      }
    },
    [enqueueSave],
  )

  useEffect(() => {
    if (cursorDate === null && now) setCursorDate(zonedCalendarDate(now, effectiveTimezone))
  }, [cursorDate, now, effectiveTimezone])

  const clock = now ? clockParts(now, effectiveTimezone) : null
  const todayCalendar = now ? zonedCalendarDate(now, effectiveTimezone) : null
  const todayKey = todayCalendar
    ? `${todayCalendar.year}-${todayCalendar.month}-${todayCalendar.day}`
    : ''
  const currentWeekday = clock?.day ?? null
  const currentMinutes = clock?.minutes ?? null
  const timezoneAbbreviation = now ? timezoneLabel(now, effectiveTimezone) : ''
  const resolved = clock ? resolveDisplay({ activeId, layouts, schedule: draft }, clock) : null
  const showing = resolved?.layout ?? null
  const nextChange =
    clock && draft.enabled ? nextRuleChangeToday(draft.rules, clock) : null
  const weekStart = cursorDate ? startOfWeek(cursorDate) : null
  const weekDays = weekStart
    ? Array.from({ length: 7 }, (_, index) => addCalendarDays(weekStart, index))
    : []
  const dayWeekday = cursorDate ? calendarWeekday(cursorDate) : null
  const rangeLabel = useMemo(() => {
    if (!cursorDate) return ''
    if (viewMode === 'week') {
      const start = startOfWeek(cursorDate)
      const end = addCalendarDays(start, 6)
      return `${formatCalendarDate(start, { month: 'short', day: 'numeric' })} – ${formatCalendarDate(end, {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      })}`
    }
    return formatCalendarDate(cursorDate, {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    })
  }, [cursorDate, viewMode])
  const defaultIntervals = useMemo(() => {
    const activeRules = draft.enabled ? draft.rules : []
    const map = new Map<string, { start: number; end: number }[]>()
    if (!cursorDate) return map
    const start = startOfWeek(cursorDate)
    for (let index = 0; index < 7; index += 1) {
      const day = addCalendarDays(start, index)
      const iso = calendarDateIso(day)
      map.set(iso, uncoveredIntervals(activeRules, calendarWeekday(day), iso))
    }
    return map
  }, [draft.enabled, draft.rules, cursorDate])
  const dayRows = useMemo<DayRow[]>(() => {
    const activeRow: DayRow = {
      id: activeFrameId,
      name: activeFrame?.name ?? frameName ?? activeFrameId,
      type: activeFrame?.type ?? (activeFrameId === 'home' ? 'local' : undefined),
      wallLabel: activeFrame?.wall
        ? `${activeFrame.wall.name} · R${activeFrame.wall.row} C${activeFrame.wall.col}`
        : null,
      layoutName: layoutName ?? activeFrame?.layoutName ?? defaultLayoutName,
      layouts: layouts.map((layout) => ({ id: layout.id, name: layout.name })),
      schedule: draft,
      timezone: effectiveTimezone,
      editable: true,
      output: output ?? activeFrame?.output ?? null,
    }
    if (!frames || frames.length === 0) return [activeRow]
    const rows = frames.map((frame): DayRow => {
      const editable = frame.id === activeFrameId
      return {
        id: frame.id,
        name: frame.name,
        type: frame.type,
        wallLabel: frame.wall
          ? `${frame.wall.name} · R${frame.wall.row} C${frame.wall.col}`
          : null,
        layoutName: editable ? activeRow.layoutName : frame.layoutName ?? null,
        layouts: editable ? activeRow.layouts : frame.layouts ?? [],
        schedule: editable ? draft : normalizeSchedule(frame.schedule ?? DEFAULT_SCHEDULE),
        timezone: editable
          ? effectiveTimezone
          : frame.timezone ??
            resolveStoreTimezone({ schedule: normalizeSchedule(frame.schedule ?? DEFAULT_SCHEDULE) }),
        editable,
        output: editable ? activeRow.output : frame.output ?? null,
      }
    })
    if (!rows.some((row) => row.id === activeFrameId)) rows.unshift(activeRow)
    return rows
  }, [
    frames,
    activeFrameId,
    activeFrame,
    frameName,
    layoutName,
    layouts,
    draft,
    effectiveTimezone,
    output,
    defaultLayoutName,
  ])
  const activeOutput = output ?? activeFrame?.output ?? null
  const takeover =
    activeOutput && (activeOutput.mode === 'canvas' || activeOutput.mode === 'identify')
      ? activeOutput
      : null
  const scheduledWall =
    activeOutput && activeOutput.mode === 'scheduled' && activeOutput.canvasName
      ? activeOutput
      : null

  useEffect(() => {
    if (viewMode !== 'week' || !todayKey || currentMinutes === null) return
    const key = `week:${todayKey}`
    if (weekScrolledRef.current === key) return
    weekScrolledRef.current = key
    const element = weekScrollRef.current
    if (element) {
      element.scrollTop = Math.max(0, (currentMinutes / MINUTES_PER_DAY) * GRID_HEIGHT - 180)
    }
  }, [viewMode, todayKey, currentMinutes])

  useEffect(() => {
    if (viewMode !== 'day' || !todayKey || currentMinutes === null) return
    const key = `day:${todayKey}`
    if (dayScrolledRef.current === key) return
    dayScrolledRef.current = key
    const element = dayScrollRef.current
    if (element) {
      element.scrollLeft = Math.max(0, (currentMinutes / MINUTES_PER_DAY) * TIMELINE_WIDTH - 220)
    }
  }, [viewMode, todayKey, currentMinutes])

  function openCreate(day: number, startMin: number, endMin: number) {
    const current = draftRef.current
    if (current.rules.length >= SCHEDULE_MAX_RULES) {
      toast.error(`The schedule supports up to ${SCHEDULE_MAX_RULES} slots.`)
      return
    }
    const unused = layouts.find(
      (layout) => !current.rules.some((rule) => rule.layoutId === layout.id),
    )
    const layout = unused ?? layouts.find((entry) => entry.id === activeId) ?? layouts[0]
    if (!layout) {
      toast.error('Create a layout before adding schedule slots.')
      return
    }
    const start = Math.max(0, Math.min(MINUTES_PER_DAY - 15, snapMinutes(startMin)))
    const end = Math.max(start + 15, Math.min(MINUTES_PER_DAY, snapMinutes(endMin)))
    setDayMessage('')
    setForm({
      id: null,
      layoutId: layout.id,
      days: [day],
      start: minutesToTime(start),
      end: ruleTimeFromMinutes(end),
      startDate: '',
      endDate: '',
      note: '',
      editingDay: day,
      error: null,
    })
  }

  function openEdit(rule: ScheduleRule, day: number | null) {
    const liveRule = draftRef.current.rules.find((entry) => entry.id === rule.id) ?? rule
    setDayMessage('')
    setForm({
      id: liveRule.id,
      layoutId: liveRule.layoutId,
      days: [...liveRule.days],
      start: liveRule.start,
      end: liveRule.end,
      startDate: liveRule.startDate ?? '',
      endDate: liveRule.endDate ?? '',
      note: liveRule.note ?? '',
      editingDay: day,
      error: null,
    })
  }

  function openCreateDefault() {
    const day = cursorDate ? calendarWeekday(cursorDate) : 1
    openCreate(day, 9 * 60, 10 * 60)
  }

  function removeRule(rule: ScheduleRule) {
    const current = draftRef.current
    if (!current.rules.some((entry) => entry.id === rule.id)) return
    const name = layoutNameFor(rule.layoutId)
    commit(
      { ...current, rules: current.rules.filter((entry) => entry.id !== rule.id) },
      `Removed "${name}" · ${rule.start}–${rule.end}`,
      { before: current },
    )
    setForm((previous) => (previous?.id === rule.id ? null : previous))
  }

  function reorderRule(from: number, to: number) {
    if (from === to) return
    const current = draftRef.current
    const rules = reorderRules(current.rules, from, to)
    if (rules === current.rules) return
    commit({ ...current, rules }, `Moved rule #${from + 1} to #${to + 1} in priority`, {
      before: current,
    })
  }

  function applyTimezone(event: FormEvent) {
    event.preventDefault()
    const value = tzInput.trim()
    if (!value) {
      clearTimezone()
      return
    }
    if (!isValidTimezone(value)) {
      setTzError('Use an IANA timezone name such as Australia/Melbourne.')
      return
    }
    setTzError('')
    const current = draftRef.current
    commit({ ...current, timezone: value }, `Schedule timezone set to ${value}`, {
      before: current,
    })
    setTimezoneOpen(false)
  }

  function clearTimezone() {
    const current = draftRef.current
    const next: FrameSchedule = {
      enabled: current.enabled,
      rules: current.rules,
      night: current.night,
    }
    commit(next, 'Using the frame host timezone', { before: current })
    setTzError('')
    setTimezoneOpen(false)
    setTzInput('')
  }

  function updateForm(patch: Partial<RuleForm>) {
    setForm((previous) => (previous ? { ...previous, ...patch, error: null } : previous))
  }

  function submitForm(event: FormEvent) {
    event.preventDefault()
    if (!form) return
    const current = draftRef.current
    const days = [...new Set(form.days)].sort((a, b) => a - b)
    if (days.length === 0) {
      setForm({ ...form, error: 'Choose at least one day.' })
      return
    }
    if (!form.layoutId || !layouts.some((layout) => layout.id === form.layoutId)) {
      setForm({ ...form, error: 'Choose a layout for this slot.' })
      return
    }
    if (!/^\d{2}:\d{2}$/.test(form.start) || !/^\d{2}:\d{2}$/.test(form.end)) {
      setForm({ ...form, error: 'Enter a valid start and end time.' })
      return
    }
    const startDate = form.startDate.trim()
    const endDate = form.endDate.trim()
    if (startDate && !isIsoDate(startDate)) {
      setForm({ ...form, error: 'Start date must be a valid YYYY-MM-DD date.' })
      return
    }
    if (endDate && !isIsoDate(endDate)) {
      setForm({ ...form, error: 'End date must be a valid YYYY-MM-DD date.' })
      return
    }
    if (startDate && endDate && endDate < startDate) {
      setForm({ ...form, error: 'End date must be on or after the start date.' })
      return
    }
    const fields: RuleFields = {
      layoutId: form.layoutId,
      days,
      start: form.start,
      end: form.end,
      ...(startDate ? { startDate } : {}),
      ...(endDate ? { endDate } : {}),
      ...(form.note.trim() ? { note: form.note } : {}),
    }
    let rules: ScheduleRule[]
    let message: string
    if (form.id) {
      if (!current.rules.some((rule) => rule.id === form.id)) {
        setForm({ ...form, error: 'This slot no longer exists.' })
        return
      }
      rules = current.rules.map((rule) =>
        rule.id === form.id ? buildRule(rule.id, fields) : rule,
      )
      message = `Updated "${layoutNameFor(fields.layoutId)}" · ${fields.start}–${fields.end}`
    } else {
      if (current.rules.length >= SCHEDULE_MAX_RULES) {
        setForm({
          ...form,
          error: `The schedule supports up to ${SCHEDULE_MAX_RULES} slots.`,
        })
        return
      }
      rules = [...current.rules, buildRule(nanoid(8), fields)]
      message = `Added "${layoutNameFor(fields.layoutId)}" · ${fields.start}–${fields.end}`
    }
    const next: FrameSchedule = {
      ...current,
      enabled: form.id ? current.enabled : true,
      rules,
    }
    commit(next, message, { before: current })
    setForm(null)
  }

  function splitOnlyDay() {
    if (!form || !form.id || form.editingDay === null) return
    const current = draftRef.current
    const original = current.rules.find((rule) => rule.id === form.id)
    if (!original) return
    const day = form.editingDay
    if (!original.days.includes(day) || original.days.length <= 1) return
    if (current.rules.length >= SCHEDULE_MAX_RULES) {
      setForm({
        ...form,
        error: `The schedule supports up to ${SCHEDULE_MAX_RULES} slots.`,
      })
      return
    }
    if (!layouts.some((layout) => layout.id === form.layoutId)) {
      setForm({ ...form, error: 'Choose a layout for this slot.' })
      return
    }
    const index = current.rules.findIndex((rule) => rule.id === original.id)
    if (index < 0) return
    const newId = nanoid(8)
    const only = buildRule(newId, {
      layoutId: form.layoutId,
      days: [day],
      start: form.start,
      end: form.end,
      ...(form.startDate.trim() ? { startDate: form.startDate } : {}),
      ...(form.endDate.trim() ? { endDate: form.endDate } : {}),
      ...(form.note.trim() ? { note: form.note } : {}),
    })
    const remaining = buildRule(original.id, {
      layoutId: original.layoutId,
      days: original.days.filter((value) => value !== day),
      start: original.start,
      end: original.end,
      ...(original.startDate ? { startDate: original.startDate } : {}),
      ...(original.endDate ? { endDate: original.endDate } : {}),
      ...(original.note ? { note: original.note } : {}),
    })
    const rules = [
      ...current.rules.slice(0, index),
      remaining,
      only,
      ...current.rules.slice(index + 1),
    ]
    commit({ ...current, rules }, `Split ${DAY_LABELS[day]} into its own slot`, {
      before: current,
    })
    setForm({
      id: newId,
      layoutId: form.layoutId,
      days: [day],
      start: form.start,
      end: form.end,
      startDate: form.startDate,
      endDate: form.endDate,
      note: form.note,
      editingDay: day,
      error: null,
    })
  }

  function ruleMoveEdges(rule: ScheduleRule, piece: SchedulePiece) {
    const start = toMinutes(rule.start)
    const end = toMinutes(rule.end)
    const overnight = start > end
    const fullDay = start === end
    return {
      allowMove: start < end,
      allowResizeStart: !fullDay && (overnight ? !piece.continuesFromPrevious : true),
      allowResizeEnd: !fullDay && (overnight ? !piece.continuesToNext : true),
    }
  }

  function startCreateDrag(event: ReactPointerEvent<HTMLDivElement>, day: number, axis: DragAxis) {
    if (event.pointerType === 'mouse' && event.button !== 0) return
    const rect = event.currentTarget.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return
    const baseRect = { left: rect.left, top: rect.top, width: rect.width, height: rect.height }
    const minute = snapMinutes(minutesAtPoint(baseRect, axis, event.clientX, event.clientY))
    const anchor = Math.max(0, Math.min(MINUTES_PER_DAY - 15, minute))
    const drag: CreateDrag = {
      kind: 'create',
      pointerId: event.pointerId,
      axis,
      rect: baseRect,
      day,
      anchorMinutes: anchor,
      startMinutes: anchor,
      endMinutes: Math.min(MINUTES_PER_DAY, anchor + 15),
      moved: false,
    }
    event.preventDefault()
    event.stopPropagation()
    dragRef.current = drag
    setDragPreview(drag)
  }

  function startMoveDrag(
    event: ReactPointerEvent<HTMLDivElement>,
    rule: ScheduleRule,
    piece: SchedulePiece,
    pieceKey: string,
    axis: DragAxis,
  ) {
    if (event.pointerType === 'mouse' && event.button !== 0) return
    const surface = event.currentTarget.closest('[data-schedule-surface]') as HTMLElement | null
    if (!surface) return
    const rect = surface.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return
    const baseRect = { left: rect.left, top: rect.top, width: rect.width, height: rect.height }
    const origin = minutesAtPoint(baseRect, axis, event.clientX, event.clientY)
    const drag: MoveDrag = {
      kind: 'move',
      pointerId: event.pointerId,
      axis,
      rect: baseRect,
      day: piece.weekday,
      ruleId: rule.id,
      pieceKey,
      originMinutes: origin,
      deltaMinutes: 0,
      pieceStart: piece.startMinutes,
      pieceEnd: piece.endMinutes,
      moved: false,
    }
    event.preventDefault()
    event.stopPropagation()
    event.currentTarget.focus()
    dragRef.current = drag
    setDragPreview(drag)
  }

  function startResizeDrag(
    event: ReactPointerEvent<HTMLDivElement>,
    rule: ScheduleRule,
    piece: SchedulePiece,
    pieceKey: string,
    edge: 'start' | 'end',
    axis: DragAxis,
  ) {
    if (event.pointerType === 'mouse' && event.button !== 0) return
    const surface = event.currentTarget.closest('[data-schedule-surface]') as HTMLElement | null
    if (!surface) return
    const rect = surface.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return
    const drag: ResizeDrag = {
      kind: 'resize',
      pointerId: event.pointerId,
      axis,
      rect: { left: rect.left, top: rect.top, width: rect.width, height: rect.height },
      day: piece.weekday,
      ruleId: rule.id,
      pieceKey,
      edge,
      pieceStart: piece.startMinutes,
      pieceEnd: piece.endMinutes,
      minutes: edge === 'start' ? piece.startMinutes : piece.endMinutes,
    }
    event.preventDefault()
    event.stopPropagation()
    dragRef.current = drag
    setDragPreview(drag)
  }

  function goPrev() {
    if (!cursorDate) return
    setCursorDate(addCalendarDays(cursorDate, viewMode === 'week' ? -7 : -1))
  }

  function goNext() {
    if (!cursorDate) return
    setCursorDate(addCalendarDays(cursorDate, viewMode === 'week' ? 7 : 1))
  }

  function goToday() {
    if (!now) return
    setCursorDate(zonedCalendarDate(now, effectiveTimezone))
  }

  const latestRef = useRef({ draft, layoutNameFor, openCreate, openEdit, commit })
  latestRef.current = { draft, layoutNameFor, openCreate, openEdit, commit }

  useEffect(() => {
    function onPointerMove(event: PointerEvent) {
      const drag = dragRef.current
      if (!drag || drag.pointerId !== event.pointerId) return
      if (drag.kind === 'create') {
        const raw = snapMinutes(minutesAtPoint(drag.rect, drag.axis, event.clientX, event.clientY))
        const anchor = drag.anchorMinutes
        let start: number
        let end: number
        if (raw >= anchor) {
          start = anchor
          end = Math.min(MINUTES_PER_DAY, Math.max(anchor + 15, raw))
        } else {
          end = anchor
          start = Math.max(0, Math.min(anchor - 15, raw))
        }
        if (start === drag.startMinutes && end === drag.endMinutes && drag.moved) return
        const next: CreateDrag = { ...drag, startMinutes: start, endMinutes: end, moved: true }
        dragRef.current = next
        setDragPreview(next)
        return
      }
      const rawMinutes = minutesAtPoint(drag.rect, drag.axis, event.clientX, event.clientY)
      if (drag.kind === 'move') {
        const rawDelta = rawMinutes - drag.originMinutes
        const delta = Math.round(rawDelta / SCHEDULE_SNAP_MINUTES) * SCHEDULE_SNAP_MINUTES
        if (delta === drag.deltaMinutes) return
        const next: MoveDrag = { ...drag, deltaMinutes: delta, moved: delta !== 0 }
        dragRef.current = next
        setDragPreview(next)
        return
      }
      const minutes = snapMinutes(rawMinutes)
      if (minutes === drag.minutes) return
      const next: ResizeDrag = { ...drag, minutes }
      dragRef.current = next
      setDragPreview(next)
    }

    function onPointerUp(event: PointerEvent) {
      const drag = dragRef.current
      if (!drag || drag.pointerId !== event.pointerId) return
      dragRef.current = null
      setDragPreview(null)
      if (event.type === 'pointercancel') return
      const latest = latestRef.current
      if (drag.kind === 'create') {
        if (!drag.moved) {
          const start = Math.min(MINUTES_PER_DAY - 60, drag.anchorMinutes)
          latest.openCreate(drag.day, start, Math.min(MINUTES_PER_DAY, start + 60))
        } else {
          const start = drag.startMinutes
          const end = Math.max(start + 15, drag.endMinutes)
          if (end - start >= 15) {
            latest.openCreate(drag.day, start, Math.min(MINUTES_PER_DAY, end))
          }
        }
        return
      }
      const current = latest.draft
      const rule = current.rules.find((entry) => entry.id === drag.ruleId)
      if (!rule) return
      if (drag.kind === 'move') {
        if (!drag.moved || drag.deltaMinutes === 0) {
          latest.openEdit(rule, drag.day)
          return
        }
        if (drag.deltaMinutes === 0) return
        const { start, end } = moveRuleWindow(rule, drag.deltaMinutes)
        if (start === rule.start && end === rule.end) return
        const rules = current.rules.map((entry) =>
          entry.id === rule.id ? { ...entry, start, end } : entry,
        )
        latest.commit(
          { ...current, rules },
          `Moved "${latest.layoutNameFor(rule.layoutId)}" to ${start}–${end}`,
          { before: current },
        )
        return
      }
      const resized = resizeRuleWindow(rule, drag.edge, drag.minutes)
      if (resized.start === rule.start && resized.end === rule.end) return
      const rules = current.rules.map((entry) =>
        entry.id === rule.id ? { ...entry, start: resized.start, end: resized.end } : entry,
      )
      latest.commit(
        { ...current, rules },
        `Resized "${latest.layoutNameFor(rule.layoutId)}" to ${resized.start}–${resized.end}`,
        { before: current },
      )
    }

    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', onPointerUp)
    window.addEventListener('pointercancel', onPointerUp)
    return () => {
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', onPointerUp)
      window.removeEventListener('pointercancel', onPointerUp)
    }
  }, [])


  function shadowedByFor(
    rules: ScheduleRule[],
    piece: SchedulePiece,
    date?: string,
  ): ScheduleRule | null {
    const ruleIndex = rules.findIndex((rule) => rule.id === piece.ruleId)
    if (ruleIndex <= 0) return null
    const earlier = rules.slice(0, ruleIndex)
    if (earlier.length === 0) return null
    const span = piece.endMinutes - piece.startMinutes
    const step = Math.max(1, Math.min(15, span))
    for (let minute = piece.startMinutes; minute < piece.endMinutes; minute += step) {
      const winner = winningRuleAt(earlier, piece.weekday, minute, date)
      if (winner) return winner
    }
    return null
  }

  function renderWeekDay(day: CalendarDate) {
    const weekday = calendarWeekday(day)
    const iso = calendarDateIso(day)
    const isToday = Boolean(todayCalendar && sameCalendarDate(day, todayCalendar))
    const activeRules = draft.enabled ? draft.rules : []
    const pieces = schedulePiecesForWeekday(draft.rules, weekday, iso)
    const piecesWithRule = pieces
      .map((piece) => {
        const rule = draft.rules.find((entry) => entry.id === piece.ruleId)
        return rule ? { piece, rule } : null
      })
      .filter((entry): entry is { piece: SchedulePiece; rule: ScheduleRule } => entry !== null)
    const nightShades = draft.night.enabled && showNightOverlay ? nightPieces(draft.night, weekday) : []
    const defaultBands = defaultIntervals.get(iso) ?? []
    const createPreview =
      dragPreview?.kind === 'create' && dragPreview.day === weekday ? dragPreview : null
    const movePreview =
      dragPreview?.kind === 'move' && dragPreview.day === weekday ? dragPreview : null
    const resizePreview =
      dragPreview?.kind === 'resize' && dragPreview.day === weekday ? dragPreview : null

    return (
      <div
        key={`${day.year}-${day.month}-${day.day}`}
        data-schedule-surface
        aria-label={`${formatCalendarDate(day, { weekday: 'long', month: 'long', day: 'numeric' })} timeline`}
        className="relative border-l border-border/70"
        style={{ height: GRID_HEIGHT }}
        onPointerDown={(event) => startCreateDrag(event, weekday, 'y')}
      >
        {Array.from({ length: 24 }, (_, hour) => (
          <div
            key={hour}
            className="pointer-events-none absolute inset-x-0 border-t border-border/50"
            style={{ top: hour * WEEK_HOUR_HEIGHT }}
          />
        ))}
        {nightShades.map((shade, index) => (
          <div
            key={`night-${index}`}
            title="Night mode"
            className="pointer-events-none absolute inset-x-0 z-0 border-y border-indigo-500/20 bg-indigo-500/10"
            style={{
              top: `${(shade.startMinutes / MINUTES_PER_DAY) * 100}%`,
              height: `${((shade.endMinutes - shade.startMinutes) / MINUTES_PER_DAY) * 100}%`,
            }}
          >
            {shade.endMinutes - shade.startMinutes >= 90 && (
              <span className="absolute left-1.5 top-1 inline-flex items-center gap-1 text-[9px] font-medium uppercase tracking-wide text-indigo-700/80 dark:text-indigo-300/80">
                <MoonStar className="size-2.5" aria-hidden />
                Night
              </span>
            )}
          </div>
        ))}
        {defaultBands.map((band, index) => {
          const duration = band.end - band.start
          return (
            <div
              key={`default-${index}`}
              className="pointer-events-none absolute inset-x-1 z-0 overflow-hidden rounded border border-dashed border-border/80 bg-muted/35"
              style={{
                top: `${(band.start / MINUTES_PER_DAY) * 100}%`,
                height: `${(duration / MINUTES_PER_DAY) * 100}%`,
              }}
            >
              {duration >= 60 && (
                <span className="block truncate px-1.5 pt-0.5 text-[9px] font-medium uppercase tracking-wide text-muted-foreground/80">
                  On frame
                </span>
              )}
            </div>
          )
        })}
        {piecesWithRule.map(({ piece, rule }) => {
          const layout = activeLayoutMap.get(rule.layoutId) ?? null
          const shadowedRule = shadowedByFor(activeRules, piece, iso)
          const active = Boolean(
            draft.enabled &&
              resolved?.rule?.id === rule.id &&
              isToday &&
              currentMinutes !== null &&
              currentMinutes >= piece.startMinutes &&
              currentMinutes < piece.endMinutes,
          )
          const next = Boolean(
            draft.enabled &&
              isToday &&
              nextChange &&
              nextChange.ruleId === rule.id &&
              piece.weekday === currentWeekday &&
              nextChange.minutes >= piece.startMinutes &&
              nextChange.minutes < piece.endMinutes,
          )
          const edges = ruleMoveEdges(rule, piece)
          const duration = piece.endMinutes - piece.startMinutes
          const pieceKey = `${rule.id}:${weekday}:${piece.startMinutes}:${piece.endMinutes}:${piece.continuesFromPrevious ? 'tail' : 'head'}`
          return (
            <ScheduleBlock
              key={pieceKey}
              rule={rule}
              piece={piece}
              layout={layout}
              layoutName={layout?.name ?? rule.layoutId}
              active={active}
              next={next}
              shadowedBy={shadowedRule ? layoutNameFor(shadowedRule.layoutId) : null}
              enabled={draft.enabled}
              editable
              compact={duration <= 45}
              axis="y"
              className="inset-x-0.5"
              style={{
                top: `${(piece.startMinutes / MINUTES_PER_DAY) * 100}%`,
                height: `${(duration / MINUTES_PER_DAY) * 100}%`,
              }}
              allowMove={edges.allowMove}
              allowResizeStart={edges.allowResizeStart}
              allowResizeEnd={edges.allowResizeEnd}
              showThumb={duration >= 90}
              showNote={duration >= 60}
              onPointerDown={
                edges.allowMove
                  ? (event) =>
                      startMoveDrag(
                        event,
                        rule,
                        piece,
                        pieceKey,
                        'y',
                      )
                  : undefined
              }
              onResizeStart={(event, edge) =>
                startResizeDrag(event, rule, piece, pieceKey, edge, 'y')
              }
              onOpen={() =>
                openEdit(rule, piece.continuesFromPrevious ? (weekday + 6) % 7 : weekday)
              }
              onDelete={() => removeRule(rule)}
            />
          )
        })}
        {createPreview && (
          <div
            className="pointer-events-none absolute inset-x-0.5 z-30 flex flex-col items-center justify-center rounded-md border-2 border-dashed border-primary bg-primary/15 text-[10px] font-semibold text-primary"
            style={{
              top: `${(createPreview.startMinutes / MINUTES_PER_DAY) * 100}%`,
              height: `${((createPreview.endMinutes - createPreview.startMinutes) / MINUTES_PER_DAY) * 100}%`,
            }}
          >
            {formatRange(createPreview.startMinutes, createPreview.endMinutes)}
          </div>
        )}
        {movePreview &&
          (() => {
            const rule = draft.rules.find((entry) => entry.id === movePreview.ruleId)
            if (!rule) return null
            const moved = moveRuleWindow(rule, movePreview.deltaMinutes)
            const movedStart = toMinutes(moved.start)
            const movedEnd = toMinutes(moved.end)
            let rangeStart = movedStart
            let rangeEnd = movedEnd
            if (movedStart >= movedEnd) {
              if (movePreview.pieceEnd >= MINUTES_PER_DAY) rangeEnd = MINUTES_PER_DAY
              else rangeStart = 0
            }
            const top = (rangeStart / MINUTES_PER_DAY) * 100
            const height = ((Math.max(rangeStart + 15, rangeEnd) - rangeStart) / MINUTES_PER_DAY) * 100
            return (
              <div
                className="pointer-events-none absolute inset-x-0.5 z-30 flex items-center justify-center rounded-md border-2 border-primary bg-primary/15 text-[10px] font-semibold text-primary"
                style={{ top: `${top}%`, height: `${height}%` }}
              >
                {rangeStart === movedStart ? formatRange(movedStart, movedEnd) : moved.start}
              </div>
            )
          })()}
        {resizePreview &&
          (() => {
            const rule = draft.rules.find((entry) => entry.id === resizePreview.ruleId)
            if (!rule) return null
            const resized = resizeRuleWindow(rule, resizePreview.edge, resizePreview.minutes)
            const resizedStart = toMinutes(resized.start)
            const resizedEnd = toMinutes(resized.end)
            let start = resizePreview.pieceStart
            let end = resizePreview.pieceEnd
            if (resizePreview.edge === 'start') {
              start = resizedStart === resizePreview.pieceStart ? resizedStart : Math.min(resizedStart, end - 15)
            } else {
              const nextEnd = resizedEnd === 0 ? MINUTES_PER_DAY : resizedEnd
              end = nextEnd === resizePreview.pieceEnd ? nextEnd : Math.max(nextEnd, start + 15)
            }
            return (
              <div
                className="pointer-events-none absolute inset-x-0.5 z-30 flex items-center justify-center rounded-md border-2 border-primary bg-primary/15 text-[10px] font-semibold text-primary"
                style={{
                  top: `${(start / MINUTES_PER_DAY) * 100}%`,
                  height: `${((end - start) / MINUTES_PER_DAY) * 100}%`,
                }}
              >
                {formatRange(start, end)}
              </div>
            )
          })()}
        {isToday && currentMinutes !== null && (
          <div
            className="pointer-events-none absolute inset-x-0 z-20 border-t-2 border-destructive"
            style={{ top: `${(currentMinutes / MINUTES_PER_DAY) * 100}%` }}
          >
            <span className="absolute -left-0.5 -top-1 size-2 rounded-full bg-destructive" />
            <span className="absolute right-0.5 -top-2.5 rounded bg-destructive px-1 py-0.5 text-[9px] font-semibold tabular-nums text-destructive-foreground">
              {minutesToTime(currentMinutes)}
            </span>
          </div>
        )}
      </div>
    )
  }

  function renderDayPreview(row: DayRow, weekday: number) {
    if (!row.editable || !dragPreview) return null
    if (dragPreview.kind === 'create') {
      if (dragPreview.day !== weekday) return null
      return (
        <div
          className="pointer-events-none absolute inset-y-1 z-30 flex items-center justify-center rounded-md border-2 border-dashed border-primary bg-primary/15 px-1 text-[10px] font-semibold text-primary"
          style={{
            left: `${(dragPreview.startMinutes / MINUTES_PER_DAY) * 100}%`,
            width: `${((dragPreview.endMinutes - dragPreview.startMinutes) / MINUTES_PER_DAY) * 100}%`,
          }}
        >
          {formatRange(dragPreview.startMinutes, dragPreview.endMinutes)}
        </div>
      )
    }
    const rule = row.schedule.rules.find((entry) => entry.id === dragPreview.ruleId)
    if (!rule) return null
    let start = dragPreview.pieceStart
    let end = dragPreview.pieceEnd
    if (dragPreview.kind === 'move') {
      const moved = moveRuleWindow(rule, dragPreview.deltaMinutes)
      start = toMinutes(moved.start)
      end = toMinutes(moved.end)
      if (start >= end && dragPreview.pieceEnd >= MINUTES_PER_DAY) end = MINUTES_PER_DAY
      if (start >= end && dragPreview.pieceEnd < MINUTES_PER_DAY) start = 0
    } else {
      const resized = resizeRuleWindow(rule, dragPreview.edge, dragPreview.minutes)
      const resizedStart = toMinutes(resized.start)
      const resizedEnd = toMinutes(resized.end)
      if (dragPreview.edge === 'start') {
        start = resizedStart === dragPreview.pieceStart
          ? resizedStart
          : Math.min(resizedStart, dragPreview.pieceEnd - 15)
      } else {
        const nextEnd = resizedEnd === 0 ? MINUTES_PER_DAY : resizedEnd
        end = nextEnd === dragPreview.pieceEnd
          ? nextEnd
          : Math.max(nextEnd, dragPreview.pieceStart + 15)
      }
    }
    const width = Math.max(15, end - start)
    return (
      <div
        className="pointer-events-none absolute inset-y-1 z-30 flex items-center justify-center overflow-hidden rounded-md border-2 border-primary bg-primary/15 px-1 text-[10px] font-semibold text-primary"
        style={{
          left: `${(start / MINUTES_PER_DAY) * 100}%`,
          width: `${(width / MINUTES_PER_DAY) * 100}%`,
        }}
      >
        {formatRange(start, start + width)}
      </div>
    )
  }

  function renderDayRow(row: DayRow, weekday: number) {
    const rowTimezone = row.timezone
    const rowClock = now ? clockParts(now, rowTimezone) : null
    const rowToday = now ? zonedCalendarDate(now, rowTimezone) : null
    const rowIsToday = Boolean(cursorDate && rowToday && sameCalendarDate(cursorDate, rowToday))
    const activeRules = row.schedule.enabled ? row.schedule.rules : []
    const dayIso = cursorDate ? calendarDateIso(cursorDate) : undefined
    const pieces = schedulePiecesForWeekday(row.schedule.rules, weekday, dayIso)
      .map((piece) => {
        const rule = row.schedule.rules.find((entry) => entry.id === piece.ruleId)
        return rule ? { piece, rule } : null
      })
      .filter((entry): entry is { piece: SchedulePiece; rule: ScheduleRule } => entry !== null)
    const nightShades =
      row.schedule.night.enabled && showNightOverlay ? nightPieces(row.schedule.night, weekday) : []
    const defaultBands = uncoveredIntervals(activeRules, weekday, dayIso)
    const activeOutputRow =
      row.output && (row.output.mode === 'canvas' || row.output.mode === 'identify') ? row.output : null

    return (
      <div
        key={row.id}
        className={cn(
          'flex border-t border-border',
          row.editable && 'bg-primary/[0.03]',
        )}
      >
        <div
          className="sticky left-0 z-20 flex shrink-0 flex-col justify-center gap-0.5 border-r border-border bg-card px-3 py-2"
          style={{ width: DAY_LABEL_WIDTH }}
        >
          <div className="flex items-center gap-1.5">
            <span className="truncate text-xs font-semibold text-foreground">{row.name}</span>
            {row.editable ? (
              <Badge className="h-4 shrink-0 px-1.5 text-[9px] uppercase">Editing</Badge>
            ) : (
              <a
                href={consoleViewHref({ frameId: row.id, panel: 'schedule' })}
                title={`Open ${row.name} schedule`}
                className="inline-flex shrink-0 items-center gap-0.5 text-[10px] font-medium text-primary hover:underline"
              >
                Open
                <ExternalLink className="size-2.5" aria-hidden />
              </a>
            )}
          </div>
          <div className="flex min-w-0 items-center gap-1.5 text-[10px] text-muted-foreground">
            {row.type && <span className="capitalize">{row.type}</span>}
            {row.wallLabel && <span className="truncate">· {row.wallLabel}</span>}
          </div>
          <div className="flex min-w-0 items-center gap-1.5 text-[10px] text-muted-foreground">
            <LayoutTemplate className="size-2.5 shrink-0" aria-hidden />
            <span className="truncate">{row.layoutName ?? 'No layout'}</span>
            {activeOutputRow && (
              <Badge
                variant="secondary"
                className="h-4 shrink-0 border-warning/50 bg-warning/10 px-1 text-[9px] text-foreground"
              >
                {activeOutputRow.mode === 'identify' ? 'Identify' : 'Wall live'}
              </Badge>
            )}
            {!row.editable && row.schedule.timezone && (
              <span className="shrink-0 font-mono">{row.schedule.timezone}</span>
            )}
          </div>
        </div>
        <div
          data-schedule-surface
          className="relative shrink-0"
          style={{ width: TIMELINE_WIDTH, height: DAY_ROW_HEIGHT }}
          onPointerDown={
            row.editable && dayWeekday !== null
              ? (event) => startCreateDrag(event, weekday, 'x')
              : undefined
          }
        >
          {Array.from({ length: 24 }, (_, hour) => (
            <div
              key={hour}
              className="pointer-events-none absolute inset-y-0 border-l border-border/50"
              style={{ left: hour * GANTT_HOUR_WIDTH }}
            />
          ))}
          {nightShades.map((shade, index) => (
            <div
              key={`night-${index}`}
              className="pointer-events-none absolute inset-y-0 z-0 border-x border-indigo-500/20 bg-indigo-500/10"
              style={{
                left: `${(shade.startMinutes / MINUTES_PER_DAY) * 100}%`,
                width: `${((shade.endMinutes - shade.startMinutes) / MINUTES_PER_DAY) * 100}%`,
              }}
            />
          ))}
          {defaultBands.map((band, index) => (
            <div
              key={`default-${index}`}
              className="pointer-events-none absolute inset-y-2 z-0 rounded border border-dashed border-border/70 bg-muted/30"
              style={{
                left: `${(band.start / MINUTES_PER_DAY) * 100}%`,
                width: `${((band.end - band.start) / MINUTES_PER_DAY) * 100}%`,
              }}
            />
          ))}
          {pieces.map(({ piece, rule }) => {
            const rowLayout = row.layouts.find((entry) => entry.id === rule.layoutId) ?? null
            const fullLayout = row.editable
              ? layouts.find((entry) => entry.id === rule.layoutId) ?? null
              : null
            const nameFor = (layoutId: string) =>
              row.layouts.find((entry) => entry.id === layoutId)?.name ?? layoutId
            const shadowedRule = shadowedByFor(activeRules, piece, dayIso)
            const active = Boolean(
              row.editable &&
                row.schedule.enabled &&
                resolved?.rule?.id === rule.id &&
                rowIsToday &&
                rowClock !== null &&
                rowClock.minutes >= piece.startMinutes &&
                rowClock.minutes < piece.endMinutes,
            )
            const next = Boolean(
              row.editable &&
                row.schedule.enabled &&
                rowIsToday &&
                nextChange &&
                nextChange.ruleId === rule.id &&
                piece.weekday === currentWeekday &&
                nextChange.minutes >= piece.startMinutes &&
                nextChange.minutes < piece.endMinutes,
            )
            const edges = ruleMoveEdges(rule, piece)
            const duration = piece.endMinutes - piece.startMinutes
            const pieceKey = `${rule.id}:${weekday}:${piece.startMinutes}:${piece.endMinutes}:${piece.continuesFromPrevious ? 'tail' : 'head'}`
            return (
              <ScheduleBlock
                key={pieceKey}
                rule={rule}
                piece={piece}
                layout={fullLayout}
                layoutName={rowLayout?.name ?? fullLayout?.name ?? rule.layoutId}
                active={active}
                next={next}
                shadowedBy={shadowedRule ? nameFor(shadowedRule.layoutId) : null}
                enabled={row.schedule.enabled}
                editable={row.editable}
                compact
                axis="x"
                className="inset-y-1"
                style={{
                  left: `${(piece.startMinutes / MINUTES_PER_DAY) * 100}%`,
                  width: `${(duration / MINUTES_PER_DAY) * 100}%`,
                }}
                allowMove={edges.allowMove}
                allowResizeStart={edges.allowResizeStart}
                allowResizeEnd={edges.allowResizeEnd}
                showThumb={duration >= 120}
                showNote={duration >= 90}
                href={
                  row.editable
                    ? undefined
                    : consoleViewHref({ frameId: row.id, panel: 'schedule' })
                }
                onPointerDown={
                  row.editable && edges.allowMove
                    ? (event) => startMoveDrag(event, rule, piece, pieceKey, 'x')
                    : undefined
                }
                onResizeStart={
                  row.editable
                    ? (event, edge) => startResizeDrag(event, rule, piece, pieceKey, edge, 'x')
                    : undefined
                }
                onOpen={() =>
                  openEdit(rule, piece.continuesFromPrevious ? (weekday + 6) % 7 : weekday)
                }
                onDelete={() => removeRule(rule)}
              />
            )
          })}
          {renderDayPreview(row, weekday)}
          {rowIsToday && rowClock && rowClock.minutes > 0 && (
            <div
              className="pointer-events-none absolute inset-y-0 z-20 border-l-2 border-destructive"
              style={{ left: `${(rowClock.minutes / MINUTES_PER_DAY) * 100}%` }}
            >
              <span className="absolute -left-1 -top-0.5 size-2 rounded-full bg-destructive" />
            </div>
          )}
        </div>
      </div>
    )
  }

  const editingRule = form?.id
    ? draft.rules.find((rule) => rule.id === form.id) ?? null
    : null
  const canSplit = Boolean(
    editingRule &&
      form?.editingDay !== null &&
      form?.editingDay !== undefined &&
      editingRule.days.length > 1 &&
      editingRule.days.includes(form.editingDay),
  )
  const nextRule = nextChange
    ? draft.rules.find((rule) => rule.id === nextChange.ruleId) ?? null
    : null
  const openDisplay = async () => {
    const popup = typeof window !== 'undefined' ? window.open('about:blank', '_blank') : null
    try {
      const fresh = await fetchFreshDisplayLink(activeFrameId)
      const url = new URL(fresh, window.location.origin).toString()
      if (popup) {
        popup.opener = null
        popup.location.href = url
      } else if (typeof window !== 'undefined') {
        window.location.assign(url)
      }
    } catch {
      popup?.close()
      toast.error('Could not create display link')
    }
  }

  return (
    <div className="@container relative flex min-h-full flex-col bg-background text-foreground">
      <div className="flex flex-col gap-2 border-b border-border px-3 py-2.5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <h3 className="flex items-center gap-1.5 text-sm font-semibold tracking-tight">
              <CalendarClock className="size-4 text-primary" aria-hidden />
              Schedule
            </h3>
            <button
              type="button"
              onClick={() => {
                setTimezoneOpen((value) => !value)
                setTzError('')
              }}
              aria-expanded={timezoneOpen}
              aria-controls="schedule-timezone-form"
              title="Edit schedule timezone"
              className="inline-flex min-h-10 items-center gap-1 rounded-full border border-border bg-card px-2.5 text-[11px] font-medium text-muted-foreground hover:text-foreground sm:min-h-8"
            >
              <Clock className="size-3" aria-hidden />
              <span className="font-mono">{effectiveTimezone}</span>
              {timezoneAbbreviation && (
                <span className="text-muted-foreground/80">· {timezoneAbbreviation}</span>
              )}
            </button>
            <div className="min-w-40">
              <ToggleField
                label="Use schedule"
                checked={draft.enabled}
                onChange={(enabled) => {
                  const current = draftRef.current
                  commit(
                    { ...current, enabled },
                    enabled ? 'Schedule enabled' : 'Schedule disabled',
                    { before: current },
                  )
                }}
              />
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center rounded-md border border-border bg-card">
              <button
                type="button"
                onClick={goPrev}
                disabled={!cursorDate}
                aria-label={viewMode === 'week' ? 'Previous week' : 'Previous day'}
                className="inline-flex min-h-10 min-w-9 items-center justify-center px-2 text-muted-foreground hover:text-foreground disabled:opacity-40 sm:min-h-8"
              >
                <ChevronLeft className="size-3.5" aria-hidden />
              </button>
              <button
                type="button"
                onClick={goToday}
                disabled={!now}
                className="min-h-10 border-x border-border px-2.5 text-xs font-medium text-foreground hover:bg-muted disabled:opacity-40 sm:min-h-8"
              >
                Today
              </button>
              <button
                type="button"
                onClick={goNext}
                disabled={!cursorDate}
                aria-label={viewMode === 'week' ? 'Next week' : 'Next day'}
                className="inline-flex min-h-10 min-w-9 items-center justify-center px-2 text-muted-foreground hover:text-foreground disabled:opacity-40 sm:min-h-8"
              >
                <ChevronRight className="size-3.5" aria-hidden />
              </button>
            </div>
            <span className="min-w-32 text-center text-xs font-semibold tabular-nums text-foreground sm:text-left">
              {rangeLabel}
            </span>
            <Segmented
              label="Schedule view"
              value={viewMode}
              options={VIEW_OPTIONS}
              onChange={setViewMode}
              className="w-36"
            />
            <EditorButton
              type="button"
              variant="primary"
              onClick={openCreateDefault}
              disabled={draft.rules.length >= SCHEDULE_MAX_RULES}
              title={
                draft.rules.length >= SCHEDULE_MAX_RULES
                  ? `The schedule supports up to ${SCHEDULE_MAX_RULES} slots`
                  : undefined
              }
              className="min-h-10 gap-1 text-xs sm:min-h-8"
            >
              <Plus className="size-3.5" aria-hidden />
              Add slot
            </EditorButton>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
          <p>
            {viewMode === 'week'
              ? `7-day timeline for ${activeFrame?.name ?? frameName ?? activeFrameId}`
              : `Across ${dayRows.length} frame${dayRows.length === 1 ? '' : 's'} · each frame's local time`}
          </p>
          <p className="font-mono">
            {draft.rules.length}/{SCHEDULE_MAX_RULES} slots
          </p>
        </div>
      </div>

      {timezoneOpen && (
        <form
          id="schedule-timezone-form"
          onSubmit={applyTimezone}
          className="flex flex-col gap-2 border-b border-border bg-muted/30 px-3 py-2.5"
        >
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-48 flex-1">
              <label
                htmlFor="schedule-timezone"
                className="block text-[11px] font-medium text-muted-foreground"
              >
                Frame timezone (IANA name)
              </label>
              <Input
                id="schedule-timezone"
                list="schedule-timezone-options"
                value={tzInput}
                onChange={(event) => {
                  setTzInput(event.target.value)
                  setTzError('')
                }}
                placeholder="e.g. Australia/Melbourne"
                className="mt-1 font-mono text-xs"
              />
              <datalist id="schedule-timezone-options">
                {timezoneOptions.map((zone) => (
                  <option key={zone} value={zone} />
                ))}
              </datalist>
            </div>
            <EditorButton type="submit" variant="primary" className="min-h-10 text-xs sm:min-h-8">
              Save timezone
            </EditorButton>
            <EditorButton
              type="button"
              variant="secondary"
              onClick={clearTimezone}
              className="min-h-10 text-xs sm:min-h-8"
            >
              Use host timezone
            </EditorButton>
          </div>
          {tzError && (
            <p role="alert" className="text-xs text-destructive">
              {tzError}
            </p>
          )}
          <p className="text-pretty text-[11px] leading-relaxed text-muted-foreground">
            Schedule slots and night mode are evaluated in this timezone. Hosted frames
            should set it explicitly; kiosks fall back to the host timezone.
          </p>
        </form>
      )}

      {(experiences?.enabled || takeover || scheduledWall) && (
        <div className="flex flex-col gap-2 border-b border-border bg-background px-3 py-2.5">
          {experiences?.enabled && (
            <Alert className="border-primary/30 bg-accent text-accent-foreground">
              <Sparkles className="size-4" aria-hidden />
              <AlertTitle className="text-xs">Bob can override this schedule</AlertTitle>
              <AlertDescription className="text-xs">
                When an experience rule matches live conditions, Bob takes over until its
                duration ends.{' '}
                {onOpenExperiences ? (
                  <button
                    type="button"
                    onClick={onOpenExperiences}
                    className="font-medium text-primary underline-offset-4 hover:underline"
                  >
                    Review experiences
                  </button>
                ) : (
                  <span>Review experiences in the Bob panel.</span>
                )}
              </AlertDescription>
            </Alert>
          )}
          {takeover && (
            <Alert className="border-warning/50 bg-warning/10">
              <Monitor className="size-4" aria-hidden />
              <AlertTitle className="text-xs">
                {takeover.mode === 'identify'
                  ? 'Identify mode is live on this frame'
                  : `Live wall takeover${takeover.canvasName ? ` · ${takeover.canvasName}` : ''}`}
              </AlertTitle>
              <AlertDescription className="text-xs">
                {takeover.mode === 'identify'
                  ? 'The frame is showing its wall identify marker right now. The schedule resumes when Identify ends.'
                  : `This frame is showing ${
                      takeover.canvasName ? `the "${takeover.canvasName}" wall` : 'its wall deployment'
                    } right now. The schedule resumes after the wall releases.`}
              </AlertDescription>
            </Alert>
          )}
          {scheduledWall && (
            <Alert className="border-warning/40 bg-warning/5">
              <Monitor className="size-4" aria-hidden />
              <AlertTitle className="text-xs">
                Scheduled wall takeover
                {scheduledWall.canvasName ? ` · ${scheduledWall.canvasName}` : ''}
              </AlertTitle>
              <AlertDescription className="text-xs">
                A wall deployment is scheduled for this frame. It takes over when its
                window starts.
              </AlertDescription>
            </Alert>
          )}
        </div>
      )}

      <div className={cn('flex min-h-0 flex-1 flex-col gap-3 p-3', !embedded && 'editor-panel')}>
        <div className="grid min-h-0 gap-3 @4xl:grid-cols-[minmax(0,1fr)_296px]">
          <div className="flex min-w-0 flex-col gap-3">
            <Section
              title={
                viewMode === 'week'
                  ? 'Week timeline'
                  : 'Day across frames'
              }
              action={
                <div className="hidden flex-wrap items-center gap-2 text-[10px] text-muted-foreground @md:flex">
                  <span className="inline-flex items-center gap-1">
                    <span className="size-2.5 rounded-sm bg-primary" aria-hidden />
                    Now
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span
                      className="size-2.5 rounded-sm border border-primary/60 bg-accent"
                      aria-hidden
                    />
                    Next
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span
                      className="schedule-shadowed size-2.5 rounded-sm border border-border"
                      aria-hidden
                    />
                    Shadowed
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span
                      className="size-2.5 rounded-sm border border-dashed border-border bg-muted"
                      aria-hidden
                    />
                    On frame
                  </span>
                </div>
              }
              className="min-w-0"
            >
              {viewMode === 'week' ? (
                weekDays.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-border p-4 text-xs text-muted-foreground">
                    The schedule date is waiting for the frame clock.
                  </p>
                ) : (
                  <div
                    ref={weekScrollRef}
                    className="relative max-h-[600px] overflow-auto rounded-lg border border-border bg-card"
                  >
                    <div className="min-w-[900px]">
                      <div className="sticky top-0 z-30 grid grid-cols-[52px_repeat(7,minmax(0,1fr))] border-b border-border bg-card/95 backdrop-blur">
                        <div className="px-2 py-1.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                          Time
                        </div>
                        {weekDays.map((day) => {
                          const weekday = calendarWeekday(day)
                          const isToday = Boolean(
                            todayCalendar && sameCalendarDate(day, todayCalendar),
                          )
                          const key = `${day.year}-${day.month}-${day.day}`
                          return (
                            <div
                              key={key}
                              className={cn(
                                'border-l border-border/70 px-2 py-1.5 text-center',
                                isToday && 'bg-primary/5',
                              )}
                            >
                              <div className="flex items-center justify-center gap-1 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                                <span>{WEEKDAY_LETTERS[weekday]}</span>
                                <span
                                  className={cn(
                                    'inline-flex size-5 items-center justify-center rounded-full text-xs font-semibold',
                                    isToday
                                      ? 'bg-primary text-primary-foreground'
                                      : 'text-foreground',
                                  )}
                                >
                                  {day.day}
                                </span>
                              </div>
                            </div>
                          )
                        })}
                      </div>
                      <div className="grid grid-cols-[52px_repeat(7,minmax(0,1fr))]">
                        <div
                          className="relative"
                          style={{ height: GRID_HEIGHT }}
                          aria-hidden
                        >
                          {Array.from({ length: 24 }, (_, hour) => (
                            <span
                              key={hour}
                              className="absolute right-1.5 -translate-y-1/2 font-mono text-[9px] text-muted-foreground"
                              style={{ top: hour * WEEK_HOUR_HEIGHT }}
                            >
                              {hour === 0 ? '' : `${String(hour).padStart(2, '0')}:00`}
                            </span>
                          ))}
                        </div>
                        {weekDays.map(renderWeekDay)}
                      </div>
                    </div>
                  </div>
                )
              ) : (
                <div
                  ref={dayScrollRef}
                  className="relative max-h-[600px] overflow-auto rounded-lg border border-border bg-card"
                >
                  <div style={{ width: DAY_LABEL_WIDTH + TIMELINE_WIDTH, minWidth: '100%' }}>
                    <div className="sticky top-0 z-30 flex border-b border-border bg-card/95 backdrop-blur">
                      <div
                        className="sticky left-0 z-40 flex shrink-0 items-center border-r border-border bg-card px-3 py-1.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground"
                        style={{ width: DAY_LABEL_WIDTH }}
                      >
                        Frame
                      </div>
                      <div className="flex" style={{ width: TIMELINE_WIDTH }} aria-hidden>
                        {Array.from({ length: 24 }, (_, hour) => (
                          <div
                            key={hour}
                            className="relative shrink-0 border-l border-border/50 pl-1 pt-1.5 font-mono text-[9px] text-muted-foreground"
                            style={{ width: GANTT_HOUR_WIDTH }}
                          >
                            {String(hour).padStart(2, '0')}:00
                          </div>
                        ))}
                      </div>
                    </div>
                    {dayWeekday === null ? (
                      <p className="p-3 text-xs text-muted-foreground">
                        Choose a date to see schedules across frames.
                      </p>
                    ) : (
                      dayRows.map((row) => renderDayRow(row, dayWeekday))
                    )}
                  </div>
                </div>
              )}
              <p className="text-[11px] leading-relaxed text-muted-foreground">
                {dayMessage ||
                  (viewMode === 'week'
                    ? 'Drag on the grid to add a slot. Drag a block to move it, or drag its edges to resize in 15-minute steps.'
                    : 'The highlighted row is editable. Other frames stay read-only and link to their own schedule.')}
              </p>
            </Section>
          </div>

          <aside className="flex min-w-0 flex-col gap-3">
            {form && (
              <Section
                title={form.id ? 'Edit slot' : 'Add slot'}
                action={
                  <IconButton label="Close slot form" onClick={() => setForm(null)} className="size-7">
                    <X className="size-3.5" aria-hidden />
                  </IconButton>
                }
              >
                <form onSubmit={submitForm} className="flex flex-col gap-3">
                  <SelectField
                    label="Layout"
                    value={form.layoutId}
                    options={layouts.map((layout) => ({ value: layout.id, label: layout.name }))}
                    onChange={(layoutId) => updateForm({ layoutId })}
                  />
                  <div className="flex flex-col gap-1.5">
                    <span className="text-[11px] font-medium text-muted-foreground">Days</span>
                    <ToggleGroup
                      aria-label="Days for slot"
                      multiple
                      value={form.days.map(String)}
                      onValueChange={(next) =>
                        updateForm({ days: next.map(Number).sort((a, b) => a - b) })
                      }
                      spacing={2}
                      className="w-full rounded-lg border border-border bg-card p-1"
                    >
                      {DAY_LABELS.map((label, day) => (
                        <ToggleGroupItem
                          key={label}
                          value={String(day)}
                          aria-label={label}
                          className="h-8 flex-1 rounded-md text-[11px] font-medium text-muted-foreground data-pressed:bg-primary data-pressed:text-primary-foreground"
                        >
                          {label[0]}
                        </ToggleGroupItem>
                      ))}
                    </ToggleGroup>
                  </div>
                  <div className="flex flex-col gap-1">
                    <TimeField
                      label="From"
                      value={form.start}
                      onChange={(start) => updateForm({ start })}
                    />
                    <TimeField
                      label="Until"
                      value={form.end}
                      onChange={(end) => updateForm({ end })}
                    />
                  </div>
                  <div className="grid gap-2">
                    <div className="flex flex-col gap-1">
                      <label
                        htmlFor="schedule-slot-start-date"
                        className="text-[11px] font-medium text-muted-foreground"
                      >
                        Starts on (optional)
                      </label>
                      <Input
                        id="schedule-slot-start-date"
                        type="date"
                        value={form.startDate}
                        onChange={(event) => updateForm({ startDate: event.target.value })}
                        className="text-xs"
                      />
                    </div>
                    <div className="flex flex-col gap-1">
                      <label
                        htmlFor="schedule-slot-end-date"
                        className="text-[11px] font-medium text-muted-foreground"
                      >
                        Ends on (optional)
                      </label>
                      <Input
                        id="schedule-slot-end-date"
                        type="date"
                        value={form.endDate}
                        onChange={(event) => updateForm({ endDate: event.target.value })}
                        className="text-xs"
                      />
                    </div>
                  </div>
                  <div>
                    <label
                      htmlFor="schedule-slot-note"
                      className="block text-[11px] font-medium text-muted-foreground"
                    >
                      Note (optional)
                    </label>
                    <Input
                      id="schedule-slot-note"
                      value={form.note}
                      maxLength={300}
                      onChange={(event) => updateForm({ note: event.target.value })}
                      placeholder="e.g. Morning playlist"
                      className="mt-1 text-xs"
                    />
                  </div>
                  <p className="text-pretty text-[11px] leading-relaxed text-muted-foreground">
                    Overnight slots stay one slot and are drawn on both days. Start and end
                    accept exact minutes. Leave dates empty to repeat weekly; dates are
                    inclusive in the schedule timezone and overnight slots belong to their
                    start day.
                  </p>
                  {form.error && (
                    <p role="alert" className="text-xs text-destructive">
                      {form.error}
                    </p>
                  )}
                  <div className="flex flex-wrap items-center gap-2">
                    <EditorButton
                      type="submit"
                      variant="primary"
                      className="min-h-10 text-xs sm:min-h-8"
                    >
                      {form.id ? 'Save slot' : 'Add slot'}
                    </EditorButton>
                    <EditorButton
                      type="button"
                      variant="secondary"
                      onClick={() => setForm(null)}
                      className="min-h-10 text-xs sm:min-h-8"
                    >
                      Cancel
                    </EditorButton>
                    {canSplit && (
                      <EditorButton
                        type="button"
                        variant="secondary"
                        onClick={splitOnlyDay}
                        title="Create a separate slot for this day only"
                        className="min-h-10 text-xs sm:min-h-8"
                      >
                        Only this day
                      </EditorButton>
                    )}
                    {editingRule && (
                      <EditorButton
                        type="button"
                        variant="destructive"
                        onClick={() => removeRule(editingRule)}
                        className="ml-auto min-h-10 gap-1 text-xs sm:min-h-8"
                      >
                        <Trash2 className="size-3.5" aria-hidden />
                        Delete
                      </EditorButton>
                    )}
                  </div>
                </form>
              </Section>
            )}
            <Section title="Priority">
              <p className="text-[11px] leading-relaxed text-muted-foreground">
                Earlier slots win when times overlap. Drag a slot to reorder, or use the arrows.
              </p>
              {draft.rules.length === 0 ? (
                <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed border-border p-4 text-center">
                  <CalendarClock className="size-5 text-muted-foreground" aria-hidden />
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    Drag on a day to add a slot, or use Add slot. The first matching slot wins.
                  </p>
                </div>
              ) : (
                <ol className="flex flex-col gap-1.5">
                  {draft.rules.map((rule, index) => {
                    const layout = activeLayoutMap.get(rule.layoutId) ?? null
                    const active = Boolean(draft.enabled && resolved?.rule?.id === rule.id)
                    return (
                      <li
                        key={rule.id}
                        draggable
                        onDragStart={(event) => {
                          setDragRuleIndex(index)
                          event.dataTransfer.effectAllowed = 'move'
                          event.dataTransfer.setData('text/plain', String(index))
                        }}
                        onDragOver={(event) => event.preventDefault()}
                        onDrop={(event) => {
                          event.preventDefault()
                          const raw = event.dataTransfer.getData('text/plain')
                          const from = dragRuleIndex ?? (raw ? Number(raw) : NaN)
                          if (Number.isInteger(from)) reorderRule(from, index)
                          setDragRuleIndex(null)
                        }}
                        onDragEnd={() => setDragRuleIndex(null)}
                        className={cn(
                          'flex flex-col gap-1.5 rounded-lg border bg-card p-2',
                          active ? 'border-primary' : 'border-border',
                          dragRuleIndex === index && 'opacity-60',
                          !draft.enabled && 'opacity-60',
                        )}
                      >
                        <div className="flex items-center gap-1.5">
                          <GripVertical
                            className="size-3.5 shrink-0 cursor-grab text-muted-foreground"
                            aria-hidden
                          />
                          <span className="font-mono text-[10px] text-muted-foreground">
                            #{index + 1}
                          </span>
                          <LayoutThumb layout={layout} className="h-6 w-9 shrink-0" />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1">
                              <span className="truncate text-[11px] font-semibold">
                                {layout?.name ?? rule.layoutId}
                              </span>
                              {active && (
                                <Badge className="h-4 px-1 text-[9px] uppercase">Now</Badge>
                              )}
                            </div>
                            <div className="truncate font-mono text-[10px] text-muted-foreground">
                              {rule.start}–{rule.end} · {describeDays(rule.days)}
                            </div>
                            {ruleDateLabel(rule) && (
                              <div className="truncate font-mono text-[10px] text-primary/90">
                                {ruleDateLabel(rule)}
                              </div>
                            )}
                          </div>
                        </div>
                        {rule.note && (
                          <p className="truncate text-[10px] text-muted-foreground">{rule.note}</p>
                        )}
                        <div className="flex items-center gap-1">
                          <IconButton
                            label={`Move ${layout?.name ?? 'slot'} up`}
                            disabled={index === 0}
                            onClick={() => reorderRule(index, index - 1)}
                            className="size-7"
                          >
                            <ArrowUp className="size-3.5" aria-hidden />
                          </IconButton>
                          <IconButton
                            label={`Move ${layout?.name ?? 'slot'} down`}
                            disabled={index === draft.rules.length - 1}
                            onClick={() => reorderRule(index, index + 1)}
                            className="size-7"
                          >
                            <ArrowDown className="size-3.5" aria-hidden />
                          </IconButton>
                          <EditorButton
                            type="button"
                            variant="secondary"
                            onClick={() =>
                              openEdit(
                                rule,
                                cursorDate ? calendarWeekday(cursorDate) : null,
                              )
                            }
                            className="ml-auto min-h-7 px-2 text-[11px]"
                          >
                            Edit
                          </EditorButton>
                          <IconButton
                            label={`Remove ${layout?.name ?? 'slot'}`}
                            onClick={() => removeRule(rule)}
                            className="size-7 hover:text-destructive"
                          >
                            <Trash2 className="size-3.5" aria-hidden />
                          </IconButton>
                        </div>
                      </li>
                    )
                  })}
                </ol>
              )}
            </Section>

            <Section
              title="Night mode"
              action={<MoonStar className="size-3.5 text-muted-foreground" aria-hidden />}
            >
              <ToggleField
                label="Dim at night"
                checked={draft.night.enabled}
                onChange={(enabled) => {
                  const current = draftRef.current
                  commit(
                    { ...current, night: { ...current.night, enabled } },
                    enabled ? 'Night mode enabled' : 'Night mode disabled',
                    { before: current },
                  )
                }}
              />
              <TimeField
                label="Starts"
                value={draft.night.start}
                onChange={(start) => {
                  const current = draftRef.current
                  commit(
                    { ...current, night: { ...current.night, start } },
                    'Updated night start',
                    { before: current, undoable: false },
                  )
                }}
              />
              <TimeField
                label="Ends"
                value={draft.night.end}
                onChange={(end) => {
                  const current = draftRef.current
                  commit(
                    { ...current, night: { ...current.night, end } },
                    'Updated night end',
                    { before: current, undoable: false },
                  )
                }}
              />
              <SliderField
                label="Brightness"
                value={draft.night.brightness}
                min={5}
                max={100}
                suffix="%"
                onChange={(brightness) =>
                  updateNightSlider(
                    { ...draftRef.current.night, brightness },
                    'Updated night brightness',
                  )
                }
              />
              <SliderField
                label="Warmth"
                value={draft.night.warmth}
                min={0}
                max={100}
                suffix="%"
                onChange={(warmth) =>
                  updateNightSlider(
                    { ...draftRef.current.night, warmth },
                    'Updated night warmth',
                  )
                }
              />
              <ToggleField
                label="Hide seconds"
                checked={draft.night.hideSeconds}
                onChange={(hideSeconds) => {
                  const current = draftRef.current
                  commit(
                    { ...current, night: { ...current.night, hideSeconds } },
                    hideSeconds ? 'Night mode hides seconds' : 'Night mode shows seconds',
                    { before: current },
                  )
                }}
              />
              <ToggleField
                label="Show night shading on grid"
                checked={showNightOverlay}
                onChange={setShowNightOverlay}
              />
            </Section>

            <Section title="On the frame right now">
              {showing ? (
                <div className="flex items-center gap-3 rounded-lg border border-border bg-card p-3">
                  <div className="shrink-0 overflow-hidden rounded-md ring-1 ring-border">
                    <FrameScene
                      widgets={showing.widgets}
                      settings={showing.settings}
                      weather={weather}
                      now={now}
                      scale={60 / FRAME_WIDTH}
                      night={resolved?.night ? draft.night : null}
                    />
                  </div>
                  <div className="flex min-w-0 flex-col gap-1">
                    <span className="truncate text-sm font-semibold text-foreground">
                      {showing.name}
                    </span>
                    <span className="text-xs leading-relaxed text-muted-foreground">
                      {draft.enabled
                        ? resolved?.rule
                          ? `Scheduled ${resolved.rule.start}–${resolved.rule.end}`
                          : 'Default layout'
                        : 'Schedule off · default layout'}
                      {resolved?.night ? ' · night mode on' : ''}
                    </span>
                  </div>
                </div>
              ) : (
                <p className="rounded-lg border border-dashed border-border p-3 text-sm text-muted-foreground">
                  No layout available
                </p>
              )}
              {draft.enabled && nextChange && (
                <p className="text-[11px] leading-relaxed text-muted-foreground">
                  Next change at{' '}
                  <span className="font-mono text-foreground">
                    {minutesToTime(nextChange.minutes)}
                  </span>{' '}
                  to{' '}
                  {nextRule ? layoutNameFor(nextRule.layoutId) : defaultLayoutName}
                </p>
              )}
              <button
                type="button"
                onClick={() => void openDisplay()}
                className={buttonVariants({ variant: 'outline', className: 'w-full min-h-10 text-xs' })}
              >
                <ExternalLink className="size-3.5" aria-hidden />
                Open frame display
              </button>
              <p className="text-pretty text-xs leading-relaxed text-muted-foreground">
                {activeFrame?.hosted ? (
                  <>
                    Use Open frame display to open this frame&apos;s authorized setup link.
                    It follows this schedule and picks up saved edits within{' '}
                    {DISPLAY_POLL_SECONDS} seconds.
                  </>
                ) : (
                  <>
                    Point the frame&apos;s browser at{' '}
                    <code className="rounded bg-secondary px-1 font-mono text-foreground">
                      /frame/{encodeURIComponent(activeFrameId)}
                    </code>
                    . It follows this schedule and picks up saved edits within{' '}
                    {DISPLAY_POLL_SECONDS} seconds.
                  </>
                )}
              </p>
            </Section>
          </aside>
        </div>
      </div>
    </div>
  )
}
