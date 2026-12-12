# نقشهٔ راه AAA «خشم نبرد» — جمع‌بندی و بازتحلیل مشترک Agent 1 + Agent 2

تاریخ تدوین: ۱۱ دسامبر ۲۰۲۶ · آخرین به‌روزرسانی: ۱۲ دسامبر ۲۰۲۶ (`67dc353` / `apk-1.9.45-r120`) روی شاخهٔ `arena/6768da06-my-shooter-game`
مستندهای مرجع:
- تحلیل سورس و معماری (**Agent 1 / Coder**): ۷ محور فنی روی کدهای `src/`، بررسی `lone-oak-cleanroom` و ممیزی فنی مخزن (`public/`, `server/`, `android/`)
- تحلیل اجرای زنده در مرورگر (**Agent 2 / Tester**): گزارش‌های `TESTER_SEQ: 46–51` و `SOURCEBANK-LONE-OAK-REVIEW.md`

---

## ۱) بازتحلیل متقابل و یافته‌های ممیزی مخزن

1. **کشف باگ‌های TDZ بوت و افزودن E2E Boot Smoke (انجام‌شده در `r113`):**
   - سه خطای TDZ در `src/main.js` (`preferences`، `preferenceStorage`، `updateHud() → zombieSession`) رفع و `npm run smoke:boot` + `test/mainTdzGuard.test.js` به CI متصل شدند.
2. **پیش‌کامپایل شیدرها، گان‌پلی حسی، بدن اول‌شخص و هم‌ترازی نقشه‌ها (انجام‌شده در `r116–r120`):**
   - `AAA-P1-1` (`ShaderPrecompile`, آزادسازی `KTX2Loader` و حذف `ReadPixels`), `AAA-P1-2` (`MuzzleLightPool`, `DamageFlinch`, `reloadStage`, `haptics`), `AAA-P1-3` (`fppbody` روی همهٔ اپراتورها + `WallPullback`), `AAA-P1-4` (مهاجرت `yard` به KTX2 + `LandmarkShadows` و سایه‌های `high`), و **`AAA-P1-4 Fix` (`67dc353` / `r120` — کاهش ست‌های KTX2 `yard` از ۵→۳، `floorPaintTexture` به ۵۱۲²، `workerLimit: 1` در `low`، ترتیب‌بندی `MapProps` پس از `world.ready` و حذف نقشه‌های ثانویهٔ props در `low`)**.
3. **نتایج ممیزی عمیق `lone-oak-cleanroom` و بدهی‌های فنی مخزن (`public/`, `server/`, `android/`):**
   - **چمن نسل ۲ (`GrassSystem v2`):** پورت هدفمند `tile-LOD` + `frustum culling` + `InteractionMap 256²` (بازیکن/ربات/انفجار) + `GrassMap/ColorMap` + `SSS/Wetness` پشت interface فعلی `GrassField.js` (روی `low` خاموش، با `dispose()` کامل).
   - **محدودیت‌های واقعی شبکه/اندروید کشف‌شده در ممیزی:**
     - ناهماهنگی سقف بازیکن بین `server/rooms.mjs` (`MAX_PEERS = 12`) و `LanMultiplayerPlugin.java` (`MAX_PLAYERS = 4`)، نبود Host Migration در LAN، نبود آدرس Relay پیش‌فرض در `SessionTransport` و نبود مجوز `NEARBY_WIFI_DEVICES` در `AndroidManifest.xml` برای اندروید ۱۳+.
     - **ضدالگوی ری‌لود کامل هنگام تعویض مپ (`location.replace` / `matchReloadUrl`):** باعث تخریب کانتکست WebGL، شیدرهای پیش‌کامپایل‌شده، دیکدرهای WASM و قطع سوکت LAN/WS در WebView می‌شود؛ نیازمند `world.dispose()` استاندارد.
     - **اضافه‌وزن پوشهٔ `public/` (~۷۷ MB → APK 68.6 MB):** وجود ۶.۱ MB فایل‌های قدیمی `.obj/.png/.wav` در `public/recovered/`، `3.6 MB` فایل `.fbx/.png` در `public/third-party/city-zombie/`، و مدل‌های `model-hi.glb` / `clips-lobby.glb` در `public/assets/characters/`.
     - **حالت `low` واقعی و امنیت VRAM در نبود فشرده‌سازی سخت‌افزاری:** افزودن گزینهٔ `MeshLambertMaterial` فقط با `diff` روی ردهٔ `low` و fallback خودکار به `512px` بدون `arm` هنگام نبود فرمت فشردهٔ GPU (مثل SwiftShader/GPU قدیمی).
     - **آماده‌سازی انتشار تجاری:** فعال‌سازی `minifyEnabled true` در `android/app/build.gradle` (`release`) و keystore خصوصی خارج از مخزن؛ و برای آیندهٔ پس از APK فعلی (فاز سرور رقابتی): بکاپ ابری `ProgressStore` + اعتبارسنجی سرور واقعی به‌جای Dumb Relay.

