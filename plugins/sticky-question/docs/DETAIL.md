# Sticky question

A client-only DSH plugin that keeps your most recent question visible while you read a long answer.

## What you see

The conversation session header — the row above the transcript, beside the `⋯` menu — gains a chip:

```
📍 Lượt 12 · Tại sao test chạy chậm?
```

It always shows the newest turn that has prompt text, and it follows every new question. Because
the header does not scroll with the transcript, the chip stays put while you read, with no overlay
covering a line of text.

Clicking the chip (or tabbing to it and pressing Enter) scrolls the transcript back to that turn. When
the turn has not been paged in yet, a short note beside the label says so instead of moving anything.

## Good to know

- The chip names the action in its tooltip (question clipped to 120 characters); the visible text is
  shortened with an ellipsis.
- Command turns and turns with an empty prompt are skipped, so the chip never goes blank mid-turn.
- Sessions without a question show no chip at all.
- It takes at most a third of the window width, so the conversation title stays readable.
- English and Vietnamese strings follow the DSH interface language.
- Nothing is written to disk and no other plugin's surface is wrapped; the plugin reads the chat
  snapshot DSH already exposes to session-scoped slots.

## Limits

- A turn that is not loaded cannot be jumped to; the chip reports it and asks you to scroll up.
- After a jump, DSH's own turn rail catches up with the new position in about half a second.

## Requirements

DSH 0.2.2-rc.5 within the 0.2.2 line (`>=0.2.2-rc.5 <0.3.0-0`). Client-only: there is no Host half,
no tool, and no settings page.
