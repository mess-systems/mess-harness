#!/usr/bin/env bash
set -euo pipefail
for bundle in /etc/ssl/certs/ca-certificates.crt /etc/pki/tls/certs/ca-bundle.crt /etc/ssl/cert.pem; do
  if [[ -r $bundle && -s $bundle ]]; then
    export NODE_EXTRA_CA_CERTS="${NODE_EXTRA_CA_CERTS-$bundle}"
    export SSL_CERT_FILE="${SSL_CERT_FILE-$bundle}"
    break
  fi
done
app=$(dirname "$(readlink -f "$0")")
exec "$app/mess-harness" "$@"
