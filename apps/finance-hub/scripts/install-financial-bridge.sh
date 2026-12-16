#!/bin/zsh
# Install the Financial Bridge login launcher.
# Symlinks ~/bin/launch-financial-bridge.sh and reloads com.chris.financialbridge.
# Does not touch credentials, .env.local, or node_modules.
set -eu

SCRIPT_DIR="${0:A:h}"
APP_ROOT="${SCRIPT_DIR:h}"
BIN_DIR="${HOME}/bin"
LAUNCHER="${BIN_DIR}/launch-financial-bridge.sh"
AGENTS="${HOME}/Library/LaunchAgents"
PLIST="${AGENTS}/com.chris.financialbridge.plist"
LOG_DIR="${HOME}/Library/Logs/finance-hub"
UID_NUM="$(id -u)"

mkdir -p "$BIN_DIR" "$AGENTS" "$LOG_DIR"
ln -sfn "$APP_ROOT/scripts/launch-financial-bridge.sh" "$LAUNCHER"
chmod +x "$APP_ROOT/scripts/launch-financial-bridge.sh" "$APP_ROOT/scripts/open-bridge-window.sh"

sed \
  -e "s|__BIN__|${BIN_DIR}|g" \
  -e "s|__APP_ROOT__|${APP_ROOT}|g" \
  -e "s|__HOME__|${HOME}|g" \
  "$APP_ROOT/scripts/com.chris.financialbridge.plist" >"$PLIST"

launchctl bootout "gui/${UID_NUM}/com.chris.financialbridge" >/dev/null 2>&1 || true
# bootout can return before the job is fully gone; the next bootstrap then fails with EIO.
sleep 1
bootstrapped=0
for attempt in 1 2 3 4 5; do
  if launchctl bootstrap "gui/${UID_NUM}" "$PLIST"; then
    bootstrapped=1
    break
  fi
  print -u2 "launchctl bootstrap failed (attempt ${attempt}); retrying"
  sleep 1
done
if (( bootstrapped == 0 )); then
  print -u2 "launchctl bootstrap failed after 5 attempts"
  exit 1
fi
launchctl enable "gui/${UID_NUM}/com.chris.financialbridge"
launchctl kickstart -k "gui/${UID_NUM}/com.chris.financialbridge" || true

print "Installed ${LAUNCHER}"
print "Launch agent ${PLIST}"
print "Logs: ${LOG_DIR}/bridge.log"

# The window app is a separate install. A failure here does not undo the launch agent.
if [[ -x "$SCRIPT_DIR/install-bridge-window.sh" ]]; then
  "$SCRIPT_DIR/install-bridge-window.sh" || print -u2 "Launch agent is installed. The window app was not. Run ./scripts/install-bridge-window.sh"
fi
