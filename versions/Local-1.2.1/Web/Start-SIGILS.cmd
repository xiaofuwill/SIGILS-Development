@echo off
setlocal EnableExtensions DisableDelayedExpansion
chcp 65001 >nul
title SIGILS - Windows Local
pushd "%~dp0" || exit /b 1
set "NODE_OPTIONS="
set "NODE_PATH="
set "NODE=not-set"
if exist "%ProgramFiles%\nodejs\node.exe" set "NODE=%ProgramFiles%\nodejs\node.exe"
if exist "%~dp0node.exe" set "NODE=%~dp0node.exe"
if not "%NODE%"=="not-set" goto run
where.exe node.exe >nul 2>nul
if errorlevel 1 goto missing
set "NODE=node.exe"
:run
if not exist "SIGILS-Local-Server.cjs" goto unpack
"%NODE%" "SIGILS-Local-Server.cjs" %*
set "RESULT=%ERRORLEVEL%"
popd
if not "%RESULT%"=="0" if /i not "%~1"=="--self-test" pause
exit /b %RESULT%
:missing
echo 请先安装 Windows 版 Node.js 24 LTS，再重新打开此脚本。
echo https://nodejs.org/
goto fail
:unpack
echo 没有找到本地服务器文件。请把压缩包完整解压到新目录，再双击启动。
:fail
popd
if /i not "%~1"=="--self-test" pause
exit /b 1
                                                             	   
