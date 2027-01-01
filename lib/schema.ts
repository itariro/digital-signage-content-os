import { z } from 'zod'
import { ALBUM_THEMES, CANVAS_PALETTE_IDS, PRESENTATIONS, WIDGET_TYPES } from './types'
import { hex, widgetStyleSchema } from './widget-style-schema'
import { canvasConfigSchema, canvasLayerSchema, canvasSceneSchema, canvasWallTransitionSchema } from './canvas/schema'
export { widgetStyleSchema } from './widget-style-schema'

const stickerLayerSchema = z.object({
  id: z.string().min(1).max(40),
  text: z.string().max(300),
  x: z.number().min(-4000).max(6000),
  y: z.number().min(-4000).max(6000),
  w: z.number().min(1).max(4000),
  h: z.number().min(1).max(4000),
  style: widgetStyleSchema,
})

export const widgetSchema = z
  .object({
    id: z.string().min(1).max(40),
    type: z.enum(WIDGET_TYPES),
    template: z.string().min(1).max(40),
    x: z.number().min(-4000).max(6000),
    y: z.number().min(-4000).max(6000),
    w: z.number().min(10).max(4000),
    h: z.number().min(10).max(4000),
    locked: z.boolean(),
    hidden: z.boolean(),
    groupId: z.string().max(40).nullable(),
    style: widgetStyleSchema,
    props: z.record(z.string().max(40), z.union([z.string().max(300), z.number(), z.boolean()])),
    layers: z.array(stickerLayerSchema).max(12).optional(),
  })
  .superRefine((widget, ctx) => {
    if (widget.type === 'sticker') {
      if (!widget.layers || widget.layers.length === 0) {
        ctx.addIssue({ code: 'custom', message: 'Sticker widgets require at least one layer', path: ['layers'] })
      }
    } else if (widget.layers) {
      ctx.addIssue({ code: 'custom', message: 'Layers are only valid on sticker widgets', path: ['layers'] })
    }
  })

export const layoutSettingsSchema = z.object({
  resolution: z.enum(['1080x1920', '1440x2560']),
  background: z
    .string()
    .max(3_000_000)
    .refine((v) => v.startsWith('/') || v.startsWith('https://') || v.startsWith('data:image/') || v === '', 'Invalid background'),
  dim: z.number().min(0).max(90),
  locationName: z.string().max(120),
  lat: z.number().min(-90).max(90),
  lon: z.number().min(-180).max(180),
  units: z.enum(['metric', 'imperial']),
  snap: z.boolean(),
  gridSize: z.number().int().min(4).max(200),
  albumId: z.string().max(40).nullable().default(null),
})

const imageRef = z
  .string()
  .max(600)
  .refine((v) => v.startsWith('/') || v.startsWith('https://'), 'Invalid image')

export const albumItemSchema = z.object({
  id: z.string().min(1).max(40),
  image: imageRef,
  sourceUrl: z.string().max(600),
  title: z.string().max(200),
  subtitle: z.string().max(200),
  year: z.string().max(12),
  artist: z.string().max(120).optional(),
})

export const mosaicSchema = z.object({
  tilesAcross: z.number().int().min(2).max(10),
  gap: z.number().int().min(0).max(12),
  effect: z.enum(['flip', 'fade', 'zoom', 'none']),
})

export const revealSchema = z.object({
  tilesAcross: z.number().int().min(2).max(10),
  tilesDown: z.number().int().min(2).max(10),
  gap: z.number().int().min(0).max(12),
  group: z.enum(['single', 'pair', 'quad', 'row']),
  effect: z.enum(['fade', 'none']),
})

export const subjectSchema = z.object({
  name: z.string().max(80),
  type: z.enum(['search', 'upload']),
  image: imageRef,
  sourceUrl: z.string().max(600),
  imagePosition: z.enum(['top', 'center', 'bottom']),
  artist: z.string().max(120).optional(),
})

export const slideshowSchema = z.object({
  presentation: z.enum(PRESENTATIONS),
  transition: z.enum(['fade', 'slide', 'zoom', 'none']),
  kenBurns: z.boolean(),
  interval: z.number().int().min(3).max(3600),
  order: z.enum(['sequence', 'shuffle']),
  artSize: z.number().min(30).max(100),
  artPosition: z.enum(['top', 'center', 'bottom']),
  backdrop: z.enum(['blur', 'solid']),
  backdropColor: hex,
  mosaic: mosaicSchema.optional(),
  reveal: revealSchema.optional(),
  canvas: z.object({ crossfadeMs: z.number().int().min(0).max(3000) }).optional(),
})

