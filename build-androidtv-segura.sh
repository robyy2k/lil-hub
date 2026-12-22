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
# Checksum pinado do classes.jar de cada lib (o conteudo que
# entra no APK). Lib baixada ou ja presente que nao bater
# para o build: nada de codigo trocado em silencio. Ao
# atualizar versao de lib, atualizar o hash da linha dela.
lib_sha_ok() { # nome sha256-esperado
  [ -f "libs/x/$1/classes.jar" ] || return 1
  [ "$(sha256sum "libs/x/$1/classes.jar" | cut -d' ' -f1)" = "$2" ]
}
fetch_lib() { # nome url tipo(jar|aar) sha256-do-classes.jar
  lib_sha_ok "$1" "$4" && return 0
  echo "Baixando dependência $1..."
  mkdir -p "libs/x/$1" build-tmp
  curl -sfL --retry 5 -o "build-tmp/$1.$3" "$2"
  if [ "$3" = aar ]; then unzip -o -q "build-tmp/$1.aar" classes.jar -d "libs/x/$1";
  else cp "build-tmp/$1.jar" "libs/x/$1/classes.jar"; fi
  rm -rf build-tmp
  if ! lib_sha_ok "$1" "$4"; then
    echo "ERRO: checksum da lib $1 nao bate com o pinado." >&2
    rm -f "libs/x/$1/classes.jar"
    exit 1
  fi
}
GM=https://dl.google.com/dl/android/maven2
fetch_lib collection          $GM/androidx/collection/collection/1.2.0/collection-1.2.0.jar jar 16d77e8c443fa55fe9a6074d00445d520ca5c9f913cefdbf4828356255214e42
fetch_lib androidx-annotation $GM/androidx/annotation/annotation/1.3.0/annotation-1.3.0.jar jar 97dc45afefe3a1e421da42b8b6e9f90491477c45fc6178203e3a5e8a05ee8553
fetch_lib annotation          $GM/androidx/annotation/annotation-experimental/1.3.1/annotation-experimental-1.3.1.aar aar ff935d769cc61ee5b6315767059bc31e33ca38edf80b609d9e1724258ceca746
fetch_lib media3-common       $GM/androidx/media3/media3-common/1.4.1/media3-common-1.4.1.aar aar 13315a8682668ede289517bf4695c5d4ede3d629e8a51ab729cf234bf14818b6
fetch_lib media3-container    $GM/androidx/media3/media3-container/1.4.1/media3-container-1.4.1.aar aar 62698653350ea2a2eb9eaebb2ab2e2c947bf268b26b9866e9734a1fea6b7c21d
fetch_lib media3-datasource   $GM/androidx/media3/media3-datasource/1.4.1/media3-datasource-1.4.1.aar aar 8d1ac9f735a523aaeef7152812d4f6880d749c43ed866e21b654a2898dd55d15
fetch_lib media3-database     $GM/androidx/media3/media3-database/1.4.1/media3-database-1.4.1.aar aar d4b0509ee93605d4d43da2d458e78bbf728f865dbcd00aa2a726f4daf91d5da2
fetch_lib media3-decoder      $GM/androidx/media3/media3-decoder/1.4.1/media3-decoder-1.4.1.aar aar aae6857b2268f2454da0bdb1668305b24025b673f7e1aa0e8b255961000c7bf0
fetch_lib media3-exoplayer    $GM/androidx/media3/media3-exoplayer/1.4.1/media3-exoplayer-1.4.1.aar aar ba531728d111e8ee5e47ba3104cd07d37b1346d84268b116d9fef01fdb12182e
fetch_lib media3-exoplayer-hls $GM/androidx/media3/media3-exoplayer-hls/1.4.1/media3-exoplayer-hls-1.4.1.aar aar 301415ace83f30e2e620f4b3ab5f55522e751b65923818f81e45ec9a50d64877
fetch_lib media3-extractor    $GM/androidx/media3/media3-extractor/1.4.1/media3-extractor-1.4.1.aar aar 5ee57381fd755fcc9c9d1e576c79490983f97390fd54a1d2f3cbb0fe3bf876bc
fetch_lib core                $GM/androidx/core/core/1.8.0/core-1.8.0.aar aar 104b4e98655c03dfc1a80fef663953a6fbe778c67c9a52a4bdda324537ab048d
fetch_lib exifinterface       $GM/androidx/exifinterface/exifinterface/1.3.6/exifinterface-1.3.6.aar aar 074b42b244b390d5f18dc5f75e5d154ee67fb0c5f9626ea06b805b2acf6e1da7
fetch_lib versionedparcelable $GM/androidx/versionedparcelable/versionedparcelable/1.1.1/versionedparcelable-1.1.1.aar aar 4733ce6afbb1c7941989ae581ca7bfc28925c0afc8f91c3e5f5f0500da6c9f83
fetch_lib lifecycle-common    $GM/androidx/lifecycle/lifecycle-common/2.5.1/lifecycle-common-2.5.1.jar jar 20ad1520f625cf455e6afd7290988306d3a9886efa993e0860fbabf4bb3f7bda
fetch_lib checkerframework-qual https://repo1.maven.org/maven2/org/checkerframework/checker-qual/3.33.0/checker-qual-3.33.0.jar jar e316255bbfcd9fe50d165314b85abb2b33cb2a66a93c491db648e498a82c2de1
fetch_lib zxing-core          https://repo1.maven.org/maven2/com/google/zxing/core/3.5.3/core-3.5.3.jar jar 8d8064c1636fdaef7189dd9055c7d59950a8940a12f2293956446ec3c109fd82
fetch_lib concurrent-futures  $GM/androidx/concurrent/concurrent-futures/1.1.0/concurrent-futures-1.1.0.jar jar 0ce067c514a0d1049d1bebdf709e344ed3266fe9744275682937cdcb13334e9e
fetch_lib credentials $GM/androidx/credentials/credentials/1.3.0/credentials-1.3.0.aar aar ad750026922afb34f432a47b715bb087caac39c01e65e7116876ea20491247e4
fetch_lib cred-psa $GM/androidx/credentials/credentials-play-services-auth/1.3.0/credentials-play-services-auth-1.3.0.aar aar ce96e8679b37d8f94c853df14ff16eea5c8a72c7acaaee9af95d2b4438bb6e44
fetch_lib googleid $GM/com/google/android/libraries/identity/googleid/googleid/1.1.1/googleid-1.1.1.aar aar d19d60e4028242161c9aefddd6e5b1f6c25378d0df306542bc0f2eedfbdc8c97
fetch_lib ps-auth $GM/com/google/android/gms/play-services-auth/21.1.1/play-services-auth-21.1.1.aar aar b8d023bad64ba3ecab8c95262ee58ba4e034b65fea06a3f5e7615ccfd017e16e
fetch_lib ps-fido $GM/com/google/android/gms/play-services-fido/21.0.0/play-services-fido-21.0.0.aar aar 4a1dbd0bbf3faf1f02a576e732bfc770b0df89125ca8d0067d12f7746da490f4
fetch_lib ps-basement $GM/com/google/android/gms/play-services-basement/18.3.0/play-services-basement-18.3.0.aar aar d528f182e0b26751dbb35b4ac9b291b9b8249ba84262d5aeb50ec58ab241618b
fetch_lib ps-base $GM/com/google/android/gms/play-services-base/18.3.0/play-services-base-18.3.0.aar aar 7fcfff9c7de6e5518c50c119706d1d2c01a7775ea2d2d9f3380b601b4580e35e
fetch_lib ps-tasks $GM/com/google/android/gms/play-services-tasks/18.1.0/play-services-tasks-18.1.0.aar aar a576259c11eb1bf437d3292c30c84b1e19d9fae008685046435d4d98dec28a12
fetch_lib ps-auth-base $GM/com/google/android/gms/play-services-auth-base/18.0.10/play-services-auth-base-18.0.10.aar aar 10f9ff295e20356af8d06e438375c0a89630fd977e62bfa36057059cf4566dbe
fetch_lib ps-auth-phone $GM/com/google/android/gms/play-services-auth-api-phone/18.0.2/play-services-auth-api-phone-18.0.2.aar aar ba96307e12cc83a49dd427864e7b4e18ed8b915f0a948e59b968be937b7604c1
fetch_lib kotlin-stdlib https://repo1.maven.org/maven2/org/jetbrains/kotlin/kotlin-stdlib/1.8.22/kotlin-stdlib-1.8.22.jar jar 03a5c3965cc37051128e64e46748e394b6bd4c97fa81c6de6fc72bfd44e3421b
fetch_lib coroutines-core https://repo1.maven.org/maven2/org/jetbrains/kotlinx/kotlinx-coroutines-core-jvm/1.7.3/kotlinx-coroutines-core-jvm-1.7.3.jar jar 1ab3acc38f3e7355c4f9d1ec62107a46fa73c899f3070d055e5d4373dfe67e12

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
# O atualizador do app so aceita https em host do GitHub;
# URL fora disso nunca atualizaria (recusa silenciosa no
# aparelho). Falha aqui, no build, com o motivo. Build de
# prova local continua possivel so com LILHUB_UPDATE_TEST=1
# explicito (nunca em build que vai pro aparelho/publico).
if [ "${LILHUB_UPDATE_TEST:-}" != "1" ]; then
  case "$UPDATE_URL" in
    https://api.github.com/*|https://github.com/*|\
    https://objects.githubusercontent.com/*|\
    https://release-assets.githubusercontent.com/*) ;;
    *)
      echo "ERRO: LILHUB_UPDATE_URL precisa ser https em" >&2
      echo "api.github.com, github.com, objects.githubusercontent.com" >&2
      echo "ou release-assets.githubusercontent.com." >&2
      echo "Prova local: LILHUB_UPDATE_TEST=1 (nao publicar esse APK)." >&2
      exit 1 ;;
  esac
