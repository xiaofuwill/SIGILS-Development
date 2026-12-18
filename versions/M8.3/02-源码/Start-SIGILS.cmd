@echo off
setlocal
set "SIGILS_DISTRIBUTION_DEMO=1"
set "SIGILS_E2E=0"
set "SIGILS_SMOKE=0"
set "SIGILS_LARGE_TEST=0"
cd /d "%~dp0"
set "PATH=%CD%\.venv\Scripts;%PATH%"
cd source\SIGILS-Web
if not exist apps\web\dist\index.html (call npm run build:web || goto :fail)
curl.exe -fsS --max-time 2 http://127.0.0.1:3284/healthz 2>nul | findstr /C:"sigils-local-lab" >nul
if errorlevel 1 start "SIGILS M8.3 - LABX - Relay and Lua" node --import tsx lab/server.ts
curl.exe -fsS --max-time 2 http://127.0.0.1:8284/ 2>nul | findstr /C:"SIGILS" >nul
if errorlevel 1 start "SIGILS M8.3 - Web" python -m http.server 8284 --bind 127.0.0.1 --directory apps/web/dist
curl.exe -fsS --retry 5 --retry-connrefused --retry-delay 1 http://127.0.0.1:3284/healthz | findstr /C:"sigils-local-lab" >nul || goto :fail
curl.exe -fsS --retry 5 --retry-connrefused --retry-delay 1 http://127.0.0.1:8284/ | findstr /C:"SIGILS" >nul || goto :fail
start "" http://127.0.0.1:8284/
exit /b 0
:fail
echo Failed to start SIGILS. Check ports 3284 and 8284, Node.js and Python.
pause
exit /b 1
