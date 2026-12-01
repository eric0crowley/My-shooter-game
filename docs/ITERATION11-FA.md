# نوبت۱۱ — پروفایل محلی سلاح و جهت مچ (وب/سورس 1.8.3)

مبنا:89ed612 /1.8.2. این بسته مرحلهٔ محدود و قابل‌برگشت C1/C2 برای **دو GLB پیش‌فرض carbine/deagle** است؛ تکمیل همهٔ C1–C5 یا انیمیشن reload دست‌دار نیست.

## اجرا و تصمیم‌ها
- `ViewCalibration.js`: جدول immutable شامل مرجع asset و SHA256، hip transform مرجع، wrist و finger/palm هر دست، pole آرنج، زاویهٔ هدف، sight/muzzle و نام دقیق mag/bolt. این بردارها در فضای **خود مدل، پیش از scale/hip transform** هستند. خروجی هر resolve بردار تازه دارد؛ muzzle/sight به فضای parent مدل و grip همچنان model-local می‌رود.
- فقط loader مدل اصلی موفق، شناسهٔ پروفایل را ثبت می‌کند. انتخاب slot یا نام loadout به‌تنهایی کافی نیست؛ CC0، shotgun و recovered شناسهٔ carbine/deagle نمی‌گیرند. تطابق نودهای لازم و scale مثبت یکنواخت کنترل می‌شود؛ mirror/nonuniform/مدل ناسازگار fallback می‌گیرد. SHA فایل در تست کنترل می‌شود، نه با hash مجدد روی گوشی در runtime.
- `Weapon.buildViewModel` از پروفایل استفاده می‌کند؛ حدس قبلی `handTargetsFrom` فقط fallback است و source برابر `profile/inferred/none` و reason در userData ثبت می‌شود. در نبود target معتبر، stock arms پنهان نمی‌شوند.
- `SkinViewArms` اکنون علاوه بر wrist، جهت finger/palm و pole محلی را با quaternion **pose جاری** سلاح تبدیل می‌کند؛ fallback قبلی برای مدل‌های بی‌پروفایل حفظ شد. برای دستکش کوچک‌تر UAL، wrist پشتیبان carbine تصحیح صریح model-local دارد؛ scale تازه یا انباشتهٔ bone اضافه نشده.
- با شناسایی دقیق `magazine003/bolt003`، خشاب/اسلاید دیگل دیگر در static merge گم نمی‌شود و واقعاً حرکت می‌کند. تست قطع reload نشان داد `dirty` در pose دوباره فعال نمی‌شد؛ اکنون reset فریم idle بعدی، visibility و home را برمی‌گرداند. ammo/reload timer/cadence/recoil/spread/damage عوض نشدند. مبدأ damage چشم است؛ muzzle صرفاً مرجع نمایش است.

## اول تست، سپس اصلاح و تصویر
1. تست جهت محلی روی جاویدان واقعی ابتدا شکست خورد: SkinViewArms جهت داده‌شده را نادیده می‌گرفت. پس از مصرف frame محلی پاس شد. ماژول پروفایل نیز پس از تست قرمز اضافه شد.
2. fixture واقعی WebGL ابتدا هر۸ pose را از نظر wrist و جهت پاس کرد، ولی **تصویر** نشان داد دستِ پشتیبان جاویدان زیادی بالا و نزدیک خط نشانه‌روی است. baseline نگهداری شد؛ wrist پایین آورده شد و برای UAL تصحیح متناسب دستکش افزوده شد. این اصلاح را صرفاً از روی صفر بودن خطای مچ تأیید نکردیم.
3. آزمون قطع reload برای هر دو مدل ابتدا fail و پس از dirty/reset اصلاح‌شده pass شد؛ suppressor/optic/laser/underbarrel و عدم آلودگی template/instance هم تست شدند.

