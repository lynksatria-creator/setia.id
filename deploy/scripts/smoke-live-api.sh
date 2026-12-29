#!/usr/bin/env bash
set -euo pipefail

base_url="${1:-http://127.0.0.1:7071/api}"
response_file="$(mktemp)"
trap 'rm -f "$response_file"' EXIT

check() {
  local method="$1"
  local path="$2"
  local expected="$3"
  local payload="${4:-}"
  local actual
  if [[ -n "$payload" ]]; then
    actual="$(curl --silent --show-error --output "$response_file" --write-out '%{http_code}' \
      --request "$method" --header 'content-type: application/json' --data "$payload" "$base_url$path")"
  else
    actual="$(curl --silent --show-error --output "$response_file" --write-out '%{http_code}' \
      --request "$method" "$base_url$path")"
  fi
  if [[ "$actual" != "$expected" ]]; then
    echo "LIVE API smoke check failed: $method $path returned $actual, expected $expected."
    exit 1
  fi
}

check GET /health 200
check POST /auth/otp/request 400 '{}'
check POST /auth/otp/verify 400 '{}'
check POST /subscriptions/select 401 '{}'
check POST /payments/midtrans/checkout 401 '{}'
check POST /payments/midtrans/notification 400 '{}'
check GET /subscriptions/current 401
check GET /gifts/today 401
check GET /gifts/history 401
check POST /gifts/overlay-event 401 '{}'
check POST /integrations/tako/webhook/00000000-0000-4000-8000-000000000001 401 '{}'
check GET /queue 401
check PATCH /queue 401 '{}'
check PATCH /queue/00000000-0000-4000-8000-000000000001 401 '{}'
check GET /settings 401
check PUT /settings 401 '{}'
check POST /music/tracks 401 '{}'
check POST /gifts/00000000-0000-4000-8000-000000000001/replay 401 '{}'
check GET /super-admin/accounts?status=active 401
check POST /super-admin/accounts/00000000-0000-4000-8000-000000000001/extend 401 '{}'
check GET /public/overlay-link 401
check GET /public/overlay/invalid-smoke-token 404
check GET /public/overlay/invalid-smoke-token/music/00000000-0000-4000-8000-000000000001 404

echo "LIVE API smoke checks passed for health and all tested API routes."
