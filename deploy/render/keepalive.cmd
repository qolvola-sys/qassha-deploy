@echo off
rem إبقاء خدمة Render صاحية — يفتح /api/health كل 5 دقائق فلا ينام الموقع أبدًا.
rem الاستخدام: ضع رابط موقعك في ملف url.txt بجانب هذا الملف، ثم شغّل السكربت.
setlocal enabledelayedexpansion
cd /d "%~dp0"
if not exist url.txt (
  echo اكتب رابط الموقع في ملف url.txt ثم أعد التشغيل.
  pause
  exit /b 1
)
set /p SITE=<url.txt
:loop
curl -s -o NUL -m 60 "%SITE%/api/health"
timeout /t 300 /nobreak > NUL
goto loop
