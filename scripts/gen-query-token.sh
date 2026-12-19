#!/usr/bin/env bash
# Issue a self-expiring token for the read-only GET /api/* endpoints.
# Usage: gen-query-token.sh [-w] [hours]   (default 3, allowed 1..24)
#   -w  issue a WRITE token (only valid on /api/write/*); default is a read token
# Needs no restart: the service verifies the signature and expiry on each request.
set -euo pipefail

# Only the service owner and root may issue tokens.
case "$(id -un)" in
  alexdozer|root) ;;
  *) echo "gen-query-token: only alexdozer or root may run this" >&2; exit 77 ;;
esac

cd "$(dirname "$0")/.."
ENV_FILE="${MEMPALACE_ENV_FILE:-mempalace-common-http.env}"
SCOPE=read
if [[ "${1:-}" == "-w" ]]; then SCOPE=write; shift; fi
HOURS="${1:-3}"
BASE_URL="${MEMPALACE_PUBLIC_URL:-https://mempalace.95-217-191-37.sslip.io}"

[[ "${HOURS}" =~ ^[0-9]+$ ]] && (( HOURS >= 1 && HOURS <= 24 )) || { echo "hours must be an integer from 1 to 24 (default 3)" >&2; exit 2; }
if [[ -n "${MEMPALACE_HTTP_QUERY_SECRET_FILE:-}" && -r "${MEMPALACE_HTTP_QUERY_SECRET_FILE}" ]]; then
  SECRET="$(tr -d '\n' < "${MEMPALACE_HTTP_QUERY_SECRET_FILE}")"
else
  SECRET="$(grep -E '^MEMPALACE_HTTP_QUERY_SECRET=' "${ENV_FILE}" | head -1 | cut -d= -f2-)"
fi
[[ -n "${SECRET}" ]] || { echo "MEMPALACE_HTTP_QUERY_SECRET missing in ${ENV_FILE}" >&2; exit 1; }

EXP=$(( $(date +%s) + HOURS * 3600 ))
if [[ "${SCOPE}" == "write" ]]; then
  PAYLOAD="w.${EXP}"
  SIG="$(printf '%s' "${PAYLOAD}" | openssl dgst -sha256 -hmac "${SECRET}" | awk '{print $NF}')"
  TOKEN="w.${EXP}.${SIG}"
  EXAMPLE="${BASE_URL}/api/write/add?token=${TOKEN}&wing=projects&room=notes&content=hello"
else
  SIG="$(printf '%s' "${EXP}" | openssl dgst -sha256 -hmac "${SECRET}" | awk '{print $NF}')"
  TOKEN="${EXP}.${SIG}"
  EXAMPLE="${BASE_URL}/api/search?token=${TOKEN}&q=hello"
fi

echo "scope:   ${SCOPE}"
echo "token:   ${TOKEN}"
echo "expires: $(date -d "@${EXP}" '+%Y-%m-%d %H:%M:%S %Z')"
echo "example: ${EXAMPLE}"
