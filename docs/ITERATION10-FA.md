# نوبت۱۰ — هدف مشترک و شلیک با pose جاری

مبنای `19af212` / نسخهٔ وب1.8.1؛ خروجی این بسته وب **1.8.2**. ادامهٔ B4/B5 برنامهٔ دوربین. asset/مدل/نقشه، نرخ شلیک، damage، تعداد تیر/خشاب، زمان reload و مبدأ آسیب عوض نشدند. APK تازه ساخته نشده؛ تنظیم Android قبلی مانده است.

## اشکال‌های بازتولیدشده
- سه مسیر جدا برای جهت شلیک، target و blocked در ThirdPerson، clampِ `skip+2` داشتند؛ هدفی در فاصلهٔ کمتر از۲متر به عقب رانده می‌شد. دو تست روی مبنا هر۲ شکست خوردند.
- main برای شلیک از tppOffset ذخیره‌شده از رندر استفاده می‌کرد. `Weapon.setTrigger` عمداً روی rising edge فوراً fire می‌کند تا tap بین دو فریم گم نشود؛ بنابراین انتقال یک update در render، این مسیر را درست نمی‌کرد.
- نشانگر مانع هر۳ فریم و فقط از cover حساب می‌شد، ولی شلیک target دشمن را نیز در نظر می‌گرفت.
- آرایهٔ هدف‌های واقعی EnemyManager ریشهٔ group برمی‌گرداند، نه همیشه mesh؛ تازه‌سازی فقط matrix ریشه برای hit proxy فرزند کافی نبود. تست مستقل ریشه/فرزند نیز اضافه شد.

## اصلاحات
### B4 — `AimSolution.js`
- `resolveAimSolution`: نقطهٔ موردنظر دوربین، جهت از چشم به آن، برخورد پیش‌بینی‌شده از چشم، و blocked را یک‌جا برمی‌گرداند.
- camera target فقط جلوِ صفحهٔ چشم انتخاب می‌شود؛ قسمت پشت بازیکن از camera ray کنار گذاشته می‌شود. **clamp دو متر حذف شد.**
- انتهای query با کرهٔ برد حول چشم محدود می‌شود، نه بردی که صرفاً از دوربینِ عقب‌رفته اندازه گرفته شده باشد. rangeهای بسیار کوچک که اصلاً به camera ray نمی‌رسند، به eye ray برمی‌گردند؛ این حالت دفاعی است و سلاح‌های فعلی چنین برد کوچکی ندارند.
- `traceAimRay` برخورد cover/کف/target/انتهای برد را مشترک می‌کند؛ Weapon.fire برای هر pellet هم همین primitive را مصرف می‌کند. cover در تساوی با target برنده است.
- `firstVisibleEnemyHit` فیلتر مشترک target زنده/قابل‌دیدِ raycast است؛ transform گروه و فرزندان قبل query تازه می‌شود، حتی اگر هنوز render نشده باشند. hit proxy مستقل از مدل بصری cullشدهٔ بازی باقی می‌ماند؛ visibility عمومی را دور نزده‌ایم.
- main، HUD را هر فریم از همین solution شامل target واقعی می‌گیرد. آستانهٔ blocked قبل target از۰٫۶ به۰٫۰۳متر (تلرانس پیشنهادی سه‌سانتی‌متری) کاهش یافت؛ یعنی مانع نزدیکِ واقعی هم قابل‌تشخیص است، نه اینکه صرفاً آیکون دیرتر روشن شود.
- facadeهای قدیمی `aimDirectionFromCamera/tppAimPoint/tppAimBlocked` حفظ شده‌اند اما منطق مستقل و تکراری ندارند.

### B5 — `PlayerAim.js` و ترتیب اجرا
1. پس از حرکت و clockهای سلاح و **قبل از dispatch تیرهای خودکار**، hook اختیاری `Weapon.beforeAimStep(dt)`، دوربین معنایی را دقیقاً یک بار به‌اندازهٔ همان substep جلو می‌برد.
2. هر query شلیک، از جمله شلیک فوری tap، با dt=0 مکان و نگاه **جاری** را می‌خواند و collision/fallback را تازه می‌کند؛ از offset رندر قبلی استفاده نمی‌کند.
3. رندر در gameplay فقط prepare(0) دارد؛ زمان blend دوباره جلو نمی‌رود. در گذار حتی وقتی نمایش بدن طبق آستانه خاموش است، **offset واقعیِ دوربین** در convergence دخالت دارد.
4. stamp شامل frameId/stepId/queryId/phase است. frameId شناسهٔ آخرین فریمِ بازشده است؛ شلیک event بین دو رندر ممکن است همان frameId قبلی را داشته باشد، ولی pose دوباره خوانده و queryId تازه دارد. ادعای زمان‌بندی sub-frame یا latency شبکه نداریم.
5. recoil/spread پس از جهت nominal مانند گذشته اعمال می‌شوند. **مبدأ damage چشم است؛ muzzle فقط مبدأ تزئینی tracer است.** تغییر سخت‌گیرانهٔ شلیک به مبدأ لوله انجام نشده.

