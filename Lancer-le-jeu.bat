@echo off
title Mission Anti-Burn-out - Serveur Live
cd /d "%~dp0"
echo.
echo  =========================================================
echo   Mission Anti-Burn-out - Sprint Survival (Live Server)
echo  =========================================================
echo.
if not exist node_modules (
  echo Installation des dependances...
  call npm install
)
start "" "http://localhost:3000/host"
node server/index.js
pause
