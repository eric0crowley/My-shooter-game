# نوبت۱۴ — اصلاح handoff دسکتاپ و مدیریت ردشدن قفل ماوس

## علت قابل‌اثبات در کد، نه ادعای علت crash
پس از reload نقشه،pendingAutoStart داخل requestAnimationFrame به startGame می‌رسید و همان مسیر دکمه،controls.lock را بدون تضمین user activation اجرا می‌کرد. کد Three r160 نصب‌شده در PointerLockControls.lock نتیجهٔ requestPointerLock را return نمی‌کند؛بنابراین ردشدن Promise جدید API توسط فراخواننده مدیریت نمی‌شد. این دو مشکل با خواندن سورس و تست رفتاری مستقل اثبات شدند؛اما علت توقف۹۳٪ یا GPU/OOM هنوز اثبات نشده است.

## تغییر رفتاری
- startGame پارامتر اختیاری requestPointer دارد. مسیر autostart ازrAF صریحاً false می‌فرستد؛روی دسکتاپ مسابقه آماده و صفحهٔ Resume نشان داده می‌شود،بدون درخواست قفل ماوس در همان مرحله. روی touch همچنان enterGame اجرا می‌شود.
- PointerLockRequest مستقیماً از همان domElement کنترلر درخواست می‌کند و sync throw،Promise rejection و رویداد pointerlockerror را می‌گیرد. درخواست‌های pending تکراری،گزارش دوبارهٔ یک خطا،و reject دیرهنگام درخواست قبلی مدیریت می‌شوند.
- shared requestGamePointerLock برای Start مستقیم،Resume،شروع LAN و Restart استفاده می‌شود؛قبل از درخواست هم محافظ contextRecovery و جایزهٔ ذخیره‌نشده را چک می‌کند و pause را قابل‌دسترسی نگه می‌دارد.
- Promise fulfillment هرگز به معنی running نیست. دریافت واقعی pointerlockchange همچنان از Three به enterGame می‌رود و enterGame محافظ ذخیره و GPU خود را حفظ می‌کند. اگر قفل ازقبل واقعاً برقرار باشد،Resume بازهم از enterGame می‌گذرد.
- اگر API موجود نباشد یا درخواست رد شود،متن خطای فارسی/انگلیسی در صفحهٔ pause ظاهر می‌شود. هیچ ذخیره/پاداش/نقشه/کیفیت‌گرافیک تغییر نکرده است.

## شواهد تست
۱۸ تست تازه:۱۰ تست صف درخواست و خطا/نسخهٔ legacy/Promise/dispose،۳ تست اجرای واقعی wrapper تولیدی startGame با dependency جعلی،۵ تست integration شامل خود PointerLockControls واقعی و اجرای helper اصلی.
RED رفتاری:نسخهٔ قبلی حتی باrequestPointer:false یک درخواست انجام می‌داد؛تست انتظارصفر را رد کرد. پس از تغییر،همان تست می‌گذرد. محافظ‌های قبلی loading/context نیز دوباره اجرا شدند. جمع نهایی:۶۲۸PASS،صفرFAIL؛build،syntax وdiffcheck موفق. هشدار قدیمی chunk>700kB باقی است.

## مرورگر و APK
در این نوبت ابزار مرورگر از ابتدا روی همان تب بی‌پاسخ قبلی بود. tab_list و درخواست بستن تب نتیجهٔ معتبر ندادند؛Alt+F4 فقط ارسال‌شدن کلید را تأیید کرد،نه بسته‌شدن واقعی مرورگر. هیچ ادعای restart موفق تازه یا مشاهدهٔ نسخهٔ تغییریافته نداریم. نصب/اجرای مرورگر جایگزین یا دستکاری بیرون ابزار انجام نشد.
پیش‌نیاز APK بررسی شد:فقط JDK11 مشاهده شد؛Capacitor نصب‌شده Java21 می‌خواهد. ANDROID_HOME/ANDROID_SDK_ROOT تنظیم نیستند و adb/sdkmanager درPATHپیدا نشد. compile/targetSDKپروژه۳۶است. این preflightاست،نه تلاش موفق build. مطابق خواستهٔ کاربر،خروجی APK بعد از تأیید مسیر پایدار Start/Resume،نه به‌عنوان ادعای ثبات بدون تست،ارائه خواهد شد.

## گام بعد
پس از بازیابی ابزار مرورگر،بیلد بدون transform تشخیصی با desktop main→Start→Resume و touch main→Start بررسی شود. برای جداسازی،autostart training/yard و سپس یکی از حالت‌های Range اجرا شود. checkpointهای pointer-lock-awaiting-gesture و first-world-render-enter/return تعیین می‌کنند کدام مرز واقعاً طی شده. عبور تست‌های کد به‌تنهایی PASS گیم‌پلی نیست.
