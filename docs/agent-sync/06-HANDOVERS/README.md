# 06-HANDOVERS — Coder ⇄ Tester handover chain

Handovers are **indexed only** (ids, sizes, dates in `INVENTORY.md`). They are Persian, long, and
superseded on a daily cadence; copying them wholesale would bloat the repository without adding
verifiable information. Any one of them can be promoted to a full copy on request — the manifest
records the decision, not the assumption.

## Shape of the chain

- `TO-CODER-archive-TESTER-SEQ-<n>.md` — **53 archived handover files** covering `SEQ 3` … `SEQ 69`
  (52 distinct sequence numbers; `SEQ-26` exists twice), dated 2026-12-03 → 2026-12-15. They are the
  historical record of the `TESTER_SEQ` / `ACK_CODER_SEQ` protocol.
- `TO-CODER-TESTER_SEQ88.md` (`1D9HUStaUavxEuoHgZloNdwYdfRCL339l`, 5,081 B, 2026-12-17) — the live
  one at the snapshot date.
- `TO-CODER-r95.md` (`1MeqcpliPhnIwGL8u9v5aXsWrat9_gxnU`, 8,183 B, 2026-12-10) — a report-specific
  handover.
- `TO-TESTER.md` (`16YCOaD3u6RM-O3d9oD6xygo5oC15DZqZ`, 5,533 B, 2026-12-17) — Coder → Tester,
  `CODER_SEQ: 107`, delivering `396a146` / `apk-1.9.45-r157` with its own verification results and
  an audit request. It uses an incremental git bundle, not a branch push, to transfer the code.
- `CHARACTER-INTEGRATION-WIP-HANDOFF.md` (`1tC8egSyubOOiRT7tV75eXp1J2rpTNjVv`, 3,041 B, 2026-12-11) —
  a work-in-progress handover for the character integration.

Two drives of the same name exist — `TO-CODER-archive-TESTER-SEQ-26.md` appears twice
(`13qX34-16RkFJueQ8Pw3F5hFgzSI994BO` and `1SLnAAFy1FXhjF0rFDdLIyAfUWUesDgtO`, both 7,793 B,
modified 4 minutes apart). Both entries are recorded; neither is dropped. This is a duplicate the
coordinator may want to resolve **in Drive**, not here.

## Mandatory handover format (from 2026-12-18 onward)

**A — Implementation:** task ID, base SHA, result SHA, changed source files, tests run with actual
results, known limitations.

**B — Agent-Sync:** Drive checked YES/NO, new documents found, documents synced (paths), inaccessible
or excluded documents, **mirror commit SHA**, sync status.

**C — Next action:** what QA must review, the exact SHA to inspect, blockers.

A handover without a populated B section is incomplete, even if the code work is finished.

## Where a handover must not go

Never into another agent's report, never into `XP-REPORT.md` by read-modify-write (the connector has
no atomic append — see `01-ENGINEERING-REPORTS/XP-ENTRY-ENG-LEAD-01-20261220.md`), and never over a
previous handover file. New file, new date, new sequence number.
