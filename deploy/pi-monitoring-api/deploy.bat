@echo off
setlocal
cd /d "%~dp0"
echo Deploying pi-monitoring-api...
call npm install
if errorlevel 1 (
  echo npm install failed.
  pause
  exit /b 1
)
call npx wrangler deploy
if errorlevel 1 (
  echo Deployment failed. Check the error above.
  pause
  exit /b 1
)
echo.
echo pi-monitoring-api deployed.
pause
