#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MOBILE_DIR="$ROOT_DIR/mobile"
ANDROID_DIR="$MOBILE_DIR/android"

MODE="${1:-both}" # debug | release | both

case "$MODE" in
  debug)
    GRADLE_TASKS=("assembleDebug")
    ;;
  release)
    GRADLE_TASKS=("assembleRelease")
    ;;
  both|all)
    GRADLE_TASKS=("assembleDebug" "assembleRelease")
    ;;
  *)
    echo "Usage: $0 [debug|release|both]"
    exit 1
    ;;
esac

# Ensure Node 22+ compatibility shim if running on Node 20 (Expo SDK 58 / Metro uses Promise.withResolvers)
NODE_MAJOR="$(node -p "process.versions.node.split('.')[0]")"
SHIM_FILE=""
cleanup() {
  if [[ -n "$SHIM_FILE" && -f "$SHIM_FILE" ]]; then
    rm -f "$SHIM_FILE"
  fi
}
trap cleanup EXIT

if [[ "$NODE_MAJOR" -lt 22 ]]; then
  SHIM_FILE="$(mktemp /tmp/rn-node20-shim.XXXXXX.js)"
  cat <<'EOF' > "$SHIM_FILE"
if (!Promise.withResolvers) {
  Promise.withResolvers = function () {
    let resolve, reject;
    const promise = new Promise((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return { promise, resolve, reject };
  };
}
EOF
  export NODE_OPTIONS="${NODE_OPTIONS:-} --require $SHIM_FILE"
  echo "[info] Node v$(node -v) detected (< 22); applied Promise.withResolvers shim."
fi

if [[ ! -d "$ANDROID_DIR" ]]; then
  echo "=== Generating mobile/android via Expo prebuild ==="
  (cd "$MOBILE_DIR" && npx expo prebuild --platform android --no-install)
fi

if [[ ! -f "$ANDROID_DIR/local.properties" && -f "$ROOT_DIR/android/local.properties" ]]; then
  cp "$ROOT_DIR/android/local.properties" "$ANDROID_DIR/local.properties"
fi

echo "=== Building ROTA React Native Android APK ($MODE) ==="
"$ANDROID_DIR/gradlew" -p "$ANDROID_DIR" "${GRADLE_TASKS[@]}"

echo ""
echo "=== Build Complete ==="
if [[ "$MODE" == "debug" || "$MODE" == "both" || "$MODE" == "all" ]]; then
  echo "Debug APK:"
  ls -lh "$ANDROID_DIR/app/build/outputs/apk/debug/"*.apk 2>/dev/null || true
fi
if [[ "$MODE" == "release" || "$MODE" == "both" || "$MODE" == "all" ]]; then
  echo "Release APK:"
  ls -lh "$ANDROID_DIR/app/build/outputs/apk/release/"*.apk 2>/dev/null || true
fi
