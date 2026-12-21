#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
ANDROID_DIR="$ROOT/android"
JAVA_HOME_DIR="$(find "$ANDROID_DIR/.jdk" -type d -path "*/Contents/Home" | head -n 1)"

if [[ -z "${JAVA_HOME_DIR}" ]]; then
  echo "JDK not found under android/.jdk. See android/README.md"
  exit 1
fi

export JAVA_HOME="$JAVA_HOME_DIR"
export ANDROID_HOME="$ANDROID_DIR/.android-sdk"
export ANDROID_SDK_ROOT="$ANDROID_HOME"
export PATH="$JAVA_HOME/bin:$PATH"

if [[ ! -f "$ANDROID_DIR/.secrets/keystore.env" ]]; then
  echo "Missing $ANDROID_DIR/.secrets/keystore.env"
  exit 1
fi

# shellcheck disable=SC1091
set -a
source "$ANDROID_DIR/.secrets/keystore.env"
set +a

printf 'sdk.dir=%s\n' "$ANDROID_HOME" > "$ANDROID_DIR/local.properties"

cd "$ANDROID_DIR"
chmod +x ./gradlew
export GRADLE_USER_HOME="$ANDROID_DIR/.gradle-user"
./gradlew assembleRelease bundleRelease --no-daemon

mkdir -p "$ANDROID_DIR/dist"
cp -f "$ANDROID_DIR/app/build/outputs/apk/release/app-release.apk" "$ANDROID_DIR/dist/DukaanKhata.apk"
cp -f "$ANDROID_DIR/app/build/outputs/bundle/release/app-release.aab" "$ANDROID_DIR/dist/DukaanKhata.aab"
echo "APK: $ANDROID_DIR/dist/DukaanKhata.apk"
echo "AAB: $ANDROID_DIR/dist/DukaanKhata.aab"
