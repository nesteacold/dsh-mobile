# 071 — PWA shows a pending question as a popup (like desktop)

Status: owner report. A Host `user-questions/request` never appears on the PWA.

## Measured (READ)

1. `app-state.ts openSession()` calls `syncOpenApprovals()` but NOT `syncOpenQuestions()`.
   `openQuestions` is only refreshed when a `question-requested` frame arrives, or on close/forget.
   So a question that arrived while another session was open (or during replay before this session
   was opened) stays invisible even after the affected session is opened. The store
   (`QuestionCards.forSession`) already holds it.
2. `app/session/[id].tsx` renders the cards INSIDE the transcript `ScrollView`, before the messages,
   so in a long session the card is scrolled out of view; there is no overlay/modal. Desktop presents
   the question as a modal dialog over the conversation.
3. Gateway side is correct: `question-requested` is broadcast to devices holding `approval:respond`
   that may see the session (index.mjs:2360-2391), and replayed on subscribe.

## Requirements

1. Controller: `openSession()` refreshes questions exactly like approvals
   (`syncOpenQuestions()`), and `syncOpenQuestions()` stays the single mapping from store to
   snapshot. A question for session A appears when A is opened; it never leaks into session B.
2. UI: a pending question is a POPUP over the conversation, not inline in the transcript — a modal
   overlay (scrim + card) rendered outside the `ScrollView`, above the composer, so scroll position
   cannot hide it.
3. Multiple pending questions: oldest first with a visible counter ("1 of N"); answering or skipping
   advances to the next; when none remain the overlay disappears with no empty-card flash. A busy
   card still disables its buttons.
4. Keep every existing testID (`question-card-*`, `question-option-*`) and a11y roles; add stable
   testIDs for the overlay and counter. Keyboard/safe-area safe on iOS PWA.
5. No gateway/contract/scope change; `decideQuestion` stays the only answering path.
6. Tests: openSession sync for a question that arrived earlier, no cross-session leak, overlay
   outside the ScrollView, counter/advance pure logic, empty state hides overlay, en/vi counter copy.
   Gates: typecheck, check:core, focused, full, e2e, scan-pii; PWA rebuild/deploy. Reviewer pass
   (approval:respond interaction).

## Scope

`apps/mobile-companion/src/app-state.ts`, `app/session/[id].tsx`, `i18n/index.ts`, app tests.
No commit/push without owner approval.
