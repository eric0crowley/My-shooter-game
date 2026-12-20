# QA-REVIEW-20261220-03-ENG-02-VERIFICATION

**Task:** TASK-QA-04 · **Independent QA verdict: PARTIAL — not accepted as fully fixed.**  
**Target reviewed:** `373e4d642267f91aec6154cbe8465c6c8e0d5fba` · **Branch:** `arena/40b6e92f-my-shooter-game` · **Date:** 2026-12-20. Final acceptance belongs to coordinator/owner.

Landscape TDM measurements and simulated functional interactions substantially support both requested fixes. However, a newly observed portrait collision obscures score-bar content; square corner routing is not complete; actual device/notch, complete editor and alternative layouts remain unverified. No physical phone was used.

## Integrity and evidence
- Fetched origin and inspected branch: local original branch checkout was `c888484b0b4e1eb14633b73ed959b14370ceab12`; remote branch HEAD was **`4b198a0a98a02f8cd3726ce64f259a3c570e5375`**, not the requested target. The target is an ancestor; four later commits add/update an Agent-Sync documentation mirror, its validation tool/test, and MESSAGES, not the requested implementation revision. Tested a detached worktree at the exact target, not HEAD. The stated Engineering report path did not exist at target, but the complete report was read from authoritative Drive (and it is in the later mirror).
- Read current Drive `README-SYNC.md` and file-safety protocol, latest available Git mirror `docs/agent-sync/SYNC-MANIFEST.md` at remote HEAD (Drive is source of truth; manifest is a 2026-12-20 snapshot), previous QA-03, and complete ENG-02 report. No changes to source, tests, assets or configuration; no commit/merge/push. `git status --short` on tested worktree empty after testing. Dependencies reused from pre-existing independent checkout; no install or APK build.
- Diff from parent `94ae5f6237bc43a345d9e8f50e68542ec553c5a2`: production change only `src/ui/style.css`; also MESSAGES, static `hudControlTargets.test.js`, changes to `touchTargets.test.js`, `hudcontrols31.mjs`, and team31 before/after images/JSON. Existing ENG-01 static test assertions were not removed; comments/parser and labels were adjusted.
- **Independent evidence bundle:** https://drive.google.com/file/d/15C5knGd1ZSBVdO_6gp2rWSrFqidTp0hK/view — original and retry probe scripts, JSON, logs, diff, screenshots for six required landscapes, target portrait and parent portrait, targeted/full test output and fixture results. Screenshots: `qa04-evidence/hud-{640x360,740x360,800x374,800x382,844x390,915x412,390x844}.png`, parent `qa04-baseline-portrait/hud-390x844.png`. These are headless Chromium emulation with DPR 2, hasTouch/isMobile, SwiftShader and zero emulated safe insets; TDM default layout unless explicitly noted.

## Findings by severity

### P1 — new portrait collision: emote covers top bar [confirmed]
At **390×844**, target emote is at `(278,10)` size 44×44 and top bar at `(69.11,6)` size 251.78×38: rectangular intersection **42.89×34 px**. The independent screenshot shows the emote over the right-hand score/kill area, obscuring content. The parent `94ae5f6` portrait screenshot shows emote at the toggle location on the right, outside that bar; the new leftward offset introduces this particular emote/bar overlap while fixing the earlier emote/toggle collision. Impact is demonstrated for this simulated portrait TDM state only; assignment priority is a QA recommendation. Allocate separate Engineering work to design and validate a collision-free responsive arrangement; do not silently hide controls.

### P2 — pause bounding box vs actual corner routing [confirmed, extent partial]
All six landscapes and portrait: pause is **44×44 bounding rectangle**, `y=3..47`; bar `y=6..44`, i.e. 3 px overflow above and below. At initial measurements, center and four axial samples 4% inside route to pause, but among the diagonal samples only top-left routed to pause; top-right/bottom-left/bottom-right returned `game` at that instant. The button retains a rounded border radius, so the full 44×44 square is not established as hittable. In a later focused sequence at 640×360, synthetic taps 2 px into three corners opened pause, while the bottom-right did not; both centered overflow-strip taps opened pause. Gameplay/time and sampled point may vary: these are discrete observations, not a complete hit-map or accidental-tap rate. An invisible pause region is intended, but tapping it pauses; whether that is acceptable requires owner/device assessment. No collision with another enumerated landscape control was found, and score bar containment is intentional. Do not claim 3 px overflow universally safe or absence of unintended gameplay interactions.

