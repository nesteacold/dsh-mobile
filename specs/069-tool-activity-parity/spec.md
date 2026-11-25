# 069 — Tool activity rows show what happened, like DSH desktop

Status: owner request. PWA collapses tool traffic into opaque "N steps" cards that say nothing
about what the agent did; desktop Trajectory names each call ("Grep · images\attachment|image",
"Read · plugins/mobile-gateway/lib/index.mjs").

## Measured (READ)

- `src/ui/conversation/ToolGroup.tsx:26,36` renders a run as ONE pill labelled
  `session.toolsCollapsed` = "{count} steps" / "{count} bước" ([i18n/index.ts:769,1188]) and only
  expands on tap into rows that still show the role word only (`labelFor` → "Tool"/"Công cụ").
- `ToolRow.tsx:30-37` shows the role word plus the first line of `message.text`.
- `history.ts` builds a tool row as `"<name> <argumentSummary>"` for `tool/call`
  (`:396-399`) and the output preview for `tool/result` — so the data needed is already present, but
  it is hidden behind the collapsed count and labelled with the role, not the tool name.
- Desktop shows name + subject per call (Trajectory tab), not a count-only pill.

## Requirements

1. Web behaviour change (native may share it — same renderer; no native pixel regression beyond
   this list). A collapsed run must show WHAT happened, not only how many: e.g. `Grep · images`
   / `Read · index.mjs`, with the row count only as a trailing secondary marker when > 1.
   Prefer a stable icon/verb + short subject parsed from the existing `tool/call` text
   (`"<name> <args>"`); never invent a subject when the text has none.
2. The collapsed group keeps tap-to-expand (existing behaviour) and reveals the individual calls
   with the same verb/subject format plus their own one-line detail; single rows use the same
   format (no "Tool" role word as the primary label).
3. Keep it bounded and honest: first line only, max ~80 chars for the subject, no arguments dump,
   no exit codes invented, no new frame/dependency. `tool/result` rows keep their result meaning
   (e.g. `Result` + preview) instead of masquerading as a call.
4. Existing testIDs/a11y: keep a stable label for the group; localised strings en/vi for the
   verbs/fallbacks that are not raw tool names.
5. Tests: pure parsing of `"<name> <args>"` into verb+subject (Grep `pattern` → path-ish subject,
   Read path, Bash command, unknown/short/empty), collapse summary shows verb+subject + count,
   result vs call distinction, expansion preserves order, i18n keys en/vi, no secrets (no token,
   no OTP, no full arguments) in labels. Gates: typecheck, check:core, focused, full, e2e,
   scan-pii; PWA rebuild/deploy + live screenshot.

## Scope

`apps/mobile-companion/src/ui/conversation/` (ToolGroup, ToolRow, new pure helper),
`i18n/index.ts`, app tests. No gateway/contract/native-module change.
No commit/push without owner approval.
