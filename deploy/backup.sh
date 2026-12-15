#!/usr/bin/env bash
# Run only while all writers are stopped. Use libpq PG* variables, never Prisma URLs.
set -euo pipefail
umask 077
: "${PGDATABASE:?}" "${FILES_DIR:?}" "${1:?new backup directory required}"
test -d "$FILES_DIR"
mkdir -m 700 -- "$1"
pg_dump --format=custom --no-owner --no-acl --file="$1/db.dump"
tar -C "$FILES_DIR" -cf "$1/files.tar" .
(cd "$1" && sha256sum db.dump files.tar > SHA256SUMS)
