@echo off
setlocal EnableExtensions
title NexusTavern (Local Development)
cd /d "%~dp0"

node -e "process.exit(parseInt(process.versions.node) < 24 ? 1 : 0)" 2>nul
if errorlevel 1 (
  echo [ERROR] Install Node.js 24 LTS ^(v24.24.0 or newer in the 24.x line^) from https://nodejs.org/
  pause
  exit /b 1
)
node -e "const [major, minor] = process.versions.node.split('.').map(Number); if (major !== 24 || minor < 24) console.warn('[WARNING] Supported runtime: Node.js 24 LTS, v24.24.0 or newer. Other versions are not validated.')"

where npm.cmd >nul 2>&1
if errorlevel 1 (
  echo [ERROR] npm was not found in PATH. Reinstall Node.js LTS from https://nodejs.org/
  pause
  exit /b 1
)

:: Sync before touching ports or starting Vite/server, including after git pull.
echo Checking and syncing npm dependencies...
call npm.cmd install --include=dev --no-audit --no-fund
if errorlevel 1 (
  echo.
  echo [ERROR] Failed to sync dependencies. NexusTavern was not started.
  echo Check your network connection and the npm error above, then run this launcher again.
  pause
  exit /b 1
)
echo.

set "SERVER_PORT=%NEXUSTAVERN_SERVER_PORT%"
if not defined SERVER_PORT set "SERVER_PORT=8088"
set "CLIENT_PORT=%NEXUSTAVERN_CLIENT_PORT%"
if not defined CLIENT_PORT set "CLIENT_PORT=5173"

:: Automatically free server & client ports if left open from a previous session
call :FreePort %SERVER_PORT%
if errorlevel 1 (
  pause
  exit /b 1
)

call :FreePort %CLIENT_PORT%
if errorlevel 1 (
  pause
  exit /b 1
)

:: LAN development is opt-in: start-dev.bat --lan
set "DEV_SCRIPT=dev"
if /I "%~1"=="--lan" set "DEV_SCRIPT=dev:lan"
call npm.cmd run %DEV_SCRIPT%
if errorlevel 1 (
  echo.
  echo [ERROR] NexusTavern dev environment exited with an error. See details above.
  pause
  exit /b 1
)
pause
exit /b 0

:FreePort
set "TARGET_PORT=%~1"
set "WAS_BUSY=0"
for /f "tokens=5" %%a in ('netstat -aon ^| findstr /R /C:":%TARGET_PORT% .*LISTENING"') do (
  if not "%%a"=="0" (
    set "WAS_BUSY=1"
    taskkill /F /PID %%a >nul 2>&1
  )
)
if "%WAS_BUSY%"=="1" (
  timeout /t 1 /nobreak >nul 2>&1
  set "STILL_PID="
  for /f "tokens=5" %%a in ('netstat -aon ^| findstr /R /C:":%TARGET_PORT% .*LISTENING"') do (
    if not "%%a"=="0" set "STILL_PID=%%a"
  )
  if defined STILL_PID (
    echo.
    echo ==================================================
    echo   [ERROR] Port %TARGET_PORT% is occupied ^(PID %STILL_PID%^)
    echo ==================================================
    echo   Port %TARGET_PORT% is already in use and the existing process
    echo   could not be restarted or terminated.
    echo   Close the process occupying port %TARGET_PORT% ^(or run as Administrator^).
    echo ==================================================
    echo.
    exit /b 1
  )
)
exit /b 0
