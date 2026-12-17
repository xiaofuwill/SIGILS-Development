@echo off
setlocal
cd /d "%~dp0"
set "PATH=%CD%\.venv\Scripts;%PATH%"
cd source\SIGILS-Web
if not exist apps\web\dist\index.html (call npm run build:web || goto :fail)
curl.exe -fsS --max-time 2 http://127.0.0.1:3209/healthz 2>nul | findstr /C:"sigils-local-lab" >nul
if errorlevel 1 start "SIGILS - LABX - Relay and Lua" node --import tsx lab/server.ts
curl.exe -fsS --max-time 2 http://127.0.0.1:8209/ 2>nul | findstr /C:"SIGILS" >nul
if errorlevel 1 start "SIGILS - Web" python -m http.server 8209 --bind 127.0.0.1 --directory apps/web/dist
curl.exe -fsS --retry 5 --retry-connrefused --retry-delay 1 http://127.0.0.1:3209/healthz | findstr /C:"sigils-local-lab" >nul || goto :fail
curl.exe -fsS --retry 5 --retry-connrefused --retry-delay 1 http://127.0.0.1:8209/ | findstr /C:"SIGILS" >nul || goto :fail
start "" http://127.0.0.1:8209/
exit /b 0
:fail
echo Failed to start SIGILS. Check ports 3209 and 8209, Node.js and Python.
pause
exit /b 1
