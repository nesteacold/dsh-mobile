# 072 — Sticky latest question above the transcript

Status: owner request 2026-11-23. Owner likes the strip that keeps their most recent question
visible at the top of the conversation and wants it as a standing feature: “freeze câu hỏi gần nhất
lên top … giúp tôi biết nhanh lần trao đổi gần nhất là gì”.

Survey before building (measured, 2026-11-23): the curated list `awesome-dsh-plugin` (12 766
entries), the npm `dsh-plugin` keyword index and GitHub repository search were searched for a
standalone “pin the last question” plugin. Nothing standalone exists. Two packaged candidates carry
it as one feature of a larger suite — `xfpuls/dsh-usage-suite` (1 star, last push 2026-10-06, empty
`engines.dsh`, declares the module `@deepseek-ai/dsh-client-ui-slots`, which does not exist in the
installed 0.2.2-rc.5) and `Raylen-berry/dsh-cache-control` (1.16.20, four unrelated feature groups,
the pin is off by default). Both are rejected: this repo builds its own plugin instead.

## Requirements

1. A single chip in the conversation session header (`conversation.session.header.utilities`,
   registration id `dsh-ext-sticky-question`, order 6) shows the latest user turn as
   `📌 Lượt N · <question>`, where `<question>` is the flattened prompt text, clipped with CSS
   ellipsis; the full prompt is the `title`/`aria-label` of the button.
2. The chip is always visible while a session has at least one user turn — the session header is
   `flex: none` and never scrolls, so no measuring, no `position: fixed`, no overlay that covers a
   row of transcript text.
3. Clicking the chip scrolls the transcript to the first row of that turn
   (`[data-chat-turn="N"]` inside the `[data-conversation-scroll]` that owns the chip,
   `block: 'start'`), honouring `prefers-reduced-motion`. The owning container is resolved from the
   chip's own ancestor chain first, so an embedded or split transcript elsewhere on the page is
   never moved; the page document is only a fallback. When that row is not rendered (turn not
   loaded), the chip reports it inline and changes nothing else.
4. No DSH file, service or DOM is written: the plugin reads the public `turnOutline` session
   projection (`useProjection('turnOutline')`, with the chat `useChat` navigation list as fallback)
   and reads `data-chat-turn` to find the row. It registers no Host listener and wraps nothing.
5. A session with no question yet renders a disabled “No question yet” placeholder rather than
   nothing, so the chip's presence in the header never depends on hidden state; no session open
   renders nothing. Any hook or snapshot shape that does not match degrades to the placeholder
   instead of throwing.
6. When the `useChat` hook is absent the chip still works from the projection alone — the 0.2.3
   layout difference that made the first version silently render nothing.
7. Locale: English and Vietnamese strings in `locale/`; the active DSH locale selects the language.
8. Tests: pure logic (projection and navigation selection, preference order, prompt flattening, turn
   lookup fallback, transcript resolution, scroll landing), the slot registration contract, the
   component render/click behaviour with a fake hook set, the no-question placeholder, no-session
   case, a missing hook degrading safely, and the generated `lib/client.js` matching `src/client.js`
   + logic + locale JSON. Gate: `npm test` in `plugins/sticky-question` and `node tools/scan-pii.mjs`
   for the repo.

## Facts used (read from installed DSH source)

- `dsh-client-ui-chat` provides the session-scoped standard hook `chat`
  (`ctx.uiSession.provide({ hooks: ['chat'], … })`), exposed to slots as `useChat(selector)`.
- The chat snapshot exposes `navigation.items()` → `{ turn, prompt, response, anchor }[]`, sorted by
  turn; the chat view itself builds its turn rail from the same list. It only covers paged-in turns.
- `dsh-client-ui-session` publishes `BUILTIN_SOURCE` with `hooks: ['session']`, `keyedHooks:
  ['projection']`, `props: ['sessionId']`, so every session-scoped slot receives `sessionId` and a
  `useProjection(key)` hook directly from the renderer.
- `@deepseek-ai/dsh-session-turn-outline` registers the `turnOutline` projection unit
  (`key: "turnOutline"`, state `{ turns: [{ turn, seq, prompt, response }], draft }`). It is a pure
  fold of `turn/start`, the first human prompt and the final response over the whole log, and it is
  what the chat rail renders from, so it also covers turns outside the client's paged window.
- Flow rows in the transcript carry `data-chat-turn="<turn>"` and live under
  `[data-conversation-scroll]`; the first row of a turn is the user message.
- `conversation.session.header.utilities` is a `kind: 'list'`, `scope: 'session'` slot rendered in the
  session header beside the native `⋯` menu button, so it allocates space and never overlaps the
  transcript. Unchanged in 0.2.3-alpha.2.

## Revision (2026-11-23, owner report “chưa thấy tính năng hoạt động”)

The first version read only `useChat` and returned `null` when that hook was absent, so any change
in how the chat package publishes its hook made the plugin disappear without a trace. Fixed by
making `turnOutline` the primary source (a built-in projection available to every session-scoped
slot, independent of pagination), keeping `useChat` only as a fallback, never conditioning a hook on
its prop, and rendering a visible placeholder before the first question so a missing chip is
unambiguously a load failure rather than hidden state.

## Scope

`plugins/sticky-question/` (new package `@dsh-ext/sticky-question`), `specs/072-sticky-question/`.
No change to any other package, no profile installation in this task, no commit or push without
owner approval.

## Out of scope

Showing more than one past question, editing or resending the question, a fixed overlay strip over
the transcript (rejected: it covers content and needs DOM measurement), and any Host-side state.
