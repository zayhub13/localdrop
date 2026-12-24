@echo off
setlocal
title LocalDrop
cd /d "%~dp0" || exit /b 1
node -e "const [v,m]=process.versions.node.split('.').map(Number); process.exit(v>22 || (v===22 && m>=12) ? 0 : 1)" >nul 2>&1
if errorlevel 1 (
  echo Install Node.js 22.12 or newer, then run this launcher again.
  pause
  exit /b 1
)
if not exist "node_modules\ws\package.json" (
  echo Installing LocalDrop dependencies...
  call npm.cmd ci --ignore-scripts
  if errorlevel 1 (
    pause
    exit /b 1
  )
)
node start-windows.js
if errorlevel 1 pause
