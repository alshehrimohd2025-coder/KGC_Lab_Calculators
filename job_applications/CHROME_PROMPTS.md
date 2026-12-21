# Prompts for Claude in Chrome (LinkedIn)

Copy a prompt into the Claude side panel in Chrome while LinkedIn is open.

Why two steps: Claude in Chrome cannot build the PDF CV. The agent builds a tailored CV per job (daily at 4:47 PM,
or at once when the owner says "شغّله الحين" in Claude Code). Jobs with an email are then sent by the agent
automatically. Easy Apply jobs are applied in step 2 with their tailored CV.

## 1. Find jobs

```
ابحث لي عن وظائف في LinkedIn المفتوح قدامك، وجهّزها للتقديم.

عني: محمد الشهري، سعودي، مهندس كيميائي، بكالوريوس هندسة كيميائية من جامعة الملك خالد 2025. أشتغل من 07/2026 في شركة الخريجي للجلفنة (KGC) بالرياض: تحكم بالعمليات وتحاليل مختبر وجودة على خط جلفنة. تدريب ميداني في شركة المياه الوطنية (معالجة مياه وصرف). خبرتي أقل من سنتين. أقبل أي مدينة في السعودية.

ابحث في LinkedIn Jobs في السعودية، وفلتر Date posted = Past week (آخر أسبوع فقط)، بهذي الكلمات كل وحدة لحالها:
Chemical Engineer, Process Engineer, Production Engineer, Operations Engineer, Quality Engineer, QA/QC Engineer, Quality Control, HSE Engineer, Safety Engineer, Laboratory Engineer, Lab Chemist, Water Treatment Engineer, Environmental Engineer, Graduate Engineer, Engineer Trainee.

المناسب: أي وظيفة تنفع مهندس كيميائي: عمليات، إنتاج، جودة، سلامة، مختبر، مياه، بيئة، برامج خريجين.
تخطّ الوظيفة إذا:
- التخصص المطلوب غيرها (مثل مدني أو كهرباء أو ميكانيكا بس)
- تطلب أكثر من 5 سنوات كشرط أساسي
- لغير السعوديين بس، أو للنساء بس
- أقدم من أسبوع، أو منتهية، أو تطلب رسوم
- قدّمت عليها قبل (LinkedIn يكتب Applied)

لكل وظيفة مناسبة (بحد أقصى 15) افتحها واقرأ الوصف كامل، وأضفها في صفحة Notion "📲 الصق هنا" تحت الخط بهذا الشكل:
الشركة – المسمى – المدينة – تاريخ النشر
الرابط
إيميل التقديم إذا مكتوب في الإعلان (لا تخمّن إيميل)
Easy Apply: نعم أو لا
نص الوصف الوظيفي كامل
---

إذا ما تقدر توصل لـ Notion، اكتب لي القائمة هنا بنفس الشكل وأنا ألصقها.
اشتغل بهدوء مثل الإنسان: وظيفة وحدة كل مرة. إذا طلع لك تحقق "لست روبوت" أو تحذير، وقّف وقل لي.
في النهاية أعطني جدول: الشركة، المسمى، المدينة، فيه إيميل؟، Easy Apply؟
```

Then say "شغّله الحين" to Claude Code (or wait for 4:47 PM).

## 2. Apply with Easy Apply (after the CVs are ready)

```
افتح صندوق الإعلانات في Notion ("📥 صندوق الإعلانات") وخذ الإعلانات اللي حالتها "قدّم يدوياً" وفيها Easy Apply. في خانة Result لكل واحد رابط السي في المخصّص في Google Drive ورابط الإعلان.

لكل واحد، وحدة وحدة:
1. افتح رابط الإعلان في LinkedIn واضغط Easy Apply.
2. عبّ النموذج: الاسم Mohammed Alshehri، الجوال +966581721479، الإيميل Alshehri.mohd.2025@gmail.com، المدينة الرياض، سعودي الجنسية، سنوات الخبرة أقل من سنتين، بكالوريوس هندسة كيميائية 2025، جاهز للانضمام فوراً، أقبل أي مدينة.
3. السيرة الذاتية: ارفع السي في المخصّص لهالوظيفة (رابطه في Result). إذا ما تقدر ترفع الملف بنفسك، قل لي اسم الملف وأنا أختاره، وبعدين كمّل.
4. أي سؤال ما تعرف جوابه من المعلومات هذي، لا تخمّن، اسألني.
5. اضغط Submit وأرسل.
6. بعد الإرسال: في Notion غيّر حالة الإعلان إلى "تم الإرسال" واكتب في Result: "تم التقديم عبر LinkedIn Easy Apply" والتاريخ. وفي "سجل التقديم على الوظائف" افتح سطر نفس الشركة وغيّر Status من Apply Manually إلى Sent، وحط تاريخ اليوم في Applied At.

بحد أقصى 10 تقديمات في الجلسة، وخل كم دقيقة بين كل تقديم والثاني. إذا طلع تحقق أو تحذير من LinkedIn، وقّف وقل لي.
```