---

## ۲) لیست نهایی و اولویت‌بندی‌شدهٔ کارهای AAA (وضعیت به‌روز در `r120`)

### ردهٔ P0 — مسدودکنندهٔ بوت، اعتماد بیلد و تأیید پایه
| شناسه | کار | جزئیات و معیار پذیرش | وضعیت |
|---|---|---|---|
| **AAA-P0-1** | **رفع کامل ۳ خطای TDZ زمان بوت در `src/main.js`** | پوشش با `test/mainTdzGuard.test.js`. | ✅ انجام‌شده (`4e1be4a` / `r113`) |
| **AAA-P0-2** | **تست خودکار E2E Boot Smoke در CI** | `tools/boot-smoke.mjs` متصل به CI روی `dist/`. | ✅ انجام‌شده (`4e1be4a` / `r113`) |
| **AAA-P0-3** | **تأیید نصب و بوت بیلد جدید روی گوشی واقعی** | بستن `DEVICE_VALIDATION_PENDING` روی دستگاه واقعی پس از تأیید کامل چرخهٔ P1/P2 (فعلاً آخرین بیلد سالم تأییدشدهٔ پیش از اصلاح: `r118`؛ کاندیدای جدید تست زنده: **`r120`**). | ⏳ در انتظار پایان چرخه و تست گوشی |

### ردهٔ P1 — کیفیت هسته‌ای AAA (پرفورمنس واقعی، چمن نسل ۲، گان‌پلی، صوت، شبکه، نقشه)
| شناسه | کار | جزئیات و معیار پذیرش | وضعیت |
|---|---|---|---|
| **AAA-P1-1** | **بودجهٔ حافظه، حذف `ReadPixels` منو و پیش‌کامپایل شیدرها** | `ShaderPrecompile`, آزادسازی `KTX2Loader`, مقیاس‌دهی `MenuStage`. | ✅ تأییدشده (`TESTER_SEQ: 48` / `r116`) |
| **AAA-P1-2** | **تقویت گان‌پلی و بازخورد حسی («Game Feel / Juice»)** | نور دهانه pooled، `flinch` جهتی، صدای چندمرحله‌ای ریلود، `haptics`. | ✅ تأییدشده (`TESTER_SEQ: 49` / `r117`) |
| **AAA-P1-3** | **تولیدی‌سازی کامل `fppbody` و `WallPullback`** | خروج از پشت flag برای هر ۵ اپراتور + عقب‌کشیدن سلاح کنار دیوار. | ✅ تأییدشده (`TESTER_SEQ: 50` / `r118`) |
| **AAA-P1-4** | **هم‌ترازی بصری نقشه‌ها + رفع OOM `yard` (`Fix r120`)** | `yard` KTX2 (۳ ست)، `LandmarkShadows` (۱ draw)، سایه‌های `high` + رفع OOM (`floorPaint 512²`، `workerLimit: 1`، `MapProps` ترتیبی پس از `world.ready`). | ✅ تأییدشده (`TESTER_SEQ: 52` / `67dc353` / `r120`) |
| **AAA-P1-4b** | **`GrassSystem v2` (ادغام `lone-oak-cleanroom`) + ابرهای `Sky` ردهٔ `high`** | `tile-LOD + frustum culling (<= 32 draws) + InteractionMap 256² + GrassMap/ColorMap/HeightMap 512² + Backlit SSS/Wetness` پشت interface `GrassField.js` (خاموش در `low`، `dispose()` کامل، حفظ `worldInstances`) + ابرهای FBM در `high` (`Sky.js`). | ✅ تأییدشده (`TESTER_SEQ: 54` / `08f17b9` / `r121`) |
| **AAA-P1-5** | **بالیستیک واقعی برای سلاح‌های دوربرد و Attachment بصری در FPP** | زمان سفر، جاذبه، صفر ۲۵م، تریسِر و رنج‌فایندر برای `R700` (`Ballistics.js`)؛ نمایش واقعی ۸ اسلات `Gunsmith` در FPP (`<= 6` مش) و اپتیک parallax GLSL (`GunsmithView.js`). | ✅ تأییدشده (`TESTER_SEQ: 54` / `3c3961f` / `r121`) |
| **AAA-P1-6** | **توسعهٔ صوت فضایی و محیطی (`Audio Acoustics`)** | زون‌بندی پویای reverb (تونل مترو/داخل ساختمان/فضای باز)، نشانگر عمودی/ارتفاعی صدا، تنوع صداهای کیل/هدشات/زره و calloutهای فارسی/انگلیسی. | ✅ تأییدشده (`TESTER_SEQ: 55` / `7b76359` / `r123`) |
| **AAA-P1-7** | **ارتقای شبکه، ضدتقلب و هم‌ترازی LAN/Android (`Netcode & LAN Parity`)** | بافر تاریخچه میزبان برای Lag Compensation، اعتبارسنجی نرخ حرکت/آتش، نمایش پینگ/پکت‌لاس و بازیابی قطع‌ووصل؛ **هم‌ترازی `LanMultiplayerPlugin.java` (`MAX_PLAYERS: 4→12`) با `server/rooms.mjs`، افزودن `NEARBY_WIFI_DEVICES` در مانیفست، و مدیریت خروج میزبان/Host Migration UX**. | ✅ تأییدشده (`TESTER_SEQ: 55` / `2da8c31` / `r123`) |
| **AAA-P1-8** | **شکستن مونولیت `src/ai/EnemyManager.js` و سبک‌سازی `src/main.js` + `world.dispose()`** | جداسازی مسیریابی (`EnemyNavLocomotion.js`)، رندر/LOD/هیت‌باکس (`EnemyVisuals.js`)، همگام‌سازی شبکه (`EnemyNetworkSync.js`) و موج/اسپاون (`ZombieWaveController.js`) در `EnemyManager.js` (`1912→1045` خط)؛ `WorldDispose.js` + `PBRLibrary.dispose()` + `world.dispose()` استاندارد روی همهٔ نقشه‌ها. | ✅ تحویل‌شده (`745ef00` / `r124`) |

