# Security & Portfolio Demo Credentials Policy

## Demo Credentials Notice
Projects 2 (`CareSync`) and 3 (`AegisNet`) include seeded demo accounts in their local SQLite initializers for immediate portfolio evaluation:
- **CareSync:** Password `CareSync#2026` (hashed with random 16-byte salt + `crypto.scryptSync`)
- **AegisNet:** Password `AegisSec#2026` (hashed with random 16-byte salt + `PBKDF2-HMAC-SHA256` at 120,000 iterations)

## Production Hardening Checklist
Before deploying any of these applications outside localhost:
1. Override `CARESYNC_JWT_SECRET` and `AEGISNET_JWT_SECRET` via environment variables.
2. Restrict CORS origins to trusted frontend domains.
3. Place FastAPI / Express / Flask behind TLS (HTTPS) reverse proxy (Nginx/Caddy).
4. Disable or remove seeded demo users.