fi
# Varredura de segredo antes de compilar: chave/token literal
# no codigo/assets. So nomes de arquivo no log, nunca o
# valor. Identificadores publicos (apiKey do Firebase,
# client id, chave publica do cliente web) nao casam aqui.
SECRET_HITS="$(grep -rlE \
  'BEGIN [A-Z ]*PRIVATE KEY|ghp_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{10,}|client_secret["'"'"' ]*[:=]["'"'"' ]*[A-Za-z0-9_./+-]{16,}|Bearer [A-Za-z0-9_./+-]{32,}' \
  src assets AndroidManifest.xml AndroidManifest-phone.xml \
  AndroidManifest-androidtv-segura.xml 2>/dev/null || true)"
if [ -n "$SECRET_HITS" ]; then
  echo "ERRO: possivel segredo literal nestes arquivos:" >&2
  echo "$SECRET_HITS" >&2
  exit 1
fi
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
    # d8 pode gerar classes2.dex+ (login Google estourou o
    # limite de metodos): TODOS os dex entram, senao classe
    # some do APK e crasha com NoClassDefFoundError.
    import glob, os
    for dex in sorted(glob.glob('build/dex/classes*.dex')):
        z.write(dex, os.path.basename(dex))
    for abi in ('arm64-v8a', 'armeabi-v7a'):
        z.write(f'libs/ffmpeg/{abi}/libffmpegJNI.so',
                f'lib/{abi}/libffmpegJNI.so', compress_type=zipfile.ZIP_STORED)
