#!/usr/bin/env bash
set -euo pipefail

cd /opt/setia.id

npm ci --prefix /opt/setia.id
npm ci --prefix services/functions
npm --prefix services/functions run build

set -a
source /etc/setia-live-functions-db.env
set +a
npm --prefix services/functions run migrate
unset DATABASE_URL

if ! command -v func >/dev/null 2>&1; then
  npm install --global --allow-scripts=azure-functions-core-tools azure-functions-core-tools@4
fi
func_path="$(command -v func)"
if [[ -z "$func_path" ]]; then
  echo "Azure Functions Core Tools installation did not provide the func command."
  exit 1
fi

sed "s|@FUNC_PATH@|$func_path|g" deploy/systemd/setia-live-functions.service \
  > /etc/systemd/system/setia-live-functions.service
chmod 644 /etc/systemd/system/setia-live-functions.service
systemctl daemon-reload
