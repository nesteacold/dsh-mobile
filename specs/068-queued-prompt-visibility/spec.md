# 068 — Show Host-queued prompts ("tin nhắn đang chờ")

Status: MEASURED gap. Owner cannot see that a prompt is waiting on the Host while a turn runs.

## Measured

The gateway forwards pending prompts as session metadata frames, and the phone has no consumer:

- `plugins/mobile-gateway/lib/index.mjs:6123-6146 queueItemsFromInbox()` converts the DSH inbox
  projection into `{id, placement:'queued'|'steering'|'context', rpcId?, message:{id, content, textParts?}}`;
- `:6148-6160 installSessionQueueBaseline()` broadcasts `{kind:'session-queues', queues:{<sessionId>:[items]}}`
  on the control connection; `:6162-6171 installSessionQueue()` broadcasts
  `{kind:'session-queue', sessionId, items}` per change;
- gateway tests already assert those frames (`plugins/mobile-gateway/test/gateway.test.mjs:874-875,1107-1127`).

READ: `apps/mobile-companion/src/core/client.ts:1273-1286` decodes only projection frames; `session-queues`
and `session-queue` fall into the `default` branch and are dropped. `grep` over `apps/mobile-companion/src`
and `app/` for `session-queues`/`session-queue` returns nothing. So the phone can queue prompts
(the outbox shows its own bubble) but never shows the Host-side waiting list, and never removes an
item once the Host starts or cancels it.

## Requirements

1. Decode both frames in `client.ts` (`session-queues` baseline, `session-queue` per-session update)
   into a new controller-owned map, emitted as a normal `queue` push. Malformed frames are ignored
   (additive protocol), never thrown.
2. `AppStateSnapshot` exposes only the OPEN session's queued items: `queued: {id, placement,
   text, hasQuote}[]`, trimmed to text parts (no raw content blocks, no attachment bytes), bounded
   length; other sessions' queues are not shipped to the screen.
3. The session screen renders a distinct "Đang chờ" section above the composer (not as a user
   bubble in the transcript): ordered rows, one line each, disabled/read-only (no edit/steer/remove
   in this spec), with a localised label and per-row placement label for `steering`/`context`.
   Hides entirely when empty; clears on session switch, disconnect and turn end.
4. Our own outbox bubble keeps its current behaviour; a prompt that is both locally queued and
   Host-listed must not render twice as two identical rows (match by rpcId when the inbound item
   carries one, else by text+order for this session only).
5. No gateway, contract or scope change; no new frame. Keep existing testIDs/a11y.
6. Tests: frame decode for both kinds, malformed ignored, only open session exposed, render hides
   when empty, dedupe against the local outbox, no raw content/bytes leak, en/vi keys.
   Gates: typecheck, check:core, focused, full suite, e2e, scan-pii; PWA rebuild/deploy + live check.

## Scope

`apps/mobile-companion/src/core/client.ts`, `src/app-state.ts`, `app/session/[id].tsx`,
`i18n/index.ts`, app tests. Reviewer pass (new wire frame handling).
No commit/push without owner approval.
