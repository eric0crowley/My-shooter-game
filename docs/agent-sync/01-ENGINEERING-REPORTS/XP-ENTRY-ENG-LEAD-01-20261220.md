# XP ENTRIES — ENG-LEAD-01 (2026-12-20)

Not appended into `XP-REPORT.md` (id 1gXwgApUXQydbWFG84D1Qu9h0y376D-uv, version 94, 46,961 bytes): appending requires a whole-file read-modify-write and the connector's version check is not atomic, so a concurrent writer would be silently lost. These entries are published as their own append-only file. Coordinator decision required: merge them into XP-REPORT.md during a serialized window, or keep per-agent XP files.

```text
XP-045 | 2026-12-20 | Rage of Fight (My-shooter-game) | HUD evidence discipline
Category: new-technique — "painted" is not "present".
Observation: an element can report opacity 1, correct innerText and correct rect and still not be
in a captured frame. The in-game banner clears itself after 2.2 s while a SwiftShader screenshot
costs 300-800 ms, so read-then-shoot lands after the fade. This produced a false "the banner is
hidden behind the score panel" diagnosis.
Evidence: docs/evidence/team29/banner-snd-real.jpg (captured after stretching only that timer) vs
the empty frames before it; tools/banner29d.mjs.
Proposed change: for transient UI, stretch its own timer (or freeze its class) before capturing;
otherwise prove geometry from rects plus computed z-index and say so explicitly.

XP-046 | 2026-12-20 | Rage of Fight (My-shooter-game) | collision triage by numbers
Category: workflow — measure overlap and stacking before editing CSS.
Observation: two getBoundingClientRect() results plus the two z-index values proved the
announcement/strip collision in one run (banner 82-154 px, strip 65-100 px, banner z 3 under
strip z 6) before any CSS change. Screenshot impressions at 1x were wrong twice in the same
session; the 86 px minimap looked blank at 1x and is perfectly readable at 5x zoom.
Evidence: tools/banner29.mjs output for TDM/FFA/S&D at 844x390 and 740x360; docs/evidence/team29/radar-before.png.
Proposed change: add "zoom crop 4-5x before calling a HUD element unreadable" to the visual
review checklist.

XP-047 | 2026-12-20 | Rage of Fight (My-shooter-game) | environment time skew
Category: env — this sandbox renders at ~1.8 fps and src/main.js caps frame delta at 0.25 s.
Observation: in-game time therefore advances at roughly 0.4x wall time here. A 90 s S&D round took
229 s of wall clock, and a 3 s respawn countdown looked like 3.7 s. Neither is a game bug; both
were nearly reported as one.
Evidence: tools/clockdrift29.mjs, tools/sndwatch29.mjs, gh run 50627707770 log.
Proposed change: never time gameplay events with the wall clock on a software renderer; normalise
by the measured ratio or count frames. Put this line in the repo OPERATING-PROCEDURE.
```

Related engineering report: ENG-RPT-20261220-01 (TASK-BASELINE-AUDIT-01).
