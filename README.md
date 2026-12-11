# Drogres

برنامج مبيعات ومخزون يعمل بدون إنترنت (PC + هاتف). تجربة مجانية شهراً، ثم تُفتح المزامنة وواتساب والتقارير والصوت بكود اشتراك.

```
web/                 الموقع الذي يُنشر على GitHub Pages
  assets/            الشعار والأيقونات
  src/core/          المحرك (بلا DOM): common · accounting · trade · catalog · parties · security · reports · messaging · admin
  src/data/          المخزن المحلي ودمج المزامنة
  src/sync/          عميل المزامنة (هوية جهاز، دعوات، حصص)
  src/cloud/         اتصال الخادم والأخطاء والإعداد
  admin/             لوحة الناشر (دخول بمصادقة ثنائية)
  src/ui/            kit (أدوات) · styles (أنماط بطبقات) · screens (الشاشات)
  src/app/           التشغيل والتوجيه وسجل الشاشات (تحميل عند الطلب)
server/migrations/   قاعدة البيانات والترخيص (Supabase)
tests/               الاختبارات: node --test
docs/                المعمارية · SECURITY.md · PILOT.md (تشغيل التجربة)
```

قاعدة: الواجهة لا تحسب مالاً، والمحرك لا يعرف الشاشة، وكل عملية مالية تمر عبر `core/accounting/post.js` وحده.