### ردهٔ P2 — عمق محتوا، بهینه‌سازی APK و پرداخت نهایی AAA
| شناسه | کار | جزئیات | وضعیت |
|---|---|---|---|
| **AAA-P2-1** | **سفارشی‌سازی کامل HUD لمسی (`Drag & Drop`)** | تغییر مکان، اندازه و شفافیت آزاد دکمه‌های لمسی روی موبایل علاوه بر چیدمان‌های آماده (`classic`, `claw4`, `compact`) + دسترسی از منوی مکث. | ✅ انجام‌شده (`10cbca2`) |
| **AAA-P2-2** | **تجهیزات تاکتیکی و ابزارهای حرکتی ربات‌ها** | نارنجک دودزا و فلش‌بنگ (`TacticalGear.js`، `Z`/`N`)، ضربهٔ چاقو/melee سریع (`X`)، و توانمندسازی ربات‌ها به `mantle` روی جعبه‌ها و استفاده از دود/فلش در S&D. | ✅ انجام‌شده (`d7b1111`) |
| **AAA-P2-3** | **عمق رقابت و آمار پایان بازی** | سیستم رنک فصلی/MMR (`SeasonalRank.js`)، جدول آماری جامع + Play of the Match / Killcam (`Killcam.js`)، چرخ فرمان تاکتیکی و پینگ روی نقشه (`TacticalComms.js`، `Y`). | ✅ انجام‌شده (`4fc4efb`) |
| **AAA-P2-4** | **تجربهٔ ورود، پاکسازی وزن APK و سخت‌سازی Release** | مأموریت آموزشی گام‌به‌گام (`TutorialMission.js`)، `inspect` سلاح (`V`)، آیکون‌های پویای ورودی (`InputGlyphs.js`)، ارزیابی Post-FX ردهٔ `high` (`Grading.js` + CSS vignette)، پاکسازی `public/third-party/city-zombie/` (`3.6MB` کاهش حجم APK با حفظ تست‌های `recovered/` و `ual-characters/zombie.glb`)، فعال‌سازی `minifyEnabled true` در `release` (`android/app/build.gradle`) و تست نهایی **APK (`FINAL-APK-RELEASE`)**. | ✅ انجام‌شده (در انتظار بیلد/تأیید نهایی CI) |

### افق پس از نسخهٔ APK فعلی (فاز آنلاین عمومی / Fullstack)
- راه‌اندازی سرور Relay پیش‌فرض + بکاپ ابری `ProgressStore` (Auth + DB)، لیدربورد واقعی و اعتبارسنجی سرور برای لابی عمومی رقابتی (بدون مسدودکردن انتشار APK آفلاین/LAN فعلی).
