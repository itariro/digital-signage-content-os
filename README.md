# Digital Signage Content OS

Digital Signage Content OS is a browser-based content authoring and playback system for digital photo frames, information displays, and ambient signage. It combines a visual editor, reusable layouts, media albums, live widgets, frame management, scheduling, and a public frame display route in a single Next.js application.

The project is designed around a simple workflow:

1. Create or select a frame.
2. Build one or more layouts in the editor.
3. Add widgets and configure their appearance.
4. Create albums from movie, TV, book, music, or photo artwork.
5. Attach albums to layouts and configure slideshow behavior.
6. Assign a layout to a frame and open the frame display URL on a screen.
7. Optionally schedule layouts and night-mode behavior.
8. Optionally treat several frames as one shared canvas, or generate city posters with the Map Art studio.

## Product capabilities

### Frame management

The Frame Directory is the central place for managing display devices. A frame has an identifier, display name, resolution, optional physical screen dimensions, a persisted content document, and timestamps.

Frames support:

- A stable human-readable identifier used in display URLs.
- Configurable portrait resolutions, including `1080x1920` and `1440x2560`.
- A persisted set of layouts, presets, albums, fonts, and schedule settings.
- A dedicated display route at `/frame/[frameId]`.
- A manager route at `/frame` for browsing and opening frames.
- Explicit frame creation through the frame manager rather than implicit creation from arbitrary display URLs.

Frame administration (available to authorized operators) includes a protected frame directory, frame enrollment and rotation, audit logging, and conflict resolution for sync operations. Access is gated behind a Clerk session or admin token.

The frame administration drawer opens as a full-width operations console. Its sidebar lists enrolled frames with connection state, CPU, memory, and disk readings, uptime, last-seen times, and All, Online, and Offline filters. Selecting a frame opens a dashboard with its latest telemetry, installed package versions, sync and canvas state, open conflicts, and command history. The toolbar queues remote commands: sync now, diagnostics, service restart, update check, apply or rollback, display reload, database checkpoint, sync error reset, log fetch, and device reboot. Pending commands can be cancelled and duplicate queued actions are disabled. Enrollment codes, conflict review, and the audit log remain in the sidebar tools menu. Frames send telemetry and claim queued commands on each sync cycle, so command latency follows `SYNC_INTERVAL_MINUTES`. See `docs/operations.md` for the action list and privileged helper.

Editor panels share a resizable drawer with compact through full sizes, viewport clamping, mobile full-width behavior, and drag or keyboard resizing. Canvas layouts and albums use side-by-side panes once the drawer is wide enough.

On the frame's own management UI, the portal reports enrollment, sync state, and whether the screen is showing the local layout or a canvas from the console, including the slot marker, countdown, and an override note while the canvas is live. The Preview overlay matches the display, and the "This frame" rail entry opens a local health and operations dashboard backed by local telemetry and sync state. Local actions run on the frame itself and are recorded in the local command history. A frame can keep editing locally while live output is on screen, and scheduled canvases become live when their effective time passes using the console clock offset.

### Visual layout editor

The editor provides a canvas-oriented authoring workflow for arranging content on a frame. Layouts contain positioned widgets, layout-level display settings, and optional album associations.

Editor functionality includes:

- Add, select, move, resize, lock, hide, group, and delete widgets.
- Edit widget properties and visual styling.
- Layer ordering and layer visibility controls.
- Layout naming and layout settings.
- Resolution-aware canvas rendering.
- Snap-to-grid support with configurable grid size.
- Background color and dimming controls.
- Location configuration for weather data.
- Metric and imperial weather units.
- Album selection for media-backed layouts.
- Preset-based widget starting points.
- Custom font loading and font selection.
- Editor preview overlays and frame switching.
- Searchable widget library with grouped categories.
- Rail-based overlay panels and a compact editor shell.
- Persisted editor theme preference (light/dark/system).
- Shared semantic status colors that keep at least 4.5:1 contrast on badges in light and dark themes.

Layouts are stored as data documents, which makes them portable between the editor and the display renderer. A layout is not treated as a separate page; it is a structured composition of widgets and settings.

