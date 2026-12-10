# Responsibility Map — `src/main.js` (Milestone 0 / F1)

**مبنای قبل از F1:** `3,565` خط (سقف `3566`)  
**پس از Refactor خالص F1:** `3,325` خط (**۲۴۰ خط آزادشده**، سقف جدید `3330`)

## ۱. ماژول‌های استخراج‌شده در F1 (بدون تغییر رفتار و حفظ ترتیب رویدادها)

| ماژول جدید | مسئولیت استخراج‌شده | وابستگی‌های تزریقی |
|---|---|---|
| `src/core/PerfBreakdown.js` | ابزارهای dev برای `?jslog`، `?perfdebug` و تفکیک مثلث/draw-call صحنه (`computePerfBreakdown`) | `search`, `addEventListener`, `document`, `scene`, `camera`, `enemyMgr` |
| `src/core/PerfTelemetry.js` | ساخت context گزارش عملکرد (`buildPerfContext`) و مدیریت کپی/hold روی `#perf-stats` | `perfStats`, `perfReport`, `getContext`, `renderer`, `gpu` |
| `src/ui/PreferencesBinder.js` | `applyFov`, `applyPalette`, `displayPreferences` و اتصال کنترل‌های تنظیمات بصری/هدف‌گیری/دسترسی‌پذیری | `document`, `preferences`, `storage`, `saveSettings`, `PALETTES`, `weapon`, `camera`, `getRadar` |
| `src/player/EmoteController.js` | دکمه و پنل emote درون‌بازی + سوییچ موقت FPP ↔ TPP تا پایان انیمیشن | `document`, `getOperatorSkin`, `loadOwnRigPack`, `viewMode`, `ensurePlayerBody`, `getPlayerBodyCtl` |
| `src/ui/MapVoteController.js` | ساخت، تایمر، انتخاب و جمع‌بندی رأی‌گیری پایان مسابقه (`startVote`, `stopVote`, `resolveVote`) | `document`, `MAPS`, `voteOptions`, `tallyVotes`, `mapPreview`, `drawMapPreview`, `soundEffects` |
| `src/modes/ZombiePerks.js` | کنترلر پرک‌های زامبی و Skill Card (`regenConfig`, `offerPerks`, `choosePerk`, `updatePerkPicker`, `resetPerks`) | `perkPicker`, `REGEN`, `perkModifiers`, `rollPerks`, `renderPerkChoices`, `player`, `weapon`, `combatFeed` |

## ۲. نقشهٔ بخش‌های باقی‌مانده در `src/main.js` (`3,325` خط)

