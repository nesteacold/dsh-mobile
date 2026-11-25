# 055 — Native session header: keep text clear of the action buttons

Status: specified; implementation by coder (DeepSeek route). Owner reported 2026-11-20 that on the
native iOS/Android app the session header text and the right-side buttons overlap. Earlier spec 048/049
fixed the WEB header only (`isWeb` opaque chrome); the native header still uses the floating translucent
layout and the old crowded subline.

## Requirements

1. Native only. Web header/composer layout, fixed dark palette and test IDs stay exactly as they are.
2. Reserve the right-side action row (`session-context-ring`, `session-permission-picker`, `session-more`)
   as a non-shrinking block. The title block takes the remaining width with `minWidth: 0` and clips
   overflow; action buttons keep their existing hit size and accessibility labels.
3. Native subline priority: host name and session status first; agent preset may truncate with an
   ellipsis. The projected permission chip is redundant with the dedicated shield button on native, so
   hide it there but keep the shield button and its sheet behaviour. Web keeps the chip.
4. Every native subline text that can grow must be one line, `minWidth: 0`, `flexShrink: 1`; separators
   and the status pill must not push the action row. No text may render under a button.
5. Keep the header's measured-height behaviour (`onLayout` -> `headerMeasured`) so the transcript and
   pinned panel still clear it.
6. Tests: source/pure-layout assertions for native-only chip suppression, reserved action block,
   clipped flexible title/subline, unchanged web path, and unchanged button test IDs/labels. Run
   app typecheck, check:core, focused tests and the full app unit suite. Native binary build/store
   upload is NOT authorized in this slice.

## Scope

`apps/mobile-companion/app/session/[id].tsx` plus app tests/spec only. No gateway, plugin or contract
change. No commit/push unless separately requested.

## Acceptance

On a narrow native device the title stays on one line, the subline truncates before the action block,
and all three right-side controls are fully visible without covering text. Web screenshots remain
unchanged. Report source gates as measured; live native rendering remains to be confirmed by owner.
