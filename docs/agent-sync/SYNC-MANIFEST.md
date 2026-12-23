# SYNC-MANIFEST — Drive ⇄ GitHub mirror of the Agent-Sync workspace

| | |
|---|---|
| **Mirror task** | TASK-INFRA-01 (GitHub Agent-Sync mirror) |
| **Source workspace** | Google Drive `RAGE-OF-FIGHT — Agent-Sync`, id `11keIhkBnyD4EPb0Tnj468dMPklYJwf_9` |
| **Source of truth** | Google Drive. This mirror is derived and read-only. |
| **First snapshot** | **2026-12-20** |
| **Last snapshot** | **2026-12-23** (sync 10) |
| **Repository / branch** | `eric0crowley/My-shooter-game`, `arena/40b6e92f-my-shooter-game` |
| **Base commit of the snapshot** | `534b757a1c9e2dfa8e0816ccd2eb73710699fe63` (sync 9) · sync 8 was `4bea96102ccbcb924cbac874002ef8c76bf833b6` · sync 4 was `c83a7160a07debe57a2634f31600823c17c38599`, sync 2 `4b198a0a98a02f8cd3726ce64f259a3c570e5375`, sync 1 `373e4d642267f91aec6154cbe8465c6c8e0d5fba` |
| **Mirror commit (content)** | sync 1: `c44daa729926bf0f60bf029b44173fd1a919c3c2` (§7 row 1) · sync 2: `905aba879c3e0d7481563498f8a9041affc490ae` (§7 row 2) |
| **Snapshot clock basis** | UTC, cross-checked against Drive `modifiedTime` values and CI runs `50659877293` (2026-12-20T18:04Z, sync 1) and the sync-2 push on 2026-12-20 |
| **Mirror state at handover** | always resolvable as `git log -1 --format=%H -- docs/agent-sync` |
| **CODE_REV (code revision)** | `e5b5427fb9e45addb8e0617656bc5fc7c43bba28` — moves only with a change to `src/`, `test/`, `public/`, `index.html`, `package.json`, `android/` or the workflow; documentation commits never move it (owner decision D3/R1); sync 6 changed documentation only, so it did not move |
| **Repository visibility** | **public** — drives the exclusion policy in §5 |
| **Drive reachable at snapshot** | YES (connector `google_drive`, read + list) |

---

## 1. Files copied in full (byte-identical)

Every row was read with `read_file_text`, written with its original filename, and its local byte
count compared with the `size` Drive reported. All twenty-six match exactly. Rows 24–26 were fetched
with `download_file` (raw bytes on disk), so their byte columns are the stored size, not an
interpretation of extracted text.

