# Decoder FFmpeg de áudio (AC3/EAC3/DTS sem PC)

Objetivo: filme/série dublado com áudio AC3/EAC3/DTS/TrueHD tocar COM
SOM em aparelho sem decoder de hardware (projetor HY320/Allwinner
H713, Android 11), sem transcode em PC/servidor.

## O que é

- Java: módulo oficial `decoder_ffmpeg` do AndroidX Media3 **1.4.1**
  (mesma versão do resto do app), vendorizado em `java/` sem
  alteração. Licença **Apache-2.0** (`LICENSE-APACHE-2.0.txt`).
  O Google não publica esse módulo no Maven; ele é feito para ser
  compilado junto do app.
- Nativo: `libs/ffmpeg/{arm64-v8a,armeabi-v7a}/libffmpegJNI.so`
  compilado por nós de `ffmpeg_jni.cc` (Apache-2.0) + FFmpeg
  **release/6.0** estático, só decoders de áudio LGPL:
  `ac3 eac3 dca truehd mlp aac alac flac mp3 opus vorbis amrnb
  amrwb pcm_mulaw pcm_alaw`. Configure sem `--enable-gpl` e sem
  `--enable-nonfree` => FFmpeg **LGPL-2.1-or-later**. Nenhum codec
  GPL (x264/x265/fdk-aac) entra.
- Uso no app: `DefaultRenderersFactory` com
  `EXTENSION_RENDERER_MODE_ON` — hardware primeiro (AAC/MP3/Opus
  continuam no MediaCodec), FFmpeg só quando o aparelho não
  decodifica a faixa.

## Por que não as alternativas

- `org.jellyfin.media3:media3-ffmpeg-decoder` (Maven Central):
  funciona e tem os mesmos decoders, mas o artefato é **GPL-3.0** e
  não há versão casada com media3 1.4.1 (1.3.1+2 / 1.5.0+1).
- `io.github.anilbeesetti:nextlib-media3ext` (Next Player/Just
  Player): idem GPL-3.0 na lib, versões a partir de media3 1.7.1.
- Stremio/Kodi/VLC/mpv/Nova: todos resolvem do mesmo jeito —
  FFmpeg/libavcodec embarcado decodificando por software.
- Real-Debrid/TorBox transcode: existe endpoint de streaming/
  transcode para links da própria conta, mas as fontes dos addons
  já vêm como link direto sem o id que o endpoint pede, e dependeria
  do serviço; não é caminho certeiro.
- Preferir fonte AAC: amostra pública Torrentio 16/12/2026 —
  Home Alone 411 fontes: AAC 30, AC3 39, DTS 55, DDP 14; Dune 2
  468 fontes: AAC 42, DDP 64, AC3 31, DTS 16. AAC é minoria;
  preferência sozinha não resolve.

## Recompilar o .so

Precisa do Android NDK r26 (testado r26d) e das fontes media3
1.4.1 + FFmpeg release/6.0:

```sh
git clone --depth 1 --branch 1.4.1 https://github.com/androidx/media.git
git clone --depth 1 --branch release/6.0 https://github.com/FFmpeg/FFmpeg.git
# build_ffmpeg.sh oficial (nesta pasta) com os decoders acima, ou
# configure --disable-everything --enable-decoder=<lista> por ABI
# (arm64-v8a e armeabi-v7a, ANDROID_ABI=21), make install-libs, e
# linkar ffmpeg_jni.cc com clang++ -static-libstdc++ contra
# libswresample/libavcodec/libavutil estáticos, -Wl,-Bsymbolic no
# arm64, strip. Saída em libs/ffmpeg/<abi>/libffmpegJNI.so.
```

Tamanho: ~1,7 MB por ABI no APK (stored); as duas ABIs juntas
somam ~3,3 MB ao APK. Desempenho: decode AC3/EAC3/DTS 5.1 por
software é leve (dezenas de M