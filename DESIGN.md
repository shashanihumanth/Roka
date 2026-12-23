---
name: Roka
description: A local, private personal calendar with the familiar three-zone shell.
colors:
  roka-blue: '#2563eb'
  roka-blue-hover: '#1d4ed8'
  roka-blue-active: '#1e40af'
  roka-blue-soft: '#e8f0fe'
  on-roka-blue: '#ffffff'
  paper: '#ffffff'
  quiet-grey: '#f9fafb'
  field-grey: '#f3f4f6'
  ink: '#111827'
  ink-secondary: '#374151'
  ink-muted: '#6b7280'
  ink-on-field: '#4b5563'
  hairline: '#e5e7eb'
  hairline-strong: '#d1d5db'
  today-wash: '#fafbff'
  calendar-blue: '#2563eb'
  calendar-green: '#16a34a'
  calendar-amber: '#d97706'
  calendar-violet: '#7c3aed'
typography:
  brand:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif"
    fontSize: '20px'
    fontWeight: 700
    lineHeight: 1
    letterSpacing: '-0.02em'
  range:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif"
    fontSize: '19px'
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: '-0.01em'
  day-number:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif"
    fontSize: '23px'
    fontWeight: 600
    lineHeight: 1
    letterSpacing: '-0.02em'
  heading:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif"
    fontSize: '15px'
    fontWeight: 600
    lineHeight: 1.2
  body:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif"
    fontSize: '13px'
    fontWeight: 400
    lineHeight: 1.3
  control:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif"
    fontSize: '12px'
    fontWeight: 600
    lineHeight: 1.3
  label:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif"
    fontSize: '10px'
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: '0.06em'
  hour:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif"
    fontSize: '10px'
    fontWeight: 500
    lineHeight: 1
    letterSpacing: '0.01em'
rounded:
  '2xs': '3px'
  xs: '4px'
  sm: '6px'
  md: '8px'
  lg: '10px'
  pill: '999px'
spacing:
  '1': '2px'
  '2': '4px'
  '3': '6px'
  '4': '8px'
  '5': '9px'
  '6': '10px'
  '7': '12px'
  '8': '13px'
  '9': '16px'
  '10': '18px'
  '11': '20px'
  '12': '22px'
  '13': '28px'
components:
  button-primary:
    backgroundColor: '{colors.roka-blue}'
    textColor: '{colors.on-roka-blue}'
    rounded: '{rounded.md}'
    padding: '9px 16px'
  button-primary-hover:
    backgroundColor: '{colors.roka-blue-hover}'
  button-primary-active:
    backgroundColor: '{colors.roka-blue-active}'
  button-secondary:
    backgroundColor: '{colors.paper}'
    textColor: '{colors.ink}'
    rounded: '{rounded.md}'
    height: '32px'
    padding: '0 13px'
  icon-button:
    backgroundColor: '{colors.paper}'
    textColor: '{colors.ink-muted}'
    rounded: '{rounded.md}'
    size: '36px'
  search-field:
    backgroundColor: '{colors.field-grey}'
    textColor: '{colors.ink-on-field}'
    rounded: '{rounded.md}'
    width: '340px'
    height: '36px'
    padding: '0 12px'
  segmented-tab:
    backgroundColor: '{colors.field-grey}'
    textColor: '{colors.ink-on-field}'
    rounded: '{rounded.sm}'
    padding: '6px 13px'
  segmented-tab-active:
    backgroundColor: '{colors.paper}'
    textColor: '{colors.ink}'
    rounded: '{rounded.sm}'
  mini-month-day:
    backgroundColor: '{colors.quiet-grey}'
    textColor: '{colors.ink-secondary}'
    rounded: '{rounded.pill}'
    size: '24px'
  mini-month-day-today:
    backgroundColor: '{colors.roka-blue}'
    textColor: '{colors.on-roka-blue}'
    rounded: '{rounded.pill}'
    size: '24px'
  calendar-dot:
    backgroundColor: '{colors.calendar-blue}'
    rounded: '{rounded.2xs}'
    size: '11px'
---

<!-- markdownlint-disable-file MD026 MD036 -->

# Design System: Roka

## Overview

**Creative North Star: "The Quiet Desk Calendar"**

Roka's interface is the category standard played straight: a clean white week grid, a quiet grey sidebar, ink text, and one confident blue accent. The chosen look is "The usual", built from the chosen brief in `.impeccable/surfaces/apps-web-src-screens-calendarscreen-tsx.md` and the chosen sketch [docs/design/calendar.html](docs/design/calendar.html). Notion Calendar is the craft bar.

The interface should disappear into the task. A privacy-minded person opens Roka on a laptop and immediately recognises the week, today, the current time, the Personal calendar, and the one obvious way to add an event. Structure comes from hairlines and softly tinted surfaces, not from boxes, gradients, or decoration. Dates and times use the browser locale with tabular numerals; the font is the system sans stack, so nothing is fetched and nothing shifts after load.

