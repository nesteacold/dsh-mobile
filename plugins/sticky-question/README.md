# Sticky question

Private, client-only DSH plugin for spec 072. Supports `>=0.2.2-rc.5 <0.3.0-0`
(tested against the installed 0.2.2-rc.5 and re-checked on 0.2.3-alpha.2).
Registers `dsh-ext-sticky-question` (order 6) in `conversation.session.header.utilities`.

## What it does

The session header keeps a small chip that always shows your most recent question:

```
📍 Turn 12 · Tại sao test chạy chậm?
```

The header is `flex: none` in DSH's conversation layout, so it never scrolls with the transcript —
the chip stays visible while you read a long answer, without any measuring, `position: fixed` or
overlay that would cover a row of text.

Clicking the chip (or focusing it and pressing Enter) scrolls the transcript back to that turn. It
lands the row 24 px below the scrollport's top edge with `behavior: 'auto'` under reduced motion —
the same offset DSH's own turn rail uses — and falls back to `scrollIntoView({ block: 'start' })`
when the geometry is unavailable. A turn that is not rendered yet adds a “Turn N is not loaded —
scroll up to load it” note beside the label (`role="status"`), leaving the question text in place.

Before the first exchange the chip is a disabled “No question yet” placeholder rather than being
absent, so its presence or absence in the header is never ambiguous. No session open renders
nothing at all.

## Where the data comes from

Read from the installed DSH source (0.2.2-rc.5, re-verified on 0.2.3-alpha.2):

1. **`turnOutline`, the primary source** — the session projection
   `@deepseek-ai/dsh-session-turn-outline` (`key: "turnOutline"`, state `{ turns: [{ turn, seq,
   prompt, response }], draft }`). Session-scoped slots receive it as `useProjection('turnOutline')`
   straight from the `uiSession` keyed hook. It is the whole-log fold the chat rail itself renders
   from, so it covers turns outside the client's paged window and its `prompt` is already a
   collapsed, length-bounded preview.
2. **`useChat(s => s.navigation.items())` as the fallback** — the hook `dsh-client-ui-chat`
   provides. It only covers turns currently paged in, which is exactly why it is not the primary
   source.

Neither hook is conditional: both are read before any branch, with a no-op reader substituted when
the prop is absent, so hook order can never change. Transcript rows carry `data-chat-turn="<turn>"`
inside `[data-conversation-scroll]`; the chip resolves the transcript from its own ancestor chain
first, so an embedded or split transcript elsewhere is never scrolled.

The chip is a 24 px-tall transparent button with the DSH hover background, a monochrome pin drawn in
`currentColor` (no emoji), a 12 px label ellipsised by CSS above 200 characters, and
`max-width: min(340px, 34vw)` so a narrow window keeps room for the title and the native `⋯` menu.
Its `title` names the action with the question clipped to 120 characters; `aria-label` starts with
the visible label so voice control can say what it sees.

English and Vietnamese strings live in `locale/`; the language follows the active DSH locale, so the
Vietnamese copy renders once a `vi` DSH locale pack is active (this install ships en/zh/ja/es/fr/de/ru/pt).

Nothing is written: no DSH file, service, listener or DOM attribute is modified, and no other
plugin's surface is wrapped.

## Known limits

- A turn whose history has not been paged in cannot be jumped to, because the plugin sees rendered
  rows only; DSH's own rail pages through `loadThrough(seq)`, which is not reachable from a public
  slot. The chip reports that instead of scrolling somewhere wrong.
- The jump is a plain scroll, not DSH's `navigateToTurn`, so the rail's active mark and the
  “to bottom” affordance catch up after DSH samples the scroll (~½ s).
- The chip always targets the newest turn; there is no “go back to where I was”.

## Build and test

`npm run build` generates `lib/client.js` from `src/client.js`, the pure logic in `lib/logic.mjs`
and the locale JSON (string entries only — `meta` stays for Plugin Manager), with no dependencies.
`npm test` checks the generated artifact and exercises the logic plus the slot/component behaviour
with `node:test` (21 tests).

## Live verification checklist

After owner-directed installation, in a local session and a Devices remote session:

- the chip shows the newest question and follows each new turn;
- a long answer keeps the chip visible, and clicking it lands that turn near the top;
- hovering and focusing paint the chip; Enter on the focused chip jumps as well;
- a brand-new session shows the disabled “No question yet” chip;
- a narrow window keeps the title readable next to the chip.
