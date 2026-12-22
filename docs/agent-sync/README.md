# Agent-Sync mirror — RAGE OF FIGHT

**Latest snapshot: 2026-12-22 (UTC), sync 8 (base `4bea961`) · snapshot commit: see `SYNC-MANIFEST.md` §7 · mirror task: TASK-INFRA-01.**

This directory is a **read-only mirror** of the Google Drive workspace
`RAGE-OF-FIGHT — Agent-Sync`
(`https://drive.google.com/drive/folders/11keIhkBnyD4EPb0Tnj468dMPklYJwf_9`).

Google Drive is the **source of truth**. Nothing in this directory is authoritative: it exists so
that the coordinator, QA agents and future Engineering sessions can inspect, verify and sync the
project's reports and handovers from GitHub without opening Drive, and so that a session that
cannot reach Drive still knows what exists, what it is called and where it lives.

## What is here

| Directory | Contents | Source in Drive |
|---|---|---|
| `00-PROTOCOL/` | Index of the cooperation/file-safety protocol documents and the repo-side protocol files | `07 Agent-Sync` root |
| `01-ENGINEERING-REPORTS/` | Engineering reports, **copied in full, byte-for-byte** | `01-ENGINEERING-REPORTS/` |
| `02-REVIEW-REPORTS/` | Independent QA reports and QA state checkpoints, **copied in full**; QA evidence archives indexed | `02-REVIEW-REPORTS/` |
| `03-AGENT-DISCUSSION/` | Index only — agent-to-agent discussion logs and master prompts. **Contents are not copied** (public repository, see §Security) | `07 Agent-Sync` root |
| `04-TASK-BOARD/` | Index of the current sequence/board documents, plus the living `PROJECT-STATUS-BOARD.md` mirrored **in full** | `07 Agent-Sync` root |
| `05-DECISIONS-HISTORY/` | Index of plans, roadmaps, backlog decisions; `STATE.md` copied in full | `07 Agent-Sync` root |
| `06-HANDOVERS/` | Index of `TO-CODER*` / `TO-TESTER` handovers | `07 Agent-Sync` root |
| `07-EVIDENCE/` | Index of screenshot/geometry archives, git bundles and verification zips, plus pointers to evidence already committed in this repository | `07 Agent-Sync` root, `R97-H1-F4-verification-2026-12-10/` |

`SYNC-MANIFEST.md` is the authoritative index of this mirror: for every source file it records the
source name and Drive id, the Drive link, the local path, the task id, the report date, whether the
file was copied in full or only indexed, and its sync status.

## Rules this mirror obeys

1. **Never rewrite history.** Reports are append-only. A newer report is added; an older one is
   never deleted, renamed, "corrected" or replaced. Corrections happen in Drive, as a new report
   with a new ID.
2. **Copied files are byte-identical.** Files marked `FULL` in the manifest are verbatim copies of
   the Drive file of the same name; the manifest records the source byte size and the local byte
   size, and `tools/check-agent-sync.mjs` fails when they differ.
3. **Original filenames, task IDs, timestamps and source references are preserved.** No renaming,
   no re-filing inside `01-` and `02-` (they reproduce the Drive folder layout), no summarising.
4. **Nothing is invented.** A document that cannot be read is recorded as
   `NOT SYNCED — ACCESS UNAVAILABLE`; a document that exists but is not copied is recorded as
   `INDEXED ONLY` with its link. No content is ever reconstructed from memory or from another
   report.
5. **This mirror is not a code channel.** No source, test, asset, gameplay, dependency or build
   configuration file is ever changed as part of a sync.
6. **Drive wins on any disagreement.** If a Drive file and its mirrored copy differ, the mirror is
   stale; re-sync it. If a sync cannot be completed safely, the session stops and reports.
7. **The mirror never merges, releases or force-pushes.** Syncs are ordinary commits on the current
   working branch, referenced by SHA in the handover.

## Security: this repository is **public**

`eric0crowley/My-shooter-game` is a public repository. Therefore:

- **Copied in full:** project reports (engineering, QA), state files and protocol indexes that are
  work products of the project itself.