const mapArtLocationSchema = z.object({
  id: z.number().int(),
  name: z.string().max(160),
  lat: z.number().min(-90).max(90),
  lon: z.number().min(-180).max(180),
  country: z.string().max(120).optional(),
  region: z.string().max(120).optional(),
})

const mapArtSettingsSchema = z.object({
  mode: z.enum(['cities', 'continent']),
  query: z.string().max(4000),
  continent: z.string().max(60),
  count: z.string().max(10),
  customCount: z.number().int().min(1).max(20),
  cities: z.array(mapArtLocationSchema).max(100),
  results: z.array(mapArtLocationSchema).max(100),
  ambiguities: z.array(z.object({
    query: z.string().max(160),
    rowId: z.number().int().min(0).max(100),
    chosenId: z.number().int(),
    matches: z.array(mapArtLocationSchema).max(100),
  })).max(100),
  city: mapArtLocationSchema,
  activeIndex: z.number().int().min(0).max(100),
  styleId: z.enum(['classic', 'minimal', 'topographic', 'vintage', 'dark']),
  title: z.boolean(),
  showCoords: z.boolean(),
  orientation: z.enum(['portrait', 'landscape']),
  zoom: z.number().min(0.5).max(30),
  backgroundColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#f5f0e3'),
  streetLabels: z.enum(['major', 'all', 'none']).default('all'),
  showRailways: z.boolean().default(true),
  showTrails: z.boolean().default(true),
  customText: z.string().max(60),
  recentLocations: z.array(mapArtLocationSchema).max(10).default([]),
})

export const albumCreateSchema = z.object({
  name: z.string().trim().min(1).max(80),
  theme: z.enum(ALBUM_THEMES),
})

export const albumUpdateSchema = z.object({
  name: z.string().trim().min(1).max(80),
  theme: z.enum(ALBUM_THEMES),
  items: z.array(albumItemSchema).max(200),
  slideshow: slideshowSchema,
  mapArt: mapArtSettingsSchema.optional(),
  subject: subjectSchema.nullable().optional(),
  scenes: z.array(canvasSceneSchema).max(50).optional(),
  layers: z.array(canvasLayerSchema).min(1).max(3).optional(),
  transition: canvasWallTransitionSchema.optional(),
  paletteId: z.enum(CANVAS_PALETTE_IDS).optional(),
}).superRefine((album, ctx) => {
  const isCanvas = album.theme === 'canvas'
  const presentationIsCanvas = album.slideshow.presentation === 'canvas'
  const hasScenes = album.scenes !== undefined
  if (isCanvas !== presentationIsCanvas) {
    ctx.addIssue({ code: 'custom', message: 'Canvas albums use the canvas presentation', path: ['slideshow', 'presentation'] })
  }
  if (isCanvas !== hasScenes) {
    ctx.addIssue({ code: 'custom', message: 'Canvas albums need scenes; other albums must not have them', path: ['scenes'] })
  }
  if (isCanvas) {
    if (album.items.length > 0) ctx.addIssue({ code: 'custom', message: 'Canvas albums have no artwork items', path: ['items'] })
    if (album.slideshow.transition !== 'none') ctx.addIssue({ code: 'custom', message: 'Canvas albums use transition none', path: ['slideshow', 'transition'] })
    if (album.layers?.[0] && JSON.stringify(album.layers[0].scenes) !== JSON.stringify(album.scenes)) {
      ctx.addIssue({ code: 'custom', message: 'Layer zero must mirror scenes', path: ['layers', 0, 'scenes'] })
    }
  } else if (album.layers || album.transition || album.paletteId) {
    ctx.addIssue({ code: 'custom', message: 'Only canvas albums use layers, transitions and palettes', path: ['layers'] })
  }
})

