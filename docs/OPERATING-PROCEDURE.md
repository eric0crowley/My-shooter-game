# Operating procedure for this repository

Adapted from the user's shared agent framework (`Prompt-skill` repository:
`SKILL-operating-procedure.md`, `START-HERE.md`, `checklists.md`, `EVALUATION.md`).
It is the working agreement for every session on this game; the framework text
stays authoritative for general rules, this file maps them to this repo.

## 1. Calibrate

- Restate the goal, the success criterion and what is **not** in scope before touching code.
- The user is a vibecoder: state assumptions, do not stall on questions that a reasonable default answers.
- Distinguish what was *observed* from what was *inferred*. Never let an inference harden into a claim.

## 2. Plan and execute

- One verifiable slice at a time; each slice gets its own test, screenshot or measurement.
- Prefer reusable tooling (`tools/*.mjs`) over one-off manual checks.
- Follow existing module boundaries. Do not weaken an existing budget or test to make new code fit
  (e.g. `EnemyManager.js` must stay ≤ 1200 lines); move the code instead.

## 3. Verify (non-negotiable)

Local gates before a push, in this order:

```bash
npm run lint
npm run build
npm test          # full suite, ~75-110s
git diff --check
```

Behavioural evidence on the real bundle (Playwright + released Chromium, 844×390 touch):

```bash
CHROMIUM_PATH=/tmp/chromium LD_LIBRARY_PATH=/tmp/aws/al/lib node tools/first29.mjs     # first-minute flow
GUIDED=1 PREFIX=fix29- CHROMIUM_PATH=/tmp/chromium LD_LIBRARY_PATH=/tmp/aws/al/lib node tools/first29.mjs
CHROMIUM_PATH=/tmp/chromium LD_LIBRARY_PATH=/tmp/aws/al/lib node tools/practice29.mjs   # practice results
CHROMIUM_PATH=/tmp/chromium LD_LIBRARY_PATH=/tmp/aws/al/lib node tools/resume29.mjs     # tutorial resume
```

Screenshots and JSON evidence land in `docs/evidence/<run>/`. After pushing, read CI:
the `Debug APK` job runs the packaged WebView QA on API 35 and is the only proof that
the web build works inside the app shell.

## 4. Deliver

- Report the outcome, the evidence, the gaps and the exact next step.
- Never claim a hardware, audio or device result that no run produced.
- A red CI run is investigated, not explained away: read the annotation, name the step,
  and say whether the failure reproduces.

## 5. Memory

- `STATE.md`, `AUTONOMOUS_DEVELOPMENT_STATE.md` and `DEVELOPMENT_CHANGELOG.md` get one
  appended checkpoint line per session; append, never rewrite history.
- Drive copies (`STATE.md`, `XP-REPORT.md` in *AI Agent Skills*) are append-only shared logs
  written by several agents. Do not rewrite them from a partial read: if the current text
  cannot be read in full, the entry waits (see "open thread" in `STATE.md`) rather than risk
  overwriting another agent's work.

## 6. Checklists used here

- **Code:** executed happy path + at least one failure path (e.g. skipped tutorial, reload, defeat).
- **QA:** the first minute from a fresh install must be played, not simulated; screenshots per step.
- **Release:** APK verification is separate from artifact storage; a green build is not a device result.