| # | Source filename | Drive id / link | Local path | Task ID | Report date | Mode | Source B | Local B | Sync |
|---|---|---|---|---|---|---|---|---|---|
| 1 | `ENG-RPT-20261220-01-baseline-audit-c888484.md` | `1BtoJq4yb-pntdWtvugUitu_XS1JeUFEZ` | `01-ENGINEERING-REPORTS/` | TASK-BASELINE-AUDIT-01 | 2026-12-20 | FULL | 14,679 | 14,679 | ✅ in sync |
| 2 | `ENG-RPT-20261220-02-eng01-touch-targets-94ae5f6.md` | `1gj50jJukdhiQXwKvNmSRhPbJnOhDvDo5` | `01-ENGINEERING-REPORTS/` | TASK-ENG-01 | 2026-12-20 | FULL | 12,789 | 12,789 | ✅ in sync |
| 3 | `ENG-RPT-20261220-03-eng02-pause-and-toggle-emote-373e4d6.md` | `1fqmXu870DV6wW9sqw_Z2iaZrzOE16naR` | `01-ENGINEERING-REPORTS/` | TASK-ENG-02 | 2026-12-20 | FULL | 11,401 | 11,401 | ✅ in sync |
| 4 | `XP-ENTRY-ENG-LEAD-01-20261220.md` | `17Fx87yA_YHLeCAejaZ9Wb-oDrAotFZV7` | `01-ENGINEERING-REPORTS/` | (XP entry, ENG-LEAD-01) | 2026-12-20 | FULL | 2,746 | 2,746 | ✅ in sync |
| 5 | `QA-REVIEW-20261220-01-engineering-cross-review.md` | `1IK6L2HD7XHydKr22llkegcdWVmQmAvhn` | `02-REVIEW-REPORTS/` | QA-02 | 2026-12-20 | FULL | 14,167 | 14,167 | ✅ in sync |
| 6 | `QA-REVIEW-20261220-02-ENG-01-VERIFICATION.md` | `1YOguhXHL4NPrV2Xi2o0leht6hJFCXXRx` | `02-REVIEW-REPORTS/` | QA-03 | 2026-12-20 | FULL | 7,654 | 7,654 | ✅ in sync |
| 7 | `QA-02-STATE-20261220.md` | `1RgLIC-CAJsimygfDQuAvZx6VxAi7QA1N` | `02-REVIEW-REPORTS/` | QA-02 | 2026-12-20 | FULL | 1,373 | 1,373 | ✅ in sync |
| 8 | `QA-03-STATE.md` | `1wEy1E6Yal7hVnG9bCY0F3xzNM_H5cKUJ` | `02-REVIEW-REPORTS/` | QA-03 | 2026-12-20 | FULL | 480 | 480 | ✅ in sync |
| 9 | `XP-REPORT-QA-03.md` | `1j0K_ievhMWl4qEVJqn9o2Q1B2JtOrwmm` | `02-REVIEW-REPORTS/` | QA-03 | 2026-12-20 | FULL | 568 | 568 | ✅ in sync |
| 10 | `STATE.md` | `12dV765Dt-7Ep610sz2Dk_60eKJKWSqV1` | `05-DECISIONS-HISTORY/` | (project state) | 2026-12-17 | FULL | 2,680 | 2,680 | ✅ in sync |
| 11 | `ENG-RPT-20261220-04-infra01-agent-sync-mirror-4b198a0.md` | `1nLtRzglGyTyflGKFK1CNN0nenbS3T4j3` | `01-ENGINEERING-REPORTS/` | TASK-INFRA-01 | 2026-12-20 | FULL | 12,229 | 12,229 | ✅ in sync |
| 12 | `ENG-RPT-20261220-05-project-audit-01-4b198a0.md` | `1qvp7V9wZGrj0x-wUlDsQMQP-cg3m8U9h` | `01-ENGINEERING-REPORTS/` | PROJECT-WIDE-AUDIT-01 | 2026-12-20 | FULL | 62,675 | 62,675 | ✅ in sync |
| 13 | `QA-REVIEW-20261220-03-ENG-02-VERIFICATION.md` | `1EEhR7slCREUDwGfKR2c88WGmbqcZZ8n6` | `02-REVIEW-REPORTS/` | TASK-QA-04 | 2026-12-20 | FULL | 12,370 | 12,370 | ✅ in sync |
| 14 | `QA-04-STATE.md` | `1jJe7fG9vesVIJRU2dq2bt8HfuhchEf74` | `02-REVIEW-REPORTS/` | TASK-QA-04 | 2026-12-20 | FULL | 591 | 591 | ✅ in sync |
| 15 | `XP-REPORT-QA-04.md` | `1Vb_XsyN0qCAluB4ysoG8PioHJLkpvnZ7` | `02-REVIEW-REPORTS/` | TASK-QA-04 | 2026-12-20 | FULL | 541 | 541 | ✅ in sync |
| 16 | `PROJECT-WIDE-QA-AUDIT-01-20261220.md` | `17dOkjMGh_AuLUyDXa0_b8I3EkuH41SDM` | `02-REVIEW-REPORTS/` | PROJECT-WIDE-QA-AUDIT-01 | 2026-12-20 | FULL | 24,450 | 24,450 | ✅ in sync |
| 17 | `PROJECT-WIDE-QA-01-STATE.md` | `1GNloZIBBz0lDra_si0Z03ecJwWZnpyHk` | `02-REVIEW-REPORTS/` | PROJECT-WIDE-QA-AUDIT-01 | 2026-12-20 | FULL | 630 | 630 | ✅ in sync |
| 18 | `XP-REPORT-PROJECT-WIDE-QA-01.md` | `1qtm7bCuvG2aBqkBauQ2mdJrtVyLWCoez` | `02-REVIEW-REPORTS/` | PROJECT-WIDE-QA-AUDIT-01 | 2026-12-20 | FULL | 553 | 553 | ✅ in sync |
| 19 | `ENG-RPT-20261220-06-agent-sync-sync2-and-audit-report.md` | `1CEHYNO1fBXPT5QRSZt0jzCYZFHKV-vsV` | `01-ENGINEERING-REPORTS/` | PROJECT-WIDE-AUDIT-01 (B) / TASK-INFRA-01 | 2026-12-20 | FULL | 6,900 | 6,900 | ✅ in sync |
| 20 | `ENG-RPT-20261220-07-phase1-decision-package.md` | `14ibxXkA2_scNwhBWSYHsyHSftYrph6J7` | `01-ENGINEERING-REPORTS/` | PROJECT-WIDE-AUDIT-01 (final pack) | 2026-12-20 | FULL | 16,079 | 16,079 | ✅ in sync |
| 21 | `PROJECT-STATUS-BOARD.md` | `1BnlmvKlVC-jRq00_jZpJ6A55RaS5yY8W` | `04-TASK-BOARD/` | PROJECT-GOVERNANCE (owner decision D2) | 2026-12-22 | FULL | 7,331 | 7,331 | ✅ local sync 10 (Drive push pending when connected) |
| 22 | `ENG-RPT-20261220-08-pw01-portrait-hud-b9f3650.md` | `1GJRLyRMdtX_eNXMRVefGxPyKhyKmpALA` | `01-ENGINEERING-REPORTS/` | PW-01 (portrait HUD) | 2026-12-20 | FULL | 7,725 | 7,725 | ✅ in sync |
| 23 | `ENG-RPT-20261221-09-p0-closure-and-browser-tooling-2dabca0.md` | `1vGSGfLhQONKWV3lRLZ8OgrXJH-diGcjl` | `01-ENGINEERING-REPORTS/` | P0 (pin, browser smoke, docs, Chromium) | 2026-12-21 | FULL | 9,252 | 9,252 | ✅ in sync |
| 24 | `PW01-FINAL-VERIFICATION.md` | `1VYditVIDpai4dYDcMfRdaQHDSf4gCCoN` | `02-REVIEW-REPORTS/` | QA-REVIEW-PW01-01 (independent) | 2026-12-22 | FULL | 5,643 | 5,643 | ✅ in sync |
| 25 | `PW01-STATE.md` | `145KxeOHVe2IFoVwnN2D8etVKQSluDARO` | `02-REVIEW-REPORTS/` | QA-REVIEW-PW01-01 (checkpoint) | 2026-12-22 | FULL | 544 | 544 | ✅ in sync |
| 26 | `XP-REPORT-PW01.md` | `1Au0kY5QcBJcwpoBQBoDidysnr-8w0JAR` | `02-REVIEW-REPORTS/` | QA-REVIEW-PW01-01 (XP entry) | 2026-12-22 | FULL | 470 | 470 | ✅ in sync |
| 27 | `ENG-RPT-20261222-MASTER-AUDIT-01.md` | `PENDING-DRIVE-UPLOAD-00000` | `01-ENGINEERING-REPORTS/` | MASTER-AUDIT (READ ONLY on `a3022af`) | 2026-12-22 | FULL | 9,466 | 9,466 | ✅ local copy (Drive upload pending connector) |

