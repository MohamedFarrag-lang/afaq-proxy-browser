# Production Deployment & Cloudflare Compliance Guide

> **Looking for 100% Free, Zero-Credit-Card Hosting?**
> See the dedicated step-by-step guide: [Free Cloud Deployment (Neon + Render Free + Vercel Free)](./free-cloud-deployment.md).

## 1. Cloudflare-Compliant Hybrid Architecture (Mandatory)

To stay 100% compliant with **Cloudflare Terms of Service** and **Cloudflare Workers socket limitations**, Afaq enforces strict hostname separation:

| Hostname | Cloudflare Proxy Mode | Hosted Service | Responsibilities |
| :--- | :--- | :--- | :--- |
| `app.<your-domain>` | **Orange-Cloud (Proxied)** | `apps/web` (Next.js) | UI, static Scramjet WASM/JS assets, Better Auth, Admin Dashboard, Wisp Ticket API, **Cloudflare WAF + Turnstile + DDoS** |
| `wisp.<your-domain>` | **Grey-Cloud (DNS-Only)** | `apps/gateway` (Node.js VPS / Fly.io / Railway / Hetzner) | Direct TLS (`wss://`) termination for Wisp proxy WebSockets, SSRF/DNS-pinning guard, bandwidth & concurrency enforcement |

**Why Grey-Cloud DNS-Only is mandatory for `wisp.<your-domain>`:**
1. Cloudflare CDN prohibits routing bulk third-party web-proxy or video streams through Orange-Cloud CDN tunnels.
2. Cloudflare Workers `cloudflare:sockets` blocks outbound TCP connections to Cloudflare-hosted destinations and enforces free-tier CPU/subrequest caps incompatible with persistent Wisp multiplexing.

---

## 2. Pre-Flight Configuration Validation

Before deploying, export your production environment variables and run the automated validator:

```bash
pnpm run check:prod-env
```

`scripts/check-prod-config.mjs` fails closed unless ALL of the following hold:
- `BETTER_AUTH_SECRET`, `WISP_TICKET_SECRET`, and `GATEWAY_INTERNAL_KEY` are **three distinct random secrets** (`>= 32` characters each; generate via `openssl rand -hex 32`).
- `DATABASE_URL` enforces TLS (`?sslmode=require`).
- `NEXT_PUBLIC_APP_URL` uses `https://` (non-loopback) and `GATEWAY_PUBLIC_URL` uses `wss://` (non-loopback).
- `app.<domain>` and `wisp.<domain>` are **distinct hostnames**.
- `ALLOWED_ORIGINS` lists only the exact `https://app.<domain>` origin (never `*`).
- Warns if Cloudflare Turnstile (`TURNSTILE_SECRET_KEY` + `NEXT_PUBLIC_TURNSTILE_SITE_KEY`) is not yet configured.

---

## 3. Deploying `apps/gateway` (Node.js 22+ on VPS with Caddy TLS)

1. Provision a Linux VPS (e.g., Ubuntu/Debian, 1–2 vCPU, 1–2 GB RAM) with Node.js `>= 22` and `pnpm@10.28.2`.
2. Point DNS `A`/`AAAA` record for `wisp.<your-domain>` to the VPS IP in Cloudflare with **Proxy status = DNS only (Grey-Cloud)**.
3. Build the monorepo:
   ```bash
   pnpm install --frozen-lockfile
   pnpm build
   ```
