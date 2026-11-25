# 066 — Web header alignment + composer send button overflow

Status: MEASURED on the live PWA at 390px, owner screenshots IMG_3177/IMG_3181.

## Measured

Viewport `vw=394` (390 CSS px + rounding). Header row measures:

- back `x=12 right=56`, title `x=64`, ring `x=246 right=290`, shield `x=290 right=334`,
  more `x=334 right=378`.
- Title text top `y=15` while the round buttons span `y=4..48`; the ring button has
  `backgroundColor` identical to the header, so the centre of the action block looks empty and
  the icon row reads as misaligned against the title baseline.

Composer row measures:

- capsule `x=16 right=374` (width 358), text field `x=29..361`.
- attach `x=246 right=290`, send `x=350 right=394` — the send circle extends 20px past the
  capsule's right edge (374) and touches the viewport edge (394). Owner reports "nút gửi bị tràn viền".

Cause: the composer's action row is `flexDirection:'row'` inside a capsule with horizontal padding,
but `sendRound` carries a fixed `width/height = hit` (44) while the row is laid out with an extra
flex spacer, so the last button is pushed beyond the padded content box on web.

## Requirements

1. Web only. Native keeps spec 055/058/059 behaviour and pixel geometry unchanged.
2. Header row1: all four controls share one row baseline and one vertical centre; the context ring
   gets the same surface fill as back/shield/more so the action block is visually consistent, and the
   title stays on the same optical centre (no 11px drop). One row, no overlap, no clipping at 390px.
3. Composer: the send control must be fully inside the capsule's padded content box, with the same
   `hit` target size, `borderRadius`, colours, disabled state and testID. No horizontal overflow and
   no button touching the viewport edge; attach/mic/send keep equal gaps.
4. No change to send behaviour, scopes, model row, attachment, quote, phase label or accessibility
   labels; no gateway/plugin/contract change.
5. Tests: pure/source assertions for web-only geometry rule (row wrap and send containment), plus
   measurement script proof at 390px: header centres equal, send.right <= capsule.right - padding,
   no horizontal scroll (`documentElement.scrollWidth === innerWidth`).

## Scope

`apps/mobile-companion/app/session/[id].tsx` + app tests/spec. Reviewer pass optional (no auth).
Rebuild/deploy PWA, verify live, no native build. No commit/push without owner approval.
