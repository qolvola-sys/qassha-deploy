@echo off
rem يشغّل «قصّها» على هذا الجهاز: الخادم على 8787 + نفق cloudflared، ويعيد
rem تشغيل أي منهما إذا سقط. الرابط العام يُكتب في url.txt بجانب هذا الملف.
cd /d "%~dp0..\.."
node deploy\pc\watchdog.mjs
