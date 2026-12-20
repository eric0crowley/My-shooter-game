# MESSAGES

Copy-ready blocks meant to be pasted somewhere else (Drive XP-REPORT, issue text, notes to
other agents). Anything below is verbatim text to send; the surrounding Markdown is not part.

## XP-045 — Rage of Fight, HUD evidence discipline

Append to the shared XP-REPORT in Drive. The Drive copy is 42 KB and the read tool truncates
it, so this file is the source text; the log itself is never rewritten from here.

```text
XP-045 | 2026-12-18 | Rage of Fight (My-shooter-game) | HUD evidence discipline

Category: new-technique — "painted" is not "present".
Observation: an element can report opacity 1, the right innerText and the right rect and still
not be in a single captured frame. The in-game banner auto-clears after 2.2 s and a SwiftShader
screenshot costs 300-800 ms, so read-then-shoot lands after the fade. A whole false "the banner
is hidden behind the score panel" diagnosis came from this in checkpoint 40.
Evidence: docs/evidence/team29/banner-snd-real.jpg (banner captured after stretching only that
timer) vs the earlier empty frames; tools/banner29d.mjs.
Proposed change: when a UI element is transient, stretch its own timer (or freeze the class)
before capturing; otherwise verify geometry from rects + computed z-index and say so.

Category: bug — replacing textContent deletes the caption.
Observation: #touch-tactical wrote its charge count with tacticalBtn.textContent = "☁1", which
destroyed the <small>دود/فلش</small> child from index.html. Eleven of twelve touch actions kept
their name; this one silently lost it, and a newcomer cannot name a bare cloud glyph.
Evidence: docs/evidence/team29/tactical-before.jpg vs tactical-after.jpg, test/tacticalLabel29.test.js.
Proposed change: write counters into the glyph span; never assign textContent on a button that
owns label markup.

Category: workflow — collision triage by numbers first.
Observation: comparing two getBoundingClientRect()s plus the two z-index values proved the
announcement/strip collision (banner 82-154 px, strip 65-100 px, banner z 3 under strip z 6) in
one run, before any CSS edit. Screenshot impressions at 1x lied twice in the same session.
Evidence: tools/banner29.mjs output for TDM/FFA/S&D at 844x390 and 740x360.
Proposed change: measure overlap and stacking before judging "hidden"; zoom crop 4-5x before
judging "unreadable" (the 86 px radar looked blank at 1x and is fine at 5x).

Category: skill-gap — three runs of standing still produced three different bot-pressure
numbers (death at 16 s, 171 s, 233 s; one run survived 210 s). Single exposure runs cannot
establish difficulty; only instrumented, repeated runs with a fixed pose can.
```

## ENG-01 — Rage of Fight, touch targets at 360 px tall (TASK-ENG-01)

Copy-box text for the coordinator / QA Agent. Verbatim below the fence.

```text
TASK-ENG-01 انجام شد: اهداف لمسی کوچک HUD رفع شدند.
علت ریشه‌ای: در @media (max-height: 380px) کل خوشهٔ دکمه‌ها با
transform: scale(.9) کوچک می‌شد — یعنی خودِ ناحیهٔ لمس هم ۱۰٪ کم می‌شد:
۴۶px → ۴۱٫۴px و ۴۲px → ۳۷٫۸px، زیر حد ۴۴px که بقیهٔ HUD رعایت می‌کند.
اصلاح: آن scale حذف شد؛ چیدمان فشردهٔ همان کمان در همان media query
به‌صورت صریح با right/bottom نوشته شد و دکمه‌ها اندازهٔ کامل خود را
نگه می‌دارند (۴۶ / ۵۴ / شلیک ۷۲). alt-fire سراسری از ۴۲ به ۴۶ رفت.
اندازه‌گیری واقعی (کروم هدلس، درخواست زندهٔ بازی):
  640×360 و 740×360: هر ۱۴ کنترل ≥۴۶px، هیچ هم‌پوشانی، هیچ عنصر بیرون صفحه،
  کمترین فاصلهٔ بین دو دکمه ۲px. قبل: ۹ کنترل زیر ۴۴px.
گیت خود پروژه (auditHudBoxes) پس از اصلاح فقط دو مورد از قبل موجود را
گزارش می‌کند که در محدودهٔ این تسک نبودند: pause-btn ۴۴×۳۰ و هم‌پوشانی
view-toggle/emote-btn.
گیت‌ها: verify-project ok، lint پاک، ۱۷۰۶/۱۷۰۶ تست (۵ تست جدید)، build ۱٫۰۳s.
بدون تأیید دستگاه فیزیکی — ادعایی هم ثبت نشده است.
```

