#!/usr/bin/env bash
# Build do Lil Hub. aapt2 + javac + d8 + zipalign + apksigner.
# Assinatura: chave AOSP publica (sideload; nao e chave de loja). Saída: build/LilHub-celular.apk
set -euo pipefail
cd "$(dirname "$0")"

# Dependências runtime do media3 1.4.1 (POM oficial): sem elas o player
# crasha com NoClassDefFoundError (ex.: androidx.collection.CircularIntArray
# no AsynchronousMediaCodecCallback ao abrir filme/música). Baixa do Google
# Maven se faltar em libs/x/<nome>/classes.jar (glob entra no javac e no d8).
fetch_lib() { # nome url tipo(jar|aar)
  [ -f "libs/x/$1/classes.jar" ] && return 0
  echo "Baixando dependência $1..."
  mkdir -p "libs/x/$1" build-tmp
  curl -sfL --retry 5 -o "build-tmp/$1.$3" "$2"
  if [ "$3" = aar ]; then unzip -o -q "build-tmp/$1.aar" classes.jar -d "libs/x/$1";
  else cp "build-tmp/$1.jar" "libs/x/$1/classes.jar"; fi
  rm -rf build-tmp
}
GM=https://dl.google.com/dl/android/maven2
fetch_lib collection          $GM/androidx/collection/collection/1.2.0/collection-1.2.0.jar jar
fetch_lib androidx-annotation $GM/androidx/annotation/annotation/1.3.0/annotation-1.3.0.jar jar
fetch_lib annotation          $GM/androidx/annotation/annotation-experimental/1.3.1/annotation-experimental-1.3.1.aar aar
fetch_lib media3-common       $GM/androidx/media3/media3-common/1.4.1/media3-common-1.4.1.aar aar
fetch_lib media3-container    $GM/androidx/media3/media3-container/1.4.1/media3-container-1.4.1.aar aar
fetch_lib media3-datasource   $GM/androidx/media3/media3-datasource/1.4.1/media3-datasource-1.4.1.aar aar
fetch_lib media3-database     $GM/androidx/media3/media3-database/1.4.1/media3-database-1.4.1.aar aar
fetch_lib media3-decoder      $GM/androidx/media3/media3-decoder/1.4.1/media3-decoder-1.4.1.aar aar
fetch_lib media3-exoplayer    $GM/androidx/media3/media3-exoplayer/1.4.1/media3-exoplayer-1.4.1.aar aar
fetch_lib media3-exoplayer-hls $GM/androidx/media3/media3-exoplayer-hls/1.4.1/media3-exoplayer-hls-1.4.1.aar aar
fetch_lib media3-extractor    $GM/androidx/media3/media3-extractor/1.4.1/media3-extractor-1.4.1.aar aar
fetch_lib core                $GM/androidx/core/core/1.8.0/core-1.8.0.aar aar
fetch_lib exifinterface       $GM/androidx/exifinterface/exifinterface/1.3.6/exifinterface-1.3.6.aar aar
fetch_lib versionedparcelable $GM/androidx/versionedparcelable/versionedparcelable/1.1.1/versionedparcelable-1.1.1.aar aar
fetch_lib lifecycle-common    $GM/androidx/lifecycle/lifecycle-common/2.5.1/lifecycle-common-2.5.1.jar jar
fetch_lib checkerframework-qual https://repo1.maven.org/maven2/org/checkerframework/checker-qual/3.33.0/checker-qual-3.33.0.jar jar
fetch_lib zxing-core          https://repo1.maven.org/maven2/com/google/zxing/core/3.5.3/core-3.5.3.jar jar
fetch_lib concurrent-futures  $GM/androidx/concurrent/concurrent-futures/1.1.0/concurrent-futures-1.1.0.jar jar

# Guava + transitivas (Maven Central)
fetch_jar() { [ -f "libs/$1" ] && return 0; echo "Baixando $1..."; mkdir -p libs; curl -sfL --retry 5 -o "libs/$1" "$2"; }
fetch_jar guava.jar            https://repo1.maven.org/maven2/com/google/guava/guava/32.1.2-android/guava-32.1.2-android.jar
fetch_jar failureaccess.jar    https://repo1.maven.org/maven2/com/google/guava/failureaccess/1.0.2/failureaccess-1.0.2.jar
fetch_jar listenablefuture.jar https://repo1.maven.org/maven2/com/google/guava/listenablefuture/9999.0-empty-to-avoid-conflict-with-guava/listenablefuture-9999.0-empty-to-avoid-conflict-with-guava.jar

