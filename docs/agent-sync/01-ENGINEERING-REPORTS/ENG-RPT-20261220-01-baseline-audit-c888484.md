# RAGE OF FIGHT — ENGINEERING BASELINE AUDIT

- **Report ID:** ENG-RPT-20261220-01
- **Task ID:** TASK-BASELINE-AUDIT-01 (READ-ONLY assignment)
- **Agent ID:** ENG-LEAD-01 `[inferred: first engineering session, no ID was issued]`
- **Timestamp (UTC):** 2026-12-20T13:40Z (commands executed 13:35:46Z → 13:37:29Z)
- **Branch:** `arena/40b6e92f-my-shooter-game`
- **Commit SHA:** `c888484b0b4e1eb14633b73ed959b14370ceab12`
- **Verification status:** gates PASS at this SHA; device, LAN and several gameplay loops UNVERIFIED (see §11)
- **Related reports:** none received. QA reports are unknown to this agent at the time of writing — no QA report has been read, so no reply exists yet.
- **Source changes made:** NONE. Working tree was clean before and after (`git status --short` → 0 lines).

---

## 1. Scope and method

Read: AGENTS.md, START-HERE.md, README.md, STATE.md, AUTONOMOUS_DEVELOPMENT_STATE.md, ROADMAP.md, project-manifest.json, docs/HANDOVER-Rage-of-Fight.txt, docs/ASSET_LICENSES.md, .github/workflows/android-debug-apk.yml, android/variables.gradle, android/keystore/README.md, package.json/version.json, src tree, test tree.

Executed (this SHA, this workspace): `git rev-parse/status/log`, `git merge-base`, `git diff --stat origin/main..HEAD`, `gh run list`, `gh run view --json jobs`, `node tools/verify-project.mjs`, `npm run lint`, `npm test`, `npm run build`, `npm audit --omit=dev`, plus a live browser probe for touch-target geometry.

Environment: Node v22.22.3, npm 10.9.8, Linux sandbox, Chromium 133 in SwiftShader (~1.8 fps), no physical device, no audio.

---

## 2. Repository integrity and authoritative source

| Item | Finding | Status |
|---|---|---|
| Branch / HEAD | `arena/40b6e92f-my-shooter-game` @ `c888484`, tree clean | VERIFIED |
| Relation to main | `origin/main` = `b607d08` is an ancestor; branch is **239 commits ahead** | VERIFIED |
| Branch vs main diff | 3,294 files, +108,888 / **−1,674,626** lines | VERIFIED |
| Cause of deletions | `unity-reconstruction/` and `recovered/` still exist on main, removed on the branch; AGENTS.md and ASSET_LICENSES call both historical/non-gameplay | VERIFIED |
| Published release | `apk-1.9.45-r157` built from `396a1463` = **89 commits behind HEAD** | VERIFIED |
| Manifest verifiedBuild | source `828c03d`, run 211 = **18 commits behind HEAD** | VERIFIED |
| Stash | `stale-snapshot-restored-20261220` present; must not be popped (documented in repo STATE) | VERIFIED |

**P2 — branch/main strategy:** because main still carries the Unity reconstruction and `recovered/`, a plain merge of this branch into main would delete 1.67 M lines. This needs an explicit, documented decision (branch = source of truth, main left frozen) rather than an implicit merge.

**P1 — no verified build record for HEAD.** The newest APK identity for HEAD exists only in CI check annotations and a 14-day artifact. `project-manifest.json` still points at `828c03d`.

---

## 3. Documentation inconsistencies

