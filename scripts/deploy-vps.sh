#!/usr/bin/env bash
set -Eeuo pipefail

REPO_DIR="${HF_REPO_DIR:-/root/horizon-fit-source}"
RELEASE_DIR="${HF_RELEASE_DIR:-/root/horizon-fit}"
BRANCH="${HF_DEPLOY_BRANCH:-main}"
PROJECT="${HF_COMPOSE_PROJECT_NAME:-horizon-fit}"
BACKUP_DIR="${HF_DEPLOY_BACKUP_DIR:-/root/hf-shipping-releases/deploy-history}"

exec 9>/run/lock/horizon-fit-deploy.lock
flock -n 9 || exit 0

test -d "$REPO_DIR/.git"
test -d "$RELEASE_DIR"
git -C "$REPO_DIR" diff --quiet
git -C "$REPO_DIR" diff --cached --quiet
git -C "$REPO_DIR" fetch --quiet origin "$BRANCH"
git -C "$REPO_DIR" merge --ff-only "origin/$BRANCH"

commit="$(git -C "$REPO_DIR" rev-parse HEAD)"
deployed="$(cat "$RELEASE_DIR/.deployed-commit" 2>/dev/null || true)"
if [[ "$commit" == "$deployed" ]]; then
  exit 0
fi

mkdir -p "$BACKUP_DIR/$commit/deleted"
if [[ -n "$deployed" ]] && git -C "$REPO_DIR" cat-file -e "$deployed^{commit}" 2>/dev/null; then
  while IFS= read -r -d '' removed; do
    # Uploads are persistent store data even when old commits tracked them.
    [[ "$removed" == backend/wordpress/wp-content/uploads/* ]] && continue
    if [[ -f "$RELEASE_DIR/$removed" ]]; then
      mkdir -p "$BACKUP_DIR/$commit/deleted/$(dirname "$removed")"
      cp -a "$RELEASE_DIR/$removed" "$BACKUP_DIR/$commit/deleted/$removed"
      rm -- "$RELEASE_DIR/$removed"
    fi
  done < <(git -C "$REPO_DIR" diff --no-renames --name-only --diff-filter=D -z "$deployed" "$commit")
fi

git -C "$REPO_DIR" archive "$commit" | tar -x -C "$RELEASE_DIR"
shopt -s nullglob
for obsolete in "$RELEASE_DIR"/design-system/page-builder-*.js; do
  mkdir -p "$BACKUP_DIR/$commit/obsolete-page-builders"
  mv -- "$obsolete" "$BACKUP_DIR/$commit/obsolete-page-builders/"
done
shopt -u nullglob

# These are preserved outside the served tree. The tracked Payway copy now
# lives at the plugin path WordPress actually loads.
for legacy in \
  backend/wordpress/wp-content/plugins/payway-woocommerce/wc-gateway-payway \
  backend/wordpress/wp-content/plugins/horizon-fit-commerce/inspect-order.php \
  backend/wordpress/wp-content/plugins/horizon-fit-commerce/inspect-orders.php \
  backend/wordpress/wp-content/plugins/wp_die_log.txt \
  .rollback-index-20261204.html \
  .rollback-page-builder-before-926.js; do
  if [[ -e "$RELEASE_DIR/$legacy" ]]; then
    mkdir -p "$BACKUP_DIR/$commit/retired/$(dirname "$legacy")"
    mv -- "$RELEASE_DIR/$legacy" "$BACKUP_DIR/$commit/retired/$legacy"
  fi
done

cd "$RELEASE_DIR"
docker compose -p "$PROJECT" up -d --remove-orphans
docker compose -p "$PROJECT" up -d --no-deps --force-recreate wordpress spa wpcli

for _ in {1..30}; do
  if docker inspect -f '{{.State.Running}}' horizon-fit-wpcli 2>/dev/null | grep -q true; then
    break
  fi
  sleep 2
done

docker exec horizon-fit-wpcli wp eval '
if (function_exists("hf_regenerate_featured_products_cache")) { hf_regenerate_featured_products_cache(); }
if (function_exists("hf_regenerate_sections_cache")) { hf_regenerate_sections_cache(); }
if (function_exists("hf_regenerate_menu_cache")) { hf_regenerate_menu_cache(); }
if (function_exists("hf_regenerate_storefront_seo_cache")) { hf_regenerate_storefront_seo_cache(); }
if (function_exists("hf_search_regenerate_commerce_artifacts")) { hf_search_regenerate_commerce_artifacts(); }
echo "Horizon Fit actualizado y caches regeneradas.\n";
'

printf '%s' "$commit" > .deployed-commit
echo "Deploy completo: $commit"
