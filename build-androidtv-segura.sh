#!/usr/bin/env bash
# Build do Lil Hub ANDROID TV SEGURA: edicao especifica pra
# Android TV com scanner de seguranca alertando sobre trafego
# sem criptografia. Pacote proprio (.androidtv), cleartext
# desligado + NetGuard forcando HTTPS fora da rede local.
# NAO substitui a versao TV normal (build.sh).
# Saida: build/LilHub-AndroidTV-Segura.apk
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

export JAVA_HOME="${JAVA_HOME:-$HOME/workspace/hy320-remote/toolchain/jdk-17.0.21.1+2}"
export PATH="$JAVA_HOME/bin:$PATH"
SDK="$HOME/Android/Sdk"
BT="$SDK/build-tools/35.0.0"
AJ="$SDK/platforms/android-30/android.jar"

VERSION_CODE=$(grep -oP 'android:versionCode="\K[0-9]+' AndroidManifest-androidtv-segura.xml)
VERSION_NAME=$(grep -oP 'android:versionName="\K[^"]+' AndroidManifest-androidtv-segura.xml)
echo "Lil Hub Android TV Segura v$VERSION_NAME (versionCode $VERSION_CODE)"
rm -rf build && mkdir -p build/gen build/classes build/dex

# Edicao segura: NetGuard ligado (HTTPS fora da rede local).
mkdir -p build/gen/com/lilgoat/jammifytv
cat > build/gen/com/lilgoat/jammifytv/Edition.java <<'EOF'
package com.lilgoat.jammifytv;
/** Gerado pelo build: edicao Android TV Segura. */
final class Edition { static final boolean SECURE_ONLY = true; }
EOF

# Fonte da atualizacao dentro do app (item 13). Producao por
# padrao; LILHUB_UPDATE_URL so existe para build de TESTE local
# (prova sem publicar). Build final roda sem a variavel e
# aponta para producao.
UPDATE_URL="${LILHUB_UPDATE_URL:-https://api.github.com/repos/robyy2k/lil-hub/releases/latest}"
cat > build/gen/com/lilgoat/jammifytv/UpdateEndpoint.java <<EOF2
package com.lilgoat.jammifytv;
/** Gerado pelo build: fonte da versao mais recente. */
final class UpdateEndpoint {
    static final String LATEST_URL = "$UPDATE_URL";
}
EOF2

"$BT/aapt2" compile --dir res -o build/res.zip
"$BT/aapt2" link -o build/base.apk -I "$AJ" --manifest AndroidManifest-androidtv-segura.xml \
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
# Assinatura propria (opcional, tools/signing): so usa se o dono
# definir LILHUB_KEYSTORE + LILHUB_KEY_ALIAS (+ senhas por env
# LILHUB_KS_PASS/LILHUB_KEY_PASS). Sem isso, mantem a assinatura
# atual para update por cima nao quebrar.
if [ -n "${LILHUB_KEYSTORE:-}" ] && [ -f "$LILHUB_KEYSTORE" ]; then
  echo "Assinando com keystore propria: $LILHUB_KEYSTORE"
  "$BT/apksigner" sign --ks "$LILHUB_KEYSTORE" \
    --ks-key-alias "${LILHUB_KEY_ALIAS:-lilhub}" \
    --ks-pass "env:LILHUB_KS_PASS" --key-pass "env:LILHUB_KEY_PASS" \
    --out build/LilHub-AndroidTV-Segura.apk build/aligned.apk
else
  "$BT/apksigner" sign --key "$KEYS/platform.pk8" --cert "$KEYS/platform.x509.pem" \
    --out build/LilHub-AndroidTV-Segura.apk build/aligned.apk
fi
"$BT/apksigner" verify --print-certs build/LilHub-AndroidTV-Segura.apk
"$BT/aapt2" dump badging build/LilHub-AndroidTV-Segura.apk
ls -l build/LilHub-AndroidTV-Segura.apk
echo BUILD-OK
