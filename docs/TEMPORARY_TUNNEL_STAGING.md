# Restora — Temporary Cloudflare Quick Tunnel Staging URLs

> **Note:** Quick Tunnel URLs are temporary and change whenever `cloudflared` restarts. Keep the daemon running during mobile testing. PostgreSQL (`127.0.0.1:5433`) remains strictly private on loopback.

## 1. Active Staging HTTPS URLs
- **Admin Panel (`localhost:5173`):** `https://amplifier-strength-clicking-literary.trycloudflare.com`
- **Customer PWA (`localhost:5174`):** `https://thursday-word-threaded-compatibility.trycloudflare.com`
  - Direct restaurant link: `https://thursday-word-threaded-compatibility.trycloudflare.com/prabhu-egg-center`
- **Backend API (`localhost:4000`):** `https://priority-sip-exclusively-crystal.trycloudflare.com`
  - Healthcheck: `https://priority-sip-exclusively-crystal.trycloudflare.com/api/v1/health`

## 2. Android APK Connection
In the Restora Android app (`app-release.apk`), tap **Configure Staging / LAN Server URL** on the login screen and enter:
```text
https://priority-sip-exclusively-crystal.trycloudflare.com/api/v1
```

## 3. Startup & CORS Instructions (If Tunnels Restart)
1. Start 3 `cloudflared tunnel --url http://127.0.0.1:<port> --no-autoupdate` processes for ports `4000`, `5173`, and `5174`.
2. Rebuild frontends with the new API tunnel URL:
   - `VITE_API_BASE_URL=<API_TUNNEL_URL>/api/v1` for `@restora/admin-web`
   - `VITE_API_BASE_URL=<API_TUNNEL_URL>` for `@restora/customer-pwa`
3. Start `@restora/api` with:
   - `CORS_ALLOWED_ORIGINS=<ADMIN_TUNNEL_URL>,<PWA_TUNNEL_URL>`
   - `COOKIE_SECURE=true`
   - `COOKIE_SAME_SITE=none`
4. Never commit `.env`, passwords, tokens, or private keys.
