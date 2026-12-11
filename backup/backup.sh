#!/bin/sh
# Nightly Postgres backup, run by the Railway cron service `backup` (see .railway/railway.ts).
# Dumps the database in pg_dump's custom format and uploads it to the private R2 bucket. The
# bucket deletes dumps after 31 days and locks them for 30, so no dump is ever deleted here.
# Before dumping, it prunes data the privacy policy says we don't keep: expired sessions (they hold
# an IP address and browser name) and rate-limit counters older than a day (keyed by IP). The
# session, rate_limit, email_send, login_backoff and verification tables are left out of the dump,
# so backups hold no IPs or live reset links; after a restore everyone signs in again and asks for
# new links.
# healthchecks.io is pinged at start, success and failure; it emails if a night is missed.
set -eu
export PGTZ=UTC # the timestamp columns hold UTC, so compare them with now() in UTC

ping() { # ping [suffix]: best effort, never fails the backup
  if [ -n "${HC_PING_URL:-}" ]; then curl -fsS -m 10 --retry 3 "${HC_PING_URL}${1:-}" >/dev/null || true; fi
}
fail() { echo "backup failed: $1" >&2; ping /fail; exit 1; }

ping /start
stamp=$(date -u +%Y-%m-%dT%H-%M-%SZ)
file="/tmp/abugida-$stamp.dump"

psql --dbname="$DATABASE_URL" -v ON_ERROR_STOP=1 -q <<'SQL' || fail "prune"
  delete from session where expires_at < now();
  delete from rate_limit where last_request < (extract(epoch from now()) * 1000)::bigint - 86400000; -- longest window is 15 min
  delete from deleted_user where deleted_at < now() - interval '32 days';
  delete from email_send where sent_at < now() - interval '1 day';
  do $$ begin
    if to_regclass('public.login_backoff') is not null then
      delete from login_backoff where updated_at < now() - interval '1 day';
    end if;
  end $$;
  delete from verification where expires_at < now();
SQL

pg_dump --format=custom --no-owner --no-privileges --exclude-table-data=session --exclude-table-data=rate_limit --exclude-table-data=email_send --exclude-table-data=login_backoff --exclude-table-data=verification --dbname="$DATABASE_URL" --file="$file" || fail "pg_dump"
size=$(wc -c < "$file")

curl -fsS --retry 3 \
  --aws-sigv4 "aws:amz:auto:s3" \
  --user "$R2_ACCESS_KEY_ID:$R2_SECRET_ACCESS_KEY" \
  --upload-file "$file" \
  "${R2_ENDPOINT%/}/$R2_BUCKET/postgres/abugida-$stamp.dump" || fail "upload to R2"

echo "backup ok: postgres/abugida-$stamp.dump ($size bytes)"
ping
