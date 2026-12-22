# Nexus Monitor — pi-monitor-dashboard

Thu muc nay chi deploy Worker giao dien **pi-monitor-dashboard**.

## Bao gom
- `dashboard-worker.js`: Worker phuc vu giao dien Member va Owner.
- `wrangler.toml`: cau hinh ten Worker va entry point.
- `deploy.bat`: cai Wrangler va deploy tren Windows.

## Dieu kien
- Cai Node.js LTS tren Windows: https://nodejs.org/
- May co ket noi Internet.
- Tai khoan Cloudflare co quyen deploy Worker `pi-monitor-dashboard`.

## Cach deploy
1. Mo PowerShell/CMD trong thu muc nay hoac nhay dup `deploy.bat`.
2. Lan dau Wrangler se yeu cau dang nhap Cloudflare qua trinh duyet.
3. Script chay `npm install` va `npx wrangler deploy`.
4. Kiem tra:
   - https://pi-monitor-dashboard.levanbona01.workers.dev/health
   - https://pi-monitor-dashboard.levanbona01.workers.dev/

## Luu y an toan
- Chi deploy vao Worker `pi-monitor-dashboard`.
- KHONG deploy thu muc nay vao `pi-monitoring-api`.
- Khong can sua D1, secrets, PI Developer Portal hoac Worker API.
- Giao dien goi API tai `https://pi-monitoring-api.levanbona01.workers.dev`.
