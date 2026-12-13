#!/usr/bin/env bash
set -euo pipefail

if (( EUID != 0 )); then
  printf '%s\n' 'Run this installer as an administrator.' >&2
  exit 1
fi

script_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
desktop_dir=$(cd -- "$script_dir/.." && pwd)
source_dir=${1:-"$desktop_dir/release/linux-unpacked"}
destination=/opt/cybershield-companion
profile_source="$desktop_dir/packaging/linux/cybershield-companion.apparmor"
if [[ -f "$script_dir/cybershield-companion.apparmor" ]]; then
  profile_source="$script_dir/cybershield-companion.apparmor"
fi
profile_destination=/etc/apparmor.d/cybershield-companion

if [[ ! -x "$source_dir/cybershield-companion" || ! -f "$source_dir/resources/app/dist/main.js" ]]; then
  printf 'Expected a verified unpacked Linux companion at %s\n' "$source_dir" >&2
  exit 1
fi
if [[ -e "$destination" || -L "$destination" || -e "$profile_destination" || -L "$profile_destination" ]]; then
  printf '%s\n' 'An approved companion or policy already exists. Review its upgrade with the administrator.' >&2
  exit 1
fi

# Parse the policy before making changes. The global namespace policy stays in force.
apparmor_parser -Q -T "$profile_source"
stage=$(mktemp -d /opt/.cybershield-companion.XXXXXX)
trap 'if [[ -n "$stage" ]]; then rm -rf -- "$stage"; fi' EXIT
shopt -s dotglob nullglob
for entry in "$source_dir"/*; do
  # These AppImage icon links are packaging metadata. The runtime uses the executable and resources.
  if [[ -L "$entry" && ( "${entry##*/}" == .DirIcon || "${entry##*/}" == cybershield-companion.png ) ]]; then
    continue
  fi
  cp -R -- "$entry" "$stage/"
done
if [[ -n $(find "$stage" ! -type f ! -type d -print -quit) ]]; then
  printf '%s\n' 'The package contains a symlink or special file. Use a verified regular-file package.' >&2
  exit 1
fi
chown -R root:root "$stage"
chmod -R u=rwX,go=rX,u-s,g-s "$stage"
mv -T -- "$stage" "$destination"
stage=
install -o root -g root -m 0644 "$profile_source" "$profile_destination"
apparmor_parser -r "$profile_destination"
printf 'Installed the sandbox-enabled companion at %s\n' "$destination"
