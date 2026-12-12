@echo off
chcp 65001 >nul
call "%~dp0worker\stop.cmd" >nul 2>&1
schtasks /Change /TN "Manassa-Worker" /ENABLE >nul 2>&1
schtasks /Run /TN "Manassa-Worker" >nul 2>&1 || wscript.exe "%~dp0worker\start-hidden.vbs"
echo تم تشغيل عامل المنصة بالخلفية.
timeout /t 3 >nul
