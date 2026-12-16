# Meta App Review snapshot — 2026-12-16

This document records the exact preservation point created before preparing an isolated Meta App Review demonstration. It contains identifiers and paths only; it does not contain tokens, API keys, app secrets, customer data, conversation bodies, or environment values.

## Code reference

- Repository: `https://github.com/lautaro-perrotti/horizon-fit.git`
- Local branch at capture: `main`
- Local HEAD: `1792bfec5078a4d099cf70afcb084a5211b8894b`
- Snapshot branch: `backup/horizon-assistant-pre-meta-review-20261216`
- Snapshot parent: the local HEAD above
- Remote `main` at audit time: `f1de1bd9bc901c118dec5b228586dd42a5a723ee`
- The root worktree had unrelated uncommitted changes. They were deliberately excluded from this snapshot branch.

## Production references (read-only audit)

- Vercel project: `horizon-fit-assistant`
- Vercel project ID: `prj_xqBJOSfwU6NWpAiW3NtmVYIteYmf`
- Production deployment: `dpl_EmnazUj3toAMRbYWuYGFHKNC6rec`
- Deployment state: `READY`
- Production alias: `https://horizon-fit-assistant.vercel.app`
- Production deployment URL: `https://horizon-fit-assistant-r2jlb17gy-lsp20xxs-projects.vercel.app`
- Vercel API rewrites currently target `https://whatsapp.horizonfit.com.ar/api/:path*`.

## Hostinger references (read-only audit)

- Host: `187.127.43.87` (`srv1686277`)
- Application directory: `/opt/horizon-fit-whatsapp-assistant`
- Service: `horizon-fit-whatsapp.service`
- Service entry point: `/opt/horizon-fit-whatsapp-assistant/src/server.js`
- Dashboard/API bind: `127.0.0.1:3030`
- Webhook bind: `127.0.0.1:3031`
- Public webhook: `https://whatsapp.horizonfit.com.ar/webhooks/whatsapp`
- Nginx routes dashboard/API and webhook separately; the dashboard is not exposed by the webhook route.

## Effective production capability audit

The server-side audit reported, without printing secret values:

- OpenAI provider: configured.
- WhatsApp: configured, automatic replies enabled, controlled mode disabled.
- Instagram: configured.
- Messenger: not configured.
- WooCommerce: not configured at the time of audit because the required consumer credentials were absent from the inspected environment.

## Isolation warning

The current `whatsapp-assistant/vercel.json` rewrites `/api/*` to the production Hostinger backend. A Vercel Preview created from this configuration would read and mutate production data. Therefore no Preview URL is declared or deployed from this snapshot until a separate sanitized demo backend and non-production environment variables exist.

## Exclusion guarantees

The snapshot branch does not add `.env`, `.env.local`, `.admin-credentials.txt`, `data/`, `logs/`, `node_modules/`, backups, conversation bodies, WooCommerce orders, or temporary artifacts. The existing root worktree remains untouched and must be treated as user-owned dirty work.
