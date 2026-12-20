# RAGE OF FIGHT — TASK-ENG-02: PAUSE TARGET + TOGGLE/EMOTE COLLISION

- **Report ID:** ENG-RPT-20261220-03
- **Task ID:** TASK-ENG-02 (implementation assignment)
- **Agent ID:** ENG-LEAD-01 `[inferred: no ID was ever issued]`
- **Timestamp (UTC):** 2026-12-20T16:50Z (work 16:00Z → 16:45Z)
- **Branch:** `arena/40b6e92f-my-shooter-game`
- **Starting SHA (required and verified):** `94ae5f6237bc43a345d9e8f50e68542ec553c5a2`
- **Final tested SHA:** `373e4d642267f91aec6154cbe8465c6c8e0d5fba`
- **Working tree at the tested SHA:** clean (`git status --short` → 0 lines), pushed to `origin`
- **Related reports:** ENG-RPT-20261220-02 (ENG-01 implementation), QA-REVIEW-20261220-02 (independent ENG-01 verification — read in full before editing), ENG-RPT-20261220-01 (baseline audit).
- **Append-only:** new report. Nothing existing was edited or overwritten.

---

## 1. Outcome

Both defects fixed and verified by real hit sampling and by real taps in a live match at six viewports.

| defect | before | after |
|---|---|---|
| `#pause-btn` | 44×30 px (fails the 44 px minimum) | **44×44 px**, visible chip unchanged |
| `#view-toggle` / `#emote-btn` | identical 44×44 box; the toggle's centre answered with the emote button | **separate boxes, 10 px apart**, each routing to itself |

The project's own gate (`auditHudBoxes(collectHudBoxes(), minTarget 44)`) went from `small-target: pause-btn` + `overlap: view-toggle ~ emote-btn` to **clean at all six viewports**.

**TASK-ENG-01 stays PARTIAL** (coordinator instruction): its remaining limitations — real hit shape, multi-touch, safe-area insets, physical device — are untouched by this report.

## 2. Defect 1 — the pause button was 44×30

