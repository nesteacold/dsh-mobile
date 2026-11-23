# Sticky question

Private, client-only DSH plugin for spec 072. Supports `>=0.2.2-rc.5 <0.3.0-0`.
Registers `dsh-ext-sticky-question` (order 6) in `conversation.session.header.utilities`.

## What it does

The session header keeps a small chip that always shows your most recent question:

```
📍 Lượt 12 · Tại sao test chạy chậm?
```

The header is `flex: none` in DSH's conversation layout, so it never scrolls with the
transcript — the chip stays visible while you read a long answer, without any measuring,
`position: fixed` or overlay that would cover a row of text.

Clicking the chip scrolls the transcript back to the first row of that turn. It lands the row
24 px below the scrollport's top edge and uses `behavior: 'auto'` under reduced motion — the same
offset DSH's own turn rail uses — and falls back to `scrollIntoView({ block: 'start' })` when the
geometry is unavailable. A turn that is not rendered yet adds a small “Turn N is not loaded —
scroll up to load it” note beside the label (announced via `role="status"`), leaving the question
text in place.

The latest turn with prompt text wins: command turns and turns with an empty prompt are skipped,
so the chip never goes blank mid-turn. Sessions without any prompt render nothing.

## Where the data comes from

Read from the installed DSH 0.2.2-rc.5 source:

- `dsh-client-ui-chat` publishes the session standard hook `chat`
  (`ctx.uiSession.provide({ hooks: ['chat'], … })`), which session-scoped slots receive as
  `useChat(selector)`.
- The chat snapshot exposes `navigation.items()` → `{ turn, prompt, response, anchor }[]`,
  ordered by turn. This is the same list DSH's own turn rail uses.
- Transcript rows carry `data-chat-turn="<turn>"` inside `[data-conversation-scroll]`; the
  first row of a turn is the user message. The chip resolves the transcript from its own ancestor
  chain first, so an embedded or split transcript elsewhere on the page is never scrolled.

The chip is a 24 px-tall transparent button with the DSH hover background, a monochrome pin drawn in
`currentColor` (no emoji), a 12 px label ellipsised by CSS above 200 characters, and
`max-width: min(340px, 34vw)` so a narrow window keeps room for the title and the native `⋯` menu.
Its `title` names the action with the question clipped to 120 characters; the `aria-label` starts with
the visible label, so voice control can say what it sees.

English and Vietnamese strings live in `locale/`; the language follows the active DSH locale, so the
Vietnamese copy renders once a `vi` DSH locale pack is active (this install ships en/zh/ja/es/fr/de/ru/pt).

Nothing is written: no DSH file, service, listener or DOM attribute is modified, and no other
plugin's surface is wrapped.

## Known limits

- A turn whose history has not been paged in cannot be jumped to: the plugin only sees loaded turns,
  and DSH's own rail pages through `loadThrough(seq)`, which is not reachable from a public slot.
  The chip says so instead of scrolling somewhere wrong.
- The jump is a plain scroll, not DSH's `navigateToTurn`, so the rail's active mark and the
  “to bottom” affordance catch up after DSH samples the scroll (~½ s).
- The chip always targets the newest turn; there is no “go back to where I was”.

## Build and test

`npm run build` generates `lib/client.js` from `src/client.js`, the pure logic in `lib/logic.mjs`
and the locale JSON (string entries only — `meta` stays for Plugin Manager), with no dependencies.
`npm test` checks the generated artifact and exercises the logic plus the slot/component behaviour
with `node:test` (16 tests).

## Live verification checklist

After owner-directed installation, in a local session and a Devices remote session:

- the chip shows the newest question and follows each new turn;
- a long answer keeps the chip visible, and clicking it lands that turn near the top;
- hovering and focusing paint the chip; tabbing to it then pressing Enter jumps as well;
- an empty session shows no chip, and a session whose only turn is a command shows no chip;
- a narrow window keeps the title readable next to the chip.
