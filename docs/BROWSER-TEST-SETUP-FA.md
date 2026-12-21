# آزمون مرورگر — پیش‌نیازها و نحوهٔ اجرا

> به‌روزشده: ۲۰۲۶-۱۲-۲۱ · مربوط به P0 (آزمون دود مرورگر) و PW-01 (آزمون چیدمان HUD)

دو آزمون در `npm test` واقعاً یک مرورگر بالا می‌آورند و برنامه را اجرا می‌کنند:

| فایل | چه می‌سنجد |
|---|---|
| `test/browserSmoke.test.js` | بالا آمدن منو، سه دکمهٔ حالت، اجرای یک مسابقه با دکمهٔ «شروع»، زنده بودن HUD و رندر WebGL، صفر خطای صفحه |
| `test/hudLayout.test.js` | در ۳۲۰×۵۶۸، ۳۶۰×۸۰۰، ۳۹۰×۸۴۴، ۴۱۲×۹۱۵ (پرتره) و ۷۴۰×۳۶۰، ۸۴۴×۳۹۰ (افقی): نبود هم‌پوشانی، رسیدن لمس به هر کنترل، حداقل ۴۴×۴۴ و داخل‌ماندن در صفحه |

هر دو از `tools/hud-geometry.mjs` استفاده می‌کنند: سرور واقعی Vite بالا می‌آید، مسابقه با
پرچم‌های توسعهٔ مستند (`?autostart=…&map=…&touch`) اجرا می‌شود و جعبه‌ها با
`getBoundingClientRect` و مسیر لمس با `elementFromPoint` اندازه‌گیری می‌شوند — نه از روی متن CSS.

ابزار شاهد (اختیاری، بخشی از `npm test` نیست):

```bash
node tools/pw01-probe.mjs --out docs/evidence/pw01/after   # JSON + اسکرین‌شات هر اندازه
```

## مرورگر لازم است

آزمون **بدون مرورگر شکست می‌خورد** (نه اینکه بی‌صدا سبز شود). ترتیب پیدا کردن مرورگر:

1. `CHROMIUM_PATH` — مسیر یک Chromium/Chrome موجود (+ `CHROMIUM_LD_LIBRARY_PATH` اگر کتابخانه‌هایش جدا است).
2. مرورگر قابل‌حملی که `npm run browser:install` نصب می‌کند (پیش‌فرض: `<tmp>/rof-chromium` یا `CHROMIUM_DIR`) — همین در این محیط کار می‌کند و CI به آن نیاز ندارد.
3. مرورگر خود Playwright: `npx playwright install --with-deps chromium` (کاری که CI می‌کند).

### نصب سریع روی ماشینی که CDN پلی‌رایت بسته است

```bash
npm run browser:install      # ≈۳ ثانیه، بدون root، تنها از registry.npmjs.org
npm run test:browser         # فقط دو آزمون مرورگر (~۸۰ ثانیه)
npm test                     # کل سوئیت
```

نصب‌کننده `@sparticuz/chromium` را با نسخهٔ سنجاق‌شده (`131.0.1`) از registry می‌گیرد،
sha1 منتشرشده را بررسی می‌کند، `chromium.br` را باز می‌کند و کتابخانه‌های `al2023` و
SwiftShader را کنارش می‌گذارد؛ سپس `install.json` را می‌نویسد که
`tools/hud-geometry.mjs` خودکار می‌خواند. هیچ فایلی داخل مخزن نوشته نمی‌شود و
`npm run browser:install -- --check` فقط وضعیت را گزارش می‌کند.

متغیرهای محیطی:

| متغیر | کاربرد |
|---|---|
| `CHROMIUM_PATH` | فایل اجرایی مرورگر؛ اگر خالی باشد از مرورگر Playwright استفاده می‌شود |
| `CHROMIUM_ARGS` | پرچم‌های اضافی، با فاصله جدا می‌شوند |
| `SKIP_BROWSER_TESTS=1` | رد کردن آگاهانهٔ دو آزمون؛ در خروجی «skipped» گزارش می‌شود، پس هرگز پنهانی سبز نمی‌شود |

CI (`.github/workflows/android-debug-apk.yml`) پیش از `npm test` دستور
`npx playwright install --with-deps chromium` را اجرا می‌کند، بنابراین هر دو آزمون در هر اجرا واقعاً اجرا می‌شوند.

## روش دستی (بدون نصب‌کننده)

اگر نمی‌خواهی نصب‌کننده اجرا شود، همین نسخه به‌صورت دستی هم در این محیط آزموده شده:

```bash
# ۱) بستهٔ Chromium قابل‌حمل (بدون دانلود Playwright)
npm i --no-save @sparticuz/chromium@131
node -e "const c=require('@sparticuz/chromium');c.executablePath().then(p=>console.log(p))"

# ۲) اجرا با پرچم‌هایی که در این محیط لازم بودند (بدون GPU واقعی)
CHROMIUM_PATH=/path/to/chromium \
CHROMIUM_ARGS="--single-process --no-zygote --use-angle=swiftshader --disable-features=VizDisplayCompositor" \
npm test
```

نکته‌ها:

- این بسته فقط برای همین محیط لازم است و به `package.json` اضافه **نشده**؛ وابستگی رسمی پروژه همان Playwright است که CI نصب می‌کند.
- در این محیط رندر با SwiftShader نرم‌افزاری است؛ اعداد فریم آن قابل استناد برای عملکرد واقعی گوشی نیست (AUD-P01 همچنان `UNVERIFIED` است).
- `tools/hud-geometry.mjs` پیش از اندازه‌گیری، انیمیشن‌ها و ترنزیشن‌ها را صفر می‌کند تا یک عنصر بین دو نمونه جابه‌جا نشود؛ این کار جعبه‌ها را حرکت نمی‌دهد و اندازه‌گیری را تکرارپذیر می‌کند.