### Multi-frame canvas

A canvas treats several frames as one wide or tall display. Operators create canvas albums and canvas layouts from the Canvas rail, assign enrolled frames to slots, identify the slots on the wall, and deploy with a shared start time. Frames pull the same snapshot and compute scenes from synced time, so motion stays continuous across bezels and survives a network drop.

Pending and live deployments stay on the 5-second active poll. Release and update actions promote or cancel scheduled deployments with one shared cutoff, keep an earlier automatic cutoff, and leave expired deployments stopped. Each frame probes console time every 2 seconds over authenticated `/api/sync/time` using the same serial timer helper as the canvas poll, so console processing time does not look like network delay. Later clock corrections slew instead of jumping. Deadline timers clamp to the browser limit. Scene playback paints on a shared deployment frame grid, so a 24 fps canvas does not skip slots on a 60 Hz display. See `docs/canvas.md` for clock setup and calibration.

Scenes are a pure function of time and seed, so every frame draws the same state. Four core scenes (marquee, bounce, pong and sync-test) come with a 28-scene catalog that covers galleries, typography and clocks, colour and motion fields, particle effects, arcade games and calibration patterns. The Albums tab can create one of six starter shows (Hello Wall, Sync Check, Colour Study, Type Parade, Arcade Night and Wall Clock), which sets up a matching album and layout in one step.

Albums support layered composition: scenes stack over one shared timeline, a shared palette (aurora, sunset, mono, neon, forest, candy) recolours the wall, and a wall-wide transition (none, wipe, iris or chase) moves between scenes across every bezel at once. Layouts measure slots in pixels or physical units, show, hide or collapse bezels, and rotate individual slots.

The Status tab shows the last report, delivered and rendering revisions, clock offset and quality, viewport, frame rate and problem labels for every slot. Its summary counts slots reporting inside the same three-poll freshness window used by problem checks, 15 seconds at the default 5-second poll. Library edits are marked as unpublished until the next deploy. Revoking an instance also clears its canvas state row. Identify markers follow slot rotation on the display and in previews. See `docs/canvas.md` for setup, NTP advice, calibration and troubleshooting.

### Map Art studio

The Map Art studio turns a list of cities into framed map posters. It opens inside the album editor for `map-art` albums.

- Add cities manually or pick a continent to start from a curated city list. Geocoding resolves each entry, and ambiguous matches can be reviewed before generation.
- The Locations tab keeps a verified summary and a recent-locations list (newest ten) with one-click reuse.
- The Style tab picks one of five map styles (classic, minimal, topographic, vintage, midnight), the poster format and background, zoom presets, labels and layers, plus title, coordinates and subtitle.
- A generation trace reports geocoding and poster generation steps, and a preview carousel keeps the live map on the active city.
- Finished posters can be downloaded individually or as a ZIP, added to the album's slideshow, or stored in the frame uploads library. Map rendering uses OpenFreeMap vector tiles; geocoding goes through the existing `/api/geocode` route.

### Widget library

The application includes widgets for time, weather, planning, and decorative content:

- Digital clock
- Analog clock
- Date
- Current weather and forecast
- UV index
- Sunrise and sunset
- Calendar
- Text
- Icon
- World clock
- Hourly weather
- Moon phase
- Countdown
- Quote
- Now Showing

Each widget has a definition describing its label, category, icon, default dimensions, minimum dimensions, available templates, configurable properties, and default styling. This central definition is used by the editor and keeps widget creation consistent with rendering.

Widget styling supports:

- Font family and weight
- Letter spacing
- Text alignment
- Main and accent colors
- Background color and opacity
- Blur and corner radius
- Stroke and text stroke
- Overall opacity
- Shadows

### Albums and media collections

Albums are reusable media collections attached to layouts. They support several content themes:

- Movies
- TV series
- Books
- Music
- Photos

An album contains media items with a title, subtitle, year, artwork, source URL, and optional metadata such as genre, description, director, and rating. Albums also define slideshow behavior.

Supported presentation modes include:

- Fill
- Poster
- Book
- Vinyl
- Gallery
- Mosaic
- Portrait Reveal