| Doc | Claim | Reality at this SHA | Class |
|---|---|---|---|
| README.md | status table dated 2026-12-01: 771 tests, APK test36, version 1.8.3 | 1,701 tests; version 1.9.45 / versionCode 96 | P1 |
| project-manifest.json | verifiedBuild/published point 18 and 89 commits behind | HEAD not recorded | P1 |
| START-HERE.md | names `396a1463` as the reference base | that is the r157 release source, an ancestor 89 commits back — reads like the branch base | P2 |
| ROADMAP.md | all 16 milestones unticked | STATE/checkpoints describe substantial progress on many | P2 |
| AUTONOMOUS_DEVELOPMENT_STATE.md | oldest blocks still say "Current: LAN admission", 1,613/1,616 tests | chronological log, now 80 long lines; newest state is at the end, the word "Current" is stale | P2 |
| Drive XP-REPORT | last entry XP-044 | local `MESSAGES.md` now carries XP-045; Drive copy not appended (42 KB, truncated reads, non-atomic writes) | P3 |
| "physical device unverified" | stated by README and manifest | true today | VERIFIED-consistent |

---

## 4. Architecture and dependencies

- VERIFIED: Three.js ^0.160, Vite ^8.3.8 (rolldown), Capacitor ^8.6.2, three-mesh-bvh, jsqr + qrcode-generator (LAN pairing), ws (relay); Playwright 1.63 is dev-only; no `engines` field.
- VERIFIED: 269 modules / 55,363 lines under `src/`; `src/main.js` is the composition root at 1,546 lines with ~100 wired exports; `src/ai/EnemyManager.js` is 1,198 lines under a self-imposed `<=1200` guard (`test/enemyModularAndWorldDispose.test.js`).
- VERIFIED build output: `main` 709 kB, `three` 660 kB, `maps` 394 kB, `ai` 342 kB, CSS 146 kB; bundler emits a chunk-size warning and suggests `codeSplitting`.
- VERIFIED hygiene: zero TODO/FIXME/HACK, zero `console.log` in `src`, zero `eslint-disable` in src/test/tools.
- P2 HYPOTHESIS: the composition root and the line-capped EnemyManager are the two highest-risk change surfaces; the cap pushes future work into awkward splits.
- P2 VERIFIED: 22 `innerHTML = \`…\`` sites in `src`; the inspected ones interpolate internal constants only (feature names, rarity labels, swatches). No chat feature exists and remote names are written via `textContent`. A full sweep of all 22 is still recommended before any LAN-facing UI grows.

---

## 5. Gameplay systems

VERIFIED present: 9 menu launch paths (`tdm, dom, hp, ffa, snd, gungame, br, zombie, training`), 15 map modules, S&D compatibility on 5 maps, BR on 3 maps, mode/map compatibility with an auto-fallback (covered by `test/modeMapHandoff29.test.js`).

VERIFIED in earlier sessions on this same branch (not re-run in this audit): TDM/DOM/HP/FFA/S&D boot and play; player death, respawn, spawn protection; guided tutorial 1/5→5/5.

UNVERIFIED by this audit: full BR loop, zombie mode, gun-game progression, ranked/practice settlement, LAN multiplayer end-to-end.

Coverage shape: 296 test files, BR referenced by 109 of them, S&D by 49, zombie 48, DOM 42, TDM 20, FFA 18, gun game 9 — mode coverage is uneven, and the two smallest surfaces (gun game, TDM) are the ones with the least regression weight.

---

## 6. Build and test infrastructure — executed results

```
node tools/verify-project.mjs   → "WebGL r157 ancestry verified"
npm run lint                    → eslint .  (clean, exit 0)
npm test                        → # tests 1701 | # pass 1701 | # fail 0 | ~89 s
npm run build                   → ✓ built in 1.24 s  (chunk-size warning, exit 0)
npm audit --omit=dev            → found 0 vulnerabilities
```

CI (workflow "Android debug APK", 6 min/run): verify-project → lint → audit-probes → shader smoke → real WebGL smoke → 3 map view budgets → session-qa → tests → build → results-layout → production boot smoke → debug APK (zipalign + apksigner v1/v2/v3 + aapt2) → API 35 WebView match/Back QA on an emulator.

Latest three runs, all green: `50627050306` (9bc3d86), `50627707770` (03ed36e), `50629048928` (c888484). Observed only after the run finished — no green claim for any commit without a run id.

