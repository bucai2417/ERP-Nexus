#!/bin/sh
set -eu
umask 077
export PGPASSWORD="$(cat /run/secrets/postgres_password)"
interval="${BACKUP_INTERVAL_SECONDS:-900}"
retention="${BACKUP_RETENTION_DAYS:-7}"
case "$interval:$retention" in *[!0-9:]*|:*|*:) printf '%s\n' '备份周期和保留天数必须为正整数' >&2; exit 1 ;; esac
[ "$interval" -gt 0 ] && [ "$retention" -gt 0 ]
mkdir -p /backups
backup() {
  stamp="$(date -u +%Y%m%dT%H%M%SZ)"
  file="/backups/nexus-${stamp}.dump"
  tmp="${file}.tmp"
  archive="/backups/nexus-${stamp}.appdata.tar.gz"
  archive_tmp="${archive}.tmp"
  trap 'rm -f "$tmp" "$archive_tmp"' EXIT HUP INT TERM
  pg_dump -h postgres -U postgres -d nexus --format=custom --file="$tmp"
  pg_restore --list "$tmp" >/dev/null
  tar -czf "$archive_tmp" -C /appdata .
  tar -tzf "$archive_tmp" >/dev/null
  mv "$archive_tmp" "$archive"
  mv "$tmp" "$file"
  trap - EXIT HUP INT TERM
  printf '%s\n' "数据库与附件目录备份完成：$file / $archive"
  for old in /backups/nexus-*.dump; do
    [ -f "$old" ] || continue
    age="$(stat -c %Y "$old")"
    now="$(date +%s)"
    if [ "$((now - age))" -gt "$((retention * 86400))" ]; then
      rm -f "$old" "${old%.dump}.appdata.tar.gz"
    fi
  done
}
backup
if [ "${1:-}" = '--once' ]; then exit 0; fi
while :; do sleep "$interval"; backup; done