4. Configure Caddy (automatic Let's Encrypt TLS) to reverse-proxy `wisp.<your-domain>` to `127.0.0.1:4000`:
   ```caddy
   wisp.your-domain.example {
       # Block external access to /internal/* at the edge
       @internal path /internal/*
       respond @internal 404

       reverse_proxy 127.0.0.1:4000 {
           header_up X-Forwarded-For {remote_host}
       }
   }
   ```
   > **CRITICAL:** Never expose `/internal/metrics`, `/internal/revoke`, or `/internal/policies` to the public Internet without an IP allowlist / private WireGuard tunnel / VPN between `apps/web` and `apps/gateway` (in addition to `X-Gateway-Internal-Key`).
5. Run `apps/gateway` under `systemd` with `Restart=on-failure`, non-root user, `NODE_ENV=production`, and `LOG_LEVEL=info`.

---

## 4. Deploying `apps/web` & Cloudflare Security Controls

1. Point `app.<your-domain>` in Cloudflare DNS with **Proxy status = Proxied (Orange-Cloud)**.
2. Enable **Cloudflare WAF** managed rules + rate-limiting rule on `/api/auth/*` and `/api/proxy/ticket`.
3. Create a free **Cloudflare Turnstile** widget for `app.<your-domain>` and configure `TURNSTILE_SECRET_KEY` + `NEXT_PUBLIC_TURNSTILE_SITE_KEY` (Better Auth automatically activates server-side Turnstile enforcement on `/sign-in/email` and `/sign-up/email`).
4. Ensure `apps/web` runs `pnpm --filter @afaq/web build` (which triggers `prebuild` syncing the 8 Scramjet v2 assets into `public/scramjet/`) and starts via `next start` (or containerized standalone deployment).
5. Confirm all security headers on `https://app.<your-domain>/ar` (`CSP`, `HSTS`, `X-Content-Type-Options`, `Referrer-Policy`, `COOP`, `COEP`, `Permissions-Policy`).

---

## 5. Alternative: Direct Single-IP HTTPS Deployment (`https://<YOUR_VPS_IP>/` on Port 443)

If you host Afaq directly on a VPS public IPv4 address (without Cloudflare DNS/CDN in front) so tablets such as **Samsung Galaxy Tab A11** connect to a single `https://<YOUR_VPS_IP>/` origin over standard port `443`:

1. **Why Valid HTTPS on Port 443 Is Required:**
   - Scramjet v2 relies on **Service Workers** and `COOP`/`COEP` (`SharedArrayBuffer` / WebAssembly). Chrome on Android only activates Service Workers inside a **Trusted Secure Context** (`https://` with a publicly trusted CA certificate — never plain `http://<IP>` or untrusted self-signed certificates).
2. **Environment Variables (`DEPLOYMENT_MODE=direct-ip`):**
   ```bash
   DEPLOYMENT_MODE=direct-ip
   NEXT_PUBLIC_APP_URL=https://<YOUR_VPS_IP>
   BETTER_AUTH_URL=https://<YOUR_VPS_IP>
   ALLOWED_ORIGINS=https://<YOUR_VPS_IP>
   GATEWAY_PUBLIC_URL=same-origin
   GATEWAY_INTERNAL_URL=http://127.0.0.1:4000
   DATABASE_URL=postgresql://afaq:<STRONG_DB_PASS>@127.0.0.1:5432/afaq
   # Generate 3 distinct secrets using: openssl rand -hex 32
   BETTER_AUTH_SECRET=<64-hex-chars>
   WISP_TICKET_SECRET=<64-hex-chars>
   GATEWAY_INTERNAL_KEY=<64-hex-chars>
   ```
   Validate before starting:
   ```bash
   pnpm run check:prod-env
   ```
   With `GATEWAY_PUBLIC_URL=same-origin`, `/api/proxy/ticket` automatically issues `wss://<YOUR_VPS_IP>/wisp/t/<ticket>/` over the exact same port `443` — no extra public ports need to be opened on your VPS firewall (only `80` for ACME HTTP-01 challenge and `443` for HTTPS/WSS).
3. **Single-Origin Caddyfile (Port 443 for Web + Wisp, Blocking `/internal/*`):**
   ```caddy
   https://<YOUR_VPS_IP> {
       # Obtain a free publicly-trusted IP TLS certificate (Let's Encrypt short-lived IP profile or ZeroSSL ACME)
       tls {
           issuer acme {
               dir https://acme-v02.api.letsencrypt.org/directory
               profile shortlived
           }
       }

       # Never expose internal gateway admin/metrics routes publicly
       @internal path /internal/*
       respond @internal 404

       # Route Wisp WebSocket tunnel to local apps/gateway
       handle /wisp/* {
           reverse_proxy 127.0.0.1:4000 {
               header_up X-Forwarded-For {remote_host}
               header_up X-Forwarded-Proto {scheme}
           }
       }

       # Route all Next.js web traffic + Scramjet assets to local apps/web
       handle {
           reverse_proxy 127.0.0.1:3000 {
               header_up X-Forwarded-For {remote_host}
               header_up X-Forwarded-Proto {scheme}
               header_up X-Forwarded-Host {host}
           }
       }
   }
   ```
   > **Note on Public IP TLS Certificates:** Let's Encrypt supports free publicly trusted IPv4/IPv6 certificates via the `shortlived` ACME profile (auto-renewed automatically by Caddy v2.10+ over port 80 HTTP-01). ZeroSSL also provides free 90-day IPv4 certificates as an alternative.
4. **Public Server Account Hardening:**
   - Local 5-digit demo codes (`10001` / `55001` and `20002` / `55002`) are convenient for personal/local testing on touchscreens. When exposing Afaq on a public IP, keep per-IP rate limiting active, monitor `/ar/admin` -> Audit Log & Performance, avoid predictable sequential codes like `10001`/`55001` for Admin accounts, and consider disabling public registration or using strong non-guessable Admin credentials.