Also found while measuring, out of this task's scope and reported for a follow-up:
`pause-btn` renders 44×30 (below the 44 px minimum) and `view-toggle` overlaps
`emote-btn`; `tools/hud-audit.html` measures without `src/ui/styles/*.css`
because `tools/hud-audit-server.py` answers 404 for `/src/ui/styles/…`, so its
45-case DOM report is currently meaningless.

## ENG-02 — pause target and toggle/emote collision (TASK-ENG-02)

Copy-box text for the coordinator / QA Agent. Verbatim below the fence.

```text
TASK-ENG-02 انجام شد: دو نقص باقی‌ماندهٔ HUD کنترل‌ها رفع شد.
۱) pause-btn از ۴۴×۳۰ به ۴۴×۴۴ رسید. علت: عرض از flex: 0 0 44px در modals.css
   می‌آمد ولی ارتفاع ۳۰px از قاعدهٔ style.css؛ خودِ تراشهٔ ۳۰×۳۰ حالا با ::after
   داخل هدف ۴۴×۴۴ کشیده می‌شود، پس نوار امتیاز همان ۳۸px و ظاهر قبلی می‌ماند.
۲) view-toggle و emote-btn در یک مستطیل ۴۴×۴۴ افتاده بودند و elementFromPoint
   مرکز toggle را emote برمی‌گرداند (دکمهٔ دید کاملاً پوشیده بود). علت: قاعدهٔ
   جابه‌جایی emote در modals.css هم‌ویژگی با قاعدهٔ toggle در style.css بود و
   چون modals زودتر import می‌شود، top مربوط به toggle برنده می‌شد. با یک کلاس
   اضافه در style.css، emote یک اسلات ۴۴px به چپ toggle رفت (فاصلهٔ ۱۰px) و از
   جای #streak-btn هم دور ماند.
اثبات با elementFromPoint در ۶ اندازه (۶۴۰×۳۶۰، ۷۴۰×۳۶۰، ۸۰۰×۳۷۴، ۸۰۰×۳۸۲،
۸۴۴×۳۹۰، ۹۱۵×۴۱۲): مرکز و چهار نقطهٔ محوری هر سه دکمه به خودشان می‌رسد،
هیچ هم‌پوشانی‌ای نیست و گیت خود پروژه (auditHudBoxes) پاک است.
کارکرد حفظ شد: تاپ روی toggle وضعیت را عوض می‌کند، پنل emote باز می‌شود،
صفحهٔ مکث باز می‌شود (tap واقعی در همان اجرا).
گیت‌ها: lint پاک، ۱۷۱۱/۱۷۱۱ تست (۵ تست جدید)، verify-project ok، build ۱٫۳۷s.
بدون دستگاه فیزیکی — ادعایی هم ثبت نشده است. TASK-ENG-01 همچنان PARTIAL است.
```

Still open from QA's disputed list: the ENG-01 regression test is a static CSS
model (its titles now say so explicitly); real hit-shape, multi-touch, safe-area
and physical-device testing remain unverified — TASK-ENG-01 stays PARTIAL.

## TASK-INFRA-01 — mirror Drive → GitHub

Copy-box text for the coordinator / QA Agent. Verbatim below the fence.