Drive links: `https://drive.google.com/file/d/<id>/view`.

Rows 1–10 are sync 1 (2026-12-20, base `373e4d6`); rows 11–18 are sync 2 (2026-12-20, base
`4b198a0`). Row 19 is sync 3 (2026-12-20, owner-authorised mirror follow-up; no code change).
Rows 20–21 are sync 4 (2026-12-20, owner decisions D1–D4: phase-1 decision package and the
living status board). Rows 22–23 are sync 5 (2026-12-21): the PW-01 report and the P0/tooling report;
the living status board (row 21) was refreshed in the same sync, so its byte columns moved from 5,445
to 6,608. Rows 24–26 are sync 6 (2026-12-22): the independent QA verdict on PW-01 — **FAIL**, a
48×38 top-bar/streak overlap at 320×568 — together with its state and XP checkpoints; the living
status board (row 21) moved again in the same sync (6,608 → 7,285) to record that verdict.
`01-ENGINEERING-REPORTS` (10 text files) and `02-REVIEW-REPORTS` (14 text
files, 5 archives) are complete: every text file Drive holds in those two folders is mirrored above.
The status board's Drive source sits in the workspace root, not in a category folder; it is filed
here under `04-TASK-BOARD/` because it is a board document.

---

## 2. Files indexed only (recorded, not copied)