# Binarios versionados em base64 (repo so texto): decodifica se faltarem
decode_b64() { [ -f "$1" ] && return 0; mkdir -p "$(dirname "$1")"; base64 -d "$1.b64" > "$1"; }
decode_b64 res/drawable-nodpi/icon.png
decode_b64 res/drawable-nodpi/banner.png
decode_b64 res/drawable-nodpi/ic_launcher_foreground.png
decode_b64 res/drawable-nodpi/ic_launcher_background.png
decode_b64 res/mipmap-mdpi/ic_launcher.png
decode_b64 res/mipmap-hdpi/ic_launcher.png
decode_b64 res/mipmap-xhdpi/ic_launcher.png
decode_b64 res/mipmap-xxhdpi/ic_launcher.png
decode_b64 res/mipmap-xxxhdpi/ic_launcher.png
decode_b64 libs/ffmpeg/arm64-v8a/libffmpegJNI.so
decode_b64 libs/ffmpeg/armeabi-v7a/libffmpegJNI.so

[ -n "${JAVA_HOME:-}" ] && export PATH="$JAVA_HOME/bin:$PATH"
SDK="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-$HOME/Android/Sdk}}"
BT="$SDK/build-tools/35.0.0"
AJ="$SDK/platforms/android-30/android.jar"

VERSION_CODE=$(grep -oP 'android:versionCode="\K[0-9]+' AndroidManifest-phone.xml)
VERSION_NAME=$(grep -oP 'android:versionName="\K[^"]+' AndroidManifest-phone.xml)
echo "Lil Hub CELULAR v$VERSION_NAME (versionCode $VERSION_CODE)"
rm -rf build && mkdir -p build/gen build/classes build/dex

"$BT/aapt2" compile --dir res -o build/res.zip
"$BT/aapt2" link -o build/base.apk -I "$AJ" --manifest AndroidManifest-phone.xml \
  --java build/gen --min-sdk-version 28 --target-sdk-version 30 \
  --version-code "$VERSION_CODE" --version-name "$VERSION_NAME" -A assets build/res.zip

javac -encoding UTF-8 -source 8 -target 8 -bootclasspath "$AJ" -classpath "$BT/core-lambda-stubs.jar:libs/guava.jar:$(echo libs/x/*/classes.jar | tr ' ' ':')" \
  -Xlint:-options \
  -d build/classes $(find src build/gen third_party/media3-ffmpeg-decoder/java -name '*.java')

"$BT/d8" --release --min-api 28 --lib "$AJ" --output build/dex $(find build/classes -name '*.class') libs/x/*/classes.jar libs/guava.jar libs/failureaccess.jar libs/listenablefuture.jar

python3 - <<'EOF'
import shutil, zipfile
shutil.copy('build/base.apk', 'build/unsigned.apk')
with zipfile.ZipFile('build/unsigned.apk', 'a', zipfile.ZIP_DEFLATED) as z:
    z.write('build/dex/classes.dex', 'classes.dex')
    for abi in ('arm64-v8a', 'armeabi-v7a'):
        z.write(f'libs/ffmpeg/{abi}/libffmpegJNI.so',
                f'lib/{abi}/libffmpegJNI.so', compress_type=zipfile.ZIP_STORED)
EOF

KEYS="$HOME/android-keys"
if [ ! -f "$KEYS/platform.pk8" ] || [ ! -f "$KEYS/platform.x509.pem" ]; then
  mkdir -p build/keys
  for f in platform.pk8 platform.x509.pem; do
    curl -sL "https://android.googlesource.com/platform/build/+/refs/heads/master/target/product/security/$f?format=TEXT" \
      | base64 -d > "build/keys/$f"
  done
  KEYS="build/keys"
fi

"$BT/zipalign" -p -f 4 build/unsigned.apk build/aligned.apk
# Assinatura propria (opcional): so usa se voce definir
# LILHUB_KEYSTORE + LILHUB_KEY_ALIAS (+ senhas por env
# LILHUB_KS_PASS/LILHUB_KEY_PASS). Sem isso, assina com a chave
# AOSP publica (sideload), igual as releases oficiais.
if [ -n "${LILHUB_KEYSTORE:-}" ] && [ -f "$LILHUB_KEYSTORE" ]; then
  echo "Assinando com keystore propria: $LILHUB_KEYSTORE"
  "$BT/apksigner" sign --ks "$LILHUB_KEYSTORE" \
    --ks-key-alias "${LILHUB_KEY_ALIAS:-lilhub}" \
    --ks-pass "env:LILHUB_KS_PASS" --key-pass "env:LILHUB_KEY_PASS" \
    --out build/LilHub-celular.apk build/aligned.apk
else
  "$BT/apksigner" sign --key "$KEYS/platform.pk8" --cert "$KEYS/platform.x509.pem" \
    --out build/LilHub-celular.apk build/aligned.apk
fi
"$BT/apksigner" verify --print-certs build/LilHub-celular.apk
"$BT/aapt2" dump badging build/LilHub-celular.apk
ls -l build/LilHub-celular.apk
echo BUILD-OK