| بازهٔ خطوط | مسئولیت | وابستگی‌های کلیدی و نکتهٔ Refactor آینده |
|---|---|---|
| `1–132` | Imports، نگهداری overrideهای dev (`devOverrides`) و boot diagnostics | نقطهٔ ورود ماژول‌ها؛ `LoadingReadiness` |
| `133–200` | صفحهٔ بارگذاری، خطای راه‌اندازی و رفرش وضعیت لود | `loadingScreen`, `BootDiagnostics`, `LoadingTips` |
| `201–261` | راه‌اندازی Three.js `WebGLRenderer`، `scene`، `camera`، tier و `VIEW_LAYER` | `TIER_PRESETS`, `DynamicResolution`, `FrameLimiter`, `ContextRecovery` |
| `262–380` | ساخت دنیا (`buildMap`)، آسمان، مه، `StaticBatcher`، decals، props و HDRI | `world`, `Sky.js`, `Grading.js`, `applyHighGraphics` (هدف آیندهٔ `W1`) |
| `381–505` | دوربین اول‌شخص/سوم‌شخص، `SkinViewArms`، `PlayerBody` و `?memlog` | `ViewModeController`, `PlayerBody`, `SkinViewArms` (دو سایت `/__log` در `codeHygiene.test.js`) |
| `506–573` | آنلاک صوتی منو، VFX انفجار/پوکه/نارنجک، کش مستطیل جوی‌استیک و اسکیل حساسیت | `SoundEffects`, `ShotEffects`, `GrenadeSystem`, `BarrelSystem` |
| `574–725` | متغیرهای وضعیت حالت‌ها، Progression، `MainMenu`, `OperatorMenu`, `MenuStage`, `PostMatchScreen` | `ProgressStore`, `DailyJournal`, `Wallet`, `GunsmithStore`, `PlayerCardUI` |
| `726–875` | اتصال `PerfTelemetry` و `PreferencesBinder`، `applyGraphicsTier()` و `updateHud()` | `resolveTier`, `hud.update`, `world.grassField?.setTier` (`mobileSettings.test.js`) |
| `876–1017` | انفجارها (`triggerExplosion`, `throwGrenade`) و هوک‌های صدای برخورد/قدم/سُر/مانتل | `collectExplosionHits`, `surfaceAt`, `materialForBox` |
| `1018–1155` | امتیازدهی kill، Gun Game (`ggEquip`, `gunGameKill`), `updateZoneLabel` و چالش‌های روزانه | `ScoreKeeper`, `Ambience`, `DailyJournal` (`durableDaily.test.js`) |
| `1156–1245` | Killstreakها (`aimPoint`, `useStreak`, `updateStrikes`) و Spawn Shield | `StreakTracker`, `SpawnShield` (`v14-streaks.test.js`, `spawnShield.test.js`) |
| `1246–1552` | منطق حالت‌های TDM/Dom/HP (`team*`), FFA (`ffa*`), S&D (`snd*`) و `flushPendingKills` | `TeamMatchState`, `FfaState`, `SearchDestroyState` (`matchLoadoutFlow.test.js`) |
| `1553–1674` | `runFeedDemo`, ورودی صفحه/پوینتر، `canPlayerAttack`, `clearInput` | `PointerLockControls`, `clearInputAutoFire.test.js` |
| `1675–2080` | لابی و جلسهٔ LAN (`openLanLobby`, `handleHostMessage`, `handleClientMessage`, `lanListenersReady`) | `LanTransport`, `LanQrUi`, `NetworkPlayers` (`lanHostDamageAdmission`, `lanStateAndSlots`, `lanQrAndPreflight`) |
| `2081–2392` | Recovery پیشرفت، لمس و جوی‌استیک، Aim Assist / Auto-fire / Gyro، EmoteController و دکمه‌های لمسی | `ProgressTransfer`, `HoldButton`, `AimAssist`, `EmoteController` |
| `2393–2648` | شروع/توقف مسابقه (`requestGamePointerLock`, `startGame`, `launchMode`), `MapVoteController`, `pauseGame`, `ZombiePerks` | `PauseFrameGate`, `MapVoteController`, `ZombiePerks` (`matchReloadStorage.test.js`) |
| `2649–2899` | چرخهٔ کامل مسابقه (`showMainMenu`, `resetGame`, `returnToMenu`, `endGame`) | `MatchStats`, `settleMatch`, `BrRuntime` (`endGameSettlement`, `matchDelayedAnnouncement`) |
| `2900–3325` | Resize/context loss، `renderWorldAndViewmodel`, حلقهٔ شبیه‌سازی و فریم (`animateFrame`) | `renderWorldPasses`, `stepSimulation`, `perFrameAlloc.test.js`, `framePresentationOrder.test.js` |

## ۳. گام‌های بعدی پیشنهادی Refactor (پس از Milestone 0)
- گام بعدی پرارزش، تبدیل تست‌های برش‌محور `LAN` (`lanHostDamageAdmission`, `lanStateAndSlots`, `lanQrAndPreflight`) به تست ماژول مستقیم هم‌زمان با **L1** و انتقال `1675–2080` به `src/net/LanSessionController.js` (~۴۰۰ خط).
- سپس بر اساس `docs/MAIN-SPLIT-FA.md`: استخراج `Lifecycle.js` و `FrameHud.js`.