Gap VERIFIED: `test/hudSafety.test.js` exercises `auditHudBoxes` only with synthetic boxes. Nothing connects that checker to the real layout, and CI runs `results-layout.mjs` (results screen) but no live HUD geometry audit.

---

## 7. Known technical issues

| ID | Class | Issue | Evidence |
|---|---|---|---|
| ENG-01 | P1 | 9 of 12 touch buttons measure 38–41 px at 640×360, below the project's own 44 px minimum (`src/ui/HudSafety.js` `minTarget=44`); captions are 7.5 px | live probe: reload/switch/jump/crouch/grenade/tactical/melee/ping = 41×41, altfire = 38×38, sprint/aim 46/49, fire 72 |
| ENG-02 | P1 | Verified-build record not pinned to HEAD | manifest vs `git rev-list` |
| ENG-03 | P1 | `android/keystore/rof-debug.keystore` is tracked in git | `git ls-files`; documented in `android/keystore/README.md` as the development signer, explicitly not a store key, with a no-rotation policy |
| ENG-04 | P2 | Banner/announcement layer used to be painted under the score strip (`z-index 3` vs `6`, 22 px overlap at 390 px tall); fixed in `9bc3d86` on this branch, **not yet independently reviewed** | `src/ui/styles/hud.css`; before/after screenshots in repo `docs/evidence/team29/` |
| ENG-05 | P2 | `#touch-tactical` lost its caption because the count replaced `button.textContent`; fixed in `cb7e741` | `src/match/Phase2Runtime.js`, `test/tacticalLabel29.test.js` |
| ENG-06 | P2 | LAN trust boundary: `src/net/Netcode.js` enforces a per-second damage budget and `test/lanHostDamageAdmission.test.js` exists, but an older state note ("guest still chooses damage amount and target") was never closed by a fresh read | code + test present; authority claim UNVERIFIED |
| ENG-07 | P3 | 3.2 MB `docs/images/menu-mockup-v3.png` tracked (documentation weight only) | `git ls-files -z | xargs du` |

No P0 was verified in this audit.

---

## 8. Performance risks

- VERIFIED: an offline budget probe exists (`tools/perf-baseline.mjs`) and CI enforces draw-call/triangle budgets for Qayen, Island and Alcatraz fixed views.
- VERIFIED GAP: there is **no** FPS, frame-time, thermal or memory measurement on real hardware anywhere in the repo. ROADMAP item 2 (three performance tiers, multi-match stability) is open. The stated reference is Galaxy A52 at ≥30 fps, ≤90 draw calls, ≤150 k triangles.
- VERIFIED: in this sandbox SwiftShader renders ~1.8 fps and `src/main.js` caps frame delta at 0.25 s, so in-game time advances at ≈0.4× wall time here. Any timing measurement taken in this environment must be normalised or it will be wrong (this already caused one mistaken bug report earlier in the project).
- P2 HYPOTHESIS: boot cost is dominated by shader compilation (a 15.3 s first-world render was measured under SwiftShader); unmeasured on a real GPU.
- VERIFIED: 77 MB of public assets, 80 MB dist; four GLB files account for ~11 MB. Cold-start weight on a mid-range phone is unmeasured.

---

## 9. Android and browser compatibility

- VERIFIED: `version.json` = 1.9.45 / versionCode 96, consistent with `package.json` and the in-game brand string; `test/versionConsistency.test.js` guards it.
- VERIFIED: workflow builds with JDK 21, SDK/build-tools 36, minSdk 24, targetSdk 36, and verifies zipalign, apksigner (v1+v2+v3) and aapt2 badging before publishing the sha256 in a check annotation.
- VERIFIED: the only runtime gate is an x86_64 API 35 emulator with a WebView that differs from real devices. Physical device, thermal behaviour, battery and real-network LAN are untested; the manifest itself says `physicalDevice: unverified`.
- Browser compatibility: Chromium 133 is the only engine exercised (CI Playwright + this sandbox). Firefox/WebKit are untested — an assumption of cross-browser parity would be unfounded.

