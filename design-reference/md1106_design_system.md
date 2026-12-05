---
name: "MD1106 — Light Glassmorphism Engineering System"
description: "A crisp light-mode glassmorphism design system for the MD1106 Team Development Workspace, pairing pure white frosted surfaces with fresh leaf-green accents, Geist typography, and Lucide iconography."
---

## Overview

The **MD1106 Team Development Workspace** design system is built for a multi-project software engineering and browser-based IDE platform. It targets software architects, full-stack developers, and engineering leads who need high-density information clarity in a bright, airy workspace.

- **Brand Personality:** Technical, crisp, precision-engineered.
- **Design Style:** Light Glassmorphism — pure white and soft mint-alabaster foundations (`#F7FBF6`), translucent frosted white glass panels (`#FFFFFF` at 80–90% opacity with `backdrop-blur-md`), soft organic leaf-green ambient mesh accents (`#43C62E`), crisp hairline borders (`#C8DBC6`), and accessible forest-green primary actions (`#108A00`).
- **Anti-Patterns:** Never use dark mode surfaces, heavy drop shadows, or saturated full-bleed green backgrounds. Keep the interface airy, legible, and unmistakably enterprise SaaS.

## Colors

The palette pairs clean white frosted glass surfaces with fresh leaf-green accents inspired by vector glassmorphism, ensuring >= 4.5:1 WCAG AA contrast across all text and status indicators.

- **Surfaces:** `#F7FBF6` (app canvas), `#FFFFFF` (persistent sidebar & frosted glass cards), `#EEF6EA` (elevated hover/popover surface).
- **Text:** `#111D14` for primary headings and body copy; `#4B5D4F` for metadata, secondary labels, and inactive navigation.
- **Primary & Accents:** `#108A00` for high-contrast primary buttons and active text; `#43C62E` for progress bars, ambient mesh highlights, and status dots; `#E4F9DF` for active navigation pills.
- **Semantic Statuses:** Adapted for light-mode contrast—Completed (`#0E7C47`), In Progress (`#0B66C3`), Pending (`#9A5B00`), Blocked/Error (`#C92A35`), Review (`#6E38D6`), Cancelled (`#525D66`), and Urgent (`#C24E00`).

```yaml
colors:
  primary: "#0E7F00"
  on-primary: "#FFFFFF"
  primary-bright: "#43C62E"
  primary-container: "#E4F9DF"
  on-primary-container: "#065300"
  secondary: "#2E6B21"
  on-secondary: "#FFFFFF"
  surface: "#F7FBF6"
  on-surface: "#111D14"
  surface-sidebar: "#FFFFFF"
  surface-glass: "#FFFFFF"
  surface-elevated: "#EEF6EA"
  on-surface-variant: "#4B5D4F"
  outline: "#C8DBC6"
  outline-variant: "#E1EDE0"
  success: "#0E7C47"
  on-success: "#FFFFFF"
  success-container: "#E2F7EC"
  info: "#0B66C3"
  on-info: "#FFFFFF"
  info-container: "#E5F1FF"
  warning: "#9A5B00"
  on-warning: "#FFFFFF"
  warning-container: "#FFF4DE"
  error: "#C92A35"
  on-error: "#FFFFFF"
  error-container: "#FFE8EA"
  review: "#6E38D6"
  on-review: "#FFFFFF"
  review-container: "#F1EAFF"
  cancelled: "#525D66"
  on-cancelled: "#FFFFFF"
  cancelled-container: "#EDF0F2"
  urgent: "#B54800"
  on-urgent: "#FFFFFF"
  urgent-container: "#FFEDE2"
```

## Typography

**Geist** provides crisp geometric clarity for UI labels, navigation, and dense dashboard metrics, paired with **Geist Mono** for code editors, terminal output, commit hashes, task IDs (`MD-104`), and tabular timestamps.

Icons: Lucide

```yaml
typography:
  display-md:
    fontFamily: "Geist"
    fontSize: 36px
    fontWeight: 600
    lineHeight: 44px
    letterSpacing: -0.75px
  display-md-mobile:
    fontFamily: "Geist"
    fontSize: 28px
    fontWeight: 600
    lineHeight: 36px
    letterSpacing: -0.5px
  headline-lg:
    fontFamily: "Geist"
    fontSize: 24px
    fontWeight: 600
    lineHeight: 32px
    letterSpacing: -0.4px
  headline-md:
    fontFamily: "Geist"
    fontSize: 18px
    fontWeight: 600
    lineHeight: 26px
    letterSpacing: -0.2px
  title-md:
    fontFamily: "Geist"
    fontSize: 15px
    fontWeight: 600
    lineHeight: 22px
    letterSpacing: -0.1px
  body-md:
    fontFamily: "Geist"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: 0px
  body-sm:
    fontFamily: "Geist"
    fontSize: 13px
    fontWeight: 400
    lineHeight: 18px
    letterSpacing: 0px
  label-lg:
    fontFamily: "Geist"
    fontSize: 13px
    fontWeight: 500
    lineHeight: 18px
    letterSpacing: 0px
  label-md:
    fontFamily: "Geist"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0.1px
  label-sm:
    fontFamily: "Geist"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0.1px
  mono-md:
    fontFamily: "Geist Mono"
    fontSize: 13px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: 0px
  mono-sm:
    fontFamily: "Geist Mono"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0px
```