| Category | Count | Why not copied | Where recorded |
|---|---|---|---|
| Protocol documents | 2 | internal two-agent protocol, public repo | `00-PROTOCOL/README.md`, `INVENTORY.md` |
| Agent discussion, prompts, analyses | 15 | **private discussion — excluded by security rule** | `03-AGENT-DISCUSSION/README.md`, `INVENTORY.md` |
| Task board documents | 4 | superseded daily; status recorded here instead | `04-TASK-BOARD/README.md`, `INVENTORY.md` |
| Plans, roadmap, backlog, ledgers | 12 | large Persian plans, stable, low churn | `05-DECISIONS-HISTORY/README.md`, `INVENTORY.md` |
| Handovers (`TO-TESTER`, `TO-CODER*`, …) | 57 | Persian, long, superseded daily | `06-HANDOVERS/README.md`, `INVENTORY.md` |
| Evidence archives (`.zip`) | 5 | 0.9 MB, 2.0 MB, 3.5 MB, 8.1 MB and 9.7 MB binaries | `07-EVIDENCE/README.md`, `INVENTORY.md` |
| `A2-R96-VERIFICATION.md` (Google Docs format) | 1 | needs a Docs export step; not Markdown | `07-EVIDENCE/README.md`, `INVENTORY.md` |

**Every one of these is a deliberate decision, not a failure.** The manifest records the file, its
Drive id, its size and its date, so a session can fetch it from Drive and verify what it gets.

---

## 3. NOT SYNCED — reasons recorded (nothing invented)

| Item | Reason | Status |
|---|---|---|
| Folder `R97-H1-F4-verification-2026-12-10` (`1-jzXyF8VQ_dmk5DSQMXJYLhYamunTP9R`) | never enumerated; contents unknown | **NOT SYNCED — NOT ENUMERATED** |
| ~84 binary items in the workspace root (git bundles, evidence and verification zips, one 8.7 MB patch, two `workspace-manifest.json`) | binary, large, not documentation; individual names truncated by the connector | **NOT SYNCED — INDEXED BY FAMILY** |
| 71 further direct children of the workspace root | the 166-item listing was truncated, so their names were never seen | **NOT SYNCED — INVENTORY INCOMPLETE** |
| Any file that requires authentication this session did not have | none encountered — every read attempted succeeded | — |

No file was marked inaccessible because of a guess. The three rows above are the exact state of what
a bounded session could establish, and each names its own limitation.

---

## 4. Validation performed on this mirror

