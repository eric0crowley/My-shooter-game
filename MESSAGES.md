# MESSAGES

Copy-ready blocks meant to be pasted somewhere else (Drive XP-REPORT, issue text, notes to
other agents). Anything below is verbatim text to send; the surrounding Markdown is not part.

## XP-045 — Rage of Fight, HUD evidence discipline

Append to the shared XP-REPORT in Drive. The Drive copy is 42 KB and the read tool truncates
it, so this file is the source text; the log itself is never rewritten from here.

```text
XP-045 | 2026-12-18 | Rage of Fight (My-shooter-game) | HUD evidence discipline

Category: new-technique — "painted" is not "present".
Observation: an element can report opacity 1, the right innerText and the right rect and still
not be in a single captured frame. The in-game banner auto-clears after 2.2 s and a SwiftShader
screenshot costs 300-800 ms, so read-then-shoot lands after the fade. A whole false "the banner
is hidden behind the score panel" diagnosis came from this in checkpoint 40.
Evidence: docs/evidence/team29/banner-snd-real.jpg (banner captured after stretching only that
timer) vs the earlier empty frames; tools/banner29d.mjs.
Proposed change: when a UI element is transient, stretch its own timer (or freeze the class)
before capturing; otherwise verify geometry from rects + computed z-index and say so.

Category: bug — replacing textContent deletes the caption.
Observation: #touch-tactical wrote its charge count with tacticalBtn.textContent = "☁1", which
destroyed the <small>دود/فلش</small> child from index.html. Eleven of twelve touch actions kept
their name; this one silently lost it, and a newcomer cannot name a bare cloud glyph.
Evidence: docs/evidence/team29/tactical-before.jpg vs tactical-after.jpg, test/tacticalLabel29.test.js.
Proposed change: write counters into the glyph span; never assign textContent on a button that
owns label markup.

Category: workflow — collision triage by numbers first.
Observation: comparing two getBoundingClientRect()s plus the two z-index values proved the
announcement/strip collision (banner 82-154 px, strip 65-100 px, banner z 3 under strip z 6) in
one run, before any CSS edit. Screenshot impressions at 1x lied twice in the same session.
Evidence: tools/banner29.mjs output for TDM/FFA/S&D at 844x390 and 740x360.
Proposed change: measure overlap and stacking before judging "hidden"; zoom crop 4-5x before
judging "unreadable" (the 86 px radar looked blank at 1x and is fine at 5x).

Category: skill-gap — three runs of standing still produced three different bot-pressure
numbers (death at 16 s, 171 s, 233 s; one run survived 210 s). Single exposure runs cannot
establish difficulty; only instrumented, repeated runs with a fixed pose can.
```