Slideshow configuration includes:

- Fade, slide, zoom, or no transition
- Optional Ken Burns motion
- Display interval
- Sequential or shuffled ordering
- Artwork size and position
- Blurred or solid backdrop
- Backdrop color

### Portrait Reveal

Portrait Reveal shows a grayscale subject portrait behind a wall of album
covers arranged on a grid. At fixed wall-clock offsets the engine opens single
cells or rectangular groups of adjacent cells until the portrait is fully
visible, holds it for one interval, and then re-covers the grid for the next
cycle. Timing depends only on the album's identifiers and configuration, so
the frame, editor preview, and Now Showing widget agree without coordination.

Reveal settings include:

- Grid size in tiles across and down (2 to 10 each, default 6 by 5)
- Gap between cells
- Grouping of cells revealed together: single cells, vertical pairs, 2x2
  quads, or full rows
- Fade or instant reveal effect

Each album can carry an optional subject portrait. A portrait can be found
through person search on Wikipedia or uploaded, is cached through the media
infrastructure and its host allowlist, and can be positioned toward the top,
middle, or bottom. Albums without a portrait (or older albums with no subject
data) show the backdrop color behind the covers instead. Legacy albums keep
working unchanged.

### Subject portrait search

Portraits come from a dedicated `/api/portrait` route that searches Wikipedia
for biography pages and returns each article's lead image. Results include a
thumbnail for browsing and a high-resolution image for caching. The editor
previews portraits as square thumbnails, caches the chosen image through
`/api/media`, and records its source so the same portrait can be restored.

### Artwork search

Artwork search is implemented server-side through the `/api/artwork` route. The API supports normal text search and advanced multi-item searches.

Supported providers and search types include:

- Movies through Wikipedia search results and page images.
- TV series through TVMaze.
- Books through Open Library.
- Music albums through the iTunes Search API.

Artwork results are normalized into a common shape so the editor can render all content types through the same album-selection interface. Images are requested in high-resolution variants where the upstream provider supports them, while smaller thumbnails are used for browsing performance.

#### Pagination

Artwork search accepts a `page` query parameter and returns a page of results together with `hasMore`. The editor can move through additional result pages instead of being restricted to the first provider response.

Example:

```text
/api/artwork?theme=music&q=eminem&page=2
```

#### Advanced multi-item search

Advanced search accepts a JSON array in the `q` parameter. Entries may be plain strings or structured objects. Examples:

```json
[
  {"artist":"50 Cent","album":"Get Rich or Die Trying"},
  {"artist":"Eminem","album":"The Slim Shady LP"}
]
```

```json
[
  {"artist":"50 Cent"},
  {"artist":"Eminem"},
  {"artist":"Talib Kweli"}
]
```

Movie and TV searches can use `title`, `actor`, and `director`. Book searches can use `title` and `author`. Music searches can use `artist`, `album`, and `title`.

Advanced searches are validated and bounded to protect the upstream providers and the application:

- Up to 20 search items per request.
- Maximum JSON payload size of 12,000 bytes.
- Maximum individual field length of 120 characters.
- Partial failures are returned without discarding successful results.
- Duplicate artwork entries are removed before pagination.

### Now Showing widget

The Now Showing widget displays selected metadata from an active album item. Its content can be configured by media theme so a layout can show the information most relevant to the source:

Movie fields:

- Title
- Release year
- Synopsis
- Genre
- Director
- Rating

Music fields:

- Title
- Artist
- Release year
- Genre

Book fields:

- Title
- Author
- Release year
- Genre
- Synopsis or summary

The widget reads from the active slideshow item, allowing a single layout to keep its metadata synchronized with the currently displayed cover, poster, or album art.

### Live display playback

The display surface is available at `/frame/[frameId]`. It loads a persisted frame document and renders the active layout in display mode.

The playback layer includes:

- Full-screen frame rendering.
- Widget rendering from layout data.
- Album slideshow playback.
- Current time and date updates.
- Weather refreshes through SWR.
- Scheduled layout switching.
- Night mode with brightness, warmth, and optional hidden seconds.
- Frame notifications sized in frame units, so the card keeps its proportions on any resolution instead of following the browser window.
- Cache-busting and synchronized content refresh behavior to avoid conflicting layout or album transitions.

