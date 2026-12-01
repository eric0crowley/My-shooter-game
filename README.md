# خشم نبرد — Rage of Fight

شوتر اول‌شخص موبایل با رابط فارسی، ساخته‌شده با **three.js + Vite** و بسته‌بندی اندروید با **Capacitor**.
هدف اجرا: گوشی‌های میان‌رده (مرجع: Galaxy A52 — حداقل ۳۰ فریم، ≤۹۰ draw call، ≤۱۵۰ هزار مثلث).

این مخزن حالا **خط اصلی و به‌روز پروژه** است: سورس checkpoint ۷۷۱ (نسخهٔ وب/سورس **v1.8.3**) به همراه بستهٔ کامل دارایی‌های اجرایی. پیش از این، مخزن یک نمونهٔ قدیمی و مستقل (Three.js + تحلیل APK) را نگه می‌داشت؛ آن نمونه به `legacy/` منتقل شده است.

## وضعیت واقعی (تاریخ: ۲۰۲۶-۱۲-۰۱)

| مورد | وضعیت |
|---|---|
| سورس | checkpoint ۷۷۱ — `main-game-source-checkpoint-771-lifecycle-compatibility.tar.gz` |
| SHA256 تأییدشدهٔ سورس | `a6f781e74166c9a2350d4a7653622b166ab0b8eb52525bcab7618cdc19d1a01a` (۴٬۳۶۹٬۲۳۸ بایت) |
| دارایی‌های اجرایی | `main-game-public-assets-baseline.tar.gz` |
| SHA256 تأییدشدهٔ دارایی‌ها | `4810d01eabadb7c0f040376691f2cb5adef3b0348d0abb89fa9b9c00d0cc4cd3` (۵۵٬۹۷۴٬۸۶۱ بایت) |
| آزمون‌ها | ۷۷۱ از ۷۷۱ موفق (`node --test`) — Node v22.22.3، همین مخزن، ۲۰۲۶-۱۲-۰۱ |
| ساخت وب | `npm run build` موفق (~۷۷MB در `dist/`) |
| آخرین APK تحویل‌شده | test36 (`versionCode 36`، `versionName 1.8.3-test36`) |
| ساخت اندروید در این محیط | **انجام نشده** — JDK 21 و Android SDK لازم است |
| گوشی فیزیکی / شبکهٔ واقعی | **آزموده نشده** — هیچ نتیجه‌ای در این مورد ادعا نمی‌شود |

> برچسب داخل بازی هنوز `v1.8.3-test36` است؛ نسخه‌سازی رسمی انجام نشده.

## شروع سریع

نیازمندی: Node.js 22 یا جدیدتر (Capacitor CLI به ۲۲+ نیاز دارد).

```bash
npm ci
npm run dev     # http://localhost:5173
npm test        # ۷۷۱ آزمون node:test
npm run build   # خروجی وب در dist/
```

پیش‌نمایش خروجی ساخت:

```bash
npm run preview
python3 tools/preview-server.py     # شبیه‌سازی نمای گوشی: /__phone?w=860&h=400
```

### ساخت APK آزمایشی

```bash
npm run build
bash tools/sync-android-assets.sh      # کپی dist/ به android/app/src/main/assets/public
cd android && ./gradlew assembleDebug  # android/app/build/outputs/apk/debug/app-debug.apk
```

نیازمند JDK 21 و Android SDK 36. در این محیط ساخت APK اجرا نشده است.
GitHub Actions workflow (`.github/workflows/android-debug-apk.yml`) مسیر آزمون، build وب، همگام‌سازی و `assembleDebug` را خودکار اجرا می‌کند.

## محتوا

