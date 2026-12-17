@echo off
setlocal
set "SIGILS_SMOKE=0"
cd /d "%~dp0"
set "SIGILS_E2E=0"
python -c "import lupa.lua54" || goto fail
where node >nul || goto fail
start "SIGILS LABX 3209" node runtime/lab/server.mjs
curl.exe -fsS --retry 5 --retry-connrefused --retry-delay 1 http://127.0.0.1:3209/healthz | findstr /C:"sigils-local-lab" >nul || goto fail
start "SIGILS Lab-Web 8209" python -m http.server 8209 --bind 127.0.0.1 --directory Lab-Web
curl.exe -fsS --retry 5 --retry-connrefused --retry-delay 1 http://127.0.0.1:8209/ | findstr /C:"SIGILS" >nul || goto fail
start "" http://127.0.0.1:8209/
exit /b 0
:fail
echo Check Node.js, Python, lupa.lua54, and ports 3209 and 8209.
pause
exit /b 1
