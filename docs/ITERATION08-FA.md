# نوبت ۸ — overlayهای گوشی و منوی landscape
نسخه 1.8.0، مبنا b0c8ad9. برنامه پس از اجرای مبنا اولویت‌بندی شد.

## مشاهده → اصلاح
- اجرای مرورگر fixture واقعی DOM/CSS: ۴۱/۴۵ حالت overlay مشکل داشت. SND score روی pause/header؛ streak روی emote؛ perk روی radar/feed/reload/grenade/jump.
- ۵۴/۵۴ حالت منوی play/settings/credits در FA/EN مشکل هدف کوچک داشت: nav ارتفاع۳۲، icon۳۰، arrow عرض۲۶، slider۱۶، select۳۱ و labelهای checkbox کوتاه؛ برخورد player/nav و safe area هم وجود داشت.
- SND score/alive/bombchip به lane بالایی جدا رفت؛ streak کنار emote و نه روی آن؛ perk سه‌ستونهٔ محدود به فضای میان radar و دکمه‌ها شد. title فقط بصری مخفی و در درخت دسترس‌پذیری ماند؛ متن کارت‌ها حفظ شد.
- نوار منوی landscape لمسی تا ارتفاع۵۶۰ دو ردیف مستقل دارد؛ تب‌ها/icon/arrow حداقل۴۴px؛ فرم‌ها با label قابل‌لمس و scroll. عرض ارثی تب‌ها که اصلاح اولیه را خراب کرد، در اجرای مجدد کشف و تصحیح شد؛ گزارش میانی حفظ شده است.
- renderer مشترک `PerkChoices.js` جایگزین markup داخل main شد؛ pointerdown حفظ شد، click معنایی Enter/Space/screen-reader اضافه و latch مانع دو بار انتخاب از یک offering است. roll/timer/modifiers/reward و توازن مبارزه تغییر نکردند.
- HUD editor اکنون SND، streak و perk را هم جمع‌آوری می‌کند؛ برخورد readout مهم SND با header حتی بدون عنصر تعاملی هشدار دارد.

## آزمون
- ابتدا validator ماتریس روی baseline و تست‌های تازه قرمز شدند؛ سپس سبز.
- ۵۳۴ تست کل: ۵ تازهٔ renderer + ۱ critical collision؛ صفر شکست.
- build وب، syntax، diff check موفق؛ هشدار قبلی chunk >700kB باقی است.
- مرورگر: ۴۵ overlay case + ۵۴ menu case نهایی با صفر یافتهٔ ثبت‌شده، سه viewport 640×360 /844×390 /915×412 و سه inset شبیه‌سازی‌شده.
- regression: ۴۵ core HUD case و هفت سناریوی Save/Cancel/editor موفق.
- Enter واقعی مرورگر روی دکمهٔ مهارت از renderer production، `click:0` و انتخاب index0 ثبت شد. پیام شواهد در اجرای نخست به علت origin سند srcdoc ذخیره نشد؛ ابزار به origin والد هم‌مبدأ اصلاح و اجرای مجدد ثبت شد.
- build واقعی 1280×813 با touch/norig/stockarms/noambience بار شد و Settings با کلیک باز شد؛ این شاهد چیدمان گوشی نیست.

## مرز اعتبار و ادامه
DOM fixture از renderer واقعی menu/map/daily و perk استفاده می‌کند ولی main loop/WebGL نیست؛ دو map نمونه و daily نمونه دارد. فقط play/settings/credits، نه همهٔ loadout/operator/LAN؛ emote button، نه پنجرهٔ همهٔ emoteها. نمایش پانچ‌های alive کنار SND عمداً box واحد برخوردسنجی نیست (فضای خالی میانشان). کارت بلند دو ترکیب واقعی PERKS دارد، نه تمام ترکیب‌ها. عنوان‌ها و بخشی از gameplay هنوز ترجمهٔ کامل انگلیسی ندارند. portrait، zoom/font scale، input چندلمسی واقعی، notch/WebView، GPU loss/FPS/p95/LAN/APK/full match تأیید نشده‌اند. C15/C17 باز می‌ماند.

بعدی: منوهای دینامیک equipment/operator/LAN، پنجرهٔ emote، scale متن؛ سپس C25/C23 روی دستگاه و bot-distance/weaponfeel. asset، مدل، texture و JPEG اصلی، نقشه/مود جدید افزوده نشده؛ منبع/مجوز خارجی تازه نداریم.

Drive از تلاش نوبت۷ quota-full است؛ این نوبت هیچ retry/upload/delete یا latest ابری انجام نشد. سورس کامل محلی و بستهٔ افزایشی با هش و بازیابی مستقل مرجع هستند.