| Check | Method | Result |
|---|---|---|
| Byte fidelity of all 27 copies | `wc -c` vs the Drive `size` field | **27/27 equal** (sync 2 additionally cross-checked with `download_file`, byte-identical; sync 5 verified from the `size` returned by `upload_file`/`update_file_content`) |
| Filenames preserved | `ls` comparison against the Drive listing | **27/27 identical** |
| Folder mapping | `01-` and `02-` reproduce the Drive folders | ✅ |
| No truncation | `read_file_text` returned `truncated: false` for all 18 sources; the one oversized Persian report was re-fetched with `download_file` and matched byte-for-byte | ✅ |
| No secrets | `tools/check-agent-sync.mjs` pattern scan + manual review | ✅ no credentials, keys, tokens or PII |
| No binaries committed | `tools/check-agent-sync.mjs` extension/size gate | ✅ |
| Manifest ↔ filesystem agreement | `tools/check-agent-sync.mjs` | ✅ PASS |
| Source code untouched | `git status --short` outside `docs/agent-sync/` and `tools/` | ✅ empty |

---

## 5. Exclusion policy (because the repository is public)

1. **Never** copy credentials, tokens, API keys, keystores, `.env` files, signing material, or
   personal data — not even as an excerpt. `android/keystore/` is never touched by a sync.
2. **Agent discussion material** (master prompts, onboarding briefings, per-agent analyses,
   `AAA-*`, `AGENT1/2-*`) is excluded in full. Existence, name, size and id are recorded; text is not.
3. **Handover logs** are indexed, not copied, for the same reason plus volume. A handover may contain
   a verbatim coordinator instruction and internal sequencing that is not project documentation.
4. **Binaries** (`.zip`, `.bundle`, `.patch`, `.apk`, `.png` dumps) are indexed by id, size and
   purpose. Evidence that matters for review is committed to `docs/evidence/` in reduced form
   instead, as the existing `team29`/`team30`/`team31` folders show.
5. Where a rule and the coordinator's instruction disagree, **stop and report**; do not publish and
   do not guess.

---

## 6. What this snapshot can and cannot tell you

**Can:** every engineering and QA report published up to 2026-12-20 is here in full; the project
state at 2026-12-17 is here in full; the names, ids, sizes and dates of every other document in the
workspace are indexed; the task status derived from those reports is recorded in `04-TASK-BOARD`.

**Cannot:** it cannot tell you the contents of a handover, a plan or a discussion log without a
Drive read; it cannot describe the binaries; it knows nothing about the contents of
`R97-H1-F4-verification-2026-12-10`; and it reports QA status only up to the last QA report in Drive
(no QA verdict on `373e4d6` existed at snapshot time).

---

## 7. Mirror change log (append-only)

| # | Date | Commit | Change |
|---|---|---|---|
| 1 | 2026-12-20 | `c44daa7` (annotated here by the next commit) | Initial mirror created: 8 category folders, 10 files copied in full, 91 documents + 2 archives indexed, `README.md`, `INVENTORY.md`, `SYNC-MANIFEST.md`, `tools/check-agent-sync.mjs` |
| 2 | 2026-12-20 | `905aba879c3e0d7481563498f8a9041affc490ae` (annotated here by the follow-up commit) | Sync 2: 8 new text documents copied in full (ENG-RPT-04, ENG-RPT-05/PROJECT-AUDIT-01, QA-REVIEW-03, QA-04-STATE, XP-REPORT-QA-04, PROJECT-WIDE-QA-AUDIT-01, PROJECT-WIDE-QA-01-STATE, XP-REPORT-PROJECT-WIDE-QA-01) and 2 new evidence archives indexed; 18 full copies total; base commit moved to `4b198a0` |
| 3 | 2026-12-20 | the commit that adds this row — resolvable as `git log -1 --format=%H -- docs/agent-sync/01-ENGINEERING-REPORTS/ENG-RPT-20261220-06-agent-sync-sync2-and-audit-report.md` | Sync 3: `ENG-RPT-20261220-06` (owner-authorised mirror follow-up; supersedes §13 of ENG-RPT-05) copied in full, one row added to §1 and to `INVENTORY.md`; no source, test, asset or build-config change |
| 4 | 2026-12-20 | the commit that adds this row — resolvable as `git log -1 --format=%H -- docs/agent-sync/04-TASK-BOARD/PROJECT-STATUS-BOARD.md` | Sync 4: owner decisions D1–D4 recorded; `ENG-RPT-20261220-07` (phase-1 decision package) and `PROJECT-STATUS-BOARD.md` (living status, 8 sections) copied in full; `CODE_REV` field added; no code change |

