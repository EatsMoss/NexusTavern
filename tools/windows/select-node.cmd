@echo off
set "NEXUSTAVERN_SELECTED_NODE_DIR="
for /f "usebackq delims=" %%d in (`powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "%~dp0select-node.ps1"`) do set "NEXUSTAVERN_SELECTED_NODE_DIR=%%d"
if not defined NEXUSTAVERN_SELECTED_NODE_DIR exit /b 1
set "PATH=%NEXUSTAVERN_SELECTED_NODE_DIR%;%PATH%"
echo Using Node.js from "%NEXUSTAVERN_SELECTED_NODE_DIR%"
node --version
exit /b 0