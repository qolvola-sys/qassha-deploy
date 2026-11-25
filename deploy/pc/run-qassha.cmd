@echo off
rem تشغيل «قصّها» على هذا الجهاز (مسار Tailscale Funnel — مجاني بلا بطاقة)
cd /d "%~dp0..\.."
set NODE_ENV=production
set PORT=8787
set QASSHA_DATA=%~dp0..\..\data
set MAX_CONCURRENT=3
set DOWNLOAD_FRAGMENTS=8
set MAX_CLIP_SECONDS=1800
if not exist "dist\index.html" call npm run build
node server\index.js