### P2 — fixture stylesheet failures [confirmed existing]
On target, running `tools/hud-audit-server.py` returned 200 for `/` and `/src/ui/style.css`, but 404 for `/src/ui/styles/tokens.css`, `hud.css`, `modals.css`, `aaa-polish.css`. The fixture may not reproduce real cascade. This is not evidence that the Vite production server returns 404. Separate tooling fix/retest recommended.

### P2/P3 — portrait pre-existing radar crowding [confirmed; causality limited]
At 390×844 pause rectangle intersects radar by **13.89×41 px**; score bar also overlays radar in screenshot. Parent screenshot already shows score-bar/radar overlap and parent pause intersects radar, so do not label the entire problem newly introduced by ENG-02. There are also pre-existing portrait action overlaps in parent probe: sprint/grenade 27×31, sprint/tactical 39×8 px. Full portrait gameplay was not tested.

### P3 — visual fidelity claim overstated [confirmed static + screenshots]
Before, the actual painted pause button was **44×30** (flex basis 44) with background/border on the element; after, the pseudo-element is inset 7 px within 44×44, painting **30×30**. Screenshots show a narrower chip. Colors, corner style and centered glyph are similar; it is not pixel-identical or the same prior chip width. Whether this visual change is acceptable is an owner decision.

### Investigation — tactical pointerdown without click [reproduced; functional outcome unverified]
At 640×360 after resuming, the focused browser run observed `pointerdown`, `touchstart`, `pointerup`, `touchend` on tactical but no `click`. Source `src/main.js:514` `onTap` calls `preventDefault()` on pointerdown and invokes the handler, and `Phase2Runtime.js:223` binds tactical via `onTap`; this is consistent with pointerdown-driven handling, not by itself proof of a bug. Charges/gameplay effect were not asserted, so neither functional success nor a defect is established. Recommend a separate test asserting exactly one actual tactical throw/charge decrement and no duplicate action across supported input types.

## Landscape and requested behavior
Each row sampled `elementFromPoint` at each of pause, view and emote center and four axial points 4% inside their boxes; all these 15 samples went to the expected element. All view/emote bounding boxes were 44×44 with a **10 px horizontal gap**. Diagonal corners of both round toggle/emote controls returned game; do not extrapolate a fully clickable square from their bounding boxes. Results below are CSS px.

| viewport | pause (x,y,w,h) | emote (x,y,w,h) | view (x,y,w,h) | gap |
|---|---|---|---|---|
| 640×360 | 205.11,3,44,44 | 528,10,44,44 | 582,10,44,44 | 10 |
| 740×360 | 255.11,3,44,44 | 628,10,44,44 | 682,10,44,44 | 10 |
| 800×374 | 285.11,3,44,44 | 688,10,44,44 | 742,10,44,44 | 10 |
| 800×382 | 285.11,3,44,44 | 688,10,44,44 | 742,10,44,44 | 10 |
| 844×390 | 307.11,3,44,44 | 732,10,44,44 | 786,10,44,44 | 10 |
| 915×412 | 342.61,3,44,44 | 803,10,44,44 | 857,10,44,44 | 10 |

At all six landscapes, synthetic center taps observed view `aria-pressed` transition `false→true`, visible `.emote-panel`, and visible `#pause-screen`. This verifies those UI states, **not camera render correctness, physical finger usability, or complete behavior**. Initial 740 and 800×374 functional attempts timed out under concurrent full-suite load; a separate sequential retry passed those interactions with no page errors. The first script attempted Escape to resume but pause remained open; subsequent 640 focused script uses `#resume-btn`. Its earlier corner/tactical/editor data from the first run after the failed Escape are INVALID and are not used as evidence. Full raw logs are retained.

