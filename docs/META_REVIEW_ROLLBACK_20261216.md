# Rollback runbook — Meta App Review preparation

## Code

The preservation point is `1792bfec5078a4d099cf70afcb084a5211b8894b` on branch `backup/horizon-assistant-pre-meta-review-20261216`. Restore must be performed by an operator in a clean deployment checkout after reviewing the working tree; never run a destructive reset against the shared local worktree.

## Vercel

The existing production deployment reference is `dpl_EmnazUj3toAMRbYWuYGFHKNC6rec` and was observed as `READY`. No promote, redeploy, alias, environment, or domain operation was performed during this snapshot. If a later demo deployment is unsafe, leave this production deployment unchanged.

## Hostinger

No service, Nginx route, environment value, webhook, Meta subscription, WooCommerce setting, or conversation store was changed by this snapshot. Consequently there is no production service rollback to execute.

## Demo branch

The demo must use a separate backend, data store, credentials, webhook identifiers, and authentication boundary. If those are unavailable, do not deploy the branch. A Preview that points at the production API is not an acceptable rollback-safe demo.
