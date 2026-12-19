#!/usr/bin/env bash
# Disposable CI virtual device only. Never installs on a developer's attached phone.
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true ]] || { echo "CI runner only"; exit 1; }
: "${ANDROID_HOME:?Android SDK required}"
image='system-images;android-35;default;x86_64'
# Avoid installing a second Google services stack for a WebView-only test.
# Surface failures in check annotations even when runner logs are unavailable.
report_failure() {
  local status=$?
  set +e # retain the original exit status even when collecting a failed child
  if (( status != 0 )); then
    echo "::error::Android QA failed during $stage; free disk: $(df -h . | tail -1 | awk '{print $4}')"
    if [[ $stage == instrumentation ]]; then
      if ! kill -0 "$pid" 2>/dev/null; then
        wait "$pid"; exit_status=$?
        echo "::error::Emulator exited during instrumentation (status $exit_status)"
        if [[ -r /sys/fs/cgroup/memory.events ]]; then
          echo "::error::Runner memory events: $(tr '\n' ' ' </sys/fs/cgroup/memory.events)"
        fi
        sudo -n dmesg 2>/dev/null | grep -Ei 'out of memory|killed process|segfault' | tail -3 | sed 's/^/::error::/' || true
        tail -4 /tmp/game-emulator.log | sed 's/^/::error::/' || true
      fi
      # Keep the first cause and last WebView state ahead of repetitive stack frames.
      grep -Em1 'AssertionError|TimeoutException|Exception:|Error:' /tmp/game-gradle.log | cut -c1-450 | sed 's/^/::error::/' || true
      # Only emit stage names and elapsed times, never arbitrary console content.
      grep -Eo 'ROF_BOOT [a-z0-9-]+ [0-9]+' /tmp/game-runtime.log | tail -5 | sed 's/^/::notice::/' || true
      grep 'GameQA'  /tmp/game-runtime.log | tail -2 | cut -c1-450 | sed 's/^/::error::/' || true
      grep -E 'FATAL EXCEPTION|Fatal signal|OutOfMemory|ANR in' /tmp/game-runtime.log | tail -2 | sed 's/^/::error::/' || true
      timeout 10s adb logcat -d -s GameQA:I AndroidRuntime:E TestRunner:E chromium:E | tail -6 | while read -r line; do
        echo "::error::${line:0:350}"
      done || true
    fi
    if [[ -s /tmp/game-gradle.log ]]; then
      grep -E 'error:|FAILED|Exception|AssertionError|^> [^TC]|FAILURES|INSTRUMENTATION_FAILED' /tmp/game-gradle.log | head -8 | while read -r line; do echo "::error::${line:0:350}"; done || true
    fi
  fi
  if [[ -n ${logpid:-} ]]; then kill "$logpid" 2>/dev/null || true; fi
  if [[ -n ${pid:-} ]]; then kill "$pid" 2>/dev/null || true; fi
}
trap report_failure EXIT
stage=test-build
(cd android && ./gradlew --max-workers=2 :app:assembleDebugAndroidTest --console=plain) 2>&1 | tee /tmp/game-gradle.log
(cd android && ./gradlew --stop)
stage=install
sudo apt-get update -qq
sudo apt-get install -y libpulse0 libxkbcommon-x11-0 libxcb-cursor0 libnss3
sdkmanager --install emulator "$image"
export ANDROID_SERIAL=emulator-5554
adb start-server
if adb devices | grep -q '^emulator-5554'; then exit 1; fi
stage=create
avdmanager create avd -n gameQA -k "$image" --device pixel_5 --force <<< no
# Resolve the actual metadata location across SDK tools using different HOME defaults.
ini=$(find "$HOME" "${RUNNER_TEMP:-/tmp}" -name gameQA.ini -print -quit 2>/dev/null || true)
[[ -f "$ini" ]] || { echo "::error::No gameQA.ini after avdmanager create"; exit 1; }
export ANDROID_AVD_HOME="${ini%/*}"
"$ANDROID_HOME/emulator/emulator" -list-avds | grep -Fx gameQA
"$ANDROID_HOME/emulator/emulator" -avd gameQA -port 5554 -no-window -no-audio -no-snapshot -no-boot-anim -gpu software -cores 4 -memory 2048 -partition-size 2048 > /tmp/game-emulator.log 2>&1 &
pid=$!
stage=boot
echo "::notice::Detected emulator metadata and started process"
deadline=$((SECONDS + 210))
while (( SECONDS < deadline )); do
  if ! kill -0 "$pid"; then tail -6 /tmp/game-emulator.log | sed "s/^/::error::/"; exit 1; fi
  if [[ $(timeout 8s adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r') == 1 ]]; then break; fi
  sleep 2
done
[[ $(timeout 8s adb shell getprop sys.boot_completed | tr -d '\r') == 1 ]]
stage=unlock
echo "::notice::Android boot complete"
# sys.boot_completed can precede readiness of window/input services on CI.
# Retry idempotent requests, not a menu key that can toggle twice.
window_command() {
  stage="window-$1"
  for _ in {1..3}; do
    if timeout 20s adb shell wm "$@"; then return 0; fi
    sleep 2
  done
  return 1
}
window_command size 540x960
window_command density 180
window_command dismiss-keyguard
stage=install-app
cd android/app/build/outputs/apk
timeout 90s adb install -r -t debug/app-debug.apk
stage=install-test
timeout 45s adb install -r -t androidTest/debug/app-debug-androidTest.apk
stage=instrumentation
# Stream off-device: an emulator crash destroys its in-memory log buffer.
adb logcat -v threadtime GameQA:I AndroidRuntime:E TestRunner:I ActivityManager:W libc:F Capacitor/Console:I chromium:I '*:S' >/tmp/game-runtime.log 2>&1 &
logpid=$!
echo "::notice::Starting packaged WebView test"
# am instrument can exit zero for a failed test. Require the JUnit success footer.
timeout 320s adb shell am instrument -w -e class com.rageoffight.game.GameBootTest \
  com.rageoffight.game.test/androidx.test.runner.AndroidJUnitRunner 2>&1 | tee /tmp/game-gradle.log
grep -Eq '^OK \(1 test\)' /tmp/game-gradle.log || {
  echo "Instrumentation did not report success"
  exit 1
}