**Key Characteristics:**

- Three zones: a 60px top bar, a 272px quiet grey sidebar, and a white main area with a 56px toolbar above the view.
- One accent blue (#2563EB) earns every highlight: primary action, today, focus, and the current-time line.
- Hairline rules (#E5E7EB) and tinted fills carry hierarchy; shadows are reserved for raised controls and the empty-state card.
- Compact, scannable type on a 10–13px interface scale, with a 19px date range and 23px day numbers.
- Light theme only, English-only, 1024px and wider; all icons are authored inline SVG and all assets ship with the app.

## Colors

The palette is a white paper ground with quiet grey neutrals, deep ink, and one saturated blue; calendar colours are tints and edges reserved for events.

### Primary

- **Roka Blue** (#2563EB): the primary action, today's disc, the current-time line, focus rings, and the today wash's accent.
- **Roka Blue Hover** (#1D4ED8): hover on primary actions and the today disc.
- **Roka Blue Active** (#1E40AF): pressed primary actions.
- **Roka Blue Soft** (#E8F0FE): selected text and future event fills; the only pale blue beyond the today wash.
- **On Roka Blue** (#FFFFFF): text and icons on the accent.

### Neutral

- **Paper** (#FFFFFF): the main canvas, top bar, toolbar, and week grid.
- **Quiet Grey** (#F9FAFB): the sidebar, the secondary button hover, and the mini month's ground.
- **Field Grey** (#F3F4F6): the search trigger, segmented tabs container, and icon hover fill.
- **Ink** (#111827): headings, day numbers, the date range, and primary text.
- **Ink Secondary** (#374151): sidebar calendar names, mini month days, and link emphasis.
- **Ink Muted** (#6B7280): labels, hour markings, footer text, and icons on white or Quiet Grey.
- **Ink On Field** (#4B5563): placeholder and inactive tab text on Field Grey.
- **Hairline** (#E5E7EB): section borders, grid boundaries, and dividers.
- **Hairline Strong** (#D1D5DB): control borders, scrollbar thumbs, and hidden calendar outlines.
- **Today Wash** (#FAFBFF): the current day's column fill.

### Calendar Palette

- **Calendar Blue** (#2563EB): the seeded Personal calendar.
- **Calendar Green** (#16A34A): Work, and future calendars assigned in palette order.
- **Calendar Amber** (#D97706): Family.
- **Calendar Violet** (#7C3AED): Health.

### Named Rules

**The One Blue Rule.** One accent blue (#2563EB) marks the primary action, today, focus, and the current time. No other hue is used for chrome or navigation.

**The Readable Muted Rule.** Small secondary text uses #6B7280 on Paper (#FFFFFF) and Quiet Grey (#F9FAFB), and #4B5563 on Field Grey (#F3F4F6); never ship lighter grey text. Every text pairing stays at 4.5:1 or better.

## Typography

**Body / Display Fonts:** `-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif`. This is an operating-system stack: it renders the familiar calendar character instantly and ships no font files.

### Hierarchy

- **Brand** (700, 20px, line-height 1, -0.02em): the Roka wordmark in the top bar.
- **Range** (600, 19px, line-height 1.2, -0.01em): the date range in the toolbar.
- **Day number** (600, 23px, line-height 1, -0.02em): the weekday numbers in the week header and their 36px hit circle.
- **Title** (600, 15px, line-height 1.2): the mini month heading.
- **Body** (400, 13px, line-height 1.3): calendar names, footer rows, and body copy.
- **Control** (600, 12px, line-height 1.3): Today, view tabs, and compact controls.
- **Label** (600, 10px, line-height 1.2, 0.06em, uppercase): "All day", "Calendars", weekday initials, and field labels.
- **Hour** (500, 10px, line-height 1, 0.01em): time-rail markings.

Numerals are tabular everywhere (`font-variant-numeric: tabular-nums`) so times and dates do not jump as they change.

## Layout

The shell is a full-height flex column on a 1024px minimum width, tuned to the 1440×900 first viewport.

- **Top bar:** 60px high, 22px side padding, 20px gap; wordmark, 340×36px search trigger, flexible spacer, primary New event button, and a 36px settings icon button.
- **Sidebar:** 272px wide, 18px top/16px side padding, Quiet Grey ground; mini month with 12px top and 22px bottom breathing room, the calendar list, a flexible spacer, and a three-row footer separated by a Hairline.
- **Toolbar:** 56px high, 22px side padding; Today button, 28×32px previous/next icon buttons, the date range, and the segmented Day / Week / Month / Agenda tabs aligned to the right.
- **Week view:** sticky 55px day header, sticky 36px all-day row, then a scrollable 24-hour grid with a 64px time rail and 70px hour rows. The grid opens with 08:00 at the top of the visible grid.
- **Week columns:** equal seven-column grid, a current-day wash, and a 1.5px current-time line with a 12px dot and a small time label on the rail.
- **Empty state:** a 290px-max quiet card with a Hairline border, centered over the visible grid, with a status role.

Spacing follows the 2, 4, 6, 8, 9, 10, 12, 13, 16, 18, 20, 22, and 28px scale. Layout uses the scale for padding and gaps rather than one-off values.

## Elevation & Depth

Roka is mostly flat: Hairline borders separate regions, and tinted fills distinguish today, sidebar, and hover states. Two small shadows add only a lift where a control sits on a shared track or an empty state floats over the grid.

**Shadow Vocabulary**

- `raised` — `0 1px 2px rgba(17, 24, 39, 0.08)`: the active segmented tab.
- `empty` — `0 1px 2px rgba(17, 24, 39, 0.04)`: the quiet empty-state card.

## Shapes

Corners are restrained and consistent: 4px for the current-time label, 6px for segmented tabs and compact icon buttons, 8px for buttons, search, and inputs, 10px for cards, and a full pill for day discs and scrollbar thumbs. Calendar dots use a 3px radius so they read as small squares rather than circles. Borders stay 1px; the current-time line is the only 1.5px line.

## Components

**Buttons.** Primary is Roka Blue with white 600 text, 9px × 16px padding, and 8px corners; hover deepens to #1D4ED8 and active to #1E40AF. Secondary is a 32px white button with a #D1D5DB border and ink text; hover fills Quiet Grey. Icon buttons are 36px square (24px compact) with muted icons and a Field Grey hover fill.

**Search trigger.** A 340×36px Field Grey field with a Hairline border, 8px corners, a 14px search icon, and 12.5px Ink On Field text. It reads as a field and will open the search overlay.

**Segmented view tabs.** A Field Grey track with 3px padding and 8px corners; each 12px/600 tab has 6px × 13px padding and 6px corners. The active tab is white with Ink text and the `raised` shadow; inactive tabs are Ink On Field; disabled tabs keep the inactive look.

**Mini month.** A 15px heading above a seven-column grid of 24px circular day buttons. Weekday initials are 10px uppercase #6B7280. Today is the only filled Roka Blue disc with white 600 text; days outside the month use #6B7280; hover fills Field Grey.

**Calendar list.** Each row pairs an 11px coloured dot (3px corners) with a 13px/500 Ink Secondary name and a muted visibility eye. Hidden rows dim their name to #6B7280 and replace the dot with a #D1D5DB outline.

**Week header and grid.** The sticky 55px header contains 10.5px uppercase weekday labels and 23px day numbers; today swaps the number to a 36px Roka Blue disc and the label to Roka Blue. The all-day row is 36px with a 10px uppercase label. The grid uses 1px Hairline-free column boundaries in #F3F4F6, 70px hour rows, and a #FAFBFF wash with #EDF1FA lines for today.

**Current-time line.** A 1.5px Roka Blue line across the columns with a 12px dot outlined in Paper and a 10.5px white-on-blue time label at the rail. It is hidden when today is not in the displayed week.

**Empty state.** A centered white card with a Hairline border, 10px corners, 14px × 18px padding, 13px/600 ink title, and 12px #6B7280 supporting copy. It announces through `role="status"`.

**Sidebar footer and links.** Three rows: bold Import .ics / Export links, the display timezone and GMT offset, then Settings / About links. Links are 12px #6B7280 text buttons with a #111827 hover and underline on hover.

**Loading and error states.** Centered panels of at most 360px with the 20px brand, a quiet status line, and a primary "Try again" button for recoverable errors.

## Do's and Don'ts

### Do:

- **Do** use Roka Blue (#2563EB) only for the primary action, today, focus, and the current-time line.
- **Do** separate regions with 1px Hairline (#E5E7EB) borders and Quiet Grey (#F9FAFB) fills.
- **Do** use the system sans stack with tabular numerals and the 10–13px interface type scale.
- **Do** show a 2px #2563EB focus outline with 2px offset on every interactive element.
- **Do** use 36px targets for primary and icon controls, 32px for secondary controls, and 24px for compact icon and day controls.
- **Do** keep labels readable: #6B7280 on Paper or Quiet Grey, #4B5563 on Field Grey.
- **Do** use authored inline SVG icons with a 1.8 stroke and consistent 16–18px sizing.

### Don't:

- **Don't** add a second accent hue to chrome, buttons, or navigation.
- **Don't** use gradients, glass, large drop shadows, or decorative backgrounds.
- **Don't** use any text lighter than #6B7280, or #4B5563 on Field Grey.
- **Don't** add external fonts, icon packages, CDNs, or runtime network requests.
- **Don't** build a phone or tablet layout; the interface targets 1024px and wider.
- **Don't** replace the three-zone shell or its proportions when adding a new view.
