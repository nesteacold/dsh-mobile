# 056 — Web session header: subline must not run under controls

Status: specified; coder DeepSeek route. Owner corrected 2026-11-20: the previous screenshot was the
PWA/web header, not native. Spec 048/049 made that header opaque and readable but did not constrain the
subline's horizontal flex. On a phone-width PWA the host URL, status and agent preset run into the
permission chip (`session-permission-chip`) inside the same subline, so text and the chip overlap.

## Requirements

1. Web only for the layout correction. Native changes from spec 055 stay as they are; nothing there is
   reverted.
2. Keep all header controls and test IDs: `session-title`, `session-agent-preset`,
   `session-permission-chip`, `session-context-ring`, `session-permission-picker`, `session-more`.
   The permission chip remains a real control on web and still opens the same sheet.
3. The subline is a clipped flex row: `overflow: 'hidden'`, `minWidth: 0`. Every growable child
   (host text, agent preset) stays one line with `minWidth: 0`, `flexShrink: 1`, `ellipsizeMode: 'tail'`.
   Fixed children (icon, separators, status pill, permission chip) must not overlap earlier text; give
   the chip `flexShrink: 0` and a bounded width so it is fully visible, and let the flexible texts give
   up space first.
4. The right action block stays non-shrinking. The flexible title block stays `flex: 1`, `minWidth: 0`.
   `headerMeasured`/`onLayout`, opaque dark web chrome and composer remain unchanged.
5. Tests: source/pure-layout assertions for clipped web subline, non-shrinking chip/action block,
   growable text minWidth/ellipsis, unchanged IDs and web chrome. No logic, wire, permission read/write
   or scope change.
6. Gates: app typecheck, check:core, focused tests, full unit suite, scan-pii. Rebuild/deploy PWA and
   verify the rendered header in a phone-width CDP viewport. No native binary build/store upload.

## Scope

`apps/mobile-companion/app/session/[id].tsx` plus app tests. No plugin/gateway/contract change.
No commit/push unless separately requested.
