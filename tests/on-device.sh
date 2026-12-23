#!/usr/bin/env bash
# The packaged APK on a real Android, started over a version 1 ledger.
#
#   tests/on-device.sh bonded-store.apk shots/
#
# Needs a device adb can be root on, which CI's emulators are.
set -euo pipefail
APK=$1; SHOTS=$2; PKG=com.bondedstore; HOME_DIR=/data/data/$PKG; DATA=$HOME_DIR/files/data
mkdir -p "$SHOTS"
fail() { echo "::error::$*"; adb exec-out screencap -p > "$SHOTS/failed.png" || true; adb logcat -d | grep -iE "chromium|bondedstore|AndroidRuntime" | tail -40; exit 1; }
start() { adb shell am start -W -n $PKG/.MainActivity > /dev/null; }
# try <seconds> <command…>: wait for something to become true
try() { local n=$1; shift; for _ in $(seq "$n"); do if "$@" > /dev/null 2>&1; then return 0; fi; sleep 1; done; return 1; }
ledger_has() { adb shell cat $DATA/state.json | grep -q "$1"; }
on_top() { adb shell dumpsys activity activities | grep -E "mResumedActivity|ResumedActivity:" | grep -q $PKG; }

adb root > /dev/null; adb wait-for-device; sleep 2
echo "Android $(adb shell getprop ro.build.version.release | tr -d '\r'), WebView $(adb shell dumpsys package com.android.webview com.google.android.webview | grep -m1 versionName || echo unknown)"
adb install -r "$APK" > /dev/null

echo "- puts a version 1 ledger where version 1 kept it"
OWNER=$(adb shell stat -c %u $HOME_DIR | tr -d '\r')
adb shell mkdir -p $DATA
adb push tests/fixtures/ledger-v1.json $DATA/state.json > /dev/null
adb shell chown -R "$OWNER:$OWNER" $HOME_DIR/files
adb shell restorecon -R $HOME_DIR/files
adb logcat -c

echo "- opens it, and writes it back as version 2"
start
try 60 ledger_has '"v":2' || fail "The page never wrote the ledger. It did not start, or could not reach the bridge."
adb shell cat $DATA/state.json | node -e '
  const now = JSON.parse(require("fs").readFileSync(0, "utf8")), was = require("./tests/fixtures/ledger-v1.json");
  for (const k of ["people", "items", "sales", "months"]) require("assert").deepStrictEqual(now[k], was[k], k);' || fail "The ledger changed on the way through."

echo "- kept a copy of the version 1 file"
adb shell "cat $DATA/backups/*.json" | grep -q '"v":1' || fail "No copy of the version 1 ledger."

echo "- looks right (see the screenshots)"
sleep 3; adb exec-out screencap -p > "$SHOTS/1-sell.png"
read -r W H <<< "$(adb shell wm size | tail -1 | tr -d '\r' | sed 's/.*: //; s/x/ /')"
D=$(adb shell wm density | tail -1 | tr -dc 0-9)
Y=$(( H - (48 + 30) * D / 160 ))                    # the middle of the tab bar, above the system's own
for tab in "3 2-stock" "5 3-people" "7 4-month"; do set -- $tab
  adb shell input tap $(( W * $1 / 8 )) $Y; sleep 1; adb exec-out screencap -p > "$SHOTS/$2.png"
done
if adb logcat -d | grep -i chromium | grep -E "Uncaught|SyntaxError|Refused to"; then fail "The page reported an error."; fi

echo "- back goes to Sell, then leaves"
on_top || fail "The app is not in front."
adb shell input keyevent KEYCODE_BACK; sleep 2; on_top || fail "Back from Month should go to Sell, not leave."
adb exec-out screencap -p > "$SHOTS/5-back.png"
adb shell input keyevent KEYCODE_BACK
gone() { ! on_top; }
try 10 gone || fail "Back from Sell should leave the app."

echo "- starts again with the same ledger"
start; sleep 4; on_top || fail "It did not start a second time."
ledger_has '"MT EXAMPLE"' || fail "The ledger was lost on restart."
echo "All good."
