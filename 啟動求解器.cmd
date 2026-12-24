@echo off
setlocal
pushd "%~dp0" || exit /b 1
where node.exe >nul 2>&1
if errorlevel 1 (
  echo Node.js 24 is required. Install it and reopen this script.
  popd
  if "%~1"=="" pause
  exit /b 1
)
node.exe "tools\solver.cjs" start %*
set "rc=%errorlevel%"
popd
if "%~1"=="" pause
exit /b %rc%
