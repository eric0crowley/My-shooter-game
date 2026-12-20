# STATE — My-shooter-game (Rage of Fight)
Updated: 2026-12-17 15:48 UTC

## Status
Branch `arena/6768da06-my-shooter-game` is clean at commit `396a1463e3da5be9cd24692c03c1ac1178960155` (r157). BR drop camera/glider framing (`BR-001/002`), 8-weapon FPP grip alignment (`ExtraWeaponCalibrations.js`), cross-skeleton `OwnRigPuppet` foot grounding & root-travel normalization (`OwnRig.js`), and `Qayen`/`Island` 3D architecture & terrain parity (`MAP-001`) are all shipped, verified (`1508/1508` unit tests, `496/496` shader smoke, `vite build`, GitHub Actions `50091584039` green including Playwright WebGL/E2E & Debug APK), and published as release `apk-1.9.45-r157`.

## Artifacts
| thing | workspace path | drive file id | notes |
|---|---|---|---|
| BR drop camera & glider fix | `src/modes/battleRoyale/BrDrop.js`, `src/match/FrameLoop.js` | `1AAeve4et_KPmjzy9jMLIQdyodMZ1FFFP` (bundle) | `396a146`, 16/16 BR tests |
| 8-weapon FPP grip calibration | `src/player/ExtraWeaponCalibrations.js` | `1AAeve4et_KPmjzy9jMLIQdyodMZ1FFFP` (bundle) | `reachErr < 0.005m` on all 8 weapons |
| OwnRig foot grounding & sprint fix | `src/characters/OwnRig.js` | `1AAeve4et_KPmjzy9jMLIQdyodMZ1FFFP` (bundle) | `< 5mm` across 11 OwnRig models |
| Qayen & Island 3D upgrades | `src/maps/Qayen.js`, `src/maps/Island.js` | `1AAeve4et_KPmjzy9jMLIQdyodMZ1FFFP` (bundle) | 28 draws, ~14.5k tris, raycasts `y=0` |
| Incremental Git bundle (`639d570..396a146`) | — | `1AAeve4et_KPmjzy9jMLIQdyodMZ1FFFP` | SHA-256 `ccc779b5474671d6e078b33e4825dc32f8e40813e16071fb88e99b2ab465d3ec` |
| Tester handoff (`CODER_SEQ: 107`) | — | `16YCOaD3u6RM-O3d9oD6xygo5oC15DZqZ` | `TO-TESTER.md` |
| Agent XP log (`XP-001`) | — | `1gXwgApUXQydbWFG84D1Qu9h0y376D-uv` | `XP-REPORT.md` in `AI Agent Skills` |

## Decisions
- 2026-12-17: Kept `public/` at `399` files (`< 400` packaging cap) by reusing existing `assets/alcatraz/*` PBR maps in `Qayen.js` and `Island.js`.
- 2026-12-17: Computed `hipsYAdjust = bindFootY - idleFootY` dynamically in `OwnRigPuppet` and restored full bone bind-pose transforms after mixer sampling instead of editing protected character GLBs.
- 2026-12-17: Kept `STATE.md` in `07 Agent-Sync` Drive folder rather than untracked in the Git working tree so `git status` remains clean at `396a146`.

## Open threads
- [ ] Await Agent 2 / Tester audit on `396a146` / `apk-1.9.45-r157` in `TO-CODER.md` (`TESTER_SEQ: 89` / `ACK_CODER_SEQ: 107`).

## Environment
- deps to reinstall: `npm ci` (Playwright Chromium installed by CI workflow)
- release / CI: `https://github.com/eric0crowley/My-shooter-game/actions/runs/50091584039` (`apk-1.9.45-r157`)
- secrets: none stored — see protocol §6
