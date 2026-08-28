---
name: DXPwise
description: Cited answers for DXP work — a review-queue interface where every record lands with its receipts.
colors:
  paper: "#fafbf9"
  surface: "#ffffff"
  band: "#eef2ee"
  band-deep: "#e3eae4"
  hairline: "#d9e1da"
  control-border: "#7d8b83"
  ink: "#1c2321"
  ink-muted: "#55635c"
  verification-green: "#177245"
  grade-amber: "#8a5c00"
  grade-red: "#a13a3a"
  green-wash: "rgba(23, 114, 69, 0.08)"
typography:
  display:
    fontFamily: "Overpass, Segoe UI, system-ui, sans-serif"
    fontSize: "clamp(3.25rem, 6.8vw, 5.75rem)"
    fontWeight: 700
    lineHeight: 0.96
    letterSpacing: "-0.038em"
  displayMobile:
    fontFamily: "Overpass, Segoe UI, system-ui, sans-serif"
    fontSize: "clamp(2.75rem, 14vw, 4rem)"
    fontWeight: 700
    lineHeight: 0.96
    letterSpacing: "-0.038em"
  section:
    fontFamily: "Overpass, Segoe UI, system-ui, sans-serif"
    fontSize: "clamp(2.25rem, 4vw, 3.75rem)"
    fontWeight: 700
    lineHeight: 1.02
    letterSpacing: "-0.035em"
  sectionCompact:
    fontFamily: "Overpass, Segoe UI, system-ui, sans-serif"
    fontSize: "clamp(2rem, 3.6vw, 3.25rem)"
    fontWeight: 700
    lineHeight: 1.02
    letterSpacing: "-0.035em"
  intro:
    fontFamily: "Overpass, Segoe UI, system-ui, sans-serif"
    fontSize: "2rem"
    fontWeight: 700
    letterSpacing: "-0.02em"
  page:
    fontFamily: "Overpass, Segoe UI, system-ui, sans-serif"
    fontSize: "1.5rem"
    fontWeight: 700
    letterSpacing: "-0.015em"
  heading:
    fontFamily: "Overpass, Segoe UI, system-ui, sans-serif"
    fontSize: "1.0625rem"
    fontWeight: 700
  wordmark:
    fontFamily: "Overpass, Segoe UI, system-ui, sans-serif"
    fontSize: "1.0625rem"
    fontWeight: 700
    letterSpacing: "-0.01em"
  title:
    fontFamily: "Overpass, Segoe UI, system-ui, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 400
    lineHeight: 1.45
  body:
    fontFamily: "Overpass, Segoe UI, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.45
  meta:
    fontFamily: "Overpass Mono, ui-monospace, SFMono-Regular, Menlo, monospace"
    fontSize: "0.8125rem"
    fontWeight: 400
  stamp:
    fontFamily: "Overpass Mono, ui-monospace, monospace"
    fontSize: "0.6875rem"
    fontWeight: 500
    letterSpacing: "0.08em"
rounded:
  sm: "3px"
  md: "4px"
  pill: "999px"
spacing:
  xs: "0.5rem"
  sm: "0.65rem"
  md: "0.75rem"
  lg: "0.9rem"
  xl: "1.25rem"
components:
  search-input:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    padding: "0.45rem 0.75rem"
  filter-select:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    padding: "0.4rem 1.7rem 0.4rem 0.65rem"
  ref-chip:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.sm}"
    padding: "0.05rem 0.4rem"
  ref-chip-work:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink-muted}"
    rounded: "{rounded.sm}"
    padding: "0.05rem 0.4rem"
  stamp-high:
    backgroundColor: "transparent"
    textColor: "{colors.verification-green}"
    rounded: "{rounded.sm}"
    padding: "0.06rem 0.34rem"
  stamp-medium:
    backgroundColor: "transparent"
    textColor: "{colors.grade-amber}"
    rounded: "{rounded.sm}"
    padding: "0.06rem 0.34rem"
  stamp-low:
    backgroundColor: "transparent"
    textColor: "{colors.grade-red}"
    rounded: "{rounded.sm}"
    padding: "0.06rem 0.34rem"
  example-chip:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.pill}"
    padding: "0.32rem 0.85rem"