EOF

OUT_APK="build/LilHub-AndroidTV-Segura.apk"
SIGN_TMP="build/.signing-tmp.apk"
rm -f "$SIGN_TMP" "$OUT_APK"
"$BT/zipalign" -p -f 4 build/unsigned.apk build/aligned.apk
# Assinatura (tools/signing): intencao definida nunca cai em
# silencio. LILHUB_KEYSTORE definida com arquivo invalido ou
# senha ausente PARA o build. Sem ela, AOSP com aviso no log
# (pre-migracao). LILHUB_REQUIRE_OWN_SIGNING=1 (release/CI)
# exige keystore propria E fingerprint esperado configurado.
if [ -n "${LILHUB_REQUIRE_OWN_SIGNING:-}" ] \
   && [ "${LILHUB_REQUIRE_OWN_SIGNING:-}" != "1" ]; then
  echo "ERRO: LILHUB_REQUIRE_OWN_SIGNING so aceita o valor 1." >&2
  exit 1
fi
if [ "${LILHUB_REQUIRE_OWN_SIGNING:-}" = "1" ] \
   && [ -z "${LILHUB_KEYSTORE:-}" ]; then
  echo "ERRO: modo estrito (release) exige LILHUB_KEYSTORE." >&2
  exit 1
fi
if [ -n "${LILHUB_KEYSTORE:-}" ]; then
  [ -f "$LILHUB_KEYSTORE" ] || {
    echo "ERRO: LILHUB_KEYSTORE definida, mas o arquivo nao existe:" >&2
    echo "  $LILHUB_KEYSTORE" >&2
    echo "Nada foi assinado. Corrija o caminho ou desdefina a variavel." >&2
    exit 1; }
  [ -r "$LILHUB_KEYSTORE" ] || {
    echo "ERRO: keystore sem permissao de leitura: $LILHUB_KEYSTORE" >&2
    exit 1; }
  if [ -z "${LILHUB_KS_PASS:-}" ] || [ -z "${LILHUB_KEY_PASS:-}" ]; then
    echo "ERRO: defina LILHUB_KS_PASS e LILHUB_KEY_PASS (env)." >&2
    exit 1
  fi
  # Fingerprint esperado: env tem prioridade, senao o arquivo
  # pinado em tools/signing (publico, sem segredo). Sem chave
  # gerada ainda o arquivo so tem comentarios = nao configurado.
  EXPECTED_FP=""
  if [ -n "${LILHUB_EXPECTED_CERT_SHA256:-}" ]; then
    EXPECTED_FP=$(printf '%s' "$LILHUB_EXPECTED_CERT_SHA256" \
      | tr -d ': ' | tr 'A-F' 'a-f')
  elif [ -f tools/signing/expected-cert-sha256.txt ]; then
    EXPECTED_FP=$(grep -v '^#' \
      tools/signing/expected-cert-sha256.txt | tr -d ': ' \
      | grep -Eo '[0-9a-fA-F]{64}' | head -1 \
      | tr 'A-F' 'a-f' || true)
  fi
  if [ -n "$EXPECTED_FP" ] \
     && ! printf '%s' "$EXPECTED_FP" | grep -Eq '^[0-9a-f]{64}$'; then
    echo "ERRO: fingerprint esperado invalido (64 hex SHA-256)." >&2
    rm -f "$SIGN_TMP"; exit 1
  fi
  if [ -z "$EXPECTED_FP" ] && [ "${LILHUB_REQUIRE_OWN_SIGNING:-}" = "1" ]; then
    echo "ERRO: modo estrito exige fingerprint esperado" >&2
    echo "  (LILHUB_EXPECTED_CERT_SHA256 ou" >&2
    echo "   tools/signing/expected-cert-sha256.txt)." >&2
    exit 1
  fi
  echo "Assinando com keystore propria: $LILHUB_KEYSTORE"
  "$BT/apksigner" sign --ks "$LILHUB_KEYSTORE" \
    --ks-key-alias "${LILHUB_KEY_ALIAS:-lilhub}" \
    --ks-pass "env:LILHUB_KS_PASS" --key-pass "env:LILHUB_KEY_PASS" \
    --out "$SIGN_TMP" build/aligned.apk
  if [ -z "$EXPECTED_FP" ]; then
    if [ "${LILHUB_REQUIRE_OWN_SIGNING:-}" = "1" ]; then
      echo "ERRO: modo estrito exige fingerprint esperado" >&2
      echo "  (LILHUB_EXPECTED_CERT_SHA256 ou" >&2
      echo "   tools/signing/expected-cert-sha256.txt)." >&2
      rm -f "$SIGN_TMP"; exit 1
    fi
    echo "AVISO: fingerprint esperado nao configurado;" >&2
    echo "  assinatura propria NAO conferida contra o oficial." >&2
  else
    GOT_FP=$("$BT/apksigner" verify --print-certs "$SIGN_TMP" \
      | sed -n 's/.*certificate SHA-256 digest: //p' | head -1 \
      | tr -d ': ' | tr 'A-F' 'a-f')
    if [ -z "$GOT_FP" ] || [ "$GOT_FP" != "$EXPECTED_FP" ]; then
      echo "ERRO: fingerprint do APK nao e o da chave oficial." >&2
      echo "  obtido:   ${GOT_FP:-<nenhum>}" >&2
      echo "  esperado: $EXPECTED_FP" >&2
      rm -f "$SIGN_TMP"; exit 1
    fi
    echo "Fingerprint conferido: $GOT_FP"
  fi
