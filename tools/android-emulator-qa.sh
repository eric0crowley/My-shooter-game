#!/usr/bin/env bash
# Disposable CI virtual device only. Never installs on a developer's attached phone.
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true ]] || { echo "CI runner only"; exit 1; }
: "${ANDROID_HOME:?Android SDK required}"
image='system-images;android-35;google_apis;x86_64'
sdkmanager --install emulator "$image"
export ANDROID_AVD_HOME="$(mktemp -d)"
export ANDROID_SERIAL=emulator-5554
adb start-server
if adb devices | grep -q '^emulator-5554'; then exit 1; fi
echo no | avdmanager create avd -n gameQA -k "$image" --device pixel_5
"$ANDROID_HOME/emulator/emulator" -avd gameQA -port 5554 -no-window -no-audio -no-snapshot -no-boot-anim -gpu swiftshader_indirect -cores 2 -memory 3072 > /tmp/game-emulator.log 2>&1 &
pid=$!
trap 'kill "$pid" 2>/dev/null || true' EXIT
for _ in {1..120}; do
  if ! kill -0 "$pid"; then tail -50 /tmp/game-emulator.log; exit 1; fi
  if [[ $(adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r') == 1 ]]; then break; fi
  sleep 2
done
[[ $(adb shell getprop sys.boot_completed | tr -d '\r') == 1 ]]
adb shell input keyevent 82
cd android
./gradlew --no-daemon connectedDebugAndroidTest --console=plain || {
  adb logcat -d -t 150 -s TestRunner AndroidRuntime chromium Capacitor/Console
  exit 1
}