export const layoutInputSchema = z.object({
  name: z.string().trim().min(1).max(80),
  widgets: z.array(widgetSchema).max(60),
  settings: layoutSettingsSchema,
  kind: z.enum(['frame', 'canvas']).optional(),
  canvas: canvasConfigSchema.optional(),
}).superRefine((layout, ctx) => {
  const isCanvas = layout.kind === 'canvas'
  if (isCanvas && !layout.canvas) {
    ctx.addIssue({ code: 'custom', message: 'Canvas layouts need a canvas config', path: ['canvas'] })
  }
  if (!isCanvas && layout.canvas) {
    ctx.addIssue({ code: 'custom', message: 'Only canvas layouts carry a canvas config', path: ['canvas'] })
  }
  if (isCanvas && layout.widgets.length > 0) {
    ctx.addIssue({ code: 'custom', message: 'Canvas layouts have no widgets in phase 1', path: ['widgets'] })
  }
})

export const presetInputSchema = z.object({
  name: z.string().trim().min(1).max(80),
  widgets: z.array(widgetSchema).min(1).max(20),
})

const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM')
const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')
  .refine((value) => {
    const parsed = new Date(`${value}T00:00:00Z`)
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
  }, 'Use a valid date')

export const scheduleSchema = z
  .object({
    enabled: z.boolean(),
    timezone: z.string().max(100).optional(),
    rules: z
      .array(
        z.object({
          id: z.string().min(1).max(40),
          layoutId: z.string().min(1).max(40),
          days: z.array(z.number().int().min(0).max(6)).max(7),
          start: clock,
          end: clock,
          startDate: isoDate.optional(),
          endDate: isoDate.optional(),
          note: z.string().max(300).optional(),
        }),
      )
      .max(24),
    night: z.object({
      enabled: z.boolean(),
      start: clock,
      end: clock,
      brightness: z.number().min(5).max(100),
      warmth: z.number().min(0).max(100),
      hideSeconds: z.boolean(),
    }),
  })
  .superRefine((schedule, ctx) => {
    schedule.rules.forEach((rule, index) => {
      if (rule.startDate && rule.endDate && rule.endDate < rule.startDate) {
        ctx.addIssue({
          code: 'custom',
          path: ['rules', index, 'endDate'],
          message: 'End date must be on or after the start date',
        })
      }
    })
  })

export const fontInputSchema = z.object({
  family: z
    .string()
    .trim()
    .min(2)
    .max(60)
    .regex(/^[A-Za-z0-9 ]+$/, 'Use letters, numbers and spaces only'),
})

const weekdaySchema = z.enum(['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'])

const displayStateSchema = z.enum([
  'ambient', 'information', 'action', 'celebration',
  'activity', 'gallery', 'weather', 'family',
])

const bobExpressionSchema = z.enum([
  'thinking', 'action', 'celebrate', 'idea', 'reminder', 'success',
  'exercise', 'talking', 'planning', 'building', 'reading', 'happy',
])

const MAX_CONDITION_DEPTH = 11
const MAX_CONDITION_LIST = 20
export const MAX_DURATION_MS = 86_400_000
export const MIN_RULE_SCORE = -1000
export const MAX_RULE_SCORE = 1000

const conditionSchema: z.ZodType<any> = z.lazy(() =>
  z.union([
    z.object({ all: z.array(conditionSchema) }),
    z.object({ any: z.array(conditionSchema) }),
    z.object({ not: conditionSchema }),
    z.object({ days: z.array(weekdaySchema) }),
    z.object({ time: z.object({ from: clock, to: clock }) }),
    z.object({ schoolDay: z.boolean() }),
    z.object({
      weather: z.object({
        rainProbabilityAbove: z.number().optional(),
        temperatureAbove: z.number().optional(),
        temperatureBelow: z.number().optional(),
        uvAbove: z.number().optional(),
      }),
    }),
    z.object({ specialTag: z.enum(['rain', 'heat', 'cold', 'uv']) }),
  ])
)

const experienceRuleSchema = z.object({
  id: z.string().min(1).max(40),
  name: z.string().min(1).max(100),
  enabled: z.boolean(),
  priority: z.number().int().min(0).max(1000),
  when: conditionSchema,
  then: z.object({
    layoutId: z.string().min(1).max(40),
    state: displayStateSchema,
    bob: z.object({
      expression: bobExpressionSchema,
      speech: z.string().max(500).optional(),
    }).optional(),
    score: z.number().min(MIN_RULE_SCORE).max(MAX_RULE_SCORE),
    durationMs: z.number().int().min(0).max(MAX_DURATION_MS),
    reason: z.string().max(200).optional(),
  }),
})

