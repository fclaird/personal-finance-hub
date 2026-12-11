#!/bin/zsh
# Replace /Applications/Financial Bridge.app with one fullscreen window.
# Reuses FinancialBridge-AppIcon.icns from the existing app when it is there.
# Does not bootout launchd, does not signal node, and does not touch .env files.
#
#   cd ~/Projects/personal-finance-hub/apps/finance-hub && ./scripts/install-financial-bridge.sh
set -eu
setopt pipefail

if [[ "$(uname)" != "Darwin" ]]; then
  print -u2 "install-financial-bridge.sh runs on the Mac."
  exit 1
fi

SCRIPT_DIR="${0:A:h}"
APP_ROOT="${SCRIPT_DIR:h}"
SRC="${SCRIPT_DIR}/bridge-window/main.swift"
TEMPLATE="${SCRIPT_DIR}/bridge-window/Info.plist.template"
SWIFTC="/usr/bin/swiftc"
NODE="/usr/local/bin/node"
PLAN="${SCRIPT_DIR}/bridgeWindow.mjs"

if [[ ! -x "$SWIFTC" ]]; then
  SWIFTC="$(command -v swiftc || true)"
fi
if [[ -z "$SWIFTC" ]]; then
  print -u2 "swiftc is not installed."
  exit 1
fi
if [[ ! -x "$NODE" ]]; then
  NODE="$(command -v node || true)"
fi
if [[ -z "$NODE" || ! -x "$NODE" ]]; then
  print -u2 "node is not installed. Financial Bridge expects /usr/local/bin/node."
  exit 1
fi

can_write=0
if [[ -w /Applications ]]; then
  can_write=1
fi
system_app=0
if [[ -d "/Applications/Financial Bridge.app" ]]; then
  system_app=1
fi

DEST="$("$NODE" "$PLAN" destination --can-write "$can_write" --home "$HOME" --system-app "$system_app")"
PARENT="${DEST:h}"
mkdir -p "$PARENT"

ORIGIN="https://127.0.0.1:3000"
if printed="$("$NODE" "$APP_ROOT/scripts/print-listen-origin.mjs" 2>/dev/null)"; then
  if [[ -n "$printed" ]]; then
    ORIGIN="$printed"
  fi
fi
ORIGIN="$("$NODE" "$PLAN" normalize-origin "$ORIGIN")"
case "$ORIGIN" in
  *'&'*|*'<'*|*'>'*|*'\"'*|*"'"*)
    print -u2 "Refusing to write origin ${ORIGIN} into Info.plist."
    exit 1
    ;;
esac

ICON=""
while IFS= read -r candidate; do
  if [[ -n "$candidate" && -f "$candidate" ]]; then
    ICON="$candidate"
    break
  fi
done < <("$NODE" "$PLAN" icon-paths --destination "$DEST" --home "$HOME" --repo "$APP_ROOT")

if [[ -z "$ICON" ]]; then
  while IFS= read -r dir; do
    if [[ -d "$dir" ]]; then
      found="$(find "$dir" -name '*.icns' -print -quit 2>/dev/null || true)"
      if [[ -n "$found" ]]; then
        ICON="$found"
        break
      fi
    fi
  done < <("$NODE" "$PLAN" resource-dirs --destination "$DEST" --home "$HOME")
fi

if [[ -z "$ICON" ]] && command -v mdfind >/dev/null 2>&1; then
  ICON="$(mdfind -name 'FinancialBridge-AppIcon.icns' 2>/dev/null | head -n 1 || true)"
fi

if [[ -z "$ICON" || ! -f "$ICON" ]]; then
  print -u2 "Could not find FinancialBridge-AppIcon.icns in the existing Financial Bridge.app or the repo."
  exit 1
fi

WORK="$(mktemp -d "${TMPDIR:-/tmp}/financial-bridge.XXXXXX")"
cleanup() { rm -rf "$WORK"; }
trap cleanup EXIT

cp "$ICON" "$WORK/FinancialBridge-AppIcon.icns"
ICON_COPY="$WORK/FinancialBridge-AppIcon.icns"