The display route is intended to be opened on a kiosk, tablet, smart display, or other dedicated screen. It does not create arbitrary frames when a nonexistent identifier is visited; frames are expected to be created and managed through the Frame Directory.

### Scheduling and night mode

A frame can contain an optional schedule with layout rules. Each rule references a layout and includes:

- Days of the week.
- Start time.
- End time.

Night mode can be enabled independently and supports:

- Start and end time.
- Brightness adjustment.
- Warmth adjustment.
- Hiding seconds from clock widgets.

The playback renderer resolves the current active layout from the schedule and provides a consistent result to the display surface. Local frame hosts fall back to the host timezone when no Experience timezone is set; hosted displays keep browser-local time unless an Experience timezone is set. The frame directory uses the same display decision as the live screen, so a layout is not reported during a duration cooldown and a timed canvas replacement returns the frame to its own layout when it ends.

### Weather and location tools

Weather widgets use the configured latitude, longitude, and unit system from layout settings. The weather hook uses SWR for caching and periodic refresh.

Supporting API routes provide:

- Current weather and forecast data.
- Location search and geocoding.
- Location names and coordinates for layout configuration.

### Presets and fonts

Presets provide reusable widget compositions for quickly starting a layout. Custom fonts can be registered and selected by widgets. The editor includes a font panel and the API exposes font-related operations for the application.

## Application routes

### Pages

| Route | Purpose |
| --- | --- |
| `/` | Main editor entry point and workspace shell. |
| `/frame` | Frame Directory and frame management. |
| `/frame/[frameId]` | Public/display playback surface for a specific frame. |

### API routes

| Endpoint | Purpose |
| --- | --- |
| `GET/POST /api/store` | Read or persist the application/frame document store. |
| `/api/frames` | Create, list, update, and manage frames; local responses include output and enrollment metadata. |
| `/api/layouts` | Create and manage reusable layouts. |
| `/api/layouts/[id]` | Read, update, or delete a specific layout. |
| `/api/albums` | Create, list, and manage albums. |
| `/api/albums/[id]` | Read, update, or delete a specific album. |
| `/api/artwork` | Search and paginate movie, TV, book, and music artwork. |
| `/api/weather` | Fetch weather and forecast data. |
| `/api/geocode` | Search for locations and coordinates. |
| `/api/fonts` | Load or manage font data used by the editor. |
| `/api/presets` | Read available widget presets. |
| `/api/schedule` | Work with frame scheduling configuration. |
| `/api/active` | Resolve active playback/content information. |
| `/api/sources` | Manage content source records. |
| `/api/media` | List or serve stored media. |
| `/api/media/[file]` | Serve an individual media file. |
| `/api/canvas/state` | Canvas state pull for enrolled frames, with clock and display reports. |
| `/api/canvas/report` | Frame display report (revision applied, viewport, fps). |
| `/api/canvas/status` | Console-only per-slot canvas health rows. |
| `/api/canvas/deploy`, `/api/canvas/release`, `/api/canvas/identify` | Console deployment lifecycle actions. |
| `/api/canvas/library` | Console library of canvas layouts and albums. |
| `/api/canvas/assets` | Content-addressed canvas asset upload and delivery. |
| `/api/canvas/demo` | Local demo wall seeding (gated by `CANVAS_DEMO`). |
| `/api/instances` | List instances and issue enrollment codes. |
| `/api/instances/[id]` | Delete an instance (`DELETE`). |
| `/api/instances/[id]/rotate` | Rotate an instance enrollment code (`POST`). |
| `/api/instances/[id]/config` | Push a validated config patch to an instance (`POST`). |
| `/api/instances/fleet` | Console fleet summaries with connection state and resource use. |
| `/api/instances/[id]/status` | Console per-frame dashboard: telemetry, canvas state, conflicts, and recent commands. |
| `/api/instances/[id]/actions` | Queue and list remote commands for an instance. |
| `/api/instances/[id]/actions/[commandId]/cancel` | Cancel a queued remote command. |
| `/api/admin/frame/fleet`, `/api/admin/frame/status` | Local frame dashboard: fleet summary and this-frame telemetry, sync, canvas state, and current output. |
| `/api/admin/frame/actions`, `/api/admin/frame/actions/[commandId]/cancel` | List, execute, and cancel local frame commands. |
| `/api/sync/telemetry` | Frame telemetry upload and pending command claim. |
| `/api/sync/commands/delivery` | Mark dispatched commands as delivered to a frame. |
| `/api/sync/commands/[commandId]/result` | Store a frame's remote command result. |
| `/api/sync/conflicts`, `/api/sync/conflicts/[id]/resolve` | List and resolve sync conflicts. |
| `/api/sync/time` | Authenticated frame clock probe with an ingress cap and per-token quota. |
| `/api/time` | Server time for clock offset estimation, sharing time response and rate-limit logic with `/api/sync/time`. |

