# 058 — Two-row web session header

Status: specified; coder DeepSeek route. Owner reports the current PWA header still looks like text is
pressed under the action buttons: the subline (`host · Idle · preset`) shares the same horizontal band as
the ring/shield/more buttons. Prior fixes only clipped the row and removed the permission chip; the
layout is still too tight at phone width.

## Requirements

1. Web/PWA only. Native header from spec 055 stays unchanged.
2. Change the web header to two explicit rows inside the same opaque header:
   - row 1: back button, session title, and the three action buttons (`session-context-ring`,
     `session-permission-picker`, `session-more`);
   - row 2: metadata (`Monitor` icon, host name, status pill, agent preset) spanning the available width
     below row 1, with no action buttons in that row.
3. Keep every testID, accessibility label, hit size and behaviour. The shield still opens the same
   permission sheet; the context ring and more menu still work. No permission/gateway/wire change.
4. Row 2 is a clipped one-line flex row: `minWidth: 0`, `overflow: 'hidden'`. Host and agent preset
   may truncate with ellipsis; the status pill stays intact. No metadata may render under an action
   button.
5. Keep `onLayout` measurement into `headerMeasured`; transcript and pinned panel must use the new
   measured header height so no content hides behind it. Keep opaque dark web chrome/composer.
6. Tests: source/pure-layout assertions for two rows, row membership (actions only in row 1, metadata
   only in row 2), clipped metadata, unchanged IDs/labels/behaviour and native path unchanged.
7. Gates: app typecheck, check:core, focused tests, full suite, scan-pii. Rebuild/deploy PWA and verify
   at 390px with live data (host/status/preset visible, no overlap with actions, shield opens sheet).
   No native build/store upload.

## Scope

`apps/mobile-companion/app/session/[id].tsx` plus app tests/specs. No plugin/gateway/contract change.
No commit/push unless separately requested.

## Amendment A (owner-observed 2026-11-20): vertical breathing room

Live measurement showed row 2 starting exactly at the action row's bottom (`gap = 0`). To avoid the
“pressed together” look the owner reported, the web metadata row must have an explicit positive
vertical gap from row 1 (at least 4 CSS px). The gap belongs to row 2 only; native stays unchanged.

