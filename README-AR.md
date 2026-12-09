# Between Us ♡ — يوسف و Zanobah

تطبيق PWA خاص بشخصين، مبني بـ HTML/CSS/JavaScript وFirebase. يحتوي على رسائل سريعة ومخصصة، سجل الرسائل، ربط بكود دعوة، وإشعارات Push عبر FCM.

## مهم قبل التشغيل
ملفات الواجهة وإعدادات Firebase مجهزة بالمعلومات التي أرسلها يوسف. لكن لا يمكن نشر المشروع تلقائياً من داخل ملف ZIP. يلزم تنفيذ خطوات النشر مرة واحدة على حساب Firebase/GitHub.

**الإشعارات الخلفية تحتاج نشر Cloud Function. نشر Cloud Functions يتطلب خطة Firebase Blaze وربط Billing account.** توجد حصة مجانية لبعض الاستخدامات، لكن Blaze خطة دفع حسب الاستخدام وليست ضماناً أن التكلفة صفر. راجع صفحة الأسعار الرسمية قبل التفعيل:
https://firebase.google.com/docs/projects/billing/firebase-pricing-plans

## 1) إعداد Firebase (مرة واحدة)
المشروع المحدد في `.firebaserc` هو `between-us-f25af`.

1. في Firebase Console > Authentication > Sign-in method فعّل **Anonymous**.
2. في Firestore Database أنشئ قاعدة البيانات إن لم تكن موجودة.
3. افتح Firestore > Rules، وانسخ محتوى `firestore.rules` ثم Publish.
4. في Project settings > General > Your apps تأكد أن Web App موجودة بنفس Firebase config الموجودة في `firebase-config.js`.
5. في Project settings > Cloud Messaging > Web Push certificates تأكد أن المفتاح العام يطابق VAPID الموجود في `firebase-config.js`.
6. في Authentication > Settings > Authorized domains أضف `yamr9191-dev.github.io` بعد نشر GitHub Pages.
7. فعّل خطة Blaze فقط إذا وافقت على ربط Billing account ونشر Cloud Functions. ضع Budget Alert في Google Cloud Billing.

## 2) نشر Backend والإشعارات
على كمبيوتر عليه Node.js 20+ وFirebase CLI:

```bash
npm install -g firebase-tools
firebase login
firebase use between-us-f25af
cd functions
npm install
cd ..
firebase deploy --only firestore:rules,functions
```

إذا طلب منك تفعيل Cloud Build أو Artifact Registry أو ربط Billing، راجع صفحة التكلفة قبل الموافقة. لا تضع Service Account JSON داخل ملفات الموقع أو GitHub.

## 3) نشر الموقع على GitHub Pages
1. أنشئ Repository عام باسم `Between_Us` في حساب GitHub `yamr9191-dev`.
2. ارفع كل ملفات هذا المجلد كما هي (بما فيها مجلد `assets` و`functions`).
3. من Settings > Pages اختر Deploy from a branch، ثم `main` و`/(root)` ثم Save.
4. انتظر ظهور رابط شبيه بـ `https://yamr9191-dev.github.io/Between_Us/`.
5. أضف `yamr9191-dev.github.io` إلى Firebase Authentication Authorized domains.

يمكن استخدام GitHub Desktop لرفع المجلد بدون تعديل الكود.

## 4) أول تشغيل وربط الجهازين
1. افتح رابط GitHub Pages من Chrome على هاتف يوسف.
2. اكتب `Youssef`، ثم Create our space.
3. انسخ كود الدعوة الذي يظهر وابعته لزينب.
4. افتحي الرابط على هاتف زينب، اكتبي `Zanobah`، ثم أدخلي الكود.
5. على كل هاتف اضغطوا **Turn on notifications** واسمحوا بالإشعارات.
6. من قائمة Chrome ⋮ اختاروا **Add to Home screen** أو **Install app**. افتحوا التطبيق من الأيقونة بعد التثبيت.

## 5) اختبار الإشعارات
- خلّوا التطبيق في الخلفية على جهاز زينب.
- من جهاز يوسف ابعتوا رسالة تجريبية.
- كرروا بالعكس.
- تأكدوا من ظهور الرسالة في History.
- لو الرسائل تظهر داخل التطبيق لكن لا يظهر Push: تحققوا من نشر `notifyPartner`، صلاحية الإشعارات، VAPID، Authorized domains، وأن `fcmToken` اتسجل في Firestore.

## قيود معروفة
- يلزم اتصال إنترنت.
- لا يمكن ضمان زمن وصول ثابت؛ Android/Chrome وقد تؤخر إدارة البطارية الإشعارات.
- إذا تم عمل Force stop للتطبيق/Chrome أو تعطيل الإشعارات أو تقييد بيانات الخلفية فقد لا يصل التنبيه حتى إعادة فتحه.
- تسجيل الدخول Anonymous مرتبط ببيانات المتصفح. مسح بيانات Chrome أو إعادة تثبيت/تغيير المتصفح قد ينشئ هوية جديدة؛ احتفظوا بكود دعوة الغرفة.
- التطبيق مصمم لشخصين فقط.
- سجل الرسائل يعرض أحدث 60 رسالة حالياً.
- زر تغيير الاسم يغير الاسم المحلي وحساب المستخدم؛ قد تحتاج الغرفة إلى إعادة ربط لو أردتم تحديث اسم الغرفة الظاهر على الجهاز الآخر.

## بنية المشروع
- `index.html`, `styles.css`, `app.js`: واجهة التطبيق.
- `firebase-config.js`: إعداد Firebase العام ومفتاح VAPID العام.
- `sw.js`: Service Worker موحد للتخزين المؤقت واستقبال إشعارات الخلفية.
- `manifest.webmanifest`, `assets/`: تثبيت PWA والأيقونة.
- `functions/`: إنشاء/انضمام الغرفة وإرسال الإشعارات من خادم موثوق.
- `firestore.rules`: قواعد حماية قاعدة البيانات.

## أمان
Firebase Web API key وVAPID Public Key مفاتيح تعريف عامة وليست مفاتيح إدارية. لا ترفع أبداً مفاتيح Service Account أو ملفات JSON الخاصة بها إلى GitHub.
