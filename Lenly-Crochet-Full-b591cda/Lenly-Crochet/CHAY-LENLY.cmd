@echo off
setlocal
cd /d "%~dp0"
where node.exe >nul 2>&1
if errorlevel 1 (
  echo Can cai Node.js 24 tro len truoc. Xem HUONG-DAN-CHAY.txt.
  pause
  exit /b 1
)
node "chay-lenly.mjs"
if errorlevel 1 pause