---

# Design System: DXPwise

## Overview

**Creative North Star: "The Merged Review"**

DXPwise's web surface is a code-review queue for knowledge: every answer lands like a reviewed changeset, with its receipts in the gutter — record ID, exact version track, confidence grade, and `as_of` date on identical columns, every time. The aesthetic philosophy is precise and calm: flat hairline-ruled rows on green-tinted review paper, one accent reserved for what is verified, and zero decoration that does not encode state. The visual anti-reference is the generic AI-search dashboard — centered logo, rounded hero input, feature cards; none of that grammar appears here.

**Key Characteristics:**

- Queue-of-rows topology, never card grids; identical metadata columns per row (end-label discipline).
- Provenance is always visible; a row without receipts is a defect, not a style choice.
- Depth comes from one inset hairline ring and tonal banding — never shadows.
- Mono type confined to data (IDs, dates, counts, paths); UI prose stays in the sans.

## Colors

A restrained paper-and-ink palette where a single verification green carries all affirmative state, and amber/red exist only as confidence grades.

### Primary

- **Verification Green** (#177245): cited/active state — active tab underline, KB ref, source links, focus rings, selection ring. Its rarity is the point; it never fills fields.

### Secondary

- **Grade Amber** (#8a5c00): `medium` confidence stamps only, always with a dotted border.
- **Grade Red** (#a13a3a): `low` confidence stamps only, always with a diagonal hatch wash.

### Neutral

- **Review Paper** (#fafbf9): page ground.
- **Surface White** (#ffffff): inputs, chips, open rows.
- **Band** (#eef2ee): query bar, hover rows, skeleton.
- **Band Deep** (#e3eae4): scrollbar thumb, skeleton fill.
- **Hairline** (#d9e1da): all rules and chip borders.
- **Control Border** (#7d8b83): form fields and actionable secondary controls; strong enough to identify a control boundary on paper.
- **Ink** (#1c2321): primary text, green-gray tinted, never pure black.
- **Ink Muted** (#55635c): secondary text tinted from the ink hue — gray is never used raw.

### Named Rules

**The One Accent Rule.** Verification green marks verified, cited, or active — nothing else. Amber and red appear only on confidence stamps.
**The Hatch Rule.** Color never carries state alone: `medium` stamps dot their border, `low` stamps carry a diagonal hatch wash.
**The Tinted Ink Rule.** Secondary text derives from the ink hue (#55635c); raw gray on paper is a defect.

## Typography

**Display/Body Font:** Overpass (fallback: Segoe UI, system-ui, sans-serif)
**Data Font:** Overpass Mono (fallback: ui-monospace, Menlo, monospace)

**Character:** One engineered signage grotesque carries everything; mono is reserved for measurement. Hierarchy is built from weight and size steps inside a tight ramp, never from a second family.

### Hierarchy

- **Display** (700, fluid 3.25–5.75rem; 2.75–4rem on phones): landing-page hero statements only.
- **Section** (700, fluid 2–3.75rem): major landing-page section claims.
- **Intro** (700, 2rem): focused authentication and onboarding introductions.
- **Page** (700, 1.5rem): primary headings on authenticated operating surfaces.
- **Heading** (700, 1.0625rem): state titles and panel section headings.
- **Wordmark** (700, 1.0625rem): product name only; the green period is part of the mark.
- **Title** (400, 0.9375rem): result titles, controls, compact actions, and support copy.
- **Body** (400, 1rem, 1.45): search input, summaries capped at 68ch.
- **Meta** (400, 0.8125rem, tabular where measured): IDs, dates, counts, source paths, hints, and supporting labels.
- **Stamp** (500, 0.6875rem, 0.08em tracking, uppercase): confidence grades, compact statuses, and terse queue labels.

### Named Rules

**The Data-Mono Rule.** Overpass Mono renders record IDs, version tracks, dates, counts, URLs, and keycaps — never buttons, headings, or prose.

## Layout

Single-column queue under a full-width query bar. The query bar wraps: filter selects left, search input flexing center (min 12rem), hit count right-aligned. Result rows run one identical six-column grid — `3ch gutter | stamp | ref chip | title (1fr) | branch chips | ringed date` — so the eye scans columns, not rows. Below 880px the grid re-areas to two lines (title + stamp, then branch + date) and ref chips drop. Spacing rhythm sits on an 8px scale (0.5–1.25rem); the footer hints bar mirrors the top bar's hairline rule.

## Elevation & Depth

The system is flat. Depth is tonal and linear: band/surface layering, hairline rules, and exactly one depth device — a 1px inset verification-green ring on the open row (`box-shadow: inset 0 0 0 1px`). No drop shadows anywhere; keycaps suggest depth with a 2px bottom border, not a shadow.

### Named Rules

**The Hairline Selection Rule.** Selection and expansion are marked by the inset 1px accent ring on a white surface — never filled blocks, never side stripes.

## Shapes

Small radii, hairline borders: 3px for chips and stamps, 4px for inputs and selects, full pill only for `as_of` dates and example chips. Borders are 1px solid hairline; dashed variants mean "work-layer" (chips) or "absent value" (unknown date, unknown confidence).

## Components

- **Query bar**: four labeled selects + search input + count; selects draw a drawn chevron (SVG data-URI), disabled state at 0.55 opacity when dependent (version needs platform).
- **Result row**: button head with `aria-expanded`, grid columns per Layout; hover = band; open = surface + inset ring.
- **Expansion**: grid-template-rows 0fr→1fr over 200ms `cubic-bezier(0.16,1,0.3,1)`; inner content stays mounted, `inert` when closed.
- **Stamps**: bordered mono chips; HIGH plain green, MED dotted amber, LOW hatched red, unknown dashed muted.
- **Source list**: numbered `[n] host/path` mono links, green, underline offset 3px, break-all.
- **Empty state**: centered statement that coverage is honest, plus example-query pill chips.
- **Skeletons**: band-deep blocks pulsing 1.2s, shaped exactly like the row grid.
- **Keyboard**: `/` focuses search, `j`/`k` traverse rows, `Enter` toggles, `Esc` collapses; hints rendered in a kbd vocabulary (1px hairline, 2px bottom edge).

## Authenticated Surfaces

- **Clerk** inherits the paper, ink, Overpass, 4px control radius, verification-green action, and flat hairline vocabulary. Clerk cards never introduce shadows.
- **Buttons** use one hierarchy: green primary only for an available action, strong neutral borders for secondary actions, and red only for destructive actions. Disabled primary actions return to a neutral band.
- **Provider readiness** stays visible in Ask and Settings. Connected is verification green; unavailable and setup-required states remain neutral and name the administrator recovery path.
- **Chat state** uses tonal bands and hairlines. Active threads use the same 1px inset selection ring as expanded search rows, never a side stripe.
- **Touch controls** reach a 44px minimum target at phone widths. Form fields use the stronger control-border token, while non-interactive dividers keep the quieter hairline.
- **Focus** uses a 2px verification-green outline so keyboard location remains visible against both paper and band surfaces.

## Do's and Don'ts

- **Do** keep the six-column receipt grid identical on every row — the columns are the brand.
- **Do** show the version track whenever a platform is named (`umbraco/13-lts`, never "Umbraco").
- **Don't** introduce cards, card grids, or nested containers; the queue is the surface.
- **Don't** use accent green for decoration, hover, or inactive chrome.
- **Don't** set UI copy in mono or add eyebrow/kicker labels above headings.
- **Don't** state coverage the KB lacks; empty results say "no records cover this" and stop.
