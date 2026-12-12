@echo off
if exist "%~dp0worker.pid" (
  set /p PID=<"%~dp0worker.pid"
  taskkill /PID %PID% /T /F >nul 2>&1
  del "%~dp0worker.pid" >nul 2>&1
)