Exact request and response contracts are defined in the corresponding route handlers under `app/api`.

## Technical architecture

### Framework

- Next.js 16.4.5
- React 19
- App Router
- TypeScript 5.7
- Tailwind CSS 4
- shadcn-compatible UI components
- Base UI primitives
- Lucide icons

### Client state and data fetching

SWR is used for browser-side fetching, caching, deduplication, revalidation, and keeping UI state synchronized with API responses.

The main frame store hook, `hooks/use-frame-store.ts`, provides:

- A shared `/api/store` data source.
- Fallback data for fast initial rendering.
- Mutation helpers for POST, PUT, and DELETE operations.
- Store updates after mutations without requiring a full page reload.
- Weather and artwork-specific data hooks.

Artwork search uses a canonicalized query key so equivalent advanced JSON input does not create unnecessary duplicate requests.

### Server-side data and persistence

The persistence layer uses Drizzle ORM with two dialects. Console deployments use PostgreSQL through `DATABASE_URL`; instance deployments set `FRAME_MODE=instance` and use SQLite through better-sqlite3. Schema definitions live in `lib/db/schema.pg.ts` and `lib/db/schema.sqlite.ts`. Instance databases apply `drizzle/sqlite/0000_init.sql` automatically at startup. Console PostgreSQL migrations run separately with `pnpm exec drizzle-kit migrate` and reach `0008_command_delivery`.

The core database tables are:

#### `frame_documents`

Stores frame identities and their serialized content documents.

Fields include:

- `id`
- `identifier`
- `name`
- `data` JSONB document
- `created_at`
- `updated_at`
- `resolution_width`
- `resolution_height`
- Optional physical screen dimensions

#### `frame_templates`

Stores reusable frame/layout template documents with names, serialized data, and timestamps.

#### `content_sources`

Stores named content sources associated with frames. Each source has a kind and JSON configuration, enabling future source-specific integrations without changing the frame document shape.

#### `instance_telemetry` and `instance_commands`

The console stores the latest telemetry report for each enrolled frame in `instance_telemetry`. `instance_commands` queues console-issued remote commands with delivery, completion, result, and cancellation fields. Frames claim commands and post results during their sync cycle.

The application reads the database connection from `DATABASE_URL` or the connection variables supplied by the deployment environment.

### Shared domain types

`lib/types.ts` is the central domain model for the client and renderer. It defines:

- Widget types and widget props.
- Widget styling.
- Frame and layout settings.
- Album themes and presentations.
- Album items and slideshow configuration.
- Layouts, presets, schedules, and night mode.
- Weather response data.

Keeping these types shared reduces mismatches between the editor, API, and display surface.

## Project structure