| بخش | جزئیات |
|---|---|
| حالت‌ها | تمرین، بقای زامبی، نبرد تیمی، سلطه، هاردپوینت، جست‌وجو و نابودی، گان‌گیم، شبکهٔ محلی (آزمایشی) |
| نقشه‌ها | حیاط، میدان تیر، بندر، شهرک، بازار، تخت جمشید، مترو، لنج، پایگاه صحرایی |
| مبارزه | ۸ سلاح، گان‌اسمیت، ۲۲ اسکین، نارنجک، کیل‌استریک، پرک، کمک نشانه‌گیری، شلیک ساده، ژیروسکوپ |
| حرکت | دویدن، سُر خوردن، بالا رفتن از لبه، دید سوم‌شخص |
| پیشرفت | سطح و XP، کارت بازیکن، چالش روزانه، صندوق، اپراتورها و اسکین‌ها |

## ساختار مخزن

```text
├── index.html              صفحهٔ بازی (منو، HUD و همهٔ پنل‌ها)
├── review.html             صفحهٔ بازبینی اپراتورها (از بازی لینک نشده)
├── src/
│   ├── main.js             نقطهٔ ورود: حلقهٔ بازی، اتصال سیستم‌ها، ورودی لمسی
│   ├── core/               تنظیمات، زبان، برخورد، زمان شبیه‌سازی، پرچم‌های توسعه
│   ├── render/             سطح گرافیک، PBR، رنگ‌بندی، آسمان، سایه، دکال، batching
│   ├── world/              جهان پایه، اشیای تزئینی نقشه، آیتم‌های قابل برداشت
│   ├── maps/               ۹ نقشه — هر نقشه = Layout (برخورد، داده) + سازندهٔ صحنه
│   ├── player/             بازیکن، سلاح، حس سلاح، دست‌ها، دوربین، استقامت، کمک نشانه‌گیری
│   ├── combat/             انفجار، افکت کشتن، کیل‌استریک، پرک، برخورد گلوله با جنس سطح
│   ├── ai/                 ربات‌ها و زامبی‌ها، مسیریابی، سختی، مدیر ربات حالت‌های تیمی
│   ├── characters/         اپراتورها، اسکلت و انیمیشن، زامبی‌ها، بهینه‌سازی مدل
│   ├── modes/              نبرد تیمی، سلطه، S&D، گان‌گیم، آمار مسابقه
│   ├── progression/        لودآوت، اسکین‌ها، صندوق، گان‌اسمیت، چالش روزانه، کارت بازیکن
│   ├── audio/              صدای سلاح، محیط، زامبی
│   ├── ui/                 منوها، HUD، رادار، فید کشتن، رأی نقشه، style.css
│   ├── net/                شبکهٔ محلی (TCP روی Capacitor)
│   └── thirdParty/         کد بیرونی با مجوز
├── public/                 دارایی‌های اجرایی (مدل، بافت، صدا، تصاویر منو)
│   ├── third-party/        دارایی‌های بیرونی، هر پوشه با NOTICE/License خودش
│   └── licensed/           دارایی‌های خریداری‌شده
├── test/                   آزمون‌های node:test (نام‌گذاری بر اساس نسخه: v17-aim.test.js …)
├── test-support/           ابزار کمکی آزمون‌ها
├── tools/                  اسکریپت‌های ساخت، بافت، Sketchfab، پشتیبان، ممیزی چیدمان، بازیابی دارایی
├── dev/                    صفحه‌های بازبینی مدل و ریگ (فقط هنگام توسعه)
├── docs/                   نقشهٔ راه، تحلیل، گزارش کار، راهنمای تست اندروید، سند تحویل، images/
├── android/                پروژهٔ اندروید Capacitor
└── legacy/                 نمونهٔ قدیمی و آرشیو؛ جزئیات در legacy/README.md
```

### قواعد کد
- منطق خالص (قابل آزمون بدون مرورگر) جدا از رندر نگه داشته می‌شود؛ مثل `player/AimAssist.js`، `progression/Gunsmith.js`، `modes/MatchStats.js`.
- هر قابلیت جدید با آزمون در `test/` می‌آید؛ آزمون‌ها هرگز برای قبول شدن ضعیف نمی‌شوند.
- پرچم‌های توسعه (`?map=`، `?autostart=`، `?touch`، `?firemode=` …) تنظیمات ذخیره‌شدهٔ کاربر را تغییر نمی‌دهند (`core/DevOverrides.js`).
- بودجهٔ دارایی: کاراکتر ≤۱۵ هزار وجه، شیء ≤۵ هزار، بافت ≤۱K (webp/KTX2).
- اعداد رابط کاربری فارسی و راست‌چین؛ رابط انگلیسی از `core/I18n.js`.

