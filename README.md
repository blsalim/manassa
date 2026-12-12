# المنصة

تطبيق ويب (PWA) عربي لترتيب الشغل: مسارات، مهام، تذكير، طاقم رقمي، مواسم، وأفكار محتوى.

- `web/` الواجهة (بدون build، بتنشر على GitHub Pages).
- `server/` خادم Google Apps Script (`core.js` + `gas-adapter.js` ← `node server/build.js` ← `Code.gs`).
- `worker/` عامل على اللابتوب: بيشغّل الطاقم (Claude Code) ويرسل الإشعارات.
- `tools/build-data.js` بيبني `web/occasions.js` من `data/`.

ما في بيانات ولا أسرار بالمستودع: البيانات بحساب جوجل ورا توكن، والأسرار بـ `secrets/` المحلي.
