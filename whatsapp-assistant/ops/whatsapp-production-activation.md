# Definitive WhatsApp activation checklist

The current local environment remains on the test phone and test WABA. This template is intentionally separate from `.env.local`:

`ops/whatsapp-production.env.example`

It contains the definitive identifiers but no credential values. Do not replace the test environment until the read-only Graph checks below succeed with a production token.

## Safety gate

Set these values in the deployment secret store for the controlled validation environment:

```text
WHATSAPP_AUTOREPLY_ENABLED=false
WHATSAPP_ALLOWED_RECIPIENTS=<the single authorized test phone or BSUID>
```

The webhook can record authenticated inbound events while automatic replies remain disabled. To enable a controlled test, populate the allowlist with the exact authorized recipient identifier and then set `WHATSAPP_AUTOREPLY_ENABLED=true`. An empty allowlist never authorizes a controlled test when the deployment is configured with an explicit allowlist policy.

The allowlist compares phone numbers after digit normalization and compares BSUIDs exactly. It does not merge identities across channels and does not overwrite a verified test association.

## Meta prerequisites

1. Assign the Horizon Fit WABA `1609214737302400` and phone asset `1296471540213230` to the app and to the system user that will own the production token.
2. Generate the token with `whatsapp_business_messaging` and `whatsapp_business_management`.
3. Verify the token with read-only GET requests for the phone, WABA, `/subscribed_apps`, and `/phone_numbers`.
4. Configure a permanent HTTPS callback URL ending in `/webhooks/whatsapp`, using the existing Verify Token. Do not reuse a Quick Tunnel for production.
5. Subscribe the WABA to the app only after the read-only checks and controlled recipient gate pass. This repository does not call the subscription mutation automatically.

## Runtime prerequisites

- Keep Node listening on `3030` privately and the webhook-only listener on `3031`.
- Route the permanent tunnel only to `http://localhost:3031`.
- Keep `ALLOW_UNSIGNED_WEBHOOKS=false`.
- Confirm startup reports no missing variables and HMAC challenge/POST validation succeeds.
- Confirm the Meta webhook payload metadata `phone_number_id` and entry WABA ID match the configured definitive identifiers. Mismatches are rejected and logged without processing.

## Rollback

Restore the previously working test secret set and test IDs in the deployment secret store. Do not change the Verify Token or App Secret as part of rollback. Keep the production WABA subscription unchanged until the controlled test is complete.