## نتیجهٔ تأییدشده
- **۵۹۴ تست پاس، صفر شکست**؛۱۷ تست تازه نسبت به نوبت۱۰.
- sweep واقعی۲ریگ×۲مدل×۳ADS×۳pitch×۳yaw = **۱۰۸ pose** با recoil/roll کوچک و settle؛ خطای مچ <۱cm، finger و palm orthogonalized با dot>0.99999، آرنج۵۵…۱۶۰درجه، بدون flip بین نمونه‌های همین sweep و بدون scale انباشته. این sweep شامل همهٔ انیمیشن‌ها/اهداف unreachable نیست.
- fixture جدید۸pose واقعی با texture/WebGL (۲ریگ×۲سلاح×hip/ADS)، همه PASS، glError0،errors[]؛ wrist گرد‌شده در گزارش هر۸pose صفر است. هر۸تصویر نهایی بازبینی شد. sight محلی در ADS روی محور camera منتقل می‌شود؛ این **آزمون pixel-perfect crosshair/اپتیک‌های نصب‌شده در بازی نیست**.
- regression شلیک۶سناریو و دوربین۱۲سناریو PASS؛ fixture قدیمی دوربین همچنان fallback هندسی را می‌سنجد، نه اینکه جای fixture پروفایل جدید باشد.
- build و syntax/diff موفق؛ هشدار vendor chunk بزرگ قبلی باقی است.
- تلاش smoke خود بازی از منو تا Range پیش رفت، ولی تصویر loading در۸۷٪ باقی ماند و سپس خواندن صفحه/تب timeout داد. بنابراین **smoke کامل main در این نوبت پاس اعلام نمی‌شود**؛ علت این timeout تعیین نشده و از آن نتیجهٔ قطعی GPU/OOM/گوشی گرفته نمی‌شود. آزمون‌های WebGL فوق پیش از این timeout کامل و ذخیره شدند.

## حدود و ادامه
- wrist نقطهٔ مچ است، نه نقطهٔ تماس کف دست. curl هنوز عمومی است؛ تماس تک‌تک انگشت‌ها، trigger finger، thumb، armour/sleeve و ظاهر نهایی به polish و آزمون بیشتر نیاز دارد. جهت‌ها ابتدا از رفتار قبلی جدا و داده‌محور شدند؛ نباید صرف ساخت جدول را بهبود همهٔ جهت‌ها نامید.
- C1 برای این دو template پیاده شده؛ سایر سلاح‌ها عمداً inferred هستند. C2 در تناسب دو ریگ و sweep فوق تأیید محدود دارد؛ twist ساعد، حد reach/تشخیص unreachable و سیاست dominant hand هنوز کامل نیستند. آستانه/scale محدود قدیمی IK حفظ شده است.
- مسیر جداشدن دست پشتیبان و گرفتن خشاب/bolt در reload **هنوز اجرا نشده**؛ اکنون دست همچنان grip سلاح را دنبال می‌کند. قدم بعدی: رفع/بازتولید smoke main، سپس مسیر دست reload با state مشترک و تداوم در قطع/تعویض سلاح، و گسترش تدریجی پروفایل‌ها.
- گوشی/WebView، APK، LAN، p95 کل فریم و FOVهای موبایل تأیید نشده‌اند. Android هنوز1.7.1/code23؛ مدل/تکسچر/منبع خارجی تازه اضافه نشده، مجوز assetهای موجود تغییری نکرده.

## بازتولید
`npm ci && npm test && npm run build`

`python3 tools/camera-audit-server.py 5198 /path/to/evidence`

- `/tools/grip-audit.html?autorun` —۸تصویر وJSON؛ uses production Weapon/SkinViewArms، pose ثابت بدون update کامل main.
- `/tools/aim-audit.html?autorun` —۶شلیک واقعی.
- `/tools/camera-audit.html?autorun&reportonly` —۱۲regression قدیمی.

server فقط dist را منتشر می‌کند. فایل‌های نوبت۱۱، patch/bundle و archive restore receipt در handoff ماندگار نگهداری می‌شوند. فضای snapshot با فشرده‌سازی **بدون حذف داده** و نگهداری فقط یک TAR کامل جاری مدیریت شد؛ شواهد قدیمی07/08 manifest و دستور restore دارند. Drive همچنان quota-blocked است و upload تازه ادعا نمی‌شود.