/** Depth/size guard: recursive shapes are cheap to state in zod but expensive to accept unbounded. */
function conditionShapeIssue(condition: unknown, depth: number, path: string): string | null {
  if (depth > MAX_CONDITION_DEPTH) return `Condition at ${path} nests deeper than ${MAX_CONDITION_DEPTH} levels`
  if (!condition || typeof condition !== 'object') return null
  for (const key of ['all', 'any'] as const) {
    const value = (condition as Record<string, unknown>)[key]
    if (Array.isArray(value)) {
      if (value.length > MAX_CONDITION_LIST) return `Condition list "${key}" at ${path} exceeds ${MAX_CONDITION_LIST} entries`
      for (let i = 0; i < value.length; i++) {
        const issue = conditionShapeIssue(value[i], depth + 1, `${path}.${key}[${i}]`)
        if (issue) return issue
      }
    }
  }
  const not = (condition as Record<string, unknown>).not
  return not === undefined ? null : conditionShapeIssue(not, depth + 1, `${path}.not`)
}

export const experiencesSchema = z.object({
  enabled: z.boolean(),
  rules: z
    .array(experienceRuleSchema)
    .max(100)
    .superRefine((rules, ctx) => {
      const seen = new Set<string>()
      rules.forEach((rule, index) => {
        if (seen.has(rule.id)) {
          ctx.addIssue({ code: 'custom', message: `Duplicate rule id "${rule.id}"`, path: [index, 'id'] })
        }
        seen.add(rule.id)
        const issue = conditionShapeIssue(rule.when, 1, `rules[${index}].when`)
        if (issue) ctx.addIssue({ code: 'custom', message: issue, path: [index, 'when'] })
      })
    }),
  settings: z.object({
    schoolHolidays: z.array(z.string()).max(100),
    timezone: z.string().max(100).optional(),
  }),
})

/**
 * Iterative (stack-safe) depth probe for a raw condition tree. zod's recursive
 * schema parses eagerly, so adversarially nested input blows the call stack
 * inside `safeParse` — a RangeError that superRefine never gets to see. Walking
 * the raw value here rejects it first; depth starts at 1 to mirror
 * conditionShapeIssue, so the two limits stay in agreement.
 */
function rawConditionTooDeep(value: unknown, max: number): boolean {
  const stack: Array<{ node: unknown; depth: number }> = [{ node: value, depth: 1 }]
  while (stack.length > 0) {
    const { node, depth } = stack.pop()!
    if (depth > max) return true
    if (!node || typeof node !== 'object' || Array.isArray(node)) continue
    const record = node as Record<string, unknown>
    for (const key of ['all', 'any'] as const) {
      const child = record[key]
      if (Array.isArray(child)) for (const entry of child) stack.push({ node: entry, depth: depth + 1 })
    }
    if (record.not !== undefined) stack.push({ node: record.not, depth: depth + 1 })
  }
  return false
}

/**
 * Parse guard for untrusted experiences payloads (API bodies, stored drafts).
 * Unlike a bare `experiencesSchema.safeParse`, it cannot throw on pathological
 * nesting: it caps raw condition depth before parsing, and the try/catch is a
 * belt for any residual parse-time throw, so callers always get a result to
 * turn into a 400 rather than a 500.
 */
export function safeParseExperiences(input: unknown):
  | { success: true; data: z.infer<typeof experiencesSchema> }
  | { success: false; error: z.ZodError } {
  if (input && typeof input === 'object' && !Array.isArray(input)) {
    const rules = (input as { rules?: unknown }).rules
    if (Array.isArray(rules)) {
      for (const rule of rules) {
        if (!rule || typeof rule !== 'object') continue
        if (rawConditionTooDeep((rule as { when?: unknown }).when, MAX_CONDITION_DEPTH)) {
          return {
            success: false,
            error: new z.ZodError([
              { code: 'custom', message: `Condition nests deeper than ${MAX_CONDITION_DEPTH} levels`, path: ['when'] },
            ]),
          }
        }
      }
    }
  }
  try {
    return experiencesSchema.safeParse(input)
  } catch {
    return { success: false, error: new z.ZodError([{ code: 'custom', message: 'Invalid experiences payload', path: [] }]) }
  }
}