### پرچم‌های توسعه (URL)
`?touch` `?autostart=1` `?map=<id>` `?nohdri` `?fastload` `?camat=x,z,yaw[,pitch]` `?lang=en` `?perfdebug` `?firemode=auto` `?botfront=8` `?endafter=N`

## مستندات

- **فهرست کارهای باقی‌مانده:** [`docs/TODO-FA.md`](docs/TODO-FA.md)
- **سند تحویل به ایجنت بعدی (منبع اصلی وضعیت پروژه):** [`docs/HANDOVER-Rage-of-Fight.txt`](docs/HANDOVER-Rage-of-Fight.txt)
- **وضعیت و بازیابی سورس اصلی:** [`docs/وضعیت-سورس-اصلی.md`](docs/وضعیت-سورس-اصلی.md)
- **گزارش پاک‌سازی و بازسازی همین مخزن:** [`docs/REPO-RESTRUCTURE-2026-12-01.md`](docs/REPO-RESTRUCTURE-2026-12-01.md)
- پروفایل سلاح و جهت مچ: [`docs/ITERATION11-FA.md`](docs/ITERATION11-FA.md)
- هدف‌گیری و شلیک با pose جاری: [`docs/ITERATION10-FA.md`](docs/ITERATION10-FA.md)
- اصلاح دوربین/دست: [`docs/ITERATION09-FA.md`](docs/ITERATION09-FA.md)
- برنامهٔ اول‌شخص/سوم‌شخص: [`docs/CAMERA-PLAN-FA.md`](docs/CAMERA-PLAN-FA.md)
- نقشهٔ راه و تحلیل: [`docs/ROADMAP-FA.md`](docs/ROADMAP-FA.md)، [`docs/ANALYSIS-FA.md`](docs/ANALYSIS-FA.md)
- گزارش کار نسخه‌به‌نسخه: [`docs/WORKLOG-FA.md`](docs/WORKLOG-FA.md)
- منابع و مجوزها: [`CREDITS.md`](CREDITS.md)

## بازیابی دارایی‌ها از Drive

اگر `public/` از دست رفت، بستهٔ پشتیبان را از Drive بگیرید و اسکریپت را اجرا کنید (هش SHA256 پیش از استخراج بررسی می‌شود):

```bash
bash tools/restore-main-assets.sh /path/to/main-game-public-assets-baseline.tar.gz
npm ci && npm test && npm run build
```

پوشهٔ Drive پروژه: [بازی شوتر من](https://drive.google.com/drive/folders/1QekVylmPxQIpWdFm_KNeYbBkYG5UtofQ) — چیدمان و فهرست فایل‌ها در `docs/DRIVE-INDEX-FA.md`.

## محدودیت‌های شناخته‌شده
- ایراد «دیدن داخل دست» بازتولید و رفع نشده است؛ روش تشخیص در `docs/HANDOVER-Rage-of-Fight.txt` بخش ۶ آمده است.
- شبکهٔ محلی آزمایشی است و روی شبکهٔ واقعی/دو گوشی آزموده نشده.
- ساخت APK، اجرای گوشی فیزیکی و سنجش FPS در این محیط انجام نشده است.
- مجوز و منشأ تک‌تک دارایی‌ها باید پیش از انتشار تجاری جداگانه تأیید شود؛ جزئیات در `CREDITS.md` و بخش ۱۱ سند تحویل.
- `android/keystore/rof-debug.keystore` یک کلید **debug** با رمز شناخته‌شده است (برای به‌روزرسانی درجای APKهای تست). برای انتشار واقعی باید کلید release خصوصی و خارج از مخزن ساخته شود.
