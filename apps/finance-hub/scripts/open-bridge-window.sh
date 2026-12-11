#!/bin/zsh
# Open the one Financial Bridge window.
# If that app is already running, macOS delivers the click to it and the app
# closes its window, then opens one fresh fullscreen window.
# Does not signal Google Chrome, Safari, node, or launchd.
set -eu
setopt pipefail

APP="/Applications/Financial Bridge.app"
if [[ ! -d "$APP" ]]; then
  APP="${HOME}/Applications/Financial Bridge.app"
fi
if [[ ! -d "$APP" ]]; then
  print -u2 "Financial Bridge.app is not installed. From apps/finance-hub run: ./scripts/install-financial-bridge.sh"
  exit 1
fi

exec /usr/bin/open -a "$APP"
