# Independent QA — PW-01 final verification

**Verdict: FAIL** — the acceptance condition requiring the ready kill-streak control not to overlap the score/status bar fails in a controlled, DOM-revealed ready-button layout at 320×568. Natural acquisition/activation of a streak remains [unverified]; the overlap is a definite observed layout defect in that simulated visible state, not a claim that gameplay naturally reached it. No broad P1 approval.

## Revision and environment
Remote branch `arena/40b6e92f-my-shooter-game` fetched HEAD `c391605706a006dc7090e93a6d3228f971ae880d`; tested exact target `b9f3650d58b01812de86eb4a30eb41eb84748195`, proven ancestor (merge-base exit 0). Parent comparison `66c6d5cb574e3ac2e57f975991d6a3b7db028333`. Clean detached worktrees; no tracked source, test, asset or configuration modifications. Vite dev server, Node 22 via npx, Playwright mobile/touch emulation DPR 1, Chromium for Testing 153.0.8010.12, software WebGL; not a physical device. TDM/range using development autostart, touch, fastload, nohdri; transitions disabled by existing match helper. Measurements CSS px.

## Test execution and independent probe
`npx --yes node@22 --test test/hudControlTargets.test.js test/hudLayout.test.js`: 13 tests passed, 0 failed, 0 skipped; browser tests run. Engineering test does not include 640×360 and checks only a selected pair list; specifically it omits top-bar vs streak-btn and checks streak overlap against that incomplete list. It unhides streak synthetically and does not check streak hit samples or dimensions. The independent probe measured all pairwise rectangles among radar/top-bar/view/emote/pause/streak, directly sampled elementFromPoint centre and four edge midpoints (4% inset) for all four controls while streak was manually unhidden. Descendant nodes count as belonging to the intended button. This is hit routing, not proof of gameplay handler behavior.

### Per viewport — x,y,width,height; numbers rounded to 0.01
|Viewport|radar|top-bar|view|emote|pause|streak (synthetically visible)|unintended overlaps|
|---|---|---|---|---|---|---|---|
|320×568|8,6,86,86|8,116,304,38|268,6,44,44|268,56,44,44|19,113,44,44|264,110,48,48|top-bar/streak 48×38|
|360×800|8,6,86,86|102,6,190,38|308,6,44,44|308,56,44,44|113,3,44,44|304,110,48,48|none|
|390×844|8,6,86,86|102,6,220,38|338,6,44,44|338,56,44,44|113,3,44,44|334,110,48,48|none|
|412×915|8,6,86,86|102,6,242,38|360,6,44,44|360,56,44,44|113,3,44,44|356,110,48,48|none|
|640×360|8,6,86,86|194.11,6,251.78,38|582,10,44,44|528,10,44,44|205.11,3,44,44|526,62,48,48|none|
|740×360|8,6,86,86|244.11,6,251.78,38|682,10,44,44|628,10,44,44|255.11,3,44,44|626,62,48,48|none|
|844×390|8,6,86,86|296.11,6,251.78,38|786,10,44,44|732,10,44,44|307.11,3,44,44|730,62,48,48|none|

Pause inside top-bar is intentional parent/child and excluded as an unintended overlap. All four buttons' measured rectangles were within viewport and at least 44×44; each of 140 centre/edge point samples (7×4×5) resolved to the button or its descendant. These five points don't prove the entire rectangle is interactive or that game input never receives a real touch. At 320 the screenshot independently shows the streak button superimposed over the bar; it wins hit routing in its sampled region. Geometry and screenshot use `hidden=false` directly; they do not exercise streak readiness or `useStreak` handler. Other HUD components/modes, corners, safe-area insets and device/browser diversity remain [unverified].

## Regression sensitivity and landscape
On the isolated unmodified parent worktree, the **target's** `measureHud`/`analyse` were run against the parent server, not the original test suite as a whole: reported emote/top-bar overlap areas at 320/360/390/412 were 1496/1496/1458.26/1084.26 px² respectively, plus pause/radar; at 640 landscape no listed overlap. These would fail the target's overlap assertion, demonstrating sensitivity of that assertion to the parent layout, not proving every assertion independently. On target, seven viewport independent measurements show no emote/top-bar overlap; all three landscapes have no unintended pair overlap among examined HUD boxes, including simulated streak. This is not full regression coverage.

## Evidence and scope
`pw01-independent.json` contains exact boxes and all hit results; screenshots include DOM-revealed streak; `pw01-independent.mjs` is external to repository; `pw01-revert-check.log` and `.mjs` document comparison; `pw01-tests.log` records test execution; all are bundled in evidence ZIP. Existing Engineering committed screenshots/index and geometry helper were inspected rather than accepted as proof. HTML and CSS identify streak as a button whose hidden state is updated by match controller; independently exercising actual achievement/activation and gameplay side effects remains [unverified]. No physical device, notch/safe-area, other locales, mode states or device accessibility testing. Test fixtures/dev flags and paused animations limit generalization.

## Owner review / Agent-Sync
Owner: review the 320×568 top-bar/streak collision and reproduce with a naturally ready streak; extend pair coverage and test 640×360 and real activation. Source remediation is outside this QA. Drive review folder is source of truth. A protocol-complete Git mirror requires report copy, manifest update, checks and a documentation commit; the explicit read-only/no-commit boundary prevents modifying and committing the shared branch. Mirror update is **not completed**; coordinator must authorize/perform it separately. Do not interpret Drive publication as Git sync.
