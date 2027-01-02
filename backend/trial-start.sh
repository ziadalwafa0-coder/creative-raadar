#!/bin/sh
# One container, one disk: starts a small PostgreSQL that only this container can reach, then the app.
# The disk keeps the database and the session key, so a restart neither loses work nor signs people out.
set -eu
umask 077
disk="${RAILWAY_VOLUME_MOUNT_PATH:-${TRIAL_DISK:-}}"
if [ -z "$disk" ]; then echo "No volume is attached: data will be lost on the next deploy" >&2; disk=/tmp/trial-disk; mkdir -p "$disk"; fi
chmod 755 "$disk"
data="$disk/postgres"; run=/tmp/trial-pg; bin="$(ls -d /usr/lib/postgresql/*/bin | tail -1)"
as() { user="$1"; shift; setpriv --reuid="$user" --regid="$(id -g "$user")" --clear-groups "$@"; }
install -d -o postgres -g postgres -m 700 "$data"; install -d -o postgres -g postgres -m 755 "$run"
if [ ! -s "$data/ready" ]; then
  # A first start that was cut short leaves no "ready" mark and nothing worth keeping.
  find "$data" -mindepth 1 -delete
  as postgres "$bin/initdb" -D "$data" -U app -A trust -E UTF8 --locale=C.UTF-8 >/dev/null
  as postgres sh -c 'echo 1 > "$1"' sh "$data/ready"
fi
rm -f "$data/postmaster.pid" "$run"/.s.PGSQL.* # Left by a hard stop; process ids start again in a new container.
# No network port at all: only a socket inside the container.
# "exec" so that stop signals reach the program itself and not a wrapper shell.
(exec setpriv --reuid=postgres --regid=postgres --clear-groups "$bin/postgres" -D "$data" -k "$run" -c listen_addresses= -c shared_buffers=32MB -c max_connections=20 -c max_wal_size=64MB -c min_wal_size=32MB -c log_min_messages=fatal) &
pg=$!
i=0; until as postgres "$bin/pg_isready" -q -h "$run" -U app -d postgres; do i=$((i+1)); [ "$i" -lt 120 ] && kill -0 "$pg" || { echo "PostgreSQL did not start" >&2; exit 1; }; sleep 0.5; done
[ -s "$disk/session-key" ] || node -e "process.stdout.write(require('crypto').randomBytes(32).toString('hex'))" > "$disk/session-key"
export SESSION_SECRET="${SESSION_SECRET:-$(cat "$disk/session-key")}" DATABASE_URL="postgres://app@localhost/postgres?host=$run" DATABASE_POOL=4
user="${APP_USER:-node}"
(exec setpriv --reuid="$user" --regid="$(id -g "$user")" --clear-groups node --import tsx src/index.ts) &
app=$!
trap 'kill -TERM "$app" 2>/dev/null || true' TERM INT
# If either one stops, the container stops, and the host starts it again.
while kill -0 "$app" 2>/dev/null && kill -0 "$pg" 2>/dev/null; do sleep 1 & wait $! || true; done
# Losing the database is a failure even if the app then closes politely: hosts restart only after a failure.
code=0; kill -0 "$pg" 2>/dev/null || code=1
kill -TERM "$app" 2>/dev/null || true; wait "$app" || code=$?
kill -INT "$pg" 2>/dev/null || true; wait "$pg" || true
exit "$code"
