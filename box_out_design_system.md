---
name: "box-out — Cine-Reel Amber"
description: "A dark-mode 35mm cinema editing and photo triage design system with warm sepia-slate surfaces, tungsten amber accents, and monospace frame metadata."
---

## Overview

**box-out** is a dark-mode photo and filmstrip triage utility inspired by a Steenbeck flatbed cinema editor. Deep sepia-slate surfaces (`#151311` / `#1D1B19` / `#2C2927`) keep photographs color-accurate without harsh pure-black halation, while tungsten amber (`#F59E0B` / `#FFC174`) drives primary scan and reel actions and crisp red (`#EF4444` / `#FFB4AB`) flags frames for deletion.

## Colors

The palette centers on dark-mode sepia-slate neutrals paired with tungsten amber primary accents (`#FFC174` / `#F59E0B` container) and crimson deletion states.

```yaml
colors:
  light:
    primary: "#855300"
    on-primary: "#FFFFFF"
    primary-container: "#F59E0B"
    on-primary-container: "#613B00"
    secondary: "#7D5725"
    on-secondary: "#FFFFFF"
    secondary-container: "#FFCB8F"
    on-secondary-container: "#795423"
    tertiary: "#00658B"
    on-tertiary: "#FFFFFF"
    tertiary-container: "#1ABDFF"
    on-tertiary-container: "#004966"
    error: "#BA1A1A"
    on-error: "#FFFFFF"
    error-container: "#FFDAD6"
    on-error-container: "#93000A"
    background: "#FFF8F4"
    on-background: "#1D1B19"
    surface: "#FFF8F4"
    surface-dim: "#DFD9D5"
    surface-bright: "#FFF8F4"
    surface-container-lowest: "#FFFFFF"
    surface-container-low: "#F9F2EE"
    surface-container: "#F3EDE9"
    surface-container-high: "#EDE7E3"
    surface-container-highest: "#E7E1DD"
    on-surface: "#1D1B19"
    surface-variant: "#F5DFC8"
    on-surface-variant: "#534434"
    outline: "#867461"
    outline-variant: "#D8C3AD"
    inverse-surface: "#32302E"
    inverse-on-surface: "#F6EFEC"
    inverse-primary: "#FFB95F"
  dark:
    primary: "#FFC174"
    on-primary: "#472A00"
    primary-container: "#F59E0B"
    on-primary-container: "#2A1700"
    secondary: "#F0BD82"
    on-secondary: "#472A00"
    secondary-container: "#62400F"
    on-secondary-container: "#FFEEDE"
    tertiary: "#8FD5FF"
    on-tertiary: "#00344A"
    tertiary-container: "#1ABDFF"
    on-tertiary-container: "#004966"
    error: "#FFB4AB"
    on-error: "#690005"
    error-container: "#93000A"
    on-error-container: "#FFDAD6"
    background: "#151311"
    on-background: "#FAF7F0"
    surface: "#151311"
    surface-dim: "#151311"
    surface-bright: "#3B3936"
    surface-container-lowest: "#100E0C"
    surface-container-low: "#1D1B19"
    surface-container: "#221F1C"
    surface-container-high: "#2B2723"
    surface-container-highest: "#373432"
    on-surface: "#FAF7F0"
    surface-variant: "#534434"
    on-surface-variant: "#D8C3AD"
    outline: "#A8A095"
    outline-variant: "#3B3630"
    inverse-surface: "#FAF7F0"
    inverse-on-surface: "#181614"
    inverse-primary: "#855300"
```

## Typography

**Syne** anchors the bold uppercase `BOX-OUT` masthead and display titles. **Plus Jakarta Sans** carries UI labels and descriptions, while **IBM Plex Mono** formats frame codes (`01A`), timecodes, dimensions, and file sizes with `tabular-nums` alignment.

