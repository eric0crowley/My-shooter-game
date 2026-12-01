# نوبت ۷ — HUD گوشی و ایمنی ویرایشگر

## ابتدا اجرا و تحلیل
مبنا: `18514c6`، نسخهٔ برنامه 1.7.1، ۵۰۹ تست. DOM واقعی HUD از index.html و CSS واقعی بازی بدون WebGL در Chromium اجرا شد تا خرابی گرافیک مانع اندازه‌گیری چیدمان نشود. این روش fixture است، نه گوشی واقعی و نه بازی کردن همهٔ modeها.

شواهد مبنا (شش حالت: سه viewport، با/بدون inset متقارن):
- دکمهٔ حرکت‌ها و تغییر دید دقیقاً روی هم، با مساحت تقاطع ۱۴۴۴px².
- مکث ۳۰×۳۰ و دو دکمهٔ بالایی ۳۸×۳۸ CSS px.
- در 640×360، scale=.9 خوشهٔ لمسی پنج دکمهٔ ۴۶ پیکسلی را به ۴۱٫۴ پیکسل تبدیل می‌کرد.
- در هر دو حالت 640×360، نشستن روی پنل مهمات قرار می‌گرفت؛ ۳۸۸ و ۱۰۳۶px².

## اولویت‌های پس از مشاهده
1. تفکیک دکمه‌های بالایی و حداقل ۴۴ CSS px؛ حذف کوچک‌سازی کلی خوشه.
2. رفع تداخل مهمات در عرض کوتاه و safe area.
3. هشدار زنده بر مبنای bounding rect نهایی، نه اعداد خام layout.
4. بررسی تراکنش Save/Cancel و cleanup ویرایشگر؛ ماتریس نهایی و interaction.
5. به‌روزکردن سورس/بکاپ و نگهداری حدود شواهد؛ سپس GPU/device/back/LAN و بنچمارک واقعی.

## پیاده‌سازی
- هدف مکث و view/emote به ۴۴ CSS px رسید؛ نوار بالا ۵۲px و emote در ردیف دوم قرار گرفت. hidden واقعی دکمه‌ها حفظ می‌شود.
- scale=.9 کل خوشهٔ کوتاه حذف شد. در عرض ≤740، مهمات به نوار دو ردیفی باریک تبدیل شد؛ ستون نارنجک صریح است تا ردیف اضافی باعث ورود به دکمهٔ نشانه نشود.
- `HudSafety.js`: سنجش rect نهایی (scale/translate لحاظ می‌شود)، خروج از viewport/safe inset، هدف کوچک و تداخل interactive-interactive یا interactive-readout. containment مکث در top-bar عمداً نادیده گرفته می‌شود. نام‌ها فارسی‌اند.
- هشدار نوار ویرایش موقت، از برخوردِ خود چیدمان جداست. هشدارها advisory هستند؛ هیچ چیدمان سفارشی خودکار جابه‌جا/بازنویسی نمی‌شود. هشدارهای واقعی پیش از پوشانده‌شدن توسط toolbar می‌آیند. جعبهٔ هشدار ارتفاع ثابت و scroll دارد تا خودش چرخهٔ تغییر چیدمان ایجاد نکند.
- اندازه‌گیری با requestAnimationFrame تجمیع می‌شود؛ drag، scale/opacity/reset/import/slot، resize و docking مجدداً بررسی می‌شوند. هزینه فقط هنگام ویرایش و تغییر است، نه هر فریم بازی.
- Cancel همهٔ slotها، active و snap را به قبلِ ورود برمی‌گرداند و هیچ write ندارد. Save ناموفق یا نبود storage، موفق گزارش نمی‌شود و پنجره بسته نمی‌شود؛ Retry و Cancel ممکن‌اند. شکل دادهٔ قدیمی و کد ROF1 عوض نشده است.
- timer، RAF، resize و pointer listener/capture در پایان drag/بستن ویرایشگر پاک می‌شوند.

## آزمایش قابل تکرار
```sh
npm test
npm run build
python3 tools/hud-audit-server.py 5192 /home/user/.cache/hud-reports
# در مرورگر ابزار:
# http://localhost:5192/?tag=hud-matrix-final
# سپس Run editor scenarios
node tools/check-hud-report.mjs /home/user/.cache/hud-reports/hud-matrix-final.json
node tools/check-hud-report.mjs /home/user/.cache/hud-reports/editor-scenarios.json
```
سرور fixture فقط فایل‌های لازم HUD را allowlist می‌کند، نه .git و keystore؛ از پورت 0.0.0.0 برای preview استفاده می‌کند. هیچ asset یا بستهٔ خارجی تازه لازم نیست.

## نتیجه و حدود
- **۵۲۸ تست موفق، صفر شکست؛ ۱۹ تست تازه؛ build وب و syntax/diff موفق.** هشدار قدیمی chunk بزرگ Vite باقی است.
- **۴۵ حالت DOM یکتا، صفر گزارش small-target/unsafe/interactive-overlap** برای کنترل‌های هدف: 640×360، 844×390، 915×412؛ inset صفر، L/R=32,T=8,B=20، و L=44,R=0,T=0,B=16؛ پنج گونهٔ برچسب/پنل HUD (training/zombie/gg/snd/team).
- این ۴۵ مورد اجرای پنج مسابقه یا پوشش کامل تمام overlayهای mode نیست: فقط header variant و کنترل‌های core در fixture عوض می‌شوند. menu، bomb action، streak/perk overlays و متن‌های بسیار بلند/همهٔ زبان‌ها همچنان نیاز به پوشش جدا دارند.
- **۷ سناریوی DOM ویرایشگر موفق**: offscreen، scale کوچک، برخورد، Cancel چندslot، storage failure، Retry، resize/rotation بدون بازنویسی draft.
- drag واقعی از Fire روی Aim با browser.drag_at انجام و role=status شامل برخورد شلیک/نشانه، شلیک/نشستن و شلیک/نارنجک مشاهده شد.
- یک smoke جدا روی build واقعی بازی در 5191 نیز موفق بود: Settings → بازکردن editor → drag شلیک → هشدار زنده → Cancel → برگشت Settings و سپس Play. viewport دسکتاپ 1280×813 با touch/norig/stockarms/noambience بود؛ نه گوشی یا مسابقهٔ تازه.
- safe insetها شبیه‌سازی CSS هستند؛ رفتار notch/WebView/مرورگر واقعی گوشی، DPI، قلم‌ها و چندلمسی باید روی دستگاه تأیید شوند. حد ۴۴ پیکسل سیاست طراحی این اصلاح است، نه ادعای گواهی دسترس‌پذیری.
- هیچ تغییر منطق مبارزه، نقشه، مدل، texture، پاداش روزانه یا asset/license خارجی وجود ندارد. JPEG اصلی دست‌نخورده است.
- C15/C17 به دلیل menu/overlay/device باز می‌ماند. اولویت بعدی: پوشش menu/overlayهای باقیمانده و سپس آزمون GPU واقعی و سیاست back/LAN؛ FPS/p95/APK این نوبت ساخته/اندازه‌گیری نشده‌اند.
