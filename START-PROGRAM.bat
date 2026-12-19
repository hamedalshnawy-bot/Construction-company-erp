@echo off
chcp 65001 >nul
title Construction ERP
cd /d "%~dp0"

rem --- Restore binary assets (fonts + icon) from their .b64 text copies ---
rem --- (the GitHub upload path used for this repo accepts text files only) ---
call :restore_asset "assets\icon.png"
if errorlevel 1 goto :restore_failed
call :restore_asset "src\renderer\fonts\LiberationSans-Bold.ttf"
if errorlevel 1 goto :restore_failed
call :restore_asset "src\renderer\fonts\LiberationSans-Regular.ttf"
if errorlevel 1 goto :restore_failed
call :restore_asset "src\renderer\fonts\NotoKufiArabic-Bold.ttf"
if errorlevel 1 goto :restore_failed
call :restore_asset "src\renderer\fonts\NotoKufiArabic-Regular.ttf"
if errorlevel 1 goto :restore_failed
call :restore_asset "src\renderer\fonts\NotoNaskhArabic-Bold.ttf"
if errorlevel 1 goto :restore_failed
call :restore_asset "src\renderer\fonts\NotoNaskhArabic-Regular.ttf"
if errorlevel 1 goto :restore_failed
call :restore_asset "src\renderer\fonts\NotoSansArabic-Bold.ttf"
if errorlevel 1 goto :restore_failed
call :restore_asset "src\renderer\fonts\NotoSansArabic-Regular.ttf"
if errorlevel 1 goto :restore_failed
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
echo Something stopped. Send a screenshot of this window to Sanusi.
pause
exit /b 1

:restore_asset
if exist "%~1" exit /b 0
if not exist "%~1.b64" (
  echo Missing asset file: %~1.b64
  exit /b 1
)
echo Restoring %~1 ...
powershell -NoProfile -ExecutionPolicy Bypass -Command "[IO.File]::WriteAllBytes('%~1',[Convert]::FromBase64String([IO.File]::ReadAllText('%~1.b64')))"
if errorlevel 1 certutil -decode "%~1.b64" "%~1" >nul
if not exist "%~1" exit /b 1
exit /b 0

:restore_failed
echo.
echo Could not restore the font/icon files from their .b64 copies.
echo Make sure the .b64 files are present next to BUILD-EXE.bat folders,
echo then run BUILD-EXE.bat again.
pause
exit /b 1