else
  echo "AVISO: assinando com a chave publica AOSP (pre-migracao)." >&2
  KEYS="$HOME/android-keys"
  if [ ! -f "$KEYS/platform.pk8" ] || [ ! -f "$KEYS/platform.x509.pem" ]; then
    mkdir -p build/keys
    for f in platform.pk8 platform.x509.pem; do
      curl -sL "https://android.googlesource.com/platform/build/+/refs/heads/master/target/product/security/$f?format=TEXT" \
        | base64 -d > "build/keys/$f"
    done
    KEYS="build/keys"
  fi
  # Confere os dois arquivos venham de onde vierem (baixados ou
  # ja presentes): nao bateu, para em vez de assinar com outra.
  echo "1ad8ef556870edb70f69a9d3c112544c07de5162ba440d84d33f8bb0c5962875  $KEYS/platform.pk8" \
    | sha256sum -c - >/dev/null 2>&1 || {
      echo "ERRO: platform.pk8 nao bate com o checksum pinado." >&2; exit 1; }
  echo "9837de028f460c35cc8d3fa45f14eecce30f6fbfe4b93d399aef1acb80c20d14  $KEYS/platform.x509.pem" \
    | sha256sum -c - >/dev/null 2>&1 || {
      echo "ERRO: platform.x509.pem nao bate com o checksum pinado." >&2; exit 1; }
  "$BT/apksigner" sign --key "$KEYS/platform.pk8" --cert "$KEYS/platform.x509.pem" \
    --out "$SIGN_TMP" build/aligned.apk
fi
"$BT/apksigner" verify --print-certs "$SIGN_TMP"
mv "$SIGN_TMP" "$OUT_APK"
"$BT/aapt2" dump badging "$OUT_APK"
ls -l "$OUT_APK"
echo BUILD-OK
