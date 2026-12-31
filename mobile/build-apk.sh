#!/usr/bin/env bash
set -euo pipefail

# Usage:
#   ./build-apk.sh test     -> loads mobile/.env.test and builds release APK
#   ./build-apk.sh release  -> loads mobile/.env.production and builds release APK
MODE="${1:-test}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

if [[ "$MODE" == "release" || "$MODE" == "prod" || "$MODE" == "production" ]]; then
  ENV_FILE="$SCRIPT_DIR/.env.production"
else
  ENV_FILE="$SCRIPT_DIR/.env.test"
fi

if [[ ! -f "$ENV_FILE" ]]; then
  echo "Error: Env file not found: $ENV_FILE" >&2
  exit 1
fi

echo "Loading environment from: $ENV_FILE"
set -a
# shellcheck disable=SC1090
source "$ENV_FILE"
set +a

echo "  EXPO_PUBLIC_AUTH_ENABLED=$EXPO_PUBLIC_AUTH_ENABLED"
echo "  EXPO_PUBLIC_API_URL=$EXPO_PUBLIC_API_URL"
echo "  EXPO_PUBLIC_AUTH_URL=$EXPO_PUBLIC_AUTH_URL"

cd "$SCRIPT_DIR/android"
./gradlew assembleRelease

echo "Built APK:"
ls -lh "$SCRIPT_DIR/android/app/build/outputs/apk/release/"*.apk
