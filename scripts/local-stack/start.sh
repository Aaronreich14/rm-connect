#!/usr/bin/env bash
# Lokaler Supabase-Ersatz ohne Docker: Postgres 16 + GoTrue + PostgREST + Mini-Proxy + Test-SMTP.
# Nur für Entwicklung und E2E-Tests in Umgebungen, in denen `supabase start` nicht läuft.
# Aufruf (als root): scripts/local-stack/start.sh [--reset]
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd); REPO=$(cd "$HERE/../.." && pwd)
DIR=${LOCALSB_DIR:-/opt/localsb}; DB=rmlocal; PGPW=pg
export JWT_SECRET='super-secret-jwt-token-with-at-least-32-characters-long'
mkdir -p "$DIR" "$DIR/mail" "$DIR/log"; cd "$DIR"

[ -x auth ] || { curl -sSLf https://github.com/supabase/auth/releases/download/v2.180.0/auth-v2.180.0-x86.tar.gz | tar xz; }
[ -x postgrest ] || { curl -sSLf https://github.com/PostgREST/postgrest/releases/download/v13.0.4/postgrest-v13.0.4-linux-static-x86-64.tar.xz | tar xJ; }

service postgresql start >/dev/null
psqlp() { su postgres -c "psql -X -q -v ON_ERROR_STOP=1 $*"; }
psqlp "-c \"alter user postgres password '$PGPW'\""
if [ "${1:-}" = "--reset" ]; then
  pkill -f "$DIR/auth" || true; pkill -f "$DIR/postgrest" || true
  psqlp "-c 'drop database if exists $DB'"
fi
if ! su postgres -c "psql -lqt" | cut -d'|' -f1 | grep -qw $DB; then
  psqlp "-c 'create database $DB'"
  psqlp "-d $DB" <<SQL
do \$\$ begin
  if not exists (select 1 from pg_roles where rolname='anon') then create role anon nologin noinherit; end if;
  if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin noinherit; end if;
  if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role nologin noinherit bypassrls; end if;
  if not exists (select 1 from pg_roles where rolname='authenticator') then create role authenticator login noinherit password '$PGPW'; end if;
  if not exists (select 1 from pg_roles where rolname='supabase_auth_admin') then create role supabase_auth_admin login createrole password '$PGPW'; end if;
end \$\$;
grant anon, authenticated, service_role to authenticator;
create schema if not exists auth authorization supabase_auth_admin;
grant create on database $DB to supabase_auth_admin;
alter role supabase_auth_admin set search_path = auth;
SQL
  NEED_MIGRATE=1
fi

# shellcheck disable=SC1091
eval "$(JWT_SECRET=$JWT_SECRET node "$HERE/keys.mjs")"
cat > env.sh <<ENV
export GOTRUE_DB_DRIVER=postgres
export DATABASE_URL="postgres://supabase_auth_admin:$PGPW@127.0.0.1:5432/$DB?search_path=auth"
export GOTRUE_API_HOST=127.0.0.1 PORT=9999
export API_EXTERNAL_URL=http://127.0.0.1:54321/auth/v1
export GOTRUE_SITE_URL=http://localhost:3000
export GOTRUE_URI_ALLOW_LIST="http://localhost:3000/**"
export GOTRUE_JWT_SECRET='$JWT_SECRET' GOTRUE_JWT_EXP=3600 GOTRUE_JWT_AUD=authenticated
export GOTRUE_JWT_DEFAULT_GROUP_NAME=authenticated GOTRUE_JWT_ADMIN_ROLES=service_role
export GOTRUE_DISABLE_SIGNUP=true GOTRUE_EXTERNAL_EMAIL_ENABLED=true GOTRUE_MAILER_AUTOCONFIRM=false
export GOTRUE_PASSWORD_MIN_LENGTH=12
export GOTRUE_SMTP_HOST=127.0.0.1 GOTRUE_SMTP_PORT=2500 GOTRUE_SMTP_ADMIN_EMAIL=noreply@rm-connect.local GOTRUE_SMTP_SENDER_NAME="R&M CONNECT"
export GOTRUE_MAILER_SUBJECTS_INVITE="Einladung zu R&M CONNECT" GOTRUE_MAILER_SUBJECTS_RECOVERY="R&M CONNECT: Passwort zurücksetzen"
export GOTRUE_MAILER_TEMPLATES_INVITE=http://127.0.0.1:8088/invite.html GOTRUE_MAILER_TEMPLATES_RECOVERY=http://127.0.0.1:8088/recovery.html
export GOTRUE_MFA_TOTP_ENROLL_ENABLED=true GOTRUE_MFA_TOTP_VERIFY_ENABLED=true
export GOTRUE_RATE_LIMIT_EMAIL_SENT=10000 GOTRUE_RATE_LIMIT_VERIFY=10000 GOTRUE_RATE_LIMIT_TOKEN_REFRESH=10000 GOTRUE_SECURITY_UPDATE_PASSWORD_REQUIRE_REAUTHENTICATION=false
export GOTRUE_LOG_LEVEL=warn
ENV
cat > postgrest.conf <<CONF
db-uri = "postgres://authenticator:$PGPW@127.0.0.1:5432/$DB"
db-schemas = "core,iam,hr,audit,doc,notify,tm,ab,pl,crm,fm,qm"
db-anon-role = "anon"
jwt-secret = "$JWT_SECRET"
server-host = "127.0.0.1"
server-port = 3001
CONF
printf 'ANON_KEY=%s\nSERVICE_ROLE_KEY=%s\n' "$ANON_KEY" "$SERVICE_ROLE_KEY" > keys.env

start_bg() { local name=$1 pat=$2; shift 2; pgrep -f "$pat" >/dev/null || (nohup "$@" >"log/$name.log" 2>&1 &); }
start_bg templates "http.server 8088" python3 -m http.server 8088 --bind 127.0.0.1 --directory "$REPO/supabase/templates"
start_bg smtp "smtp.mjs" node "$HERE/smtp.mjs"
start_bg proxy "proxy.mjs" node "$HERE/proxy.mjs"
pgrep -f "$DIR/auth" >/dev/null || (set -a; . ./env.sh; set +a; nohup "$DIR/auth" >log/auth.log 2>&1 &)
for i in $(seq 1 30); do curl -sf http://127.0.0.1:9999/health >/dev/null && break; sleep 1; done

if [ "${NEED_MIGRATE:-}" = 1 ]; then
  for f in "$REPO"/supabase/migrations/*.sql; do psqlp "-d $DB -f '$f'" >/dev/null; done
  psqlp "-d $DB -c 'grant usage on schema auth to anon, authenticated, service_role'"
fi
pkill -f "$DIR/postgrest" || true; sleep 0.5
nohup "$DIR/postgrest" "$DIR/postgrest.conf" >log/postgrest.log 2>&1 &
for i in $(seq 1 20); do curl -sf -o /dev/null http://127.0.0.1:3001/ && break; sleep 0.5; done

cat <<OUT
Lokaler Stack läuft.
NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321
NEXT_PUBLIC_SUPABASE_ANON_KEY=$ANON_KEY
SUPABASE_SERVICE_ROLE_KEY=$SERVICE_ROLE_KEY
NEXT_PUBLIC_SITE_URL=http://localhost:3000
E2E_DB_URL=postgresql://postgres:$PGPW@127.0.0.1:5432/$DB
E2E_MAIL_DIR=$DIR/mail
OUT
