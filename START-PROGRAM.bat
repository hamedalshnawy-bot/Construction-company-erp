@echo off
chcp 65001 >nul
title Construction ERP
cd /d "%~dp0"
where npm >nul 2>nul
if errorlevel 1 goto :no_node
if not exist "node_modules" call npm install
if errorlevel 1 goto :failed
call npm start
pause
exit /b 0
:no_node
echo Node.js is not installed yet. Double-click BUILD-EXE.bat first.
pause
exit /b 0
:failed
echo Something stopped. Send a screenshot of this window to the program support team or your IT administrator.
pause
exit /b 1
