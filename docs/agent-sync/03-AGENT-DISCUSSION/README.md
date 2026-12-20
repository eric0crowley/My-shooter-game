# 03-AGENT-DISCUSSION — index only (contents excluded)

**Nothing in this directory is copied.** It records which agent-to-agent discussion, prompt and
briefing documents exist in Drive, so that a future session knows they are there and can open them
from Drive. Their text is deliberately not committed — see the reason below.

## Why excluded

`eric0crowley/My-shooter-game` is a **public** repository. The documents in this category are the
internal coordination material of a two-agent arrangement: master prompts, onboarding briefings,
prompt-splitting notes, recovered-prompt reconstructions and per-agent analyses. They describe the
agents themselves, their tool behaviour and their internal division of work — not the game. TASK-
INFRA-01's security rule requires that the mirror "exclude private discussions and sensitive content
and record existence/status without copying contents". That rule is applied here.

If the coordinator wants any of these mirrored in full, the decision has to be explicit: either the
repository becomes private, or a redacted copy is prepared for publication. The mirror will not make
that call on its own.

## Inventory (Drive `07 Agent-Sync` root, snapshot 2026-12-20)

| Source file | Drive id | Size (B) | Modified | Status |
|---|---|---|---|---|
| `AAA-MASTER-PROMPT-AGENT1.md` | `1tusDBgAJugATllNY50lbmVDV_CIc9Hsn` | 7,703 | 2026-12-13 | INDEXED ONLY — contents excluded |
| `AAA-MASTER-PROMPT-AGENT2.md` | `1GbUpTZe4LueK6zSwZhaDeE7FboIUEH2d` | 27,703 | 2026-12-13 | INDEXED ONLY — contents excluded |
| `AAA-PROMPT-COMPARE-SPLIT.md` | `1IkzuUYYtTmH_OhjCer7fFc5cy0fz6uXG` | 10,901 | 2026-12-13 | INDEXED ONLY — contents excluded |
| `AAA-RECOVERED-REPLACEMENT-AGENT2.md` | `1xklmFoZeDUV6Wu3MwR-aVjKb2qWWZDLJ` | 6,588 | 2026-12-13 | INDEXED ONLY — contents excluded |
| `AGENT1-PROMPT-ARCHITECTURE.md` | `14uTfCoaeA4N61aYf2uQ2KyhXM6MPrPkJ` | 9,062 | 2026-12-16 | INDEXED ONLY — contents excluded |
| `AGENT2-ONBOARDING-BRIEFING.md` | `1HRAppefs1grFw12I8_UWBNB41ySuc2jZ` | 18,857 | 2026-12-16 | INDEXED ONLY — contents excluded |
| `ANALYSIS-AGENT1-LONE-OAK-CLEANROOM.md` | `1uyuQ5qfy-DrpcnmZ8jFcy6HRKkM8luJN` | 9,113 | 2026-12-12 | INDEXED ONLY — contents excluded |
| `ANALYSIS-AGENT2-RUNTIME.md` | `1M5H9fiXd86Qkvts9Xq6-JEfXMazoGvME` | 9,273 | 2026-12-11 | INDEXED ONLY — contents excluded |

Links: `https://drive.google.com/file/d/<id>/view`

Two further families belong to this category but sit in Drive root and in `06-HANDOVERS/`:
`AAA-ACCEPTANCE-PROBES-AGENT2.md`, `AAA-BASELINE-METRICS-AGENT2.md`,
`AAA-CHARACTER-ACCEPTANCE-AGENT2.md`, `AAA-CHARACTER-PREAUDIT-AGENT2.md`,
`AAA-VISUAL-UX-AUDIT-AGENT2.md`, `ZOMBIE-ASSETS-PREAUDIT-AGENT2.md`,
`T2.2-PREAUDIT-AGENT2.md`, and the `TO-CODER-*` sequence logs. All are indexed, none copied.

## What the coordinator can conclude from the index alone

- The project has run at least three coordinated roles (Agent 1 / Coder, Agent 2 / Tester, QA-02 and
  QA-03 reviewers) and has produced a continuous `CODER_SEQ` / `TESTER_SEQ` handover chain since
  2026-12-03 — see `06-HANDOVERS/README.md` for the sequence list.
- Prompt material was revised at least twice (2026-12-13 and 2026-12-16); a "compare/split" analysis
  and a "recovered replacement" document exist, which is evidence of a prompt-loss incident that the
  coordinator should be aware of even without reading them.
