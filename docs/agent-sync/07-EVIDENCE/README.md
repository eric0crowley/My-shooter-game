# 07-EVIDENCE — evidence archives and pointers

Archives are **indexed, never copied**: they run from 0.9 MB to 20 MB, several contain screenshots
of unreleased work, and every one of them is reachable from Drive. The repository keeps its own,
smaller evidence for the same work under `docs/evidence/`.

## Drive archives (indexed only)

| Archive | Drive id | Size (B) | Status |
|---|---|---|---|
| `QA-03-evidence-94ae5f6.zip` | `12Vs6AEfDyWvvENwDX0Xi0UFYnsCQRUa9` | 3,542,054 | INDEXED — geometry JSON, hit sampling, probe, diff, logs, 4 PNGs |
| `QA-REVIEW-20261220-01-evidence.zip` | `1kCdcLk8Z188gZWzltXb06GSiw6jXuVIN` | 896,576 | INDEXED — QA-02 browser probe |
| `QA-04-evidence-373e4d6.zip` | `15C5knGd1ZSBVdO_6gp2rWSrFqidTp0hK` | 9,713,973 | INDEXED — QA-04 probe scripts, JSON, logs, diff, seven landscape/portrait screenshots |
| `PROJECT-WIDE-QA-01-EVIDENCE-4b198a0.zip` | `1OER7DpZy5nN35wD2zCDUYvJqzkJEgQlI` | 8,092,073 | INDEXED — project-wide QA-01 screenshots of twelve scenes, movement, match, result |
| `A2-R96-VERIFICATION.md` (Google Doc, not Markdown) | `1pFrZobCXTH4XOm9VaSmtHE7dnBB5B7vjZi5u7BCN2hg` | 6,566 | INDEXED — Google Docs format |

## Drive archive families (existence recorded, contents not enumerated)

| Family | Approx. count | Typical size | Status |
|---|---|---|---|
| `Agent1-*.bundle` — incremental git bundles | ~20 | 10–300 KB | NOT SYNCED — INDEXED BY FAMILY (a bundle is code transfer, not documentation) |
| `Agent2-*-evidence.zip` | 2 | 2.5–20 MB | NOT SYNCED — TOO LARGE TO COMMIT |
| `r5x…r8x-verification-*.zip` | ~60 | 0.5–8 MB | NOT SYNCED — TOO LARGE TO COMMIT |
| `characters-trooper-heavy-sniper-wip.patch` | 1 | 8.7 MB | NOT SYNCED — TOO LARGE TO COMMIT |
| `workspace-manifest.json` (two files, same name) | 2 | 256 KB each | NOT SYNCED — DUPLICATE NAME, ids `1vre7iy9…` / `1xEYgyw0…` (prefixes only; exact ids not captured) |
| Folder `R97-H1-F4-verification-2026-12-10` | 1 folder | unknown | **NOT SYNCED — NOT ENUMERATED** (`1-jzXyF8VQ_dmk5DSQMXJYLhYamunTP9R`) |

**Honest limitation:** the single 166-item listing of the workspace root was truncated by the Drive
connector, so the exact names and ids of the binary families above were only partially captured. No
name, id or size in this table is invented; where only a prefix was observed, only a prefix is shown.

## Repository evidence already committed (the copy a session can actually open)

| Path | Contents |
|---|---|
| `docs/evidence/team29/` | S&D banner, FFA death frame, tactical before/after, radar crops (ENG-04/ENG-05 work) |
| `docs/evidence/team30/` | TASK-ENG-01: `before.json`, `after.json`, four PNGs (arc geometry at 640×360 / 740×360 / 844×390 / 915×412) |
| `docs/evidence/team31/` | TASK-ENG-02: `before.json`, `after.json`, `before-640x360.png`, `before-740x360.png`, `after-640x360.png`, `after-740x360.png` |
| `tools/hittargets30.mjs`, `tools/hudcontrols31.mjs` | The probes that produced `team30`/`team31` |

These are the mirror's practical advantage over a link: a future session can re-run the same probes
without downloading a 3.5 MB bundle from Drive.
