import crypto from 'node:crypto';

/*
 * روابط الملفات موقّعة: بعض المتصفحات ومديري التنزيل على الهاتف تفتح الرابط
 * في سياق آخر (بلا كوكي qassha_uid)، فيرجع الخادم خطأ JSON ويُحفظ الملف
 * باسم «….mp4.json». التوقيع يجعل الرابط نفسه كافيًا لتنزيل المقطع،
 * والمدة قصيرة (الملف يُحذف بعد دقائق) فالتوقيع لا يكشف شيئًا آخر.
 */
const secret = process.env.FILE_SECRET || crypto.randomBytes(32).toString('hex');

export function sign(id) {
  return crypto.createHmac('sha256', secret).update(String(id)).digest('base64url').slice(0, 22);
}

export function verify(id, key) {
  const given = String(key || '');
  if (!given) return false;
  const expected = sign(id);
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}
