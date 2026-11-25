# 064 — Sub-agent and model-change rows are not owner bubbles

Status: specified; coder DeepSeek route. Owner reported again that a sub-agent brief and the
`[model changed: …]` notice appear as the owner's purple bubbles in the PWA session. Root cause from
DSH rc.5 source and gateway mapping: both are `user/message` events. Model-change has
`source.kind = 'model-selection'`; a sub-agent brief has `source.kind = 'user'` but no `rpcId`, whereas
an owner prompt through RPC has `requestId`. `coerceHistoryEvent` currently ignores both fields.

## Requirements

1. Pure `apps/mobile-companion/src/core/history.ts` mapping only. No UI colour/style hack, no gateway or
   contract change.
2. Read source metadata from BOTH measured shapes:
   - live wire: `event.source` string and `event.requestId` string;
   - history raw: `event.data.source.kind` and `event.data.source.rpcId`.
3. For `user/message`:
   - keep contract `{role,text}` rows unchanged;
   - keep existing `HOST_INJECTED_MARKERS` drop and `isSubagentCompletionNotice` -> system behaviour;
   - map `source.kind` non-`user` (notably `model-selection`, `subagent-settled`, `agent-message`,
     `team-message`, `runtime-context`, `action-cards`, `plan-mode`, `schedule`, `goal`, `webhook`,
     `compact-checkpoint`, `user-approval`) to `system` or `other`, never `user`;
   - map `source.kind === 'user'` with NO `requestId`/`rpcId` to `system` (sub-agent brief). An owner
     RPC prompt with `requestId` stays `user`. Preserve text for audit via the muted ToolRow path.
4. Do not map tool/system/assistant rows differently. Do not hide the real owner's prompt from any path.
5. Tests: pure cases for live `source:'model-selection'`, history `data.source:{kind:'model-selection'}`,
   live `source:'user'` without requestId, history `data.source:{kind:'user'}` without rpcId, real RPC
   prompt with requestId/rpcId stays user, existing completion notice and host markers unchanged.
6. Gates: typecheck, check:core, focused history tests, full suite, scan-pii. Rebuild/deploy PWA and
   verify at 390px: the two reported texts render as muted system rows, not purple owner bubbles.
   No native build/store upload.

## Scope

`apps/mobile-companion/src/core/history.ts`, app tests/spec. No plugin/gateway/contract change.
No commit/push unless separately requested.
