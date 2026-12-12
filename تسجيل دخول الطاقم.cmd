@echo off
chcp 65001 >nul
cd /d "%~dp0worker"
"C:\Users\USER\tools\node\node.exe" login.js
pause
