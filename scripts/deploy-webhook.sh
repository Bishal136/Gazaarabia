#!/bin/bash
set -euo pipefail

APP_DIR="/var/www/Gazaarabia"
LOG_FILE="/var/www/Gazaarabia/deploy-webhook.log"
exec >> "$LOG_FILE" 2>&1

echo "========================================="
echo "Deployment started: $(date)"
echo "========================================="

cd "$APP_DIR"

echo "[1/5] Syncing latest code from origin/main..."
git fetch origin main
git reset --hard origin/main

echo "[2/5] Ensuring dependencies are up-to-date and database indexes exist..."
npm install --include=dev --prefer-offline --no-audit
npx tsx scripts/ensure-indexes.ts || true

# Ensure uploads directory and public/uploads symlink exist
mkdir -p "$APP_DIR/uploads"
ln -sfn "$APP_DIR/uploads" "$APP_DIR/public/uploads"
chmod -R 755 "$APP_DIR/uploads" || true

echo "[3/5] Building fresh Next.js production bundle into staging (.next-build)..."
# Always build into a clean staging dir:
# 1. Prevents Next.js 16 Turbopack persistent cache corruption (next/font/google playfair_display error)
# 2. Never touches live .next/static/ if a build fails (zero CSS 404 outages)
rm -rf "$APP_DIR/.next-build"
NEXT_DIST_DIR=".next-build" NODE_OPTIONS="--max-old-space-size=6144" npm run build

# Verify staged build produced CSS chunks before touching live .next
if [ ! -d "$APP_DIR/.next-build/static/chunks" ]; then
  echo "ERROR: Staged build missing .next-build/static/chunks — aborting swap to protect live site."
  exit 1
fi

echo "[4/5] Atomically swapping .next-build -> .next and reloading PM2 cluster..."
rm -rf "$APP_DIR/.next-old"
if [ -d "$APP_DIR/.next" ]; then
  mv "$APP_DIR/.next" "$APP_DIR/.next-old"
fi
mv "$APP_DIR/.next-build" "$APP_DIR/.next"

pm2 reload gazaarabia-api --update-env || pm2 restart gazaarabia-api || pm2 start ecosystem.config.cjs
sleep 3
rm -rf "$APP_DIR/.next-old"

# Quick post-deploy verification: ensure rendered CSS chunk exists on disk
FIRST_CSS=$(curl -s http://127.0.0.1:3000/ | grep -oE '/_next/static/chunks/[^"'"'"' ]+\.css' | head -n 1 || true)
if [ -n "$FIRST_CSS" ]; then
  CSS_FILE="$APP_DIR/.next/${FIRST_CSS#/_next/}"
  if [ -f "$CSS_FILE" ]; then
    echo "Post-deploy check OK: $FIRST_CSS exists on disk."
  else
    echo "WARNING: $FIRST_CSS missing on disk after reload — forcing full PM2 restart..."
    pm2 restart gazaarabia-api --update-env
  fi
fi

echo "[5/5] Checking and applying Nginx performance tuning if permitted..."
if [ -f "$APP_DIR/deploy/install-nginx-tuning.sh" ]; then
  if [ "$EUID" -eq 0 ]; then
    echo "Deploy script running as root. Applying Nginx tuning directly..."
    bash "$APP_DIR/deploy/install-nginx-tuning.sh" || true
  elif command -v sudo >/dev/null 2>&1 && sudo -n true 2>/dev/null; then
    echo "Deploy script has passwordless sudo. Applying Nginx tuning..."
    sudo -n bash "$APP_DIR/deploy/install-nginx-tuning.sh" || true
  else
    echo "Note: Non-root deploy runner without passwordless sudo. Run 'sudo $APP_DIR/deploy/install-nginx-tuning.sh' manually."
  fi
fi

echo "========================================="
echo "Deployment successful: $(date)"
echo "========================================="
