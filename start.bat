@echo off
setlocal EnableExtensions
title NexusTavern
cd /d "%~dp0"

echo ==================================================
echo   NexusTavern Launcher
echo ==================================================
echo.

:: 1. Verify Node.js & npm are installed
where node >nul 2>&1
if errorlevel 1 (
  echo [ERROR] Node.js is not installed or not added to PATH.
  echo Please install Node.js 24 LTS ^(v24.24.0 or newer in the 24.x line^) from:
  echo   https://nodejs.org/
  echo.
  pause
  exit /b 1
)

where npm.cmd >nul 2>&1
if errorlevel 1 (
  echo [ERROR] npm was not found in PATH.
  echo Please reinstall Node.js LTS from https://nodejs.org/
  echo.
  pause
  exit /b 1
)

node -e "const [major, minor] = process.versions.node.split('.').map(Number); if (major !== 24 || minor < 24) console.warn('[WARNING] Supported runtime: Node.js 24 LTS, v24.24.0 or newer. Other versions are not validated.')"

:: 2. Detect git revision so `git pull` automatically rebuilds the frontend
set "CURRENT_REV="
where git >nul 2>&1
if not errorlevel 1 (
  if exist ".git" (
    for /f "delims=" %%r in ('git rev-parse HEAD 2^>nul') do set "CURRENT_REV=%%r"
  )
)

set "SAVED_REV="
if exist "dist\.build-rev" (
  set /p SAVED_REV=<"dist\.build-rev"
)

:: 3. Install dependencies automatically on first launch
if not exist "node_modules\" (
  echo Installing dependencies ^(first-time setup^)...
  call npm.cmd install --no-audit --no-fund
  if errorlevel 1 (
    echo.
    echo [ERROR] Failed to install dependencies.
    pause
    exit /b 1
  )
  echo.
)

:: 4. Build production frontend if `dist` is missing or repo was updated via `git pull`
set "NEED_BUILD=0"
if not exist "dist\index.html" set "NEED_BUILD=1"
if not exist "dist\favicon.ico" set "NEED_BUILD=1"
if defined CURRENT_REV (
  if not "%CURRENT_REV%"=="%SAVED_REV%" set "NEED_BUILD=1"
)

if "%NEED_BUILD%"=="1" (
  echo Building NexusTavern frontend...
  call npm.cmd run build
  if errorlevel 1 (
    echo.
    echo Syncing packages after update and retrying build...
    call npm.cmd install --no-audit --no-fund
    if errorlevel 1 (
      echo.
      echo [ERROR] Package installation failed.
      pause
      exit /b 1
    )
    call npm.cmd run build
    if errorlevel 1 (
      echo.
      echo [ERROR] Frontend build failed.
      pause
      exit /b 1
    )
  )
  if defined CURRENT_REV (
    echo %CURRENT_REV%>"dist\.build-rev"
  )
  echo.
)

:: 5. Automatically free port 8088 if left open from a previous session
set "APP_PORT=%NEXUSTAVERN_SERVER_PORT%"
if not defined APP_PORT set "APP_PORT=8088"
set "PORT_WAS_BUSY=0"
for /f "tokens=5" %%a in ('netstat -aon ^| findstr /R /C:":%APP_PORT% .*LISTENING"') do (
  if not "%%a"=="0" (
    set "PORT_WAS_BUSY=1"
    taskkill /F /PID %%a >nul 2>&1
  )
)

if "%PORT_WAS_BUSY%"=="1" (
  timeout /t 1 /nobreak >nul 2>&1
  set "BLOCKING_PID="
  for /f "tokens=5" %%a in ('netstat -aon ^| findstr /R /C:":%APP_PORT% .*LISTENING"') do (
    if not "%%a"=="0" set "BLOCKING_PID=%%a"
  )
  if defined BLOCKING_PID (
    echo [ERROR] Port %APP_PORT% is already in use ^(PID %BLOCKING_PID%^) and could not be freed/restarted.
    echo Close the application occupying port %APP_PORT% ^(or run as Administrator^),
    echo or set NEXUSTAVERN_SERVER_PORT to another port before launching.
    echo.
    pause
    exit /b 1
  )
)

:: 6. Start NexusTavern standalone server & open browser
call npm.cmd start
if errorlevel 1 (
  echo.
  echo [ERROR] NexusTavern server exited with an error. See details above.
  pause
  exit /b 1
)
pause
