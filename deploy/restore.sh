#!/usr/bin/env bash
# A fresh database and directory only. Never clean, drop or merge with an existing target.
set -euo pipefail
umask 077
: "${PGDATABASE:?}" "${FILES_DIR:?}" "${1:?backup directory required}"
[[ "$PGDATABASE" =~ ^rep_restore_[a-z0-9_]+$ ]] || exit 2
[[ "$FILES_DIR" = /* && ! -e "$FILES_DIR" ]] || exit 2
(cd "$1" && sha256sum --check SHA256SUMS)
mkdir -m 700 -- "$FILES_DIR"
createdb --maintenance-db=postgres "$PGDATABASE"
pg_restore --exit-on-error --single-transaction --no-owner --no-acl --dbname="$PGDATABASE" "$1/db.dump"
tar --no-same-owner -C "$FILES_DIR" -xf "$1/files.tar"
