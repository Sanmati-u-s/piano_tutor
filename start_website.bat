@echo off
title Synth Tutor - Web Server
echo ==========================================
echo   Starting Synth Tutor Web Application...
echo ==========================================
echo.

:: Navigate to the web_app folder where package.json is located
cd /d "%~dp0web_app"

:: Start the Vite dev server (which will automatically open the browser)
npm run dev

:: Keep the window open if it crashes or stops
pause