When streak was manually unhidden for geometry only at 640×360, its box was `(526,62,48,48)` versus emote `(528,10,44,44)` and view `(582,10,44,44)`: emote/streak vertical gap **8 px**, no rectangular intersection; view/streak also do not intersect. This is an artificially forced visibility state, not an earned and functionally exercised streak, and was not repeated at all sizes. Other tested landscapes had streak hidden. No measured view/emote intersection with top bar, radar, ping, or each other in the six default layouts; not an exhaustive collision audit.

## Other scenarios and test limitations
- **Portrait:** 390×844 emulation exercised center view/emote/pause UI states and established above collisions; screenshot included. Other portrait sizes [unverified].
- **Editor:** at 640×360 artificially adding `body.hud-editing` after resume showed both `.view-toggle` nodes centered at separate coordinates and center hit-routing correct. This is a CSS-class simulation, not opening/using the actual editor, saving a custom layout, dragging or scaling. Full editor/custom layouts [unverified].
- **Safe area/notch/hinge:** no actual nonzero `env(safe-area-inset-*)` or fold hinge supplied by this environment. Zero inset does not prove notch safety; physical device [unverified]. Other modes, cutouts, multi-touch, accessibility, real game camera, and long-running play [unverified].
- **ENG-01:** remains **PARTIAL**, including round hit shape and physical/device/custom-layout gaps documented in QA-03. This QA task did not re-verify all ENG-01 controls at all sizes.
- **ENG-02:** **PARTIAL** in the six default landscape cases; portrait overlap confirmed and complete acceptance withheld pending owner/coordinator decision and additional QA.

## Reproducible commands and results
Working directory `/home/user/rage-qa04`, exact detached SHA unless stated:
```
git fetch origin arena/40b6e92f-my-shooter-game
git rev-parse HEAD; git rev-parse FETCH_HEAD
git log --oneline --ancestry-path 373e4d6..FETCH_HEAD
git show --stat 373e4d6
git diff 373e4d6^ 373e4d6 -- src/ui/style.css test/hudControlTargets.test.js test/touchTargets.test.js tools/hudcontrols31.mjs
npx --yes node@22 --test test/hudControlTargets.test.js test/touchTargets.test.js test/hudSafety.test.js
npx --yes node@22 tools/run-tests.mjs
node /home/user/rage-qa-review/qa04-probe.mjs
node /home/user/rage-qa-review/qa04-focused.mjs
node /home/user/rage-qa-review/qa04-retry.mjs
# parent comparison under detached 94ae5f6
node /home/user/rage-qa-review/qa04-baseline-portrait.mjs
python3 tools/hud-audit-server.py 5199 /home/user/rage-qa-review/qa04-fixture-data
# GET /, /src/ui/style.css and the four /src/ui/styles/*.css imports
 git status --short
```
Node `v22.24.0`: targeted **25/25 pass**, 0 fail/skip; complete suite **1711/1711 pass**, 0 fail/skip, 6 suites. Test success is not proof of UI behavior; these tests use a static CSS model. Browser tests were independent from Engineering's own probe. `rg` was unavailable during source inspection; `grep` successfully located the handler instead. The scripts' full output and screenshots, including failures/retries, are in the bundle. No real device, APK, or build release was tested.

## Recommended next actions
1. Separate Engineering task: resolve portrait emote/score-bar collision, then regression-test narrow widths, landscape and available streak; independently reassess the pause/radar crowding already present at the parent.
2. Add browser hit-map and functional assertions for nonrectangular corners, overflow-strip taps, tactical state, real HUD editor/custom layouts, plus proper safe-area/notch and physical-device coverage. Owner to decide whether visual chip width and expanded invisible target are acceptable.
3. Separate tooling task to serve all fixture imports, and re-validate fixture parity. No source change was performed by QA.
4. Coordinator/owner to make final acceptance decision; QA stops after handoff pending a new assignment.
