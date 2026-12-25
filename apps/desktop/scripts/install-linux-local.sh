#!/usr/bin/env bash
# Install a built Linux directory without relying on FUSE or changing the CLI on PATH.
set -euo pipefail
cd "$(dirname "$0")/.."
source_dir=.desktop-build/targets/linux-x64/unsigned-artifacts/linux-unpacked
test -x "$source_dir/mess-harness"
data=${XDG_DATA_HOME:-"$HOME/.local/share"}
mkdir -p "$data/applications" "$data/mess-harness" "$HOME/.local/bin"
launcher="$HOME/.local/bin/mess-harness"
entry="$data/applications/mess-harness.desktop"
target=$(readlink "$launcher" || true)
if [[ ( -e $launcher || -L $launcher ) && $target != "$data"/mess-harness/build.*/mess-harness && $target != "$data"/mess-harness/build.*/launch-linux.sh ]] ||
   [[ -L $entry ]] || { [[ -e $entry ]] && ! grep -qx 'X-Mess-Harness-Managed=true' "$entry"; }; then
  echo 'An existing launcher or desktop entry needs manual review.' >&2
  exit 1
fi
app=$(mktemp -d "$data/mess-harness/build.XXXXXXXX")
cp -a "$source_dir/." "$app/"
install -m755 scripts/launch-linux.sh "$app/"
ln -sfnT "$app/launch-linux.sh" "$launcher"
cat > "$entry" <<DESKTOP
[Desktop Entry]
Type=Application
Name=Mess Harness
Exec="$launcher"
Icon=$app/resources/icon.png
Terminal=false
Categories=Development;
StartupWMClass=Mess Harness
X-Mess-Harness-Managed=true
DESKTOP
if command -v update-desktop-database >/dev/null; then update-desktop-database "$data/applications"; fi
printf 'Installed %s\n' "$launcher"
