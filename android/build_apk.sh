#!/usr/bin/env bash
# 构建「局域联机信令」Android APK（不依赖 Gradle / AndroidX；需要 JDK 17+ 与 Android SDK platform 34 / build-tools 34.0.0）
# 用法：bash android/build_apk.sh
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd -W 2>/dev/null || pwd)"
ANDROID_DIR="$ROOT/android"
APP="$ANDROID_DIR/app"
BUILD="$ANDROID_DIR/build"
DIST="$ANDROID_DIR/dist"
SDK="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-$LOCALAPPDATA/Android/Sdk}}"
BT="${BUILD_TOOLS:-$SDK/build-tools/34.0.0}"
PLATFORM="${PLATFORM_JAR:-$SDK/platforms/android-34/android.jar}"
ZXING="$ANDROID_DIR/libs/zxing-core-3.5.3.jar"

if [ ! -f "$PLATFORM" ]; then echo "找不到 android.jar：$PLATFORM（请设置 ANDROID_HOME 或安装 platform 34）"; exit 1; fi
if [ ! -f "$BT/aapt2.exe" ] && [ ! -x "$BT/aapt2" ]; then echo "找不到 build-tools 34.0.0：$BT"; exit 1; fi
if [ ! -f "$ZXING" ]; then echo "缺少 $ZXING"; exit 1; fi

AAPT2="$BT/aapt2.exe"; [ -x "$AAPT2" ] || AAPT2="$BT/aapt2"
ZIPALIGN="$BT/zipalign.exe"; [ -x "$ZIPALIGN" ] || ZIPALIGN="$BT/zipalign"
APKSIGNER_JAR="$BT/lib/apksigner.jar"
D8_JAR="$BT/lib/d8.jar"

rm -rf "$BUILD"; mkdir -p "$BUILD/res" "$BUILD/gen" "$BUILD/classes" "$BUILD/dex" "$DIST" "$APP/assets"
cp "$ROOT/tools/lan_webrtc_lab.html" "$APP/assets/lab.html"
echo "[1/7] 页面已同步到 assets/lab.html ($(wc -c < "$APP/assets/lab.html") bytes)"

echo "[2/7] aapt2 compile / link"
"$AAPT2" compile --dir "$APP/res" -o "$BUILD/res.zip"
"$AAPT2" link -o "$BUILD/base.apk" -I "$PLATFORM" --manifest "$APP/AndroidManifest.xml" \
  -A "$APP/assets" --java "$BUILD/gen" --min-sdk-version 24 --target-sdk-version 33 \
  --version-code 1 --version-name 1.0.0 "$BUILD/res.zip"

echo "[3/7] javac"
SRCS=$(find "$APP/src" "$BUILD/gen" -name '*.java' | tr '\n' ' ')
javac --release 8 -Xlint:-options -encoding UTF-8 -classpath "$PLATFORM;$ZXING" -d "$BUILD/classes" $SRCS

echo "[4/7] d8 (dex)"
CLASSES=$(find "$BUILD/classes" -name '*.class' | tr '\n' ' ')
java -classpath "$D8_JAR" com.android.tools.r8.D8 --release --min-api 24 --lib "$PLATFORM" --output "$BUILD/dex" $CLASSES "$ZXING"

echo "[5/7] 打包 classes.dex"
python - "$BUILD/base.apk" "$BUILD/dex/classes.dex" <<'PY'
import sys, zipfile
apk, dex = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(apk, 'a', zipfile.ZIP_DEFLATED) as z:
    z.write(dex, 'classes.dex')
print('  entries:', len(zipfile.ZipFile(apk).namelist()))
PY

echo "[6/7] zipalign + 签名"
"$ZIPALIGN" -f -p 4 "$BUILD/base.apk" "$BUILD/aligned.apk"
KS="$ANDROID_DIR/debug.keystore"
if [ ! -f "$KS" ]; then
  keytool -genkeypair -keystore "$KS" -storepass android -keypass android -alias androiddebugkey \
    -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=Android Debug,O=Android,C=US" >/dev/null 2>&1
fi
OUT="$DIST/LanSignal-v1.0.0.apk"
java -jar "$APKSIGNER_JAR" sign --ks "$KS" --ks-pass pass:android --key-pass pass:android --ks-key-alias androiddebugkey --out "$OUT" "$BUILD/aligned.apk"
java -jar "$APKSIGNER_JAR" verify --verbose "$OUT" | head -6

echo "[7/7] 校验"
"$AAPT2" dump badging "$OUT" | grep -E "^package:|^application-label|^launchable-activity|uses-permission" | head -12
ls -la "$OUT"
cp "$OUT" "$ANDROID_DIR/LanSignal.apk"
echo "完成：$OUT"
