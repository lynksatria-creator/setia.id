#!/usr/bin/env bash
set -euo pipefail

if ! command -v psql >/dev/null 2>&1 || ! command -v certbot >/dev/null 2>&1; then
  apt-get update
  DEBIAN_FRONTEND=noninteractive apt-get install -y postgresql postgresql-client certbot
fi

systemctl enable --now postgresql

if ! id -u setia-live >/dev/null 2>&1; then
  useradd --system --user-group --home-dir /var/lib/setia-live --create-home --shell /usr/sbin/nologin setia-live
fi

install -d -o setia-live -g setia-live -m 750 /var/lib/setia-live
database_env=/etc/setia-live-functions-db.env

if [[ ! -f "$database_env" ]]; then
  role_exists="$(runuser -u postgres -- psql -tAc "SELECT 1 FROM pg_roles WHERE rolname = 'setia_live'")"
  database_exists="$(runuser -u postgres -- psql -tAc "SELECT 1 FROM pg_database WHERE datname = 'setia_live'")"
  if [[ "$role_exists" == "1" || "$database_exists" == "1" ]]; then
    echo "PostgreSQL role or database already exists without the Setia LIVE connection file; refusing to alter it."
    exit 1
  fi

  database_password="$(openssl rand -hex 32)"
  runuser -u postgres -- psql --set=ON_ERROR_STOP=1 \
    --command "CREATE ROLE setia_live LOGIN PASSWORD '$database_password'"
  runuser -u postgres -- createdb --owner=setia_live setia_live
  temp_file="$(mktemp /etc/setia-live-functions-db.env.XXXXXX)"
  trap 'rm -f "$temp_file"' EXIT
  printf 'DATABASE_URL=postgresql://setia_live:%s@127.0.0.1:5432/setia_live\n' "$database_password" > "$temp_file"
  chown root:setia-live "$temp_file"
  chmod 640 "$temp_file"
  mv "$temp_file" "$database_env"
  unset database_password
fi

chown root:setia-live "$database_env"
chmod 640 "$database_env"