```text
app/
  api/                  Route handlers for persistence and external data.
  frame/                Frame Directory and display routes.
  globals.css           Global Tailwind/theme styles.
  layout.tsx            Root layout and metadata.
  page.tsx              Main editor page.
components/
  editor/               Editor panels, canvas, controls, and inspectors.
  frame/                Display renderer, slideshow, scene, and widgets.
  ui/                   Reusable UI primitives.
hooks/
  use-editor.ts         Editor-specific state and actions.
  use-frame-store.ts    SWR-backed store, artwork, weather, and geocode hooks.
  use-now.ts            Current-time updates.
lib/
  albums.ts             Album helpers and defaults.
  canvas/               Multi-frame canvas scenes, scheduler, composition and services.
  map-art.ts            Map Art poster helpers.
  db/                   Drizzle database connection and schema.
  fonts.ts              Font definitions and font utilities.
  frame-utils.ts        Frame/layout utility functions.
  media.ts              Media helpers.
  quotes.ts             Quote content/helpers.
  schedule.ts           Schedule resolution logic.
  schema.ts             Validation schemas.
  store.ts              Store defaults and persistence helpers.
  types.ts              Shared domain types.
  widgets.ts            Widget definitions, defaults, and field metadata.
```

## Getting started

### Requirements

- Use Node.js 24 LTS, which the kiosk installer provisions. Next.js 16 requires 20.9 or newer, but SQLite instance mode needs 22 or newer for better-sqlite3 13.
- pnpm 12, activated through the bundled Corepack (`corepack enable`). The version is pinned in `package.json` under `packageManager`. `pnpm-lock.yaml` is the only lockfile; npm or yarn lockfiles are ignored and unsupported.
- PostgreSQL for console persistence, or SQLite in instance mode.
- API access to the public artwork providers if artwork search is used.

### Install dependencies

```bash
pnpm install
```

### Configure environment variables

Create `.env.local` for local development. At minimum, configure the PostgreSQL connection used by the Drizzle database layer:

```env
DATABASE_URL=postgresql://user:password@host:5432/database
```

Depending on the deployment environment, additional PostgreSQL variables may be provided, such as pooled and unpooled connection URLs. Do not commit credentials or local environment files.

### Start development

```bash
pnpm dev
```

