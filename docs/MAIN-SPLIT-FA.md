# تقسیم `src/main.js` — چه شد و چه ماند

نسخهٔ ۱٫۹٫۵ · اندازه‌گیری‌شده، نه تخمینی

## وضعیت عددی (اندازه‌گیری امروز)

| شاخص | مقدار |
|---|---|
| خطوط `src/main.js` | ۳٬۵۶۶ (پیش از این نسخه ۳٬۵۸۶) |
| سهم از کل کد | ۱۳٪ (۲۶٬۸۹۸ خط، ۱۵۲ ماژول) |
| فایل‌های تستی که `src/main.js` را **به‌صورت متن** می‌خوانند | **۵۳** از ۱۸۴ |
| بزرگ‌ترین تابع | `animateFrame` ~۲۷۰ خط |
| پنج تابع بعدی | `startGame` ۱۱۸، `endGame` ۱۱۵، `lanListenersReady` ۱۰۳، `resetGame` ۷۹، `handleHostMessage` ۷۰ |

## چه چیزی در این نسخه بیرون کشیده شد

- **`src/ui/HoldButton.js`** (~۶۰ خط با تست): منطق «نگه‌داشتن دکمه» برای شلیک و پرش — گرفتن pointer، رهاسازی با `pointerup`/`pointercancel`/`lostpointercapture`، و آزادسازی اجباری از بیرون (مکث، مرگ، از دست دادن فوکوس).
  به‌جای دسترسی مستقیم به وضعیت بازی، وابستگی‌ها تزریق می‌شوند: `isRunning`، `onDrag`، `resets`. `main.js` فقط یک پوشش نازک دارد.
  این ماژول حالا ۶ تست رفتاری دارد (کشیدن نگاه، رهاسازی اجباری، نادیده گرفتن `pointerdown` وقتی بازی متوقف است) که قبلاً **غیرممکن** بود، چون تابع داخل `main.js` به `running` و `applyTouchLook` بسته بود.
- کد مرده حذف شد: `staticBatch`، `ggLoadoutDirty`، `HIP_PIVOT`/`ADS_PIVOT`، `PERKS`/`PERK_KEY_LABELS`/`getSkill` واردشده ولی بی‌استفاده، `UP` در `Harbor.js`، `boxBlocks` در `Player.js`، `THREE` در `AimSolution.js` — همه با ESLint پیدا شدند، نه با چشم.

نتیجه: ۲۰ خط کم شد و یک ماژول تازه تست‌دار اضافه شد. این **تقسیم واقعی نیست**؛ صادقانه بگویم چرا.

## چرا تقسیم واقعی در این نسخه انجام نشد

سه مانع مشخص، هر سه اندازه‌گیری‌شده:

1. **همهٔ توابع بزرگ به وضعیت ماژول بسته‌اند.** `startGame`/`endGame`/`resetGame`/`animateFrame` به‌طور مستقیم به `player`، `weapon`، `enemyMgr`، `preferences`، `running`، `lanRole` و ~۴۰ شناسهٔ دیگر دست می‌زنند. بیرون کشیدن آن‌ها یعنی یا یک شیء «وضعیت بازی» (که خودش یک ریفکتور بزرگ است) یا تزریق ۴۰ پارامتر.
2. **۵۳ فایل تست، `main.js` را به‌عنوان متن می‌خوانند** و با regex به عبارت‌های دقیق داخلش تکیه دارند، مثلاً:
   - `test/contextRecovery.test.js` → `/renderer\.resetState\(\)/`
   - `test/matchLoadoutFlow.test.js` → `weapon.setLoadout(mainMenu.loadout, { deferViewBuild: true })`
   - `test/codeHygiene.test.js` → «دقیقاً سه سایت `fetch('/__log')`»
   
   هر خطی که از `main.js` بیرون برود، این تست‌ها را قرمز می‌کند؛ پس هر گام تقسیم باید هم‌زمان تست‌های متنی را به تست رفتاری تبدیل کند. این کار ارزشمند است، ولی خودش یک نسخه است، نه یک آیتم کنارِ سه آیتم دیگر.
3. **`ViewArms.js` / `SkinViewArms.js` / pose math در `Weapon.js`** در محدودهٔ کار من نیستند و بخشی از منطق رندر کهنه به همان‌ها وصل است.

## نقشهٔ پیشنهادی برای ۱٫۱۰ (به ترتیب ریسک صعودی)

| گام | چه چیزی | حجم | ریسک | تست‌های متنی که باید بازنویسی شوند |
|---|---|---|---|---|
| ✅ ۱ | `src/dev/DevProbes.js` — بلوک‌های `?memlog` / `?layoutaudit` / `?shots` / `?autoshot` | ~۹۵ خط (۲۲۸ خط واقعی) | کم (فقط dev) | `codeHygiene` (انجام شد) |
| ✅ ۲ | `src/match/Lifecycle.js` — `startGame`/`resetGame`/`endGame`/`enterGame`/`returnToMenu` با `state`/`deps` تزریقی | ۳۲۹ خط | متوسط | ۲۵ فایل (انجام شد) |
| ✅ ۳ | `src/hud/FrameHud.js` — `updateHud` و رندرهای HUD از `animateFrame` | ۲۰۳ خط | متوسط | ۶ فایل + `frameHud.test.js` (انجام شد) |
| ✅ ۴ | `src/lan/Glue.js` — `lanListenersReady` / `handleHostMessage` / همگام‌سازی | ۷۳۱ خط | بالا (شبکه) | ۵ فایل (انجام شد) |
| ✅ ۵ | `src/match/FrameLoop.js` — جداسازی `stepFrameSimulation`/`presentFrame`/`renderWorldAndViewmodel` و نازک‌کردن `animateFrame` به ~۴۷ خط | ۲۹۰ خط | بالا | ۱۶ فایل + `frameLoop.test.js` (انجام شد؛ `src/main.js` = `2486` خط با سقف `2520`) |

برآورد واقع‌بینانه: گام‌های ۱ و ۲ در یک نسخه؛ ۳ تا ۵ هرکدام یک نسخه با تست دستی روی دو گوشی.

## قفل رشد

`test/mainSizeRatchet.test.js` سقف خطوط `main.js` را روی عدد امروز قفل می‌کند. از این به بعد هر فیچر باید یا در ماژول تازه بنشیند یا اول چیزی را بیرون بکشد؛ `main.js` نمی‌تواند دوباره رشد کند.

## چه چیزی اندازه‌گیری نشد

- اینکه تقسیم، زمان لود یا FPS را بهتر می‌کند یا نه — هیچ پروفایلری اجرا نشد. حجم باندل عملاً همان می‌ماند؛ سود اصلی خوانایی و ریسک کمتر است.
- رفتار واقعی `HoldButton` روی صفحهٔ لمسی (شلیک با نگه‌داشتن + کشیدن هم‌زمان) — تست‌ها با یک دکمهٔ جعلی اجرا می‌شوند، نه با WebView اندروید.
