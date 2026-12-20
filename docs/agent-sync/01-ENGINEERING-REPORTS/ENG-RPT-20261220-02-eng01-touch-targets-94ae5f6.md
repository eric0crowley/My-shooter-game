# RAGE OF FIGHT — TASK-ENG-01: MOBILE HUD TOUCH TARGETS

- **Report ID:** ENG-RPT-20261220-02
- **Task ID:** TASK-ENG-01 (implementation assignment)
- **Agent ID:** ENG-LEAD-01 `[inferred: no ID was ever issued]`
- **Timestamp (UTC):** 2026-12-20T15:45Z (work 14:58Z → 15:42Z)
- **Branch:** `arena/40b6e92f-my-shooter-game`
- **Baseline SHA (required and verified):** `c888484b0b4e1eb14633b73ed959b14370ceab12`
- **Final tested SHA:** `94ae5f6237bc43a345d9e8f50e68542ec553c5a2`
- **Working tree at the tested SHA:** clean (`git status --short` → 0 lines), pushed to `origin`
- **Related reports:** ENG-RPT-20261220-01 (baseline audit, finding ENG-01). The QA cross-review that confirmed ENG-01 has **not** been read by this agent — no file for it was supplied, so nothing here replies to it.
- **Append-only:** this is a new report. No existing report was edited.

---

## 1. Outcome

Fixed. The nine touch controls that measured under 44 px at 640×360 now measure **46 px** (aim 54 px, fire 72 px) in a live match, with no overlaps and nothing off screen, at both required viewports and at 844×390 / 915×412. Automated gates pass and the work is ready for independent QA verification. No physical device was used and none is claimed.

## 2. Root cause (not a per-button typo)

`src/ui/style.css` tightened the whole control cluster on short screens:

```css
/* short phones (≤ 380 px tall): shrink the cluster a little */
@media (max-height: 380px) {
  body.touch-device .touch-actions { transform: scale(.9); transform-origin: 100% 100%; }
  ...
}
```

Every 360 px landscape phone matches that query, so the transform scaled the **hit areas**, not just the drawing: a designed 46 px button rendered at 41.4 px, the 42 px alt-fire at 37.8 px. That is exactly the arithmetic the audit measured, and it also explains why the numbers were not round: `getBoundingClientRect()` was reporting 46 × 0.9.

One control was undersized even without the transform: `.touch-altfire` was declared 42 px, i.e. under the minimum at every viewport, not only at 360 px tall.

The `scale()` was there for a reason: the arc is placed by absolute `right`/`bottom` offsets from the bottom-right corner, and 10 % compaction keeps the left-most buttons off the centre health/ammo strips on a short screen. Removing the scale without re-spacing the arc puts `#touch-melee` back on top of the ammo panel (measured during the work: 15 px × 36 px overlap). So the fix keeps the compaction and drops only the size reduction.

## 3. Changes

| File | Change |
|---|---|
| `src/ui/style.css` | The `transform: scale(.9)` on `.touch-actions` is replaced by the same compacted arc written out in px inside the same `@media (max-height: 380px)` block (11 offsets + fire 72 px). `.touch-altfire` is 46 px in the base touch rules, so it is no longer below minimum above 380 px tall either. Long explanatory comment records the arithmetic and points at the test. |
| `src/ui/HudSafety.js` | `export const HUD_MIN_TARGET = 44` — the minimum was a bare `44` default. `auditHudBoxes()` now defaults to it. |
| `src/ui/HudLayout.js` | The HUD editor passes `HUD_MIN_TARGET` for touch devices instead of a literal 44, so gate and editor cannot drift apart. |
| `test/touchTargets.test.js` | **New** regression test (5 tests) that reads the real stylesheet, rebuilds the arc geometry at 640×360 and 740×360 and fails on: any scale/zoom/transform on the cluster, any control < 44 px, any control off screen, any self-overlap, and any drift from `HUD_MIN_TARGET`. |
| `tools/hittargets30.mjs` | **New** measuring tool: boots the app on a Vite dev server, enters a real match at a given viewport, dumps rendered boxes and runs the project's own `auditHudBoxes(collectHudBoxes())` gate inside the page. |
| `docs/evidence/team30/` | Before/after geometry JSON and screenshots (see §7). |
| `MESSAGES.md` | Copy-box text for the coordinator (project convention). |

No gameplay, networking, audio, dependency, asset, version, Android or manifest change. No file was reformatted. `git diff --stat`: 3 source files, 1 test, 1 tool, evidence, 1 log.

## 4. Before / after measurements (live match, CSS pixels)