## آزمون و شواهد
- **۵۷۷ تست کل، صفر شکست؛ ۲۸ تست تازه نسبت به549.** تست‌های قدیمی cadence، quick tap، reload، cover، shotgun/dead-target، دوربین و دست‌ها نگه داشته شدند.
- ۲ تست near روی مبنا قرمز؛ ۲ از۶ تست اولیهٔ PlayerAim قبل اضافه‌شدن hook قرمز؛ ۳ از۴ تست wiring روی main قدیمی قرمز بودند. assertionهای before-render قبلی فقط به prepare جدید منتقل شدند؛ الزام ترتیب حذف نشد.
- ۳ تست integration، خود Weapon.fire را با hit proxy واقعی اجرا می‌کنند: هدف زیر۲متر آسیب می‌گیرد و tracer با nominal impact منطبق است؛ مانع نزدیک مانع آسیب به دشمنی می‌شود که دوربین می‌بیند؛ tap بعد teleport+چرخش۹۰درجه، بدون render واسط، target جدید را می‌زند.
- **۶ سناریوی WebGL ساخته‌شده با شلیک واقعی Weapon**: نزدیک، eye-blocked/camera-visible، دور، چرخش event بدون render، گذار و fallback. ۶/۶ PASS و glError=0؛ سه WebP ذخیره شد و تصاویر نزدیک/مانع بازبینی شدند. مدل هدفِ این fixture هندسی است، نه مدل اپراتور؛ تأیید هنری دست/انیمیشن محسوب نمی‌شود. تیر اول و spreadصفر برای مقایسهٔ nominal و actual استفاده شده، نه کل رگبارِ recoilدار.
- **۱۲ سناریوی fixture قبلی دوربین/دست نیز دوباره PASS**، با GLB واقعی جاویدان/UAL؛ برای جلوگیری از مصرف ظرفیت، این بار `reportonly` و بدون ذخیرهٔ دوبارهٔ تصاویر بودند. تصاویر نوبت۹ جدا باقی‌اند.
- **smoke خود بازی Range ساخته‌شده:** با firedemo، ۴۸ query واقعیِ main ثبت شد؛ همه با eye جاری منطبق، queryIdها یکتا، در۲۶ frame و۴۸ step متفاوت. drag مرورگر در رکوردها تغییر جهت نگاه ایجاد نکرد؛ چرخش را فقط با unit/integration و fixture جدید تأیید کرده‌ایم، نه با این smoke. این رکوردها nominal و قبل recoil/spread هستند و نتیجهٔ damage کامل هر رگبار نیستند.
- build وب، syntax و diff موفق؛ هشدار chunk بزرگ قبلی باقی است. جزئیات نهایی packaging/restore در `RageOfFight/CURRENT.json` workspace ثبت می‌شود.

## کارایی و محدودیت‌ها
پروب CPU Node با۸ clone اسکلت واقعی (۴جاویدان+۴UAL، مجموع۴۶۸ bone) و hit proxy ساده، بدون تصویر/texture/mixer/render: میانگین آماده‌سازی+حل یک query حدود **۰٫۲۹۷ms در Range** (73collider) و **۰٫۳۳۹ms در Metro** (139collider)؛ پ۹۵ batch-amortized حدود۰٫۳۷۹/۰٫۵۱۵ms. این داده، کل frame یا بنچمارک موبایل نیست؛ شلیک‌ها query اضافه و shotgun هم چند trace دارد. هزینهٔ تازه‌سازی ماتریس‌ها حذف نشده و برای budget گوشی باید جدا profile شود.

- HUD، **هدف nominal دوربینِ بدون shake** را توصیف می‌کند؛ recoil/spread، scope sway و تزئینات cameraFeel همچنان می‌توانند impact نهایی را جابه‌جا کنند. این بسته ادعای انطباق پیکسلی همهٔ افکت‌ها با نشانه ندارد.
- مبدأ visual muzzle در TPP هنوز تابع pose بدن است؛ هم‌زمانی هنری muzzle/دست با اولین tap بعد چرخش و پروفایل دقیق سلاح‌ها موضوع C1/C2 بعدی است، نه دلیل تغییر damage به muzzle در این بسته.
- transform هدف‌ها در لحظهٔ query به‌روز است؛ شبیه‌سازی دشمن هنوز ترتیب تعریف‌شدهٔ خود را دارد. این کار lag compensation، rewind یا تغییر netcode نیست.
- چندلمسی واقعی، گوشی، frame p95، APK و تست LAN اجرا نشده‌اند. حلقهٔ restore منابع GPU و HUD layout قبلی تغییر محتوایی نکرد؛ audit هندسی همهٔ منوها این بار دوباره اجرا نشده.

## بازتولید
```sh
npm ci
npm test
npm run build
python3 tools/camera-audit-server.py 5197 /path/to/evidence
# /tools/aim-audit.html?autorun
# /tools/camera-audit.html?autorun&reportonly
# /?autostart=training&touch&tpp&map=range&firedemo=500&aimprobe&devlog
node tools/aim-cpu-probe.mjs
```
`aimprobe` فقط با opt-in در URL، حداکثر۴۸ رکورد برداری/شناسه به endpoint نسبیِ server محلی QA می‌فرستد. بدون آن هیچ fetch تشخیصی اضافه نمی‌شود. اطلاعات حساب/فایل/credential در این payload نیست؛ روی static host معمولی endpoint موجود نیست و خطا بی‌اثر می‌ماند. server فقط dist را منتشر می‌کند، نه سورس یا .git/keystore.

## ادامه
B4/B5 در سطح کد و آزمون این بسته اجرا شدند؛ تأیید دستگاه باقی است. قدم بعد **C1/C2: تعریف grip/sight/muzzle داده‌محور، کالیبراسیون جاویدان/UAL برای rifle/pistol و poseهای گوشه‌ای**؛ سپس مسیر دست پشتیبان در reload. هدف، اصلاح منبع pose سلاح است، نه خرید/دانلود مدل تازه. پیش‌نویس محیط نخل‌ها همچنان جداست. هیچ asset یا کد خارجی به بازی وارد نشده.