```yaml
typography:
  display-lg:
    fontFamily: "Syne"
    fontSize: 36px
    fontWeight: 800
    lineHeight: 42px
    letterSpacing: -0.5px
  display-lg-mobile:
    fontFamily: "Syne"
    fontSize: 28px
    fontWeight: 800
    lineHeight: 34px
    letterSpacing: -0.25px
  headline-lg:
    fontFamily: "Syne"
    fontSize: 24px
    fontWeight: 700
    lineHeight: 30px
    letterSpacing: -0.25px
  headline-md:
    fontFamily: "Syne"
    fontSize: 20px
    fontWeight: 700
    lineHeight: 26px
    letterSpacing: -0.15px
  title-md:
    fontFamily: "Plus Jakarta Sans"
    fontSize: 16px
    fontWeight: 600
    lineHeight: 22px
    letterSpacing: 0px
  body-md:
    fontFamily: "Plus Jakarta Sans"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: 0px
  body-sm:
    fontFamily: "Plus Jakarta Sans"
    fontSize: 13px
    fontWeight: 400
    lineHeight: 18px
    letterSpacing: 0px
  label-lg:
    fontFamily: "IBM Plex Mono"
    fontSize: 13px
    fontWeight: 600
    lineHeight: 18px
    letterSpacing: 0.4px
  label-sm:
    fontFamily: "IBM Plex Mono"
    fontSize: 11px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0.4px
  mono-sm:
    fontFamily: "IBM Plex Mono"
    fontSize: 12px
    fontWeight: 400
    lineHeight: 16px
    letterSpacing: 0px
```

## Layout & Spacing

Desktop layouts use a max-width 1360px container with 24px horizontal page padding and a switchable 35mm filmstrip (single-line infinite scroll or continuous multi-row 4-column reel) with 16px gutters. An 8px base rhythm governs all spacing.

```yaml
spacing:
  gutter-xs: 4px
  gutter-sm: 8px
  gutter-md: 16px
  gutter-lg: 24px
  gutter-xl: 32px
  section: 40px
  page-margin: 24px
```

## Elevation & Depth

Surfaces rely on dark tonal layering (`surface` -> `surface-container-low` -> `surface-container-high`) paired with `1px` warm borders (`outline-variant`) rather than heavy drop shadows. Only the viewfinder lightbox modal and toast notifications use ambient shadow separation.

## Shapes

Filmstrip housings and photo frame cards use generous `16px` (`lg`) corners, with `12px` (`md`) rounded image viewports and buttons, `8px` (`DEFAULT`) inner checkboxes, and `9999px` (`full`) status badges.

```yaml
rounded:
  sm: 6px
  DEFAULT: 8px
  md: 12px
  lg: 16px
  full: 9999px
```

## Motion & Micro-interaction

Interactions are immediate and mechanical like a camera shutter: hover highlights and checkbox toggles land in `100ms`, while the preview lightbox and floating action bar enter in `200ms` with smooth deceleration. Scan progress uses a crisp determinate sweep without decorative looping.

```yaml
motion:
  state-change:
    duration: 100ms
    delay: 0ms
    timingFunction: ease-out
  surface-enter:
    duration: 200ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
  surface-exit:
    duration: 150ms
    delay: 0ms
    timingFunction: cubic-bezier(0.3, 0, 1, 1)
```

## Voice & Content Strategy

Copy is concise, technical, and direct. Use sentence case for headings and labels (`All photos`, `Deleted`, `Scan library`, `Move to deleted`). Pair every action with its concrete outcome and exact item count (`Move 4 to deleted`).

## Components

Component implementations live as individual HTML sticker sheet files in
`components/`. Each file contains the canonical, styled HTML components with
`<!-- COMPONENT: name -->` comment markers. Read each file before use.

- **Badge** → `@components/badge.html` — `badge-numeric`, `badge-dot`
- **Button** → `@components/button.html` — `button-primary`, `button-icon`, `button-with-icon`
- **Card** → `@components/card.html` — `card-elevated`, `card-action`, `card-interactive`, `card-interactive-2`
- **Modal** → `@components/modal.html` — `modal-standard`, `modal-alert`, `modal-drawer`
- **Tabs** → `@components/tabs.html` — `tabs-horizontal`, `tabs-with-icon`