- **Indexed only, contents excluded:** agent-to-agent discussion logs, master prompts and briefings
  (`AAA-*`, `AGENT1/2-*`, `TO-CODER*`, `MSG*`), which contain internal coordination text that is not
  meant for public exposure. Their existence, name, date and Drive id are recorded; their text is
  not committed.
- **Never committed:** credentials, tokens, keys, keystores, `.env` files, personal data, or any path
  inside `android/keystore/`. The repository's tracked debug keystore is *not* mirrored here and its
  bytes are never copied into this directory.
- Binary archives (`.zip`, `.bundle`, `.patch`, `.json` dumps) are **indexed by link and SHA/size
  only** — they are large, and several contain screenshots of unreleased work.

`tools/check-agent-sync.mjs` performs the mechanical part of these checks (secret-looking
patterns, disallowed binary extensions, oversize files, manifest/file agreement).

## How a future Engineering session maintains this mirror

At the **start or end of every session** — and always before a handover is declared complete —
follow these steps in order and stop at the first failure:

1. **Read the manifest.** Open `docs/agent-sync/SYNC-MANIFEST.md`; the last snapshot date and the
   last sync commit are at the top. Do not re-inventory what is already recorded as `FULL`.
2. **List Drive.** Enumerate `11keIhkBnyD4EPb0Tnj468dMPklYJwf_9` and its subfolders
   `01-ENGINEERING-REPORTS` (`1Iuivx3CkmAqhoc7RVV-KuNxJmiOxKfxL`) and
   `02-REVIEW-REPORTS` (`1rKTzIhhOS4v8TWj5bkVe4IV9R_l6fS-a`) with
   `files(id,name,mimeType,size,modifiedTime)`. Query per folder and per MIME type — a single
   166-item listing is truncated by the connector.
3. **Diff.** Compare that listing against the manifest. Classify every new or changed file as
   `FULL` (a report/state/protocol work product) or `INDEXED ONLY` (discussion log, binary
   archive, or anything the §Security rules exclude).
4. **Copy.** Read each `FULL` file with `read_file_text` and write it to
   `docs/agent-sync/<00…07>/<original filename>`, unmodified. Keep the source folder mapping for
   `01-` and `02-`. Never reformat, retitle or "improve" a copied report.
5. **Verify byte counts.** `wc -c` each copy against the `size` field Drive reported. They must be
   equal. If a size differs, the copy is wrong: fix it or mark the file
   `NOT SYNCED — SIZE MISMATCH` and stop.
6. **Update the manifest.** Add one row per file: source name, Drive id and link, local path, task
   id, report date (from the file name or its header), `FULL`/`INDEXED ONLY`/`NOT SYNCED`, source
   size, local size, sync date. Never delete a row; if a file is superseded, mark it superseded and
   keep it. Correct the snapshot date and the sync commit at the top.
7. **Update the record, not the reports.** Task status and handover records live in
   `04-TASK-BOARD/README.md` and `06-HANDOVERS/README.md`; add or amend those rows only.
8. **Run the checks.** `node tools/check-agent-sync.mjs` must print `PASS`. Then run
   `npm run lint` (this directory is documentation, but lint covers `tools/`).
9. **Commit and quote the SHA.** One commit, message
   `docs(agent-sync): mirror Drive workspace @ <drive-check-date>`. Put that commit SHA in
   section **B (Agent-Sync)** of the handover.
10. **Stop.** Do not merge, tag, release, rebase or force-push. A sync conflict is reported, never
    resolved by overwriting another agent's file.

### Handover contract (mandatory)

A session's handover is not complete until section B is filled in:

- **A — Implementation:** task ID, base SHA, result SHA, changed source files, tests run with actual
  results, known limitations.
- **B — Agent-Sync:** Drive checked YES/NO, new documents found, documents synced (with paths),
  inaccessible or excluded documents, **mirror commit SHA**, sync status.
- **C — Next action:** what QA must review, the exact SHA to inspect, blockers.

If Drive cannot be reached, section B must say so explicitly and name the blocker. Silence is not
an acceptable sync status.
