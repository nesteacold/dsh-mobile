# 067 — History image attachments + visible send/processing acknowledgement

Status: reported by owner after the spec 066 deploy. Two symptoms.

## Symptom 3 — attached image is invisible after sending

READ: `apps/mobile-companion/src/core/history.ts:173` states `contentText(blocks)` and its comment
literally says images are ignored: only `{type:'text'}` blocks are collected. The gateway already
forwards the attachment metadata the transcript needs: `plugins/mobile-gateway/lib/index.mjs:430-444
imagesOf()` emits `{attachmentId, mediaType, bytes, width, height, name}` for `user/message` (line 474)
and `assistant/message` (line 496) as `event.images`; history raw keeps the same blocks inside
`data.message.content[].attachment`.

So an image prompt is stored in history with EMPTY text and its images dropped → the row either
vanishes or shows no attachment, i.e. "không hiện hình đính kèm sau khi gửi".

## Symptom 4 — no ack / processing indicator after sending

READ: `app/session/[id].tsx:553` derives `phase = progressPhase({sending, outgoing, running})` and
renders the pill above the composer. `progressPhase` (line 231) returns `'sending'` while a non-terminal
outbox item exists and `'processing'` while `session.state === 'running'`. It renders `null` when the
Host has acked the prompt but the session row has not yet flipped to `running` — the exact gap the
owner sees: the optimistic bubble clears its "sending" line, the transcript has no new assistant row
yet, and the composer shows nothing at all. There is no minimum acknowledgement after a successful
`sent` receipt.

## Requirements

1. History keeps image attachments as DATA on the row (`HistoryMessage.images`), parsed from both
   measured shapes: live `event.images` and history `data.message.content[].attachment`. Purely local
   metadata only — no bytes, no data URLs, no network fetch, no attachment ids rendered as text.
   Text-less rows that carry images are kept (they are real messages).
2. The bubble renders a bounded attachment chip/thumbnail placeholder for each image with the
   filename and dimensions when known, plus a localised label when no filename. Web and native use
   the existing theme; no new dependency (no image library, no native module). A failed/missing
   image must not crash or render a broken URL.
3. After a successful prompt submission the composer shows an immediate acknowledgement state until
   the session visibly starts or the turn ends: reuse the existing `phase` pill but never let it
   collapse to `null` between `acked` and `running` (e.g. keep `processing` for a short bounded
   window keyed off the last ack, then fall back to the existing states). The label must remain
   localised (`session.sending` / `session.processingElapsed`) and clear on turn end, failure,
   cancel or session switch.
4. No gateway/plugin/contract change; no new frame. Keep all existing testIDs and a11y labels.
5. Tests: history parse of live + raw shapes, text-less image row kept, no attach id in text, phase
   never null right after ack while not yet running, clears on end/failure, i18n keys en/vi.
   Gates: typecheck, check:core, focused, full suite, e2e, scan-pii. Rebuild/deploy PWA and verify
   live at 390px.

## Scope

`apps/mobile-companion/src/core/history.ts`, `src/app-state.ts` (ack timestamp only),
`app/session/[id].tsx`, i18n keys, app tests. Reviewer pass for the ack state machine.
No commit/push without owner approval.
