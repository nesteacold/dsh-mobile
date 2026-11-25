# 070 — Web header metadata row: aligned groups, readable spacing

Status: owner report (IMG_3183). The second header row reads
`Computer · ● Idle · Agent: standard` with the status dot/word and the agent label visually
misaligned and bunched together.

## Measured (live PWA, 390 CSS px)

- `[data-testid="session-header-metadata"]` computed `gap: 4px`, `align-items: center`.
- The host icon sits in a fixed 48px rail at x=12..60; the host text starts at x=64 (only 4px after
  the rail). All separators are bare `·` Text nodes sharing that same 4px gap, and the status pill
  adds its own `gap: 2px` between dot and word. Three groups therefore run together.
- The status dot is an 8px View with no height/alignment box of its own, so it is centred by line box
  only; next to 16px caption text it reads high, especially at 2x.
- `Agent: standard` is a separate text node with the same cramped 4px gap, so it visually merges with
  the status word.

## Requirements

1. Web only. Native header (spec 055) keeps its exact inline metadata layout.
2. Group the row into three semantic groups: host (icon + label), status (dot + word), agent
   (dot separator + label). Each group is its own flex container with `alignItems:'center'`,
   a common row height (>= 20px), and `alignSelf:'center'`.
3. Spacing scale: at least 8px between groups, and the `·` separators become their own
   non-shrinking separators with equal padding on both sides (no double-gap). Result must read as
   `🖥 Computer   ·   ● Idle   ·   Agent: standard` with visible breathing room.
4. Vertical alignment: the status dot gets a fixed 8x8 box with `alignSelf:'center'` (no baseline
   drift); all words use the same captionSmall line height and centre, so host/status/agent centres
   are within 1px of each other at 390px and at 1170px-wide desktop.
5. Never overflow: host truncates first (`flexShrink:1`), agent truncates next, status never shrinks;
   no horizontal scroll, no clipped text, row stays one line.
6. Keep testIDs (`session-header-metadata`, `session-header-host`, `session-agent-preset`) and
   accessibility labels; add a stable testID for the status group and separators if useful.
7. Tests: source/pure assertions for web-only grouping, group gap >= 8, dot box 8x8 centred,
   host/agent shrink order, native unchanged. Gates: typecheck, check:core, focused, full, e2e,
   scan-pii; PWA rebuild/deploy + live geometry measurement proving cy equality <= 1px.

## Scope

`apps/mobile-companion/app/session/[id].tsx`, `src/ui/conversation/SessionStatusPill.tsx`,
`i18n/index.ts` only if a label is needed, app tests. No gateway/contract/native build.
No commit/push without owner approval.

## Amendment A — status word must be readable on the fixed dark web header

MEASURED after the first deploy (390px live screenshot): groups are now aligned (`cy=62` for host,
separators, status and agent) but the status WORD is invisible — only the coloured dot renders.
`SessionStatusPill` plain branch uses `theme.colors.text`/`textMuted` (light-scheme values) while the
web header is the fixed dark `chrome` palette, so "Running"/"Idle" is dark-on-dark.

Requirement: on `plain` + `centeredDot` (web header) the word must use the fixed chrome palette
(`chrome.text` when running, `chrome.textMuted` otherwise) passed explicitly from the screen; never
the light theme tokens. Dot colours stay the existing success/idle tokens. Keep the a11y label, the
8x8 dot box and the existing geometry. Add a test that the web header passes a chrome colour and the
pill does not read `theme.colors.text` on that path; verify live contrast (word visible, agent group
still aligned) at 390px.
