#!/bin/bash
# Install in a minimal Ubuntu, not the build machine with its extra libraries.
# Optional second argument: install an older package first to test an upgrade.
set -euo pipefail
package=$(realpath "${1:?Pass the path to the .deb}")
version=$(dpkg-deb -f "$package" Version)
mounts=(-v "$package:/tmp/new.deb:ro")
if [[ -n ${2:-} ]]; then
  previous=$(realpath "$2")
  dpkg --compare-versions "$(dpkg-deb -f "$previous" Version)" lt "$version"
  mounts+=(-v "$previous:/tmp/previous.deb:ro")
fi
docker run --rm -i "${mounts[@]}" -e DEBIAN_FRONTEND=noninteractive -e EXPECTED="$version" ubuntu:24.04 bash -euo pipefail <<'CHECK'
apt-get -qq -o Acquire::Retries=2 update
install_deb() {
  apt-get -y --no-install-recommends install "$1" >/tmp/install.log || { tail -40 /tmp/install.log; exit 1; }
  dpkg-query -W naqsh
}
if [[ -f /tmp/previous.deb ]]; then install_deb /tmp/previous.deb; fi
install_deb /tmp/new.deb
test "$(dpkg-query -W -f='${Version}' naqsh)" = "$EXPECTED"
test "$(readlink -f /usr/bin/naqsh)" = /opt/NAQSH/naqsh
test -x /usr/bin/naqsh
test -f /usr/share/applications/naqsh.desktop
test -z "$(dpkg --audit)"
ldd /opt/NAQSH/naqsh >/tmp/libraries
if grep 'not found' /tmp/libraries; then exit 1; fi
echo 'Package installed. Launcher, desktop entry and linked libraries found.'
CHECK
