# نشر «قصّها» على Oracle Cloud Always Free

**لماذا Oracle؟** هو العرض المجاني الوحيد الذي يعطي جهازًا **دائم التشغيل، بلا نوم، بلا حدّ زمني**:
حتى 4 أنوية ARM و24GB ذاكرة و200GB قرص و10TB نقل شهريًا — **مجانًا للأبد** ولا يتوقف عند قلة الزيارات.

---

## ما تفعله أنت (5 دقائق)

### 1) إنشاء الحساب
- افتح <https://cloud.oracle.com> ← **Sign Up** (أو سجّل دخول إن كان لديك حساب).
- تحتاج: بريدًا إلكترونيًا + بطاقة (تُستخدم للتحقق فقط، لا يُخصم منها شيء على الخطة المجانية) + تحقق برسالة/هاتف.
- اختر **Home Region** قريبًا منك: `Saudi Arabia (Riyadh)` أو `Jeddah` أو `UAE (Dubai)` أو `Germany Central (Frankfurt)`.

### 2) إنشاء الجهاز
**Menu ← Compute ← Instances ← Create instance**

| الحقل | القيمة |
|---|---|
| Name | `qassha` |
| Image | **Canonical Ubuntu 22.04** (أو 24.04) |
| Shape | **Ampere → VM.Standard.A1.Flex** |
| OCPUs / Memory | **2 OCPU / 12 GB** (يكفي لـ10 مستخدمين بسرعة؛ الحد المجاني 4/24) |
| SSH keys | **Paste public keys** ← الصق السطر الذي أعطيتك إياه |
| Boot volume | اتركه 50GB |

> إن ظهرت رسالة **Out of host capacity** لشكل ARM: جرّب 1 OCPU/6GB، أو غيّر الـ Availability Domain، أو أعد المحاولة بعد ساعات — هذا ازدحام عند أوراكل وليس خطأ منك.

### 3) افتح المنفذين 80 و443
**Networking ← Virtual Cloud Networks ← اضغط اسم الشبكة ← Security Lists ← Default Security List ← Add Ingress Rules**

أضف قاعدتين (Source `0.0.0.0/0`، IP Protocol `TCP`):

| Destination Port Range |
|---|
| `80` |
| `443` |

### 4) أعطني عنوان الجهاز
من صفحة الجهاز انسخ **Public IP address** وأرسله لي. الباقي كله عليّ:

```bash
bash deploy/oracle/provision.sh <PUBLIC_IP>
```

السكربت يثبّت Docker، يرفع الكود، يبني الصورة، يشغّل التطبيق، ويضع Caddy أمامه
فيصبح الموقع على `https://qassha.<IP>.sslip.io` بشهادة HTTPS حقيقية (مطلوبة لعمل Safari/PWA على آيفون).

---

## ملاحظات
- `sslip.io` مجاني ويعطي شهادة صحيحة على عنوان IP. لو أردت لاحقًا نطاقًا خاصًا (مثل `qassha.com`) أضفه وأحدّث Caddyfile.
- لا تُحذف المقاطع: نفس سلوك النسخة الحالية — الملف يُحذف من الخادم فور اكتمال التنزيل + مهلة 15 دقيقة.
- `deploy/oracle/qassha_ed25519` مفتاح خاص للنشر — لا تشاركه مع أحد.
