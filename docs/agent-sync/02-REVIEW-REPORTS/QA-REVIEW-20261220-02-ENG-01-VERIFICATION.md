# QA-REVIEW-20261220-02 — Independent ENG-01 verification

**Date:** 2026-12-20. **Baseline:** `c888484b0b4e1eb14633b73ed959b14370ceab12`. **Tested detached revision:** `94ae5f6237bc43a345d9e8f50e68542ec553c5a2`. **Verdict: PARTIAL / not a global HUD pass.** The compact arc's measured boxes and center hit routing support the specific size fix in simulated Chromium, but full hit areas, gameplay effects and physical usability remain unverified. Separate visible HUD defects remain confirmed.

## Scope and evidence
Read-only QA: detached worktree; source unchanged, no commit or merge. Diff also contains MESSAGES.md, before/after images and JSON, test and new probe, beyond the three production files; no unrelated runtime code was seen in the diff. The baseline and test SHA were independently checked via git. QA used its own browser probe, not Engineering's measurement tool. Evidence bundle: https://drive.google.com/file/d/12Vs6AEfDyWvvENwDX0Xi0UFYnsCQRUa9/view (four PNGs, complete geometry/hit sampling JSON, independent probe, diff, test logs). Measurements are CSS pixels in simulated Chromium, touch-enabled, mobile emulation, DPR 2, match TDM, one default layout, no physical device or nonzero safe-area emulation. Screenshots do not prove playable frame rate or ergonomics.

Commands (working directory `/home/user/rage-qa03` unless otherwise noted):
```
git diff --name-status c888484b0b4e1eb14633b73ed959b14370ceab12 94ae5f6237bc43a345d9e8f50e68542ec553c5a2
git diff c888484b0b4e1eb14633b73ed959b14370ceab12 94ae5f6237bc43a345d9e8f50e68542ec553c5a2 -- src/ui/style.css src/ui/HudLayout.js src/ui/HudSafety.js test/touchTargets.test.js tools/hittargets30.mjs
npx --yes node@22 --test test/touchTargets.test.js test/hudSafety.test.js
npx --yes node@22 tools/run-tests.mjs
node /home/user/rage-qa-review/qa03-probe.mjs
python3 tools/hud-audit-server.py 5199 /home/user/rage-qa-review/qa03/reports
# GET /, /src/ui/style.css and four /src/ui/styles/*.css paths on that server
git status --short
```
Node 22 targeted tests: **20/20**; full suite **1706/1706**, no skips. Worktree `git status --short` was empty. This is a web/code test, not proof of a newly built APK or of a committed build artifact.

## Confirmed — implementation and geometry
The previous short-height `.touch-actions` scale(.9) is removed and replaced with explicit offsets for `max-height: 380px`. Default altfire is 46 rather than 42 px. HudSafety exports `HUD_MIN_TARGET=44`, used by the default audit and touch editor. CSS still declares physical sizes separately; the new regression test imports the shared constant; this is not a compile-time guarantee of every CSS size.

The independent probe enumerated move-pad, sprint, fire, aim, reload, switch, jump, crouch, altfire, grenade, tactical, melee, ping, view-toggle, emote and pause. Four live TDM layouts yielded zero page errors and zero viewport escapes for these enumerated visible elements, not for every possible UI control/mode. Rectangular pairwise checks found no overlaps among the 12 enumerated sprint/action controls; they did not test all panels against all controls.

| viewport | regular action + sprint | aim | fire | move pad | pause | view / emote |
|---|---:|---:|---:|---:|---:|---:|
| 640×360 | 46×46 | 54×54 | 72×72 | 136×136 | 44×30 | 44×44 each |
| 740×360 | 46×46 | 54×54 | 72×72 | 136×136 | 44×30 | 44×44 each |
| 800×374 | 46×46 | 54×54 | 72×72 | 136×136 | 44×30 | 44×44 each |
| 800×382 | 46×46 | 54×54 | 80×80 | 150×150 | 44×30 | 44×44 each |

At 374 and 382 the media breakpoint produces the expected different arc; no undersized or mutually overlapping enumerated arc controls observed. The separate pause and view/emote defects remain at both boundaries.

Minimum bounding-rectangle gaps in CSS px, listed as crouch/melee, altfire/switch, altfire/fire, grenade/tactical: **2, 5, 3, 4** at 640×360, 740×360 and 800×374; **16, 6, 5, 7** at 800×382. Small gaps indicate ergonomic risk, not measured accidental-touch rates.

## Partial — actual targeting and interaction
At 640×360, sequential synthetic touchscreen taps at the centers of crouch, melee, altfire, switch, fire, grenade and tactical generated pointerdown targeted to the intended control. All except tactical also generated click; tactical had pointerdown only in this sequential live match. No gameplay state assertions were made, and no claim is made that tactical activated or that the pairs can be used simultaneously. `elementFromPoint` at the center and at the four sampled axial points 3% from the rectangular edges targeted the intended arc element in the captured layouts. Sampled diagonal corners of circular controls hit the game instead, so a 46×46 bounding box is **not evidence of a fully clickable 46×46 square**. Exact hit shape/area, drag, multi-touch, accidental taps and game action outcomes are [unverified].

## Confirmed — separate HUD and audit fixture issues
* Pause: visible bounding box 44×30 at all four sizes; it fails a 44×44 bounding-box requirement. Sampled center routes to pause; full hit region not established.
* view-toggle and emote-btn: both occupy the same 44×44 rectangle at all four sizes. `elementFromPoint` at the view-toggle center returns emote-btn, so the view-toggle center is obstructed in this state. This is an observed real hit-routing defect, not merely a theoretical bounding-box overlap. Other modes/layouts are unverified.
* Audit fixture: `tools/hud-audit-server.py` served `/` and `/src/ui/style.css` as HTTP 200, but imported `/src/ui/styles/tokens.css`, `hud.css`, `modals.css`, `aaa-polish.css` as HTTP 404. Its fixture injects stylesheet content into srcdoc, so missing imports can compromise fixture fidelity; this does not demonstrate the production Vite server has the same failure. Fix/validate the fixture before relying on it for definitive styling conclusions.

## Disputed / limitations of regression
The title/comment that the test checks “every touch control” or real hit area is broader than its method: it models only 11 arc IDs using regex-parsed CSS declarations and 0.5 px overlap tolerance, not browser hit testing, other HUD controls, safe-area, or physical taps. It flattens media queries and approximates cascade with last matching px declaration, without viewport-conditioned cascade or full specificity/transform inheritance. It checks just the first matching max-height block for certain transform declarations; it does not guard every selector or later transform. The tests pass and are useful guardrails, but do not replace browser or device verification. No finding claims that their green status is false.

## Status and recommended next work
1. **ENG-01 arc box fix: partially confirmed** for four simulated viewports and default TDM layout; global ≥44×44 hit-area acceptance **not passed**. Physical device, safe-area, other modes/custom layouts and actual gameplay behavior [unverified].
2. **Priority P1:** assign Engineering the view-toggle/emote overlap, as a visible control's center is demonstrably intercepted; address pause 44×30 in the same HUD safety workstream, then independently retest all relevant states. Do not interpret this recommendation as implementing it.
3. **Priority P2:** fix the audit fixture stylesheet serving and add browser-based assertions for hit routing, dimensions, real cascade/breakpoints, pair gaps and full HUD elements. Then repeat on real phones including safe-area and multi-touch. These are recommendations, not completed fixes.
4. **Next step:** hand this report and evidence to the coordinator; stop and await their next assignment.
