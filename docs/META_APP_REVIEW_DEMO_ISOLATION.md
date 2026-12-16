# Meta App Review demo isolation

This branch is intentionally separate from `main` and from the production backup branch.

## Current safety gate

The repository's current Vercel configuration rewrites `/api/*` to `https://whatsapp.horizonfit.com.ar/api/*`. Deploying this branch as a Preview without changing that architecture would expose production conversations and could mutate production state. Therefore this branch is not declared review-ready and must not be deployed until it has:

- a separate sanitized backend or a fully mocked demo API;
- a separate data store containing no real conversations, contacts, orders, or credentials;
- separate Meta test identifiers and webhook configuration;
- separate Vercel Preview environment variables;
- an independent admin authentication boundary;
- an explicit verification that no request reaches the production Hostinger API.

No production domain, webhook, token, environment variable, Meta subscription, WooCommerce setting, or conversation store is changed by this branch.

## Required verification before a Preview URL is issued

1. Inspect the built routes and fail the build if an API route points to `whatsapp.horizonfit.com.ar`.
2. Run the demo with synthetic conversations only.
3. Verify Meta login and Instagram permission presentation against the demo app configuration.
4. Capture the review flow and test the protected preview URL.
5. Keep the existing production Vercel deployment unchanged.
