#!/usr/bin/env bash
# الاستعمال: bash tools/set-api.sh "https://script.google.com/macros/s/XXXX/exec"
# بيحط رابط الخادم بالواجهة والعامل، وبينشر، وبيعيد تشغيل العامل، وبيسجّله يشتغل مع الويندوز.
set -e
URL="$1"; [[ "$URL" =~ ^https://script\.google\.com/macros/s/[A-Za-z0-9_-]+/exec$ ]] || { echo "رابط غير صحيح"; exit 1; }
cd "$(dirname "$0")/.."
sed -i "s#API: '[^']*'#API: '$URL'#" web/config.js
node -e "const f='secrets/config.json',fs=require('fs');const c=JSON.parse(fs.readFileSync(f,'utf8'));c.api=process.argv[1];fs.writeFileSync(f,JSON.stringify(c,null,2))" "$URL"
curl -sL -X POST -d '{"action":"ping"}' "$URL" | head -c 200; echo
export GH_CONFIG_DIR=C:/Users/USER/tools/gh-personal
git add web/config.js && git -c core.safecrlf=false commit -q -m "ربط الواجهة بخادم Apps Script" && git push -q origin main
git subtree split --prefix web -b gh-pages -q && git push -q origin gh-pages
(taskkill //PID "$(cat worker/worker.pid 2>/dev/null)" //T //F >/dev/null 2>&1 || true)
powershell -NoProfile -ExecutionPolicy Bypass -File "$(cygpath -w worker/install-autostart.ps1)"
schtasks //Run //TN "Manassa-Worker" >/dev/null && echo "العامل اشتغل ✓"