---

## 10. Asset provenance

- VERIFIED: `docs/ASSET_LICENSES.md` plus per-folder `NOTICE.md`/`LICENSE.txt`. MIT adaptations (counter-strike-in-browser, claude-of-duty, dustline, riposte) record upstream commit ids and state explicitly that no upstream assets were copied. CC0 packs (Quaternius, Poly Haven, Kenney, OpenStrike, cc0-sfx), CC BY 4.0 Sketchfab props with attribution in CREDITS.md, owner-purchased SFX with NOTICE. Rodin-generated characters carry UUIDs and GLB hashes; 93 unverified FBX clips are documented as rejected.
- P2 HYPOTHESIS: `public/third-party/dustline/view_deagle.glb` (412 KB, MIT-attributed) is a weapon model from another project; confirm whether it ships as a view model and whether the attribution is visible where required.
- P2 UNVERIFIED: whether CC BY 4.0 attributions are surfaced in-product (CREDITS.md exists; no in-game credits surface was verified in this audit).

---

## 11. Critical blockers

1. **No physical-device qualification.** FPS/thermal/memory and real Android WebView behaviour are unknown; ROADMAP items 2 and 15 cannot close without it.
2. **No verified build record for HEAD** (ENG-02) — the project cannot state "this SHA was built and its APK hash is X" without reading a 14-day artifact.
3. **LAN and multiplayer are unqualified** end-to-end (no real-network run, authority model not re-read).

---

## 12. Recommended next engineering task (single, highest value)

**TASK-ENG-01 — Close ENG-01 with a live HUD geometry audit.** Add a test that boots the built game at 640×360 and 740×360 in headless Chromium, measures every interactive HUD box, and fails when any is below the 44 px rule the project already declares; then fix the offending CSS. Rationale: it is measured, reproducible, violates the project's own documented rule, affects the primary input method on mid-range phones, and it converts an existing dormant checker into a real gate. Scope is small and reversible; no rule or layout redesign is implied.

Runner-up tasks, in order: TASK-ENG-02 pin the verified-build record to HEAD (ENG-02); TASK-ENG-03 produce the performance baseline or explicitly document the device gap as a release blocker; TASK-ENG-04 one-pass documentation refresh (§3); TASK-ENG-05 documented branch/main strategy.

---

## 13. Requests for independent QA verification

1. Are the 5 HUD commits on this branch (`1d00fdb`, `cb7e741`, `9bc3d86`, `03ed36e`, `c888484`) acceptable in code review, and do they regress any HUD layout at 844×390 / 740×360 / 640×360?
2. Does the touch-target finding reproduce on a real device viewport (browser devtools emulation with a 6.1" class device at 360 px height)?
3. Is the S&D round-end banner («راند را باختید / زمان راند تمام شد») legible in real conditions, including under the bomb chip?
4. Does the LAN damage-authority path actually reject an over-budget or mis-targeted guest packet today? (Code reading alone is not enough.)
5. Any observed case where in-game timers visibly disagree with wall-clock on a real device (the 0.4× skew here is an emulation artefact and must not be reported as a game bug)?

---

## 14. Evidence index

- Repository: branch `arena/40b6e92f-my-shooter-game` @ `c888484b0b4e1eb14633b73ed959b14370ceab12`, tree clean.
- CI run ids: `50627050306`, `50627707770`, `50629048928` (all success; jobs "Tests + web build" and "Debug APK").
- Local gates executed 2026-12-20T13:35:46Z–13:37:29Z: verify-project, lint, 1701/1701 tests, build, npm audit.
- Live measurement script for ENG-01: `tools/labels29.mjs` (workspace), output 640×360 captured in this session's log.
- HUD fix evidence in repo: `docs/evidence/team29/banner-snd-real.jpg`, `ffa-death.jpg`, `tactical-before.jpg` / `tactical-after.jpg`.

*Published read-only. This file is append-only: corrections go into a new report with a new ID that references this one.*
