# 02-REVIEW-REPORTS — independent QA, mirrored in full

Source: Drive `RAGE-OF-FIGHT — Agent-Sync / 02-REVIEW-REPORTS`
(`1rKTzIhhOS4v8TWj5bkVe4IV9R_l6fS-a`). Nineteen files existed at the 2026-12-22 sync-6 snapshot:
fourteen text files copied here byte-for-byte, five evidence archives indexed by link.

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
| **PW-01 final verification** (sync 6) | `PW01-FINAL-VERIFICATION.md` | `1VYditVIDpai4dYDcMfRdaQHDSf4gCCoN` | 5,643 | 2026-12-22 | `b9f3650` (from branch head `c391605`) |
| PW-01 QA state | `PW01-STATE.md` | `145KxeOHVe2IFoVwnN2D8etVKQSluDARO` | 544 | 2026-12-22 | `b9f3650` |
| XP-REPORT-PW01 | `XP-REPORT-PW01.md` | `1Au0kY5QcBJcwpoBQBoDidysnr-8w0JAR` | 470 | 2026-12-22 | `b9f3650` |

Evidence archives (indexed only, not copied — several MB of screenshots and JSON):

| Archive | Drive id | Size (B) | Status |
|---|---|---|---|
| `QA-03-evidence-94ae5f6.zip` | `12Vs6AEfDyWvvENwDX0Xi0UFYnsCQRUa9` | 3,542,054 | INDEXED ONLY — `https://drive.google.com/file/d/12Vs6AEfDyWvvENwDX0Xi0UFYnsCQRUa9/view` |
| `QA-REVIEW-20261220-01-evidence.zip` | `1kCdcLk8Z188gZWzltXb06GSiw6jXuVIN` | 896,576 | INDEXED ONLY — `https://drive.google.com/file/d/1kCdcLk8Z188gZWzltXb06GSiw6jXuVIN/view` |
| `QA-04-evidence-373e4d6.zip` | `15C5knGd1ZSBVdO_6gp2rWSrFqidTp0hK` | 9,713,973 | INDEXED ONLY — `https://drive.google.com/file/d/15C5knGd1ZSBVdO_6gp2rWSrFqidTp0hK/view` |
| `PROJECT-WIDE-QA-01-EVIDENCE-4b198a0.zip` | `1OER7DpZy5nN35wD2zCDUYvJqzkJEgQlI` | 8,092,073 | INDEXED ONLY — `https://drive.google.com/file/d/1OER7DpZy5nN35wD2zCDUYvJqzkJEgQlI/view` |
| `PW01-EVIDENCE.zip` | `1z2bgDLoTLtpcl1yGDUEIPF-2lfZXxXpC` | 2,022,250 | INDEXED ONLY — `https://drive.google.com/file/d/1z2bgDLoTLtpcl1yGDUEIPF-2lfZXxXpC/view` |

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

## PW-01 independent verification (sync 6, 2026-12-22)

**`PW01-FINAL-VERIFICATION.md` — verdict FAIL.** An independent QA session fetched branch HEAD
`c391605`, tested the exact target `b9f3650` (proven ancestor), and ran an exhaustive pairwise
rectangle probe over radar / top-bar / view / emote / pause / streak at seven viewports, plus
`elementFromPoint` sampling at 140 centre-and-edge points.

- **The defect it found:** at **320×568** the ready kill-streak button (`streak` box `264,110,48,48`,
  DOM-unhidden) overlaps the top status bar (`8,116,304,38`) by **48×38 px**. The other six
  viewports — 360×800, 390×844, 412×915, 640×360, 740×360, 844×390 — have **no** unintended pair
  overlap, and every sampled control point resolves to its own button.
- **Why the committed regression tests missed it:** they test a fixed pair list that omits
  `top-bar × streak`, they never include 640×360, and they unhide streak without deciding whether
  the visible ready state is the state under test. 13/13 of Engineering's tests pass on the failing
  layout.
- **What it does not claim:** no natural achievement/activation of a streak, no physical device, no
  safe-area/notch, no other modes or locales, no gameplay-handler behaviour.
- **Scope:** source remediation is explicitly outside that QA; the read-only/no-commit boundary
  prevented it from updating this mirror, which is what sync 6 does.

So PW-01 is **not closed**. It is fixed for the three collisions Engineering measured
(emote×bar, toggle×bar, pause×radar) and now has a fourth, narrower defect at the 320 px portrait
width. The pair inventory — not the individual pair — is the lesson: `XP-REPORT-PW01.md` records it.

## Independent QA on `a3022af` — **PARTIAL** (sync 8, indexed only)

A second independent QA agent audited exact code SHA `a3022aff7216ce90283abc01fcad275c5878db44`
(branch HEAD `4bea96102ccbcb924cbac874002ef8c76bf833b6` at fetch time) and published:

- **Report (Google Doc, Drive ID `1c4mvj0a_H2qWreUVfsWiWkrtXC7G1YyO`):** `https://docs.google.com/document/d/1c4mvj0a_H2qWreUVfsWiWkrtXC7G1YyO/edit` — **INDEXED ONLY** (Google Drive connector was off during sync 8; byte-identical copy pending connector availability).
- **Evidence & Matrix bundle (Drive ID `1ZPFb8U0yxXNGpQ-sofPvQ3753IhNgPIC`):** `https://drive.google.com/file/d/1ZPFb8U0yxXNGpQ-sofPvQ3753IhNgPIC/view` — **INDEXED ONLY**.

Summary recorded from the QA agent's published handoff:
- **Verdict:** **PARTIAL** (no area has final approval).
- **PW-01b (`320×568`):** the previous `top-bar × streak-btn` collision did **not** reproduce across all 7 viewports with synthetic `streak` reveal. Natural acquisition/activation of a kill-streak remains **`[unverified]`**.
- **Modes/Paths:** one mostly-passive TDM ran from the normal menu to result and return; 12 other combinations were checked only via dev flags up to start/HUD.
- **108-combination matrix:** **13 PARTIAL, 62 UNVERIFIED, 33 BLOCKED**.
- **Main limitations:** no physical device, no evaluable audio, no two-device LAN, no human playtest, and most full mode loops remain untested.
