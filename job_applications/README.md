# التقديم على الوظائف

- `build_cv.py`: يبني سي في PDF من صفحة وحدة، مختصر ومتوافق مع أنظمة ATS، من ملف JSON.
  `python3 -I job_applications/build_cv.py job_applications/specs/<Company>_<Role>.json job_applications/cvs/Mohammed_Alshehri_CV_<Company>_<Role>.pdf`
- `specs/`: ملف JSON لكل وظيفة (الملخص والمهارات والنقاط المختارة لها).
- `cvs/`: السي في المرسل لكل وظيفة.
- سجل التقديمات (الوقت والشركة والإيميل وملاحظات المقابلة) في Notion: «سجل التقديم على الوظائف».
