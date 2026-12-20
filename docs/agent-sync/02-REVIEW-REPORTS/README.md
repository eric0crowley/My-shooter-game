# 02-REVIEW-REPORTS — independent QA, mirrored in full

Source: Drive `RAGE-OF-FIGHT — Agent-Sync / 02-REVIEW-REPORTS`
(`1rKTzIhhOS4v8TWj5bkVe4IV9R_l6fS-a`). Fifteen files existed at the 2026-12-20 sync-2 snapshot:
eleven text files copied here byte-for-byte, four evidence archives indexed by link.

| Report | Local file | Drive id | Bytes | Date | Reviewed SHA |
|---|---|---|---|---|---|
| QA-REVIEW-20261220-01 | `QA-REVIEW-20261220-01-engineering-cross-review.md` | `1IK6L2HD7XHydKr22llkegcdWVmQmAvhn` | 14,167 | 2026-12-20 | `c888484b0b4e1eb14633b73ed959b14370ceab12` |
| QA-REVIEW-20261220-02 | `QA-REVIEW-20261220-02-ENG-01-VERIFICATION.md` | `1YOguhXHL4NPrV2Xi2o0leht6hJFCXXRx` | 7,654 | 2026-12-20 | `94ae5f6237bc43a345d9e8f50e68542ec553c5a2` vs `c888484` |
| QA-02 state | `QA-02-STATE-20261220.md` | `1RgLIC-CAJsimygfDQuAvZx6VxAi7QA1N` | 1,373 | 2026-12-20 | `c888484` |
| QA-03 state | `QA-03-STATE.md` | `1wEy1E6Yal7hVnG9bCY0F3xzNM_H5cKUJ` | 480 | 2026-12-20 | `94ae5f6` |
| XP-REPORT-QA-03 | `XP-REPORT-QA-03.md` | `1j0K_ievhMWl4qEVJqn9o2Q1B2JtOrwmm` | 568 | 2026-12-20 | `94ae5f6` |
| QA-REVIEW-20261220-03 | `QA-REVIEW-20261220-03-ENG-02-VERIFICATION.md` | `1EEhR7slCREUDwGfKR2c88WGmbqcZZ8n6` | 12,370 | 2026-12-20 | `373e4d6` |
| QA-04 state | `QA-04-STATE.md` | `1jJe7fG9vesVIJRU2dq2bt8HfuhchEf74` | 591 | 2026-12-20 | `373e4d6` |
| XP-REPORT-QA-04 | `XP-REPORT-QA-04.md` | `1Vb_XsyN0qCAluB4ysoG8PioHJLkpvnZ7` | 541 | 2026-12-20 | `373e4d6` |
| PROJECT-WIDE-QA-AUDIT-01 | `PROJECT-WIDE-QA-AUDIT-01-20261220.md` | `17dOkjMGh_AuLUyDXa0_b8I3EkuH41SDM` | 24,450 | 2026-12-20 | `4b198a0` |
| PROJECT-WIDE-QA-01 state | `PROJECT-WIDE-QA-01-STATE.md` | `1GNloZIBBz0lDra_si0Z03ecJwWZnpyHk` | 630 | 2026-12-20 | `4b198a0` |
| XP-REPORT-PROJECT-WIDE-QA-01 | `XP-REPORT-PROJECT-WIDE-QA-01.md` | `1qtm7bCuvG2aBqkBauQ2mdJrtVyLWCoez` | 553 | 2026-12-20 | `4b198a0` |

Evidence archives (indexed only, not copied — several MB of screenshots and JSON):

| Archive | Drive id | Size (B) | Status |
|---|---|---|---|
| `QA-03-evidence-94ae5f6.zip` | `12Vs6AEfDyWvvENwDX0Xi0UFYnsCQRUa9` | 3,542,054 | INDEXED ONLY — `https://drive.google.com/file/d/12Vs6AEfDyWvvENwDX0Xi0UFYnsCQRUa9/view` |
| `QA-REVIEW-20261220-01-evidence.zip` | `1kCdcLk8Z188gZWzltXb06GSiw6jXuVIN` | 896,576 | INDEXED ONLY — `https://drive.google.com/file/d/1kCdcLk8Z188gZWzltXb06GSiw6jXuVIN/view` |
| `QA-04-evidence-373e4d6.zip` | `15C5knGd1ZSBVdO_6gp2rWSrFqidTp0hK` | 9,713,973 | INDEXED ONLY — `https://drive.google.com/file/d/15C5knGd1ZSBVdO_6gp2rWSrFqidTp0hK/view` |
| `PROJECT-WIDE-QA-01-EVIDENCE-4b198a0.zip` | `1OER7DpZy5nN35wD2zCDUYvJqzkJEgQlI` | 8,092,073 | INDEXED ONLY — `https://drive.google.com/file/d/1OER7DpZy5nN35wD2zCDUYvJqzkJEgQlI/view` |

## What the two reviews establish

**QA-REVIEW-20261220-01** (cross-review of ENG-RPT-20261220-01, at `c888484`):
ENG-01 geometry independently reproduced in simulated Chromium at three viewports (nine controls
41.4×41.4, alt-fire 37.8×37.8; alt-fire 42×42 even at 844×390). ENG-02/ENG-03 existence confirmed,
severity not. ENG-04/05/06 partially confirmed by code reading plus targeted tests (19/19). ENG-07
confirmed at 3,288,501 bytes. It also disputes categorical wording ("HEAD was not built") and asks
Engineering seven questions.

**QA-REVIEW-20261220-02** (verification of TASK-ENG-01 at `94ae5f6`): verdict
**PARTIAL — not a global HUD pass**. The arc size fix is confirmed for four simulated viewports and
the default TDM layout (46/54/72 px, gaps 2/5/3/4 px at 360-tall, 16/6/5/7 px at 382). It confirms
`pause-btn` at 44×30 and a **real hit-routing defect** where `elementFromPoint` at the view-toggle
centre returns `emote-btn`; it also confirms the audit fixture's 404s. It judges the static
regression test a useful guardrail that must not be described as browser hit testing.

Both QA defects were addressed in TASK-ENG-02 (commit `373e4d6`, report ENG-RPT-20261220-03); the
fixture 404 and the tactical `pointerdown`-without-`click` observation remain open.

## Note on QA-03

`QA-03-STATE.md` records that QA-03 tested the exact SHA `94ae5f6` read-only, ran the full suite
(1,706/1,706 on Node 22), and stopped pending assignment. Its report is
`QA-REVIEW-20261220-02-ENG-01-VERIFICATION.md`.

## QA of TASK-ENG-02 and the project-wide QA audit (sync 2)

**QA-REVIEW-20261220-03** (verification of TASK-ENG-02 at `373e4d6`) exists as of sync 2 and
replaces the earlier "not yet published" state: verdict **PARTIAL**. It confirms the landscape fixes
at six viewports (44×44 boxes, 10 px gap, sampled centre/axis routing correct) and records a **new
P1 portrait collision** at 390×844 where the emote control overlaps the score bar, plus an
incomplete corner hit shape on the rounded pause target. `QA-04-STATE.md` and `XP-REPORT-QA-04.md`
are its checkpoint files.

**PROJECT-WIDE-QA-AUDIT-01** (at `4b198a0`) is an independent project-wide gameplay/quality
evaluation: verdict **PARTIAL**, twelve mode/map initializations plus one naturally completed TDM,
with `PROJECT-WIDE-QA-01-STATE.md` and `XP-REPORT-PROJECT-WIDE-QA-01.md` as its checkpoints. Neither
QA document substitutes for a physical-device or human playtest.
