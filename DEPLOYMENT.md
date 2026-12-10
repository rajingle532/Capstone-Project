# ByteMed HTTPS Deployment & Cross-Network WebRTC TURN Guide

Real browsers block camera/microphone access (`getUserMedia`) on non-localhost HTTP pages, and strict mobile 4G/5G / office Wi-Fi NATs block P2P STUN calls (~20–30% of calls) without a TURN relay. Follow either option below to run ByteMed reliably across separate phones and networks.

---

## Step 1: Get Free WebRTC TURN Credentials (Takes ~2 Minutes)

The backend `/api/doctors/ice-config` endpoint already supports **two** zero-code ways to configure TURN:

### Option A — Metered.ca Dynamic Ephemeral TURN (Recommended)
1. Sign up at `https://www.metered.ca/` -> Create a TURN App (free developer quota included).
2. Copy your TURN API URL:
   ```text
   https://<your-app>.metered.live/api/v1/turn/credentials?apiKey=<YOUR_API_KEY>
   ```
3. Set `METERED_TURN_API_URL` in `backend/.env` (or your Render/Docker environment). The backend caches short-lived relay credentials for 5 minutes and keeps your API key secret on the server.

### Option B — Static TURN Credentials (`TURN_URL` / `Coturn` / `Twilio`)
Set these three environment variables in `backend/.env`:
```env
TURN_URL=turn:your-turn-host.com:3478?transport=tcp,turns:your-turn-host.com:5349
TURN_USERNAME=your_turn_username
TURN_CREDENTIAL=your_turn_password
```
When active, the `VideoRoom` header pill automatically switches from **`STUN Direct`** to **`TURN Relay Active`**.

---

## Step 2: Deploy Over HTTPS

### Option 1 — Render + Vercel (Zero-VPS Cloud Deploy)
1. **Database:** Create a free M0 cluster on **MongoDB Atlas** and allow Render's outbound IPs (`0.0.0.0/0` with strong credentials).
2. **Backend + ML Service on Render (`render.yaml`):**
   - Connect your GitHub repo on **Render -> Blueprints -> New Blueprint Instance** (`render.yaml` is already included at repo root).
   - Provide `MONGODB_URI`, `ML_API_URL` (the public `https://bytemed-ml.onrender.com` URL once created), `CORS_ORIGIN` (your Vercel URL), and `METERED_TURN_API_URL` (or static `TURN_*` keys).
3. **Frontend on Vercel (`frontend/vercel.json`):**
   - Import `frontend/` directory in Vercel (`frontend/vercel.json` handles React Router SPA rewrites cleanly).
   - Set Vercel environment variables:
     - `VITE_API_URL=https://<your-backend>.onrender.com/api`
     - `VITE_SOCKET_URL=https://<your-backend>.onrender.com`
     - `VITE_ML_API_URL=https://<your-ml>.onrender.com` *(optional — if omitted, skin photo assessment falls back cleanly through your Render backend proxy)*
     - `VITE_ENABLE_DEMO_MODE=false`
4. **Google Cloud OAuth & Real Email Production Checklist:**
   - In **Google Cloud Console -> Credentials -> OAuth 2.0 Client ID -> Authorized JavaScript origins**, add your live frontend origin (e.g. `https://bytemed.vercel.app`) alongside `http://localhost:5173`.
   - On Render backend, set `FRONTEND_URL` and `CORS_ORIGIN` to `https://<your-frontend>.vercel.app`, `ADMIN_EMAIL` + `ADMIN_PASSWORD` (to auto-bootstrap your clean admin account on the first startup with empty Atlas DB, OR run `npm run init:prod`), plus `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` (or `BREVO_API_KEY` / `RESEND_API_KEY`) and `EMAIL_FROM`.
   - **ML Weights Asset (`v1.0-weights`):** Upload `ml_service/weights/CBM_ByteMed_finetuned.pth` as a GitHub Release asset (`tag: v1.0-weights`, filename `CBM_ByteMed_finetuned.pth`) OR set `BYTEMED_CKPT_URL` to a hosted direct-download URL so `bytemed-ml` downloads the model weights cleanly on first boot.

---

### Option 2 — Single VPS Docker + Automatic Let's Encrypt HTTPS + Self-Hosted Coturn
Point your domain's `A` record (e.g. `bytemed.yourdomain.com`) to your Linux VPS IP, ensure ports `80`, `443`, `3478/udp`, `3478/tcp`, and `5349/tcp` are open, then run:

```bash
export BYTEMED_DOMAIN=bytemed.yourdomain.com
export BYTEMED_TLS_EMAIL=you@yourdomain.com
export JWT_SECRET=$(openssl rand -hex 32)
export CORS_ORIGIN=https://bytemed.yourdomain.com
export TURN_USERNAME=bytemed_relay
export TURN_CREDENTIAL=$(openssl rand -hex 16)
export TURN_URL="turn:${BYTEMED_DOMAIN}:3478?transport=tcp,turn:${BYTEMED_DOMAIN}:3478?transport=udp"

# Start MongoDB + ML + Backend + Frontend + Caddy Auto-HTTPS + Coturn TURN:
docker compose -f docker-compose.yml -f docker-compose.https.yml --profile coturn up -d --build
docker compose exec backend npm run seed
```

---

### Option 3 — Instant HTTPS Test Today on Two Phones Without Deploying
While running `./start_bytemed.ps1` locally on Windows, you can test across mobile data (4G/5G) + Wi-Fi via **Cloudflare Tunnel (`cloudflared`)** (`https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/`):
- Expose backend (`:5000`) and frontend (`:5173`) via HTTPS tunnel URLs (`cloudflared tunnel --url http://127.0.0.1:5000` and `cloudflared tunnel --url http://localhost:5173`), set `VITE_API_URL` & `CORS_ORIGIN` to the HTTPS tunnel URLs, and add `METERED_TURN_API_URL` to `backend/.env`.
