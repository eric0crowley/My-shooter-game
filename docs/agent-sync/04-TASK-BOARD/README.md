# 04-TASK-BOARD — task status and board documents (index + status record)

Board documents are **indexed** (see `INVENTORY.md` for ids, sizes and dates). This file is the
place where a future Engineering session records task status — never by editing a report.

## Current task status (as of the 2026-12-20 snapshot)

| Task | Status | Evidence | Notes |
|---|---|---|---|
| TASK-BASELINE-AUDIT-01 | COMPLETE (read-only audit) | `01-ENGINEERING-REPORTS/ENG-RPT-20261220-01-…` | Produced findings ENG-01…ENG-07 |
| TASK-ENG-01 — mobile HUD touch targets | **PARTIAL** | `01-ENGINEERING-REPORTS/ENG-RPT-20261220-02-…`, `02-REVIEW-REPORTS/QA-REVIEW-20261220-02-…` | Box geometry and centre hit routing verified at four viewports; real hit shape, multi-touch, safe-area, other modes and physical devices unverified. Do not close it. |
| TASK-ENG-02 — pause target + toggle/emote collision | IMPLEMENTED, awaiting independent QA | `01-ENGINEERING-REPORTS/ENG-RPT-20261220-03-…`; commit `373e4d6`; CI run `50658335539` green | QA of `373e4d6` was not published at snapshot date |
| TASK-INFRA-01 — GitHub agent-sync mirror | IN PROGRESS → this directory | `README.md`, `SYNC-MANIFEST.md` | Self-approved? No. Awaiting coordinator review |
| ENG-02 finding — no verified-build record for HEAD | OPEN (P1) | ENG-RPT-20261220-01 §2 | `project-manifest.json` still points at `828c03d` |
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
