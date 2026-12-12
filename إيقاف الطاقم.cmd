@echo off
chcp 65001 >nul
call "%~dp0worker\stop.cmd"
schtasks /Change /TN "Manassa-Worker" /DISABLE >nul 2>&1
echo تم إيقاف عامل المنصة، وما رح يشتغل مع الويندوز لحد ما تفتح «تشغيل الطاقم».
timeout /t 5 >nul
