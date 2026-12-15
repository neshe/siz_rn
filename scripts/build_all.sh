#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

echo "=== 1. Building .NET 10 Oracle REST API ==="
dotnet build "$ROOT_DIR/backend/InfoTrack.Api/InfoTrack.Api.csproj" -c Release

echo ""
echo "=== 2. Building SİZ Android Debug & Hardened Release APKs ==="
"$ROOT_DIR/android/gradlew" -p "$ROOT_DIR/android" assembleDebug assembleRelease

echo ""
echo "=== Build Complete ==="
echo "Debug APK:"
ls -lh "$ROOT_DIR/android/app/build/outputs/apk/debug/"*.apk
echo "Hardened Release APK:"
ls -lh "$ROOT_DIR/android/app/build/outputs/apk/release/"*.apk