Open [http://localhost:3000](http://localhost:3000).

### Build for production

```bash
pnpm build
pnpm start
```

## Typical usage

### Create a frame

1. Open `/frame`.
2. Use the Frame Directory to create a frame.
3. Choose a stable identifier, such as `living-room` or `hallway-display`.
4. Configure the frame name and resolution.
5. Open the frame in the editor.

The display URL is then:

```text
/frame/living-room
```

### Create a layout

1. Open the layout panel in the editor.
2. Add a new layout and name it.
3. Add widgets from the widget library.
4. Position and style the widgets on the canvas.
5. Configure resolution, background, location, and album settings.
6. Save the layout.

New layouts are propagated through the SWR-backed store so they become available to the Frame Directory and frame switcher without requiring a hard refresh.

### Build a media album

1. Open the Albums panel.
2. Select a theme: movies, TV, books, music, or photos.
3. Search for artwork.
4. Use pagination to inspect more results.
5. Optionally switch to Advanced Search and submit a JSON array.
6. Add selected items to the album.
7. Configure presentation, transitions, timing, ordering, and backdrop behavior.
8. Attach the album to a layout.

### Run a frame

Open the frame display route on the target device:

```text
https://your-domain.example/frame/living-room
```

Keep the display page open. It will render the persisted active layout, update live widgets, play album content, and apply schedule/night-mode rules.

## Design and implementation principles

- Frames are managed from one authoritative Frame Directory.
- Display routes read existing frame records and do not silently create unknown frames.
- Layouts and albums are structured data, not hardcoded page markup.
- External media results are normalized into a shared `AlbumItem` model.
- High-resolution artwork is preferred for playback; thumbnails are used for search grids.
- External requests use server-side route handlers rather than exposing provider logic in the browser.
- Zod validation protects advanced search inputs and API boundaries.
- SWR avoids unnecessary reloads and keeps editor/display data current.
- Abortable fetches and bounded upstream requests reduce wasted work.
- Semantic, reusable UI components are used across the editor and management surfaces.

## Known operational considerations

- Artwork metadata quality depends on the upstream provider. Some providers do not expose every requested field for every result.
- Public artwork APIs can impose rate limits or transient availability issues; the artwork route reports errors and partial failures rather than treating every request as all-or-nothing.
- Search result ordering is provider-dependent.
- External artwork URLs are remote resources and may change or become unavailable over time.
- A production deployment should use a managed PostgreSQL instance, secure environment variables, HTTPS, and appropriate monitoring.
- Display devices should use a stable browser/kiosk configuration and a persistent frame identifier.

## Development guidance

When changing the domain model, update the shared types, validation schema, persistence mapping, editor consumers, and display renderer together. When adding a widget, define it in `lib/widgets.ts`, add its rendering branch in the frame widget renderer, and expose its editor fields through the widget definition.

When adding a new artwork provider or media theme:

1. Add the normalized result mapping in `app/api/artwork/route.ts`.
2. Preserve the shared `ArtworkResult` contract.
3. Support pagination where the upstream API allows it.
4. Prefer high-resolution source artwork and separate thumbnail URLs.
5. Add theme-specific metadata fields only when they are optional and backward-compatible.
6. Update album/editor presentation logic and this README.

## Deployment

### Digital frame kiosk (CLI-first)

The repository includes `install-kiosk.sh`, a bootstrap installer for Debian 12/13 thin clients. It installs the display stack, the kiosk user, and the management CLI, then deploys this application locally.

Set up a frame with one command:

```bash
curl -fsSL https://raw.githubusercontent.com/itariro/digital-signage-content-os/main/install.sh | sudo bash
```

`install.sh` fetches the app source to `/opt/dscos` and runs `install-kiosk.sh`; installer options pass through `sudo bash -s --`. From a checkout you can still run `sudo bash install-kiosk.sh` directly. To refresh an installed frame's source, delete `/opt/dscos` and re-run; set `KIOSK_REF` (between `sudo` and `bash`) to select a branch or tag.

- Default frame URL: `http://127.0.0.1:3000/frame/home`
- The application runs as `dscos.service` on port 3000 from the standalone server (`node .next/standalone/server.js`) and stores data under `/var/lib/dscos/data`.
- The installer provisions Node.js 24 LTS and the Surf browser. `getty@tty1` starts Xorg and `/usr/local/lib/kiosk/session.sh` as the `kiosk` user, then Surf opens the frame URL fullscreen. The installer removes legacy lightdm and Chromium installs.
- The kiosk browser launches after the configured local URL responds.
- Overnight standby defaults to 22:00-06:00 (device local time) via systemd timers.
- Operators manage the frame with the `kiosk` and `mural` CLIs: `kiosk status` for a quick check, `kiosk doctor` for diagnostics, `kiosk config set <key> <value>` to change settings, `sudo kiosk enroll <console-url> <CODE>` to pair with a console, and `sudo kiosk update apply` to update the app and runtime. `mural storage report` and `mural storage gc` handle disk cleanup. Full lifecycle reference: `docs/kiosk-cli.md`; operational details: `docs/operations.md`.
- Console remote commands run through `/usr/local/bin/dscos-remote-action`, the only binary the `kiosk` user may run with sudo. It accepts update apply, update rollback, app restart, device reboot, and a bounded 10-300 line read of the `dscos` journal.

### Hosted console

The console deployment targets the Vercel project `lockscreen-editor-design`. Configure `CLERK_SECRET_KEY`, `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CONSOLE_ADMIN_TOKEN`, and the PostgreSQL connection variables in Vercel. Clerk sign-in only enables when both Clerk keys are present. Console migrations do not run at startup; follow the production runbook in `docs/vercel-console-deployment.md`. The runbook pulls a Production-scoped environment file with `vercel env pull --environment production`, exports `DATABASE_URL`, takes a PostgreSQL 18 snapshot, applies `pnpm exec drizzle-kit migrate`, runs smoke checks, and includes rollback.

Release maintainers: `docs/releasing.md` covers the release PR, the Release
workflow, dry runs, and draft publication. Release archives ship the standalone
runtime and a prebuilt CLI bundle, and the workflow smoke-tests the archive by
booting the standalone server on Node.js 24.


This repository is connected to a Vercel project and can be deployed through Vercel or the linked v0 workflow. Configure the production database and environment variables in the deployment project before publishing.

The application is suitable for deployment as:

- A hosted editor for managing frame content.
- A public or protected display endpoint for physical screens.
- A small internal signage network backed by PostgreSQL.

For a v0-managed workflow, continue development through the linked v0 project so changes can be reviewed and synchronized with the repository.

## License and project status

This repository does not currently declare a license in `package.json` or a dedicated license file. Treat the project as private unless the owners explicitly publish licensing terms.

The application is an actively evolving digital signage platform. Its core foundations are the frame manager, visual editor, structured layouts, media albums, high-resolution artwork search, display playback, scheduling, and live widgets.

## Useful links

- [Next.js documentation](https://nextjs.org/docs)
- [React documentation](https://react.dev)
- [Drizzle ORM documentation](https://orm.drizzle.team)
- [SWR documentation](https://swr.vercel.app)
- [Open Library API](https://openlibrary.org/developers/api)
- [TVMaze API](https://www.tvmaze.com/api)
- [Wikipedia API](https://www.mediawiki.org/wiki/API)
- [iTunes Search API](https://developer.apple.com/library/archive/documentation/AudioVideo/Conceptual/iTuneSearchAPI/)
- [v0 documentation](https://v0.app/docs)

## v0 project

This repository is linked to a [v0](https://v0.app) project. Changes can be continued through the linked workspace:

[Continue working on v0](https://v0.app/chat/projects/prj_KFvcEyeWt7bF0LATwAwagc4AD7Z4)

Every merge to the repository's deployment branch can be configured to deploy automatically through the connected Vercel project.

## License

No license file is currently included. All rights remain with the project owner unless a separate license is added.

## Acknowledgements

The project builds on Next.js, React, Drizzle ORM, SWR, Tailwind CSS, shadcn-compatible components, Lucide, and the public media/data APIs listed above.

## Support

For v0 platform or deployment support, use [Vercel Support](https://vercel.com/help). For project-specific issues, use the repository's issue tracker or the team maintaining the deployment.

## Quick reference

```text
Editor:          /
Console:         /console
Frame Directory: /frame
Frame display:   /frame/[frameId]
Artwork search:  /api/artwork?theme=<theme>&q=<query>&page=<page>
Store:           /api/store
Database:        PostgreSQL + Drizzle ORM
Client cache:    SWR
Framework:       Next.js 16 App Router
```

## Contributing checklist

Before opening a change for review:

- Confirm TypeScript types still describe the persisted data.
- Confirm editor mutations update the SWR store without a manual refresh.
- Confirm unknown frame identifiers are rejected instead of created implicitly.
- Test the display route after switching layouts and albums.
- Verify artwork results have both browsing thumbnails and playback-quality images where available.
- Test normal and advanced searches, including malformed JSON and partial provider failures.
- Test pagination at the first, middle, and final result pages.
- Test empty albums, missing artwork, and missing optional metadata.
- Test both portrait resolutions and responsive editor behavior.
- Run a production build before deployment.

---

Digital Signage Content OS is intended to make building, managing, and displaying rich ambient content as direct as editing a layout and opening a frame URL.

## Local-first foundation (Stage 2)

Frame can run as a local instance:

- Set `FRAME_MODE=instance` to use a local SQLite database (`FRAME_DATA_DIR/frame.db`, WAL mode) instead of Postgres.
- Default mode is `console` (Postgres) for backward compatibility with hosted deployments.
- Instance data directory defaults to `.data/` (override with `FRAME_DATA_DIR`).
- Assets are managed via `/api/assets` (upload, list, get, delete) with hash-based dedup and path-traversal protection.
- The editor accepts `?frame=<id>` to load a specific frame's store.
- Display consumes Bob engine decisions (`/api/display/state`) and falls back to schedule rules.
- A service worker caches the app shell for offline viewing.
- Backups: `lib/backup` provides snapshot + rotation helpers.
- Migrations run automatically on startup via `instrumentation.ts`.

Environment variables:

```env
FRAME_MODE=instance          # instance | console
FRAME_DATA_DIR=/var/lib/frame # data + db + assets + backups
FRAME_DB_PATH=/var/lib/frame/frame.db
```
