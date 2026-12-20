# 00-PROTOCOL — cooperation and file-safety protocol (index)

Protocol documents define how the agents cooperate: who may write what, how reports are
published, how files are preserved, and how handovers are structured. They are **indexed** here;
the authoritative copies live in Drive and in this repository.

## Repo-side protocol (authoritative, already in this repository)

| File | Role |
|---|---|
| `AGENTS.md` | Operating rules for any agent working in this repository |
| `START-HERE.md` | Entry point and reading order |
| `docs/OPERATING-PROCEDURE.md` | Session procedure, evidence discipline, environment limits |
| `MESSAGES.md` | Coordinator-facing copy-boxes (Persian, ready-to-send) |
| `docs/agent-sync/README.md` | Rules of this mirror and the mandatory 10-step sync procedure |
| `docs/agent-sync/SYNC-MANIFEST.md` | Per-file index of everything mirrored |

## Drive protocol documents (indexed only — not copied)

| Source file | Drive id | Size (B) | Modified | Status |
|---|---|---|---|---|
| `AGENT-FILE-SAFETY-PROTOCOL-FA.md` | `19aE12bh2V0NxhbxQeLurLdFQaPY7HNBB` | 5,699 | 2026-12-10 | INDEXED ONLY — read by QA-02 in full; contents not committed (public repository) |
| `README-SYNC.md` | `1bsuW_h7dwgCGlhn7y7KG3mHaXn9O5o6G` | 2,392 | 2026-12-03 | INDEXED ONLY |
| `AGENT2-WORK-DIVISION-2026-12-15.md` | `1uiAC1Wo1PwQ3boFUi5DHAk1sAd0JHm-5` | 3,375 | 2026-12-15 | INDEXED ONLY (also listed in `04-TASK-BOARD/`) |

Links: `https://drive.google.com/file/d/<id>/view`

Why these are not copied: the repository is public, and the file-safety protocol is written for the
internal two-agent arrangement — it names roles, tool behaviours and internal safeguards that are
not project documentation. QA-02's state file (`02-REVIEW-REPORTS/QA-02-STATE-20261220.md`) records
what it concluded from it: preservation, handoff safety, and the absence of `workspace_guard.py` in
the QA environment.

## Rules the protocol imposes on this mirror (summarised, not paraphrased away)

1. Preserve files; never delete, rename or overwrite another agent's work.
2. Reports are append-only and carry a unique ID, task ID, agent ID, timestamp, branch, SHA,
   evidence and verification status.
3. A handover carries sections A (implementation), B (agent-sync), C (next action).
4. Never publish secrets, key material, or personal data.
5. On conflict: stop and report; do not resolve unilaterally.

These are restated in `docs/agent-sync/README.md` §Rules and are enforced mechanically — where
possible — by `tools/check-agent-sync.mjs`.
