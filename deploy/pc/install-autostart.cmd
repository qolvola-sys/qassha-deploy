@echo off
rem يسجّل «قصّها» ليبدأ تلقائيًا عند كل تسجيل دخول لويندوز.
rem التشغيل مرة واحدة فقط (لا يحتاج صلاحيات مدير).
setlocal
set "HERE=%~dp0"
schtasks /create /f /tn "Qassha Watchdog" /sc onlogon /tr "wscript.exe \"%HERE%run-hidden.vbs\""
if errorlevel 1 (
  echo فشل التسجيل. جرّب تشغيل هذا الملف كمسؤول.
  pause
  exit /b 1
)
echo تم. سيعمل الموقع تلقائيًا عند كل تسجيل دخول.
echo لإلغائه:  schtasks /delete /tn "Qassha Watchdog" /f
pause
