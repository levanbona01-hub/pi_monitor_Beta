@echo off
setlocal
cd /d "%~dp0"
echo === Nexus Monitor - pi-monitor-dashboard ===
echo.
where node >nul 2>nul
if errorlevel 1 (
  echo ERROR: Chua cai Node.js. Cai Node.js LTS tu https://nodejs.org/ roi chay lai file nay.
  pause
  exit /b 1
)
echo [1/3] Cai Wrangler...
call npm install
if errorlevel 1 goto failed
echo.
echo [2/3] Dang nhap Cloudflare neu duoc yeu cau...
echo Neu day la lan dau, Wrangler se mo trinh duyet de dang nhap.
echo.
echo [3/3] Deploy Worker pi-monitor-dashboard...
call npx wrangler deploy
if errorlevel 1 goto failed
echo.
echo Deploy hoan tat. Kiem tra:
echo https://pi-monitor-dashboard.levanbona01.workers.dev/health
echo https://pi-monitor-dashboard.levanbona01.workers.dev/
pause
exit /b 0
:failed
echo.
echo Co loi. Hay doc thong bao phia tren; khong deploy lai pi-monitoring-api.
pause
exit /b 1