## Layout & Spacing

The workspace uses a **Fluid Application Shell** built on a 4px/8px grid.
- **Desktop (`>=1280px`, primary target `1440px`):** Persistent collapsible 240px left sidebar, 56px top navigation bar, and fluid main content area with 24px outer padding and 16px/24px grid gutters.
- **Tablet (`768px–1279px`):** Collapsible rail or slide-over drawer sidebar, 2-column metric and project grids.
- **Mobile (`<768px`):** Top compact header with drawer trigger, single-column stacked cards, and an informative mobile view for the Code Workspace.

```yaml
spacing:
  gutter-xs: 4px
  gutter-sm: 8px
  gutter-md: 12px
  gutter-lg: 16px
  gutter-xl: 24px
  section: 32px
  page-margin: 24px
```

## Elevation & Depth

Hierarchy is established through **frosted white glass layering, soft leaf-green ambient washes, and crisp hairline borders**:
- Base canvas sits at `#F7FBF6` with subtle radial `#43C62E` ambient gradients at low opacity (`0.08`) behind glass panels.
- Persistent navigation (`#FFFFFF`) separates from the canvas via a 1px `#C8DBC6` border.
- Cards, modals, and drawers use `surface-glass` (`#FFFFFF`) at 80–90% opacity with `backdrop-blur-md`, a 1px `outline` (`#C8DBC6`) border, and soft diffused elevation.

## Shapes

Crisp, modern corner radii keep dense developer interfaces structured:
- Inputs, small badges, and buttons: `6px` (`DEFAULT`) or `8px` (`md`).
- Glass cards, Kanban columns, and IDE panels: `12px` (`lg`).
- Modals and drawers: `16px` (`xl`).
- Status dots and user avatars: `9999px` (`full`).

```yaml
rounded:
  sm: 4px
  DEFAULT: 6px
  md: 8px
  lg: 12px
  xl: 16px
  full: 9999px
```

## Motion & Micro-interaction

Interactions are crisp and immediate. Hover states, tab switches, and button presses resolve in `120ms` with `ease-out`. Drawers, command palettes (`Ctrl+K`), and modals enter over `200ms` using deceleration easing. Respect `prefers-reduced-motion` and animate only `transform`, `opacity`, and color.

```yaml
motion:
  state-change:
    duration: 120ms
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

- **Tone:** Direct, technical, and concise. Avoid marketing fluff or buzzwords.
- **Capitalisation:** Sentence case for headings, descriptions, and empty states; Title Case for navigation items and proper nouns (e.g., `Code Workspace`, `Pull Requests`).
- **Terminology:** Use `Workspace`, `Project`, `Task`, `Issue`, `Repository`, `Pull Request`, `Branch`, and `Deployment` consistently.
- **Action Labels:** Use clear verb phrases (`Create Project`, `Open Code Workspace`, `Merge Pull Request`, `Invite Member`).
- **Numbers & Dates:** Use `tabular-nums` (`Geist Mono` or `tabular-nums` utility) for task counts, percentages, commit hashes, and timestamps.

## Do's and Don'ts

- **Do** keep the exact same collapsible left sidebar and top navigation bar across every authenticated workspace screen.
- **Do** use light frosted glass surfaces (`bg-surface-glass/85 backdrop-blur-md`) over subtle `#43C62E` ambient gradients—never dark mode.
- **Do** pair every status color with a clear text label or Lucide icon so color is never the sole indicator.
- **Don't** flood entire cards or sidebars with solid green backgrounds.
- **Don't** sacrifice text contrast on translucent glass panels; always pair `surface-glass` with `on-surface` (`#111D14`) or `on-surface-variant` (`#4B5D4F`).

## Components

The Component Kit contains the canonical HTML structure for every reusable element:

- [Button](components/button.html)
- [Typography](components/typography.html)
- [Card](components/card.html)
- [Badge](components/badge.html)
- [Table](components/table.html)
