#!/usr/bin/env bash
# Führt alle Migrationen in einer frischen lokalen Datenbank aus und startet die
# Berechtigungstests. Voraussetzung: lokaler PostgreSQL 15+ (psql im PATH).
#   PGUSER=postgres ./supabase/sql-tests/run.sh
set -euo pipefail
cd "$(dirname "$0")/.."
DB="rm_connect_test_$$"
PSQL=(psql -X -v ON_ERROR_STOP=1 -q -t)

createdb "$DB"
trap 'dropdb --if-exists "$DB"' EXIT

"${PSQL[@]}" -d "$DB" -f sql-tests/00_local_supabase_shim.sql
for f in migrations/*.sql; do
  echo "Migration: $(basename "$f")"
  "${PSQL[@]}" -d "$DB" -f "$f"
done
for f in sql-tests/[1-9]*.sql; do
  echo "Test: $(basename "$f")"
  "${PSQL[@]}" -d "$DB" -f "$f"
done
echo "Alle Datenbanktests bestanden."