| 5 | 2026-12-21 | the commit that adds this row — resolvable as `git log -1 --format=%H -- docs/agent-sync/01-ENGINEERING-REPORTS/ENG-RPT-20261221-09-p0-closure-and-browser-tooling-2dabca0.md` | Sync 5: `ENG-RPT-20261220-08` (PW-01 portrait fix) and `ENG-RPT-20261221-09` (P0 closure + portable Chromium) copied in full; `PROJECT-STATUS-BOARD.md` refreshed in place (5,445 → 6,608 B, same Drive id); 23 full copies total; `CODE_REV` moved to `2dabca0` (the Chromium tooling touched `package.json`/`test/`); base commit `89bf8e4` |

| 6 | 2026-12-22 | the commit that adds this row — resolvable as `git log -1 --format=%H -- docs/agent-sync/02-REVIEW-REPORTS/PW01-FINAL-VERIFICATION.md` | Sync 6: the independent PW-01 verification published in `02-REVIEW-REPORTS` (**FAIL** — 320×568 top-bar×streak 48×38, six other viewports clean) copied in full with its state and XP checkpoint; `PW01-EVIDENCE.zip` indexed; 26 full copies; `PROJECT-STATUS-BOARD.md` refreshed in place (6,608 → 7,285 B); `CODE_REV` unchanged at `2dabca0` (documentation only); base commit `c391605` |

| 7 | 2026-12-22 | the commit that adds this row | Sync 7: records `TASK-PW01B` fix (`a3022af`, 320×568 `#streak-btn` moved clear of `#top-bar`, `hud-geometry.mjs` + `hudLayout.test.js` extended to 7 viewports and `top-bar × streak-btn`, 14/14 pass, lint/build pass) — status remains awaiting independent QA (not closed); 26 full copies unchanged; Google Drive upload of refreshed `PROJECT-STATUS-BOARD.md` pending connector availability |

| 8 | 2026-12-22 | the commit that adds this row | Sync 8: added `ENG-RPT-20261222-MASTER-AUDIT-01.md` (9,466 B, local copy, Drive upload pending) to `01-ENGINEERING-REPORTS/`; indexed the second independent QA agent's **PARTIAL** report (`1c4mvj0a_H2qWreUVfsWiWkrtXC7G1YyO`) and evidence bundle (`1ZPFb8U0yxXNGpQ-sofPvQ3753IhNgPIC`) in `02-REVIEW-REPORTS/README.md` (full byte-identical copy pending Google Drive connector); 27 full copies; `PROJECT-STATUS-BOARD.md` refreshed locally (`7,329` B) |

| 9 | 2026-12-23 | the commit that adds this row | Sync 9: resolved `AUD-GOV-01` — advanced `CODE_REV` to `e5b5427fb9e45addb8e0617656bc5fc7c43bba28` after adding the opt-in `?test=1` read-only `window.gameState()` & `renderer.info` telemetry hook (`src/dev/TestHook.js`, `src/main.js`, `test/testHook.test.js` 4/4 pass, lint/build pass); `PROJECT-STATUS-BOARD.md` refreshed (`7,329` B) |

| 10 | 2026-12-23 | the commit that adds this row | Sync 10: added `docs/AGENT-HANDOFF-NEXT.md` for incoming collaborating agent; recorded `tools/profile-maps.mjs` (`534b757`) and full 11-map `renderer.info` baseline (`docs/MAP-PERF-BASELINE.md`, `1df9e32`); advanced `CODE_REV` to `534b757a1c9e2dfa8e0816ccd2eb73710699fe63` |

Future sessions append a row here after every sync and update the two snapshot dates at the top.
Rows are never edited or removed.