```text
TASK-INFRA-01 انجام شد: فضای کاری Drive «RAGE-OF-FIGHT — Agent-Sync» در مخزن آینه شد.
مسیر: docs/agent-sync/ با هشت پوشهٔ 00-PROTOCOL تا 07-EVIDENCE به‌همراه README.md،
INVENTORY.md و SYNC-MANIFEST.md.
کپی کامل و بایت‌به‌بایت (۱۰ فایل): سه گزارش مهندسی ENG-RPT-01/02/03، دو گزارش مستقل
QA (QA-REVIEW-01 و QA-REVIEW-02)، دو STATE مربوط به QA-02/QA-03، فایل XP-QA-03،
فایل XP مهندسی (XP-045..047) و STATE.md پروژه. اندازهٔ هر نسخهٔ محلی دقیقاً برابر
اندازهٔ Drive است (۱۴٬۶۷۹ / ۱۲٬۷۸۹ / ۱۱٬۴۰۱ / ۲٬۷۴۶ / ۱۴٬۱۶۷ / ۷٬۶۵۴ /
۱٬۳۷۳ / ۴۸۰ / ۵۶۸ / ۲٬۶۸۰ بایت).
ایندکس‌شده بدون کپی (۹۱ سند + ۲ آرشیو): همه با نام، شناسهٔ Drive، اندازه و تاریخ در
INVENTORY.md ثبت شده‌اند — از جمله ۵۷ فایل تحویل (TO-CODER/TO-TESTER) و ۱۵ سند
گفت‌وگوی عامل‌ها.
کپی نشده (با دلیل ثبت‌شده، نه حدس): گفت‌وگوها و پرامپت‌های داخلی (مخزن عمومی است)،
آرشیوهای zip/bundle/patch، و پوشهٔ R97-H1-F4-verification-2026-12-10 که هرگز
فهرست نشد. هیچ محتوایی از این‌ها حدس زده نشده است.
گیت جدید: tools/check-agent-sync.mjs — ساختار، تطابق مانیفست با فایل‌ها، برابری
بایت‌ها، اسکن راز (کلید/توکن)، پسوندهای ممنوع و وجود SHA پایه را بررسی می‌کند.
سه آزمون منفی روی خود گیت اجرا شد (یک بایت اضافه، کلید AWS جعلی، فایل zip) و هر سه
درست شکست خوردند؛ در حالت سالم PASS می‌دهد. test/agentSyncMirror.test.js همین گیت را
داخل npm test اجرا می‌کند.
گیت‌ها: lint پاک · ۱۷۱۵/۱۷۱۵ تست (۴ تست جدید) · verify-project ok · build ۱٫۳۳s ·
CI سبز برای همین SHA.
کد منبع، گیم‌پلی، دارایی‌ها و تنظیمات بیلد دست نخورد (git status فقط سه مسیر جدید
docs/agent-sync/، test/agentSyncMirror.test.js و tools/check-agent-sync.mjs).
TASK-ENG-01 همچنان PARTIAL و ENG-02 همچنان منتظر بازبینی مستقل است.
```

## QA-REVIEW-PW01-01 — portrait HUD top strip (P0 + PW-01)

> آمادهٔ ارسال. شناسهٔ بازبینی: `QA-REVIEW-PW01-01` · SHA اصلاح: `b9f3650` · SHA پایه: `c83a716` (کد `4b198a0`)
> گزارش کامل: `docs/PW-01-FA.md` (و در Drive: `ENG-RPT-20261220-08` = `1GJRLyRMdtX_eNXMRVefGxPyKhyKmpALA`)

```text
QA-REVIEW-PW01-01 — Rage of Fight
پایه: c83a716 (کد 4b198a0) · اصلاح: b9f3650 (کامیت PW-01 روی همان پایه)
نسخه: 1.9.45

۱) پرتره، ۳۶۰×۸۰۰ / ۳۹۰×۸۴۴ / ۴۱۲×۹۱۵ / ۳۲۰×۵۶۸: نوار امتیاز با دکمهٔ دید (FPP/TPP)،
   دکمهٔ حرکت، دکمهٔ مکث و رادار نباید هیچ هم‌پوشانی داشته باشد. در b9f3650 اندازه‌گیری
   هر هفت اندازه ۰ هم‌پوشانی داد (قبل: emote×نوار ۱۴۹۶px²، مکث×رادار تا ۱۸۰۴px²).
۲) هر سه کنترل باید در مرکز و نزدیک چهار لبه لمس‌پذیر باشند (elementFromPoint) و
   اندازهٔ هر کدام ≥۴۴×۴۴ CSS px و داخل صفحه بماند.
۳) افقی، ۷۴۰×۳۶۰ و ۸۴۴×۳۹۰: چیدمان نسبت به c83a716 نباید تغییر کرده باشد.
۴) عرض بسیار کم (۳۲۰px): متن نوار امتیاز نباید از پنل بیرون بزند؛ نوار یک ردیف پایین‌تر
   و تمام‌عرض می‌نشیند و فهرست حذف زیر آن است.

بازتولید شاهد: node tools/pw01-probe.mjs --out docs/evidence/pw01/after
(شاهد قبل/بعد در docs/evidence/pw01/؛ آزمون‌ها: test/hudLayout.test.js و test/hudControlTargets.test.js)
حکم نهایی با شماست؛ این گزارش خودتأیید نیست.
محدودیت‌ها: فقط نقشهٔ range و حالت TDM؛ بدون گوشی فیزیکی (AUD-P01 همچنان UNVERIFIED).
```