Measured by `tools/hittargets30.mjs` on the app served by Vite (headless Chromium 158, DPR 2, touch + mobile context), 4 s into a Team Deathmatch after the loading screen. Same run conditions for both columns.

| control | before 640×360 | after 640×360 | verdict |
|---|---|---|---|
| `move-pad` (stick surface) | 136×136 | 136×136 | unchanged |
| `touch-sprint` | 46×46 | 46×46 | ok before |
| `touch-fire` | 72×72 | 72×72 | unchanged appearance |
| `touch-aim` | 48.6×48.6 | 54×54 | now the intended 54 px |
| `touch-reload` | 41.4×41.4 ⚠ | **46×46** | fixed |
| `touch-switch` | 41.4×41.4 ⚠ | **46×46** | fixed |
| `touch-jump` | 41.4×41.4 ⚠ | **46×46** | fixed |
| `touch-crouch` | 41.4×41.4 ⚠ | **46×46** | fixed |
| `touch-altfire` | 37.8×37.8 ⚠ | **46×46** | fixed (was 42 px by design) |
| `touch-grenade` | 41.4×41.4 ⚠ | **46×46** | fixed |
| `touch-tactical` | 41.4×41.4 ⚠ | **46×46** | fixed |
| `touch-melee` | 41.4×41.4 ⚠ | **46×46** | fixed |
| `touch-ping` | 41.4×41.4 ⚠ | **46×46** | fixed |
| `view-toggle` | 44×44 | 44×44 | unchanged |

740×360 gives identical numbers (the cluster is anchored bottom-right; only x shifts). 844×390 and 915×412: all controls ≥ 44 px, no overlaps, nothing off screen (the short-screen query does not apply there; alt-fire inherits the new 46 px base).

Separation and reachability (after, both phone viewports): no pairwise overlap between any two controls or between a control and a HUD panel; closest gap **2 px** (`aim`↔`melee`, `crouch`↔`melee`), then 3 px (`fire`↔`altfire`, `fire`↔`switch`, `aim`↔`tactical`); every box is inside 0…W / 0…H with at least 2 px to the bottom edge.

The project's own gate, `auditHudBoxes(collectHudBoxes(), { minTarget: 44 })`, evaluated inside the live page:

- before 640×360: `small-target: touch-reload, touch-switch, touch-jump, touch-crouch, touch-grenade, pause-btn` + `overlap: view-toggle ~ emote-btn`
- after 640×360: `small-target: pause-btn` + `overlap: view-toggle ~ emote-btn`
- after 740×360 / 844×390 / 915×412: the same two items, unchanged.

Both remaining items are pre-existing, outside the arc and outside this task (§9).

## 5. Commands executed and actual results

| Command | Result |
|---|---|
| `git rev-parse HEAD` / `git status --short` | baseline `c888484` verified, tree clean (see §10 for the sandbox incident) |
| `npm ci` | fresh sandbox had no `node_modules`; install ok |
| `npm run lint` | clean, no output |
| `npm test` | **1706 / 1706 pass**, 0 fail (75.6 s). 1701 before this task + 5 new |
| `node --test test/touchTargets.test.js` | 5 / 5 pass (212 ms) |
| `node tools/verify-project.mjs` | `WebGL r157 ancestry verified` |
| `npm run build` | ✓ built in 1.03 s |
| `node tools/hittargets30.mjs before` | baseline numbers in §4 (9 small targets) |
| `node tools/hittargets30.mjs after 640x360,740x360,844x390,915x412` | 0 small arc targets, 0 overlaps, 0 off screen |
| `git push origin arena/40b6e92f-my-shooter-game` | `c888484..94ae5f6` |
| CI run `50642061980` (push) | ✓ Tests + web build 2m16s · ✓ Debug APK 3m35s |

No release or tag was created (latest remains `apk-1.9.45-r157`); merging and releasing are not this task's business.

## 6. Regression test

`test/touchTargets.test.js` is deliberately independent of a browser: it parses `src/ui/style.css`, applies the cascade in file order, and rebuilds each control's box from its `right`/`bottom` offset and size. It fails if anyone reintroduces a `transform`/`scale`/`zoom` on `.touch-actions` in the short-screen block, drops a control below 44 px, pushes one off screen, makes two overlap, or lets the CSS drift from `HUD_MIN_TARGET`. It also proves the gate is not toothless: a 43 px box is still reported as `small-target`.

## 7. Evidence (in the repository at the tested SHA)

