# گزارش پاک‌سازی و بازسازی مخزن — ۲۰۲۶-۱۲-۰۱

این سند «چه چیزی، از کجا، با چه شاهدی» را ثبت می‌کند تا هیچ تغییری بی‌سابقه نماند.

## ۱) منبع بازیابی و تأیید هش

| فایل Drive | شناسه | اندازه | SHA256 | نتیجه |
|---|---|---|---|---|
| `main-game-source-checkpoint-771-lifecycle-compatibility.tar.gz` | `1vRD25xEyx7aMxyylg4KHvdD6fxLbVBCe` | ۴٬۳۶۹٬۲۳۸ | `a6f781e74166c9a2350d4a7653622b166ab0b8eb52525bcab7618cdc19d1a01a` | ✅ منطبق با هش ثبت‌شده در سند تحویل |
| `main-game-public-assets-baseline.tar.gz` | `1696lKzAUTRzrQP_CZUqlDwJCoi4wTQue` | ۵۵٬۹۷۴٬۸۶۱ | `4810d01eabadb7c0f040376691f2cb5adef3b0348d0abb89fa9b9c00d0cc4cd3` | ✅ منطبق |
| `HANDOVER-Rage-of-Fight.txt` | `17sIZRryNmqw0hDjBDCKkzEvZGT_Tzxvd` | ۲۷٬۹۷۹ | — | ✅ کامل خوانده شد و در `docs/` نگه داشته شد |

هر دو هش **در همین محیط و روی فایل دانلودشده** محاسبه شدند (نه فقط بازخوانی metadata).
استخراج در محل موقت انجام و سپس در مخزن جای‌گذاری شد؛ هیچ فایل Drive حذف یا بازنویسی نشد.

## ۲) تغییر ساختار انجام‌شده

| اقدام | جزئیات |
|---|---|
| جای‌گذاری سورس خط اصلی | محتوای checkpoint ۷۷۱ در ریشهٔ مخزن (`src/`, `test/`, `tools/`, `docs/`, `dev/`, `android/`, `index.html`, `review.html`, `package*.json`, `vite.config.js`, `capacitor.config.json`, `.editorconfig`, `.gitignore`, `CREDITS.md`) |
| جای‌گذاری دارایی‌ها | `public/` از بستهٔ `public-assets-baseline` (۳۷۸ فایل، ~۷۵MB) |
| انتقال نمونهٔ قدیمی | `src/`, `test/`, `index.html`, `package.json`, `package-lock.json`, `vite.config.js`, `capacitor.config.json`, `README.md` قدیمی → `legacy/old-prototype-2026-11/` با `git mv` (تاریخچه حفظ شد) |
| حذف از درخت کاری | `unity-reconstruction/` (۱۴۳MB) و `recovered/` (۳۰MB) — در commit `b607d08` بازگردانی‌پذیر، توضیح در `legacy/README.md` |
| جایگزینی پوشهٔ اندروید | `android/` قدیمی جای خود را به پروژهٔ اندروید checkpoint ۷۷۱ داد (`LimitedLineReader.java`، `cordova-shim/`، `keystore/rof-debug.keystore`، تست‌های واحد) |
| سند تحویل | `docs/HANDOVER-Rage-of-Fight.txt` (از Drive) و `docs/وضعیت-سورس-اصلی.md` (از checkpoint) |

نتیجه: درخت کاری از ۲٬۰۴۴ فایل / ۱۸۰MB به ۸۱۷ فایل / ~۸۲MB رسید و دیگر هیچ فایل تکراری یا مرده‌ای در ریشه نیست.

## ۳) تغییرات کوچک کد/پیکربندی

| فایل | تغییر | دلیل |
|---|---|---|
| `package.json` | `"test": "node --test \"test/**/*.test.js\""` | در Node ۲۲.۲۲ شکل `node --test test/` با `MODULE_NOT_FOUND` شکست می‌خورد؛ با الگوی glob، ۷۷۱ آزمون اجرا و موفق شد |
| `.github/workflows/android-debug-apk.yml` | افزودن `npm test`، استفاده از `tools/sync-android-assets.sh`، فعال‌سازی روی `main` و شاخهٔ جاری + `workflow_dispatch` | قبلاً فقط روی یک شاخهٔ قدیمی (`arena/5f10d265-…`) اجرا می‌شد و عملاً هیچ‌وقت اجرا نمی‌شد |
| `README.md` | بازنویسی کامل | وضعیت واقعی، هش‌ها، ساختار جدید، مسیر اسناد و محدودیت‌ها |
| `legacy/README.md` | سند جدید | ثبت آرشیو و روش بازگردانی |
| `.gitignore` | بدون تغییر (از checkpoint) | `dist`, `node_modules`, `android/app/build`, `android/app/src/main/assets/public`, `.cache/` پوشش داده شده‌اند |

## ۴) آزمون‌ها در این محیط (اجرای واقعی، نه نقل‌قول)

```
$ node -v            → v22.22.3
$ npm -v             → 10.9.8
$ npm ci             → موفق
$ npm test           → tests 771 | pass 771 | fail 0 | duration ~19.5s
$ npm run build      → موفق، dist ≈ 77MB، بزرگ‌ترین chunk: three ≈ 737kB (gzip 201kB)
```

**آنچه انجام نشده و ادعا نمی‌شود:** ساخت APK، نصب/اجرا روی گوشی فیزیکی، سنجش FPS، آزمون شبکهٔ LAN با دو دستگاه، و بازبینی بصری کامل بازی. این‌ها به JDK 21 + Android SDK و دستگاه واقعی نیاز دارند.

## ۵) نقاط بازگردانی (rollback)

- `git revert <commit پاک‌سازی>` درخت قدیمی را برمی‌گرداند (همهٔ فایل‌های حذف‌شده در تاریخچه‌اند).
- commit پایهٔ پیش از پاک‌سازی: `b607d08961444afdf12338e37715fff6bd53b80c`
- اسنپ‌شات منبع: همان دو فایل tar.gz در Drive با هش تأییدشده (بالا).
