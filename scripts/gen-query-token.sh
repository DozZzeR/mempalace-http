#!/usr/bin/env bash
# Issue a self-expiring token for the read-only GET /api/* endpoints.
# Usage: gen-query-token.sh [ttl_seconds]   (default 86400 = 1 day)
# Needs no restart: the service verifies the signature and expiry on each request.
set -euo pipefail

cd "$(dirname "$0")/.."
ENV_FILE="mempalace-common-http.env"
TTL="${1:-86400}"
BASE_URL="${MEMPALACE_PUBLIC_URL:-https://mempalace.95-217-191-37.sslip.io}"

[[ "${TTL}" =~ ^[0-9]+$ ]] || { echo "ttl must be seconds" >&2; exit 2; }
SECRET="$(grep -E '^MEMPALACE_HTTP_QUERY_SECRET=' "${ENV_FILE}" | head -1 | cut -d= -f2-)"
[[ -n "${SECRET}" ]] || { echo "MEMPALACE_HTTP_QUERY_SECRET missing in ${ENV_FILE}" >&2; exit 1; }

EXP=$(( $(date +%s) + TTL ))
SIG="$(printf '%s' "${EXP}" | openssl dgst -sha256 -hmac "${SECRET}" | awk '{print $NF}')"
TOKEN="${EXP}.${SIG}"

echo "token:   ${TOKEN}"
echo "expires: $(date -d "@${EXP}" '+%Y-%m-%d %H:%M:%S %Z')"
echo "example: ${BASE_URL}/api/search?token=${TOKEN}&q=hello"
