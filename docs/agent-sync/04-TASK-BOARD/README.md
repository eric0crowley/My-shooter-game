# 04-TASK-BOARD — task status and board documents (index + status record)

Board documents are **indexed** (see `INVENTORY.md` for ids, sizes and dates), with one exception:
`PROJECT-STATUS-BOARD.md` is copied here **in full** because it is the living one-page status the
owner asked for (decision D2, 2026-12-20). This file is the place where a future Engineering session
records task status — never by editing a report.

## Current task status (as of the 2026-12-22 snapshot, sync 8)

| Task | Status | Evidence | Notes |
|---|---|---|---|
| TASK-BASELINE-AUDIT-01 | COMPLETE (read-only audit) | `01-ENGINEERING-REPORTS/ENG-RPT-20261220-01-…` | Produced findings ENG-01…ENG-07 |
| TASK-ENG-01 — mobile HUD touch targets | **PARTIAL** | `01-ENGINEERING-REPORTS/ENG-RPT-20261220-02-…`, `02-REVIEW-REPORTS/QA-REVIEW-20261220-02-…` | Box geometry and centre hit routing verified at four viewports; real hit shape, multi-touch, safe-area, other modes and physical devices unverified. Do not close it. |
| TASK-ENG-02 — pause target + toggle/emote collision | **PARTIAL** | `ENG-RPT-20261220-03`, `QA-REVIEW-20261220-03`; commit `373e4d6`; CI `50658335539` green | Independent QA confirmed the six landscape layouts (44×44, 10 px gap, correct centre/axis routing) and confirmed a **new P1 portrait collision** (emote over the score bar, 42.89×34 CSS px at 390×844) plus incomplete rounded-corner hit shape. Not closed. |
| TASK-PROJECT-WIDE-AUDIT-01 — full technical/gameplay audit | COMPLETE (read-only) | `ENG-RPT-20261220-05` (36 findings, A–F), `ENG-RPT-20261220-07` (decision package) | No source change. Delivered triage, ranked backlog and phased roadmap P0–P3. |
| TASK-QA-04 — verify ENG-02 at `373e4d6` | **PARTIAL** | `QA-REVIEW-20261220-03`, `QA-04-STATE` | Portrait regression + corner hit shape withheld acceptance. |
| PROJECT-WIDE-QA-01 — independent playability audit | **PARTIAL** | `PROJECT-WIDE-QA-AUDIT-01`, `PROJECT-WIDE-QA-01-STATE` | 12 mode/map scenes + one natural TDM; PW-01…PW-06; no device, no audio, no human playtest. |
| TASK-INFRA-01 — Agent-Sync mirror | COMPLETE (living) | `ENG-RPT-20261220-04/06`, `SYNC-MANIFEST.md` | 27 full copies after sync 8 (adds `ENG-RPT-20261222-MASTER-AUDIT-01.md`); external QA `1c4mvj0a_H2qWreUVfsWiWkrtXC7G1YyO` indexed pending Drive copy. |
| **P0 — pin + browser smoke + docs** | **COMPLETE** | `ENG-RPT-20261221-09`; `project-manifest.json`; `test/browserSmoke.test.js`; CI `50842070052` | Build pinned to `2dabca0`, a real browser smoke test now runs inside `npm test` (1727 tests), README/TODO-FA/ROADMAP reconciled. `apkSha256` still null (AUD-I05). |
| **QA-REVIEW-PW01-01 — independent verification of PW-01** | **FAIL** | `02-REVIEW-REPORTS/PW01-FINAL-VERIFICATION.md` (5,643 B), `PW01-STATE.md`, `XP-REPORT-PW01.md`; evidence `PW01-EVIDENCE.zip` indexed | Seven viewports, exhaustive pairwise boxes, 140 hit samples: at **320×568** the ready streak button (48×48 at 264,110) overlaps the top status bar (304×38 at 8,116) by **48×38**; the other six viewports are clean and every sampled point routes to its own control. Natural streak activation, devices, safe-area and other modes remain unverified. Source remediation is outside QA. |
| **PW-01 — portrait HUD collision** | **PARTIAL (re-tested on `a3022af`: PW-01b did not reproduce; natural streak `[unverified]`)** | `ENG-RPT-20261220-08`; commit `b9f3650`; `docs/evidence/pw01/` | Three collisions measured (emote×bar 1496 px², toggle×bar 850/170 px², pause×radar up to 1804 px²), all 0 after the fix; regression tests fail when the CSS is reverted. Request `QA-REVIEW-PW01-01` filed — not self-approved. |
| **Browser test infrastructure** | COMPLETE | `docs/BROWSER-TEST-SETUP-FA.md`, `tools/install-chromium.mjs` | Playwright's browser CDN is blocked here, so `npm run browser:install` installs a pinned portable Chromium (sha1 verified, ~3 s); the harness picks it up automatically. |
| TASK-INFRA-01 — GitHub agent-sync mirror | IN PROGRESS → this directory | `README.md`, `SYNC-MANIFEST.md` | Self-approved? No. Awaiting coordinator review |
| ~~ENG-02 finding — no verified-build record for HEAD~~ | **RESOLVED (P0)** | `project-manifest.json`, `ENG-RPT-20261221-09` §2 | Now pins `2dabca0` / CI `50842070052`, with `previousGood` and `olderVerifiedBuild` kept and `apkSha256` documented as null |
| Audit fixture 404 (`hud-audit-server.py`) | OPEN (P2) | ENG-RPT-20261220-02 §9, QA-REVIEW-20261220-02 | Independently reproduced twice |
| Tactical `pointerdown` without `click` | OPEN, unowned | QA-REVIEW-20261220-02 | Needs its own task |

## Board documents in Drive (indexed only)

| Source file | Drive id | Bytes | Modified | Role |
|---|---|---|---|---|
| `TO-CODER-TESTER_SEQ88.md` | `1D9HUStaUavxEuoHgZloNdwYdfRCL339l` | 5,081 | 2026-12-17 | Current sequence board at the snapshot date |
| `REMAINING-WORK-FA-2026-12-15.md` | `1OdPg4jz-sX6Mb1DFT2kHyNHEDoddH50Y` | 6,080 | 2026-12-15 | Persian list of remaining work |
| `AGENT2-WORK-DIVISION-2026-12-15.md` | `1uiAC1Wo1PwQ3boFUi5DHAk1sAd0JHm-5` | 3,375 | 2026-12-16 | Division of work between the two agents |
| `MASTER-BACKLOG-REVIEW-AGENT2.md` | `1YzRFhqonigXHxYUXW2Ve7DA1wn5Ru9gM` | 4,943 | 2026-12-12 | Review of the master backlog |

Links: `https://drive.google.com/file/d/<id>/view`

## Rule

Status changes are recorded **here** and in the handover, with the report that justifies them. A
report is never edited to reflect a later decision; a new report is published instead.