print "Compiling Financial Bridge window…"
"$SWIFTC" -O -target arm64-apple-macosx14.0 \
  -framework Cocoa -framework WebKit \
  -o "$WORK/FinancialBridge" "$SRC"

STAGE="$WORK/Financial Bridge.app"
mkdir -p "$STAGE/Contents/MacOS" "$STAGE/Contents/Resources"
cp "$WORK/FinancialBridge" "$STAGE/Contents/MacOS/FinancialBridge"
chmod 755 "$STAGE/Contents/MacOS/FinancialBridge"
cp "$ICON_COPY" "$STAGE/Contents/Resources/FinancialBridge-AppIcon.icns"
sed "s|__BRIDGE_ORIGIN__|${ORIGIN}|g" "$TEMPLATE" >"$STAGE/Contents/Info.plist"
printf 'APPL????' >"$STAGE/Contents/PkgInfo"

# Quit only the window app we are about to replace. Never Chrome, Safari, or launchd.
wait_until_quit() {
  local id="$1"
  local i running
  for i in {1..40}; do
    running="$(/usr/bin/osascript -e "application id \"${id}\" is running" 2>/dev/null || print false)"
    if [[ "$running" != "true" ]]; then
      return 0
    fi
    sleep 0.1
  done
  return 1
}

OLD_ID=""
if [[ -f "$DEST/Contents/Info.plist" ]]; then
  OLD_ID="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$DEST/Contents/Info.plist" 2>/dev/null || true)"
fi
QUIT_ID="$("$NODE" "$PLAN" bundle-id-to-quit "$OLD_ID")"
if [[ -n "$QUIT_ID" ]]; then
  /usr/bin/osascript -e "tell application id \"${QUIT_ID}\" to quit" >/dev/null 2>&1 || true
  wait_until_quit "$QUIT_ID" || true
fi
/usr/bin/osascript -e 'tell application id "com.chris.financialbridge.window" to quit' >/dev/null 2>&1 || true
wait_until_quit "com.chris.financialbridge.window" || true

# Exact process name of this window binary. A browser or node process does not use this name.
typeset -a pids=()
while IFS= read -r pid; do
  [[ "$pid" == <-> ]] && pids+=("$pid")
done < <(pgrep -x FinancialBridge || true)
if (( ${#pids} )); then
  kill "${pids[@]}" >/dev/null 2>&1 || true
  for _ in {1..30}; do
    if ! pgrep -x FinancialBridge >/dev/null 2>&1; then
      break
    fi
    sleep 0.1
  done
fi
if pgrep -x FinancialBridge >/dev/null 2>&1; then
  print -u2 "Financial Bridge is still running. Quit that window, then run this again."
  exit 1
fi

rm -rf "$DEST"
mv "$STAGE" "$DEST"
trap - EXIT
rm -rf "$WORK"

/usr/bin/codesign --force --sign - --identifier com.chris.financialbridge.window "$DEST"
xattr -cr "$DEST" >/dev/null 2>&1 || true

LSREGISTER="/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister"
if [[ -x "$LSREGISTER" ]]; then
  "$LSREGISTER" -f "$DEST" >/dev/null 2>&1 || true
fi

# The login launcher calls open-bridge-window.sh next to its symlink target.
# If that file still drives the everyday browser, replace it. Do not restart launchd.
LAUNCHER="${HOME}/bin/launch-financial-bridge.sh"
if [[ -L "$LAUNCHER" ]]; then
  live_dir="${LAUNCHER:A:h}"
  old="${live_dir}/open-bridge-window.sh"
  if [[ -f "$old" && "$old" != "${SCRIPT_DIR}/open-bridge-window.sh" ]] && "$NODE" "$PLAN" legacy-chrome-opener "$old"; then
    cp "$SCRIPT_DIR/open-bridge-window.sh" "$old"
    chmod +x "$old"
    print "Replaced ${old}"
    print "The login launcher now opens Financial Bridge.app instead of the everyday browser."
  fi
fi

print "Installed ${DEST}"
print "Origin ${ORIGIN}"
print "Icon ${ICON}"
print "Click Financial Bridge in the Dock or Applications. A second click closes that window and opens a fresh fullscreen one."
