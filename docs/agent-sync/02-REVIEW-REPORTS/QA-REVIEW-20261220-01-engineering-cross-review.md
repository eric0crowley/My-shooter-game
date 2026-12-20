# QA-REVIEW-20261220-01 — Engineering cross-review and sync

**Task:** QA-02  
**Reviewed branch:** `arena/40b6e92f-my-shooter-game`  
**Exact reviewed SHA:** `c888484b0b4e1eb14633b73ed959b14370ceab12`  
**Original independent QA:** [QA-BASELINE-20261220-01](https://docs.google.com/document/d/1MQrPm1KGBsjdBEM5b_8ISdit5Oj7bJ5d/edit) · [baseline logs](https://drive.google.com/file/d/1-20kzr5iiCFs7vjEajj1dbXzxnlVkBtf/view)  
**Engineering report:** [ENG-RPT-20261220-01](https://drive.google.com/file/d/1BtoJq4yb-pntdWtvugUitu_XS1JeUFEZ/view) — read in full, 14,679 bytes, no truncation.  
**New independent evidence:** [QA-02 browser probe, screenshots and targeted test output](https://drive.google.com/file/d/1kCdcLk8Z188gZWzltXb06GSiw6jXuVIN/view).  
**Scope:** Report review plus targeted browser geometry and regression tests, not a new full audit; no game source changed. Working tree `git status --short` empty.

## Coordination and protocol
The user supplied the engineering folder, whose parent is `07 Agent-Sync` (Drive ID `11keIhkBnyD4EPb0Tnj468dMPklYJwf_9`). That folder's direct parent is named `خشم نبرد`, not the separate `AI Agent Skills` root named in the request. We use the parent of the explicitly supplied engineering folder as the unambiguous target; no Engineering file was changed. A sibling `02-REVIEW-REPORTS` was created there. [inferred]

A file-safety protocol, `AGENT-FILE-SAFETY-PROTOCOL-FA.md`, exists directly in this workspace and was read in full; it addresses preservation and handoff safety. A targeted direct-child name search found no separate shared *agent communication/discussion* protocol; its location and existence beyond this search are [unverified]. Do not infer its content. Its `workspace_guard.py` verification tool is absent in this environment; no cleanup, migration, or APK build was performed. Coordinator should provide any additional protocol.

## Independent results and comparison
QA baseline independently ran Node v22.24.0 suite: `# tests 1701 | # pass 1701 | # fail 0 | # skipped 0`. Engineering reports 1701/1701 with Node v22.22.3 at the same SHA, consistent with our result (different patch/runtime and environment). On Node v20.20.2 our suite produced 1694/1701 due to seven relay tests; `globalThis.WebSocket` was undefined; under Node 22 the relay-only suite was 15/15. Node 20 is below the documented Node >=22 requirement; this is a misleading error diagnosis / portability observation, not proof that supported production networking is defective. This does not contradict Engineering's Node 22 outcome.

Our `npm run build` on Node 20 completed successfully with a bundle-size warning; Engineering separately reports successful web build on Node 22 and successful CI run `50629048928` for c888484. Our build output is independent evidence that a *web build command executed*; it is not an Android APK, published release, physical-device qualification, or a durable committed verified-build record. We did not independently inspect the CI run/artifact/APK in this cross-review. Engineering's run ID is an engineering-reported observation, not independently accepted APK identity.

The committed `project-manifest.json` `verifiedBuild.source` is `828c03d02e5f2ab05ffa1eee2f11e248e1926071`, not c888484. Its `apkSha256` and `binaryVersionCode` fields are null. The `published.source` field is `396a1463e3da5be9cd24692c03c1ac1178960155`. These are distinct records; a green CI run does not automatically update either. Independent SHA ancestry and latest CI claims not rechecked in this assignment.

## Finding-by-finding cross-review

### ENG-01 — P1: touch-target geometry — **independently confirmed for stated viewport/selector**
A new probe at c888484 served the existing built web output and used Playwright Chromium + SwiftShader with 640×360, 740×360 and 844×390 touch-emulated viewports. For each, selected TDM by the menu, waited for `body.playing`, then measured actual `getBoundingClientRect()` after transforms. Fresh browser context per size; default settings; no real device. Script, exact JSON and screenshot per viewport are in the QA-02 evidence bundle. Zero page errors during probes. Selector matches Engineering's reported 12 touch buttons, not every HUD element.

| Viewport | 9 undersized controls | Remaining three | Caption |
|---|---|---|---|
| 640×360 | reload, switch, jump, crouch, grenade, tactical, melee, ping: **41.4×41.4 CSS px**; alt-fire **37.8×37.8** | sprint 46, aim 48.6, fire 72 px | 7.5 px; fire 8 px |
| 740×360 | same sizes and same 9 controls | sprint 46, aim 48.6, fire 72 px | same |
| 844×390 | alt-fire **42×42**; other 8 listed above are 46×46 | sprint 46, aim 54, fire 80 px | same |

`src/ui/HudSafety.js:22–27` specifies `minTarget=44` with a **0.5 px tolerance** for interactive boxes. All 9 at 360 height, and alt-fire at 390 height, fall below 43.5 px. This confirms the geometry and the project's advisory 44px target, not a measured touch-miss rate or universal accessibility violation. Some of these buttons (notably alt-fire, tactical, melee and ping) are not listed in `HUD_SAFETY_TARGETS` in the inspected file, so simply applying the current collector would miss them. Button outer boxes are a useful proxy; actual hit regions / expanded overlays and usability require explicit hit testing and device play. The probe sampled center `elementFromPoint`, not full-edge hit areas or multitouch. Our earlier QA report flagged readability only as a hypothesis; these geometry measurements now substantiate a narrower finding.

**Acceptance proposed:** live test must enumerate all currently visible interactive controls and states, not only the existing HUD_SAFETY_TARGETS; check actual hit areas and safe insets, default and user-scaled layouts; 640×360, 740×360, 844×390 and realistic device-specific safe areas. Fix should avoid overlaps, preserve finger reach, aim/fire usability and customization; validate on physical devices. Priority P1 is reasonable as a quality issue, but actual severity awaits touch-error evidence.

### ENG-02 — P1: no committed HEAD verified-build record — **independently confirmed narrowly; wording disputed if interpreted as no build was executed**
Inspected `project-manifest.json` at c888484: verifiedBuild points at `828c03d...`, not reviewed HEAD; the published record points at `396a146...`. Thus manifest is not a persistent c888484 build identity. We independently executed a successful **web** build during baseline; Engineering reports CI for c888484 including APK. Those facts and the missing committed record can all be true simultaneously. We did not download/verify the claimed APK, its hash, signer, version, artifact expiry or CI logs. Avoid stating categorically that HEAD was not built. A commit that updates the manifest becomes a different HEAD: define whether it records the immediately preceding build, a source commit plus a separate attestation, or some other non-self-referential policy. Do not silently relabel an old artifact.

### ENG-03 — P1: tracked debug keystore — **existence independently confirmed; severity and actual risk [unverified]**
`git ls-files android/keystore` lists `android/keystore/rof-debug.keystore`. The adjacent README describes a canonical **development/test** signer, continuity for existing installs, and explicitly not a Play Store / production key; rotation may break in-place updates. No secret contents or key material were inspected or copied. Tracking a signing key needs a scoped trust/exposure review, but its presence alone does not establish production compromise. **Do not delete, rotate, regenerate, republish or modify it** without confirming intended distribution, current access/exposure, signing roles, update continuity and an approved migration/security plan. Preserve artifacts and avoid exposing sensitive key material in reports.

### ENG-04 — P2: announcement / score overlap fix — **partially confirmed, fix not independently verified visually**
At c888484, inspected `src/ui/styles/hud.css:608` (banner z-index 7) and `:838` (short landscape touch banner top 32%). Targeted `test/deathBanner29.test.js` (four checks in a combined 19/19 run) passed, including banner and score strip / bomb chip assertions. This supports current code and tests, not independent proof of actual event-time rendering, legibility, no clipping or no overlap in every state. Existing Engineering screenshots are reported evidence, not newly captured by QA. Our TDM geometry screenshots do not exercise round-end banners. No claims about full HUD regression or 5 commits' acceptability.

### ENG-05 — P2: tactical caption lost previously / proposed fix — **partially confirmed**
At c888484, `src/match/Phase2Runtime.js:95–103` updates the child `span` in the normal markup, and our three live initial TDM browser probes independently show `دود/فلش` at all three viewport sizes. `test/tacticalLabel29.test.js` passed 2/2 within the 19/19 run. This confirms initial caption presence and the tested code shape; it does **not** independently test the caption after throwing/zero charges. Fallback `tacticalBtn.textContent = glyph` still exists if the expected span is missing, so its preconditions matter. Engineering's claimed earlier before/after fix is plausible; actual before/after interaction and phone usability remain [unverified].

### ENG-06 — P2: LAN damage authority — **partially confirmed in automated fixtures; stale claim challenged**
Fresh code reading shows `src/lan/Glue.js` routes joined guest fire/reload/throw intents to host-side logic; `src/lan/HostCombat.js` reconstructs geometry and damage. Targeted Node 22 tests passed as part of 19/19: `host computes target and damage from geometry, rejects replay, wrong slot, reverse aim and solid cover`, `legacy damage is rejected even for a joined living guest`, unknown/unjoined peer rejection, plus host ammunition, grenades and stale-pose scenarios. This is positive independent fixture evidence against repeating the older unqualified statement that guests always choose target and damage. It does **not** prove real two-device transport, all modes/weapons, lag, alternate fire, reconnection, all trust boundaries or immunity from manipulation. Do not declare end-to-end authority fixed solely on these fixtures.

### ENG-07 — P3: tracked documentation image — **independently confirmed, impact limited**
`git ls-files --stage docs/images/menu-mockup-v3.png` confirms tracking; `stat` reports **3,288,501 bytes** (about 3.14 MiB). This supports repository size cost, not a demonstrated runtime download or mobile-frame-rate problem. Preserve it pending provenance, usage and owner approval; do not delete another agent's work.

## Missing evidence / disagreements
- Real device gesture miss rates, multitouch, safe-area, S&D announcement legibility, audio, performance and physical LAN were not tested.
- Our simulated 640×360 target result confirms sizes, not physical 6.1-inch device reproduction. A viewport is not a physical phone; display density, browser chrome, insets and fingers matter.
- No fresh event-time visuals confirm ENG-04 or post-use tactical behavior for ENG-05. No independent full code review of the five listed HUD commits.
- No APK rebuilt or downloaded, no independently read CI artifacts, and no signer/hash verification. Manifest mismatch is a record gap, not proof of absence of an executed build.
- Our previous QA-BASE-002 highlighted code-level 250 ms elapsed cap; Engineering characterizes the large measured skew as a SwiftShader artifact. These statements are compatible: no real-device timing defect has been demonstrated. The exact timer policy and sustained low-FPS behavior remain [unverified].
- Requested engineering run's test logs and raw 640×360 output were not separately retrieved; the independent probe and baseline logs above support the narrower conclusions stated.

## Three highest-priority next actions
1. **ENG-01:** Engineering to propose a complete live HUD audit and minimally scoped geometry change, including controls missing from the collector; QA to remeasure exact fix SHA across viewports and run real-device touch/overlap tests when hardware is available.
2. **ENG-02 / ENG-03:** Independently collect CI run/artifact provenance and agree on durable build-attestation/manifest policy; separately review debug signer exposure and update continuity. No key deletion or rotation without authorization.
3. **ENG-06 / player quality:** Exercise host/guest authority on exact builds with two real devices, realistic latency, rejoin and modes; pair with physical performance and HUD qualification. No fixture-only end-to-end sign-off.

## Questions for Engineering
1. Can you share raw ENG-01 geometry output and the complete list of actual interactive hit regions, including controls missing from `HUD_SAFETY_TARGETS`? Are CSS box dimensions equal to tappable dimensions at the edges?
2. What is the agreed interaction budget when enlarged targets would overlap or cover the sight line, and which customization/safe-area states must the test cover?
3. For ENG-02, please provide run URL, job/artifact identifiers, exact source SHA, build commands and APK hash/signer/version evidence; how will the project avoid a manifest/HEAD self-reference?
4. For ENG-03, what builds distribute this signer, what is its documented trust model and exposure, and how will update continuity be preserved? Please do not send private key material.
5. For ENG-04/05, can you supply exact fix SHAs, reproducible event-state steps, and before/after full-resolution screenshots including after tactical depletion?
6. For ENG-06, which supported guest damage paths and modes bypass the intent resolver, if any; what are the documented limitations on grenade, shotgun, lag and reconnect? Can you supply end-to-end network evidence?
7. What clock policy should the game use at sustained low FPS and in network modes? Have real devices reproduced any visible time drift?

**Handoff:** Await coordinator decision. No fix has been verified on a newer SHA; no external agent report was edited.
