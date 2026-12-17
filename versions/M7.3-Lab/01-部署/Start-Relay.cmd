@echo off
setlocal
cd /d "%~dp0"
if not defined HOST set "HOST=127.0.0.1"
if not defined PORT set "PORT=3000"
node runtime/relay/index.js
if errorlevel 1 pause