**Root cause.** Two rules disagreed, one on each axis: `styles/modals.css` set `flex: 0 0 44px` (which gives the main size in a flex row and beat the element's `width`), while `src/ui/style.css` set `height: 30px`. Rendered box: 44 wide by 30 tall. Nothing in the touch HUD was responsible for the width, and the 30 was deliberate for the bar's 38 px height — so the defect is that the *chip's* size was also the *target's* size.

**Fix (`src/ui/style.css`).** The element is now a real 44×44 target (`width/height/min-height: 44px`, `flex: 0 0 44px`) and the original 30×30 chip is painted inside it by `::after { inset: 7px }`, with the same border colour, background and radius; the element itself paints no border and no background. The bar keeps its 38 px height, the glyph keeps its centre, and the visible result is unchanged — only the touch area grew. Hover feedback moved to `::after` so the visual state still reads.

**Geometry.** Before: 44×30 at y = 10 (inside the bar). After: 44×44 at y = 3 — it spans the 38 px bar and overflows 3 px above and below it. That overflow is intentional (the bar's height must not change) and is empty screen; nothing else is within 10 px of those corners. `HUD_SAFETY_TARGETS` declares `pause-btn`'s parent as `top-bar`, so the gate treats the overlap with the bar as containment by design, not a collision — and it does not collide with anything else.

## 3. Defect 2 — the emote button sat exactly on the view toggle

**Root cause.** A cascade tie, not a placement mistake. `styles/modals.css` says `body.touch-device .emote-btn { top: +52px }`; `src/ui/style.css` says `body.touch-device .view-toggle { top: 10px }`. Equal specificity (0,2,1), and `modals.css` is `@import`-ed *before* the importing file, so the toggle's `top` won and both buttons rendered in the same 44×44 box at the top-right corner. `#emote-btn` also carries `.view-toggle`, and it comes later in the DOM, so it painted on top and took every hit: `elementFromPoint` at the toggle's centre returned `emote-btn`. The toggle was not merely overlapped — it was unreachable.

**Fix (`src/ui/style.css`).** One extra class raises the emote rule above the toggle rule without touching the toggle: `body.touch-device .view-toggle.emote-btn { top: max(10px, …); right: calc(max(14px, …) + 54px) }`. The emote button moves one 44 px slot to the left with a 10 px gap, on the same top line. It was deliberately **not** moved down: 52 px lower would put it on `#streak-btn` (top +58 px, 54×54) and 112 px lower on the arc's `#touch-ping`. No control is hidden, disabled or removed; both keep their handlers, labels and panels.

## 4. Verification — real hit routing, not just rectangles

`tools/hudcontrols31.mjs` (new) enters a live TDM match and, per viewport, samples `document.elementFromPoint` at the centre **and** at four points 2 px inside each edge of all three controls, lists pairwise overlaps against the neighbouring HUD, and runs the project gate. It then taps each control.

| viewport | pause-btn | view-toggle | emote-btn | gate |
|---|---|---|---|---|
| 640×360 | 44×44 @ (205,3), centre→pause | 44×44 @ (582,10), centre→view-toggle | 44×44 @ (528,10), centre→emote | clean |
| 740×360 | 44×44 @ (255,3) | 44×44 @ (682,10) | 44×44 @ (628,10) | clean |
| 800×374 | 44×44 @ (285,3) | 44×44 @ (742,10) | 44×44 @ (688,10) | clean |
| 800×382 | 44×44 @ (285,3) | 44×44 @ (742,10) | 44×44 @ (688,10) | clean |
| 844×390 | 44×44 @ (307,3) | 44×44 @ (786,10) | 44×44 @ (732,10) | clean |
| 915×412 | 44×44 @ (343,3) | 44×44 @ (857,10) | 44×44 @ (803,10) | clean |

Before the fix, at 640×360 and 740×360: pause 44×30, and `elementFromPoint` at the toggle's centre **and** at all four of its edge samples returned `emote-btn`.

After the fix, at all six viewports: every one of the 15 sampled points routes to its own control, and neither the toggle nor the emote overlaps `#streak-btn`, `#radar`, `#top-bar`, `#touch-ping`, `#bottom-left` or `#bottom-right`.

Functional proof in the same runs (real taps, no page errors):
`{"viewToggleToggles":true,"before":"false","after":"true","emotePanelVisible":true,"pauseScreenVisible":true}` — pressing the toggle flips `aria-pressed`, the emote button opens `.emote-panel`, the pause button opens `#pause-screen`. Identical at all six viewports.

## 5. Files changed

| File | Change |
|---|---|
| `src/ui/style.css` | The two fixes above, each with the root cause recorded in a comment. |
| `test/hudControlTargets.test.js` | **New**, 5 tests: pause is ≥44×44 in the CSS and keeps its 30×30 chip; the emote rule strictly outranks the toggle rule and lands 54 px left; toggle/emote/streak boxes never overlap and stay on screen at four viewports; the pause target stays on screen at five heights. |
| `test/touchTargets.test.js` | Documentation only — the QA report rightly disputed titles that implied browser hit testing. Titles now say "modelled arc controls", and the file header states exactly what the static model does and does not cover. **No assertion was weakened or removed.** |
| `tools/hudcontrols31.mjs` | **New** probe: live-match boxes, `elementFromPoint` sampling, overlap scan, project gate, functional taps. |
| `docs/evidence/team31/` | before/after JSON (six viewports after, two before) and four screenshots. |
| `MESSAGES.md` | Copy-box text (project convention). |

No gameplay, networking, audio, dependency, version, Android or asset change. No other test touched.

## 6. Commands and exact results

| Command | Result |
|---|---|
| `git rev-parse HEAD` / `git status --short` | `94ae5f6…` verified, tree clean |
| `npm run lint` | clean |
| `node --test test/touchTargets.test.js test/hudControlTargets.test.js` | **10 / 10 pass** |
| `npm test` | **1711 / 1711 pass**, 0 fail (93.6 s); 1706 before + 5 new |
| `node tools/verify-project.mjs` | `WebGL r157 ancestry verified` |
| `npm run build` | ✓ built in 1.37 s |
| `node tools/hudcontrols31.mjs before 640x360,740x360` | reproduced 44×30 and the fully covered toggle |
| `node tools/hudcontrols31.mjs after 640x360,740x360,800x374,800x382,844x390,915x412` | clean gate, correct routing, functional taps true, 0 page errors |
| `git push origin arena/40b6e92f-my-shooter-game` | `94ae5f6..373e4d6` |
| CI run `50658335539` | ✓ Tests + web build 1m57s · ✓ Debug APK 4m2s |

No release, tag or merge was created.

## 7. Response to QA-REVIEW-20261220-02

- **Pause 44×30 — accepted, fixed.** QA's `elementFromPoint` centre sampling added the detail that the button *was* clickable, which is why the fix keeps the chip and grows only the target.
- **view-toggle / emote overlap — accepted, fixed, and the mechanism confirmed.** QA reported "both occupy the same rectangle; the toggle's centre returns emote-btn". That is a full occlusion, not a partial overlap, and the cause was the cascade tie described in §3.
- **Audit fixture 404 — accepted; still open.** Independently reproduced here in ENG-01 and by QA. It is a P2 tooling defect and was **not** touched in this task.
- **"Regression titles overstate what they test" — accepted as fair.** Fixed by retitling and by a header that names the model's limits (§5). No assertion changed.
- **"Tactical produced pointerdown but no click in a sequential live match" — needs investigation, not addressed here.** It is outside this task's two defects and I have no evidence either way; it should be its own item.
- **"A 46×46 bounding box is not a clickable 46×46 square" (circular controls) — correct and still unverified.** This task samples only centre + four axial points; corner hit shape is untouched.

## 8. Limitations and unverified items

- **Simulated Chromium only** (headless Chromium 158, SwiftShader, DPR 2, CSS pixels). No physical device, no finger, none claimed.
- **Safe-area insets were 0.** `env()` is 0 in this environment, so the 10 px top line and the 54 px horizontal offset were not measured against a notch.
- **Hit shape is sampled, not proven.** Five points per control (centre + 4 axial). The pause target is a 44×44 square: its 7 px corners around the chip are invisible but real, and a tap 3 px above the bar pauses the game — intended, but worth a QA opinion.
- **Other modes and states unexercised**: portrait orientation, the HUD editor (`body.hud-editing` shows both `.view-toggle` controls), S&D/zombie/gun-game panels, custom HUD layouts with per-slot scale.
- **Desktop layout** is untouched: both fixes are scoped to `body.touch-device`, and the desktop pause button still renders its 36×36 chip with its own border.
- No performance, thermal or memory claim is made.

## 9. Requests for independent QA verification

1. Re-run your own `elementFromPoint` sampling at 640×360 and 740×360: the toggle's centre must return `#view-toggle` (it returned `emote-btn` before), and neither control may intersect `#streak-btn` when a killstreak is available.
2. Tap each of the three controls on a real device: toggle switches the camera, the emote panel opens, pause opens — and confirm the emote's new slot does not clash with the notch/hinge in landscape.
3. Judge the pause target's 3 px overflow above and below the score bar: acceptable, or should the bar itself grow?
4. Confirm in portrait and in the HUD editor that both `.view-toggle` buttons remain reachable and distinguishable.
5. Rule again on the two open items: the `hud-audit` fixture 404 (P2) and the tactical `pointerdown`-without-click observation.

**TASK-ENG-01 remains PARTIAL** until real hit shape, multi-touch, safe-area and physical-device behaviour are verified; this task does not close it.