- `docs/evidence/team30/before.json`, `after.json` — full geometry, computed styles, gate verdicts
- `docs/evidence/team30/before-640x360.png`, `before-740x360.png`
- `docs/evidence/team30/after-640x360.png`, `after-740x360.png`, `after-844x390.png`, `after-915x412.png`
- `tools/hittargets30.mjs` — the measuring tool (portable: `CHROMIUM_PATH`, otherwise a bundled Chromium; it needs the Vite dev server because it imports the project's own gate module)

## 8. Scope discipline

Not touched: `src/main.js`, input/gameplay code, the pointer/hold-button bindings, networking, audio, the Android project, dependencies, version files, tests owned by other tasks (none edited or deleted), historical/Unity reconstruction assets. Caption font sizes (7.5 px on these buttons) were left alone — they are a legibility question, not a hit-area question, and changing them would move label geometry inside a 46 px circle.

## 9. New findings, reported not fixed (out of this task's scope)

1. **`pause-btn` renders 44×30 px** at every viewport tested — below the 44 px minimum, flagged by the project's own gate. Fixing it means changing the top bar's height/layout, which is a different change from the touch arc; it needs a task of its own.
2. **`view-toggle` overlaps `emote-btn`** — reported by the gate before and after this work.
3. **`tools/hud-audit.html` is currently meaningless.** Its server (`tools/hud-audit-server.py`) allows only `/src/ui/style.css` and answers **404 for `/src/ui/styles/hud.css|modals.css|…`**, so since the stylesheet was split into `@import`s the fixture measures unstyled markup. Running it here produced 0/45 clean cases and `check-hud-report.mjs` failed on every one of them — with a `pause-btn` of 30×30 and a `move-pad` overlapping `fire`, i.e. the signature of missing CSS, not of this change. Pre-existing; recommended P2 follow-up. Because of it, the 45-case matrix could not be used as evidence here and the live in-match probe was used instead.

## 10. Limitations and unverified items

- **No physical device, no real finger.** Headless Chromium 158 with SwiftShader, DPR 2, CSS pixels. Touch *handling* was exercised only to the extent of entering a match; per-control taps were not simulated this run.
- **Safe-area insets were 0** (`env()` resolves to 0 in headless). Offsets of 21–24 px from the bottom are compatible with typical 16–24 px gesture-bar insets, but that arithmetic was not measured; a device/emulator with insets is unverified.
- **iOS Safari untested**; the layout uses `position: absolute` + `calc()`/`env()` only.
- **The breakpoint boundary (381–390 px tall) is unchanged** apart from alt-fire 42→46 px; the visual jump across 380 px is smaller than before but not eliminated.
- **2 px minimum gaps** are tight by design. They are larger than the previous effective separation (2.7 px at a smaller button size) but a gloved/damp finger test was not performed.
- **Rotation** and the HUD editor's per-slot scale (< 100 %) can still push a control under 44 px — that is the player's explicit choice and the editor already warns.
- Sandbox incident worth recording: this session's workspace had been reset to `b607d08` with a stale modified tree and no `node_modules`. The required baseline was restored from `origin/arena/40b6e92f-my-shooter-game`; the stale tree was preserved with `git stash push -u -m "stale-snapshot-restored-20261218-pre-TASK-ENG-01"` (stash@{0}); it was **not** popped and remains available. Nothing was force-pushed and no other branch was touched.

## 11. Requests for independent QA verification

1. Re-measure at 640×360 and 740×360 with your own tooling; confirm every control ≥ 44 px and no pairwise overlap (the numbers are reproducible: 46/54/72 with a 2 px minimum gap).
2. Perform real taps: each of the eight previously-small controls must fire exactly once and no neighbour must trigger, paying special attention to `crouch`↔`melee`, `altfire`↔`switch`, `altfire`↔`fire`, and `grenade`↔`tactical`.
3. Check across the 380 px breakpoint (e.g. 800×374 vs 800×382): no control should change size across it, only spacing.
4. Verify on a phone or emulator **with safe-area insets** (notch/gesture bar): the bottom row sits 21 px up and the arc is anchored to the bottom-right corner.
5. Rule on §9 items 1–3 and tell me whether any of them belongs in scope for QA sign-off.

---

### Appendix A — the short-screen arc as committed (`@media (max-height: 380px)`)

```
fire 72x72 @ right 61 bottom 83     aim 54x54 @ 135/76     reload 46 @ 101/146
jump 46 @ 41/153     grenade 46 @ 160/134     tactical 46 @ 188/84
melee 46 @ 176/24    ping 46 @ 27/208     crouch 46 @ 128/21
altfire 46 @ 78/21   switch 46 @ 27/21
```
