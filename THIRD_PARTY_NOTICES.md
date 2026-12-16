# Avisos de terceiros

O código próprio do Lil Hub é MIT (veja `LICENSE`). Os componentes
abaixo são de terceiros e mantêm as licenças indicadas. Nenhum código
GPL/AGPL foi copiado para este projeto; técnicas de projetos abertos
foram reimplementadas.

## AndroidX Media3 1.4.1 — Apache License 2.0

Módulos `media3-common`, `media3-container`, `media3-datasource`,
`media3-database`, `media3-decoder`, `media3-exoplayer`,
`media3-exoplayer-hls` e `media3-extractor`, baixados do Google
Maven pelos scripts de build. O módulo `decoder_ffmpeg` (Java + JNI)
é vendorizado sem alteração em `third_party/media3-ffmpeg-decoder/`,
com a licença em `third_party/media3-ffmpeg-decoder/LICENSE-APACHE-2.0.txt`.
Fonte: https://github.com/androidx/media (tag 1.4.1).

## FFmpeg 6.0 (decoders de áudio) — LGPL-2.1-or-later

`libs/ffmpeg/{arm64-v8a,armeabi-v7a}/libffmpegJNI.so` (versionado em
base64) contém FFmpeg release/6.0 compilado estaticamente só com
decoders de áudio LGPL (`ac3 eac3 dca truehd mlp aac alac flac mp3
opus vorbis amrnb amrwb pcm_mulaw pcm_alaw`), sem `--enable-gpl` e
sem `--enable-nonfree` — nenhum codec GPL (x264/x265/fdk-aac) entra.
Fonte correspondente: https://github.com/FFmpeg/FFmpeg (branch
`release/6.0`) + receita de build em
`third_party/media3-ffmpeg-decoder/README.md` e `build_ffmpeg.sh`.
A biblioteca é um `.so` separado dentro do APK e pode ser substituída
por uma recompilação própria.

## Guava 32.1.2-android — Apache License 2.0

`guava.jar`, `failureaccess.jar` e `listenablefuture.jar`, baixados
do Maven Central pelos scripts de build.
Fonte: https://github.com/google/guava

## AndroidX (annotation, collection, core, exifinterface, lifecycle,
versionedparcelable, concurrent-futures) — Apache License 2.0

Baixados do Google Maven pelos scripts de build.
Fonte: https://github.com/androidx/androidx

## ZXing core 3.5.3 — Apache License 2.0

`zxing-core`, baixado do Maven Central pelos scripts de build
(geração de QR code no login).
Fonte: https://github.com/zxing/zxing

## Checker Framework qual 3.33.0 — MIT

Baixado do Maven Central pelos scripts de build (anotações).
Fonte: https://github.com/typetools/checker-framework

## Serviços e catálogos de terceiros (não são código embarcado)

O app consome, em tempo de execução e sob os termos de cada serviço:
Cinemeta/Stremio addons configurados pelo usuário, Pluto TV,
iptv-org, Radio Browser, LRCLIB, OpenSubtitles, Archive.org,
Invidious (instância pública), JioSaavn, SoundCloud e Real-Debrid
(com a conta do usuário). Marcas e conteúdo pertencem aos respectivos
donos; o Lil Hub não é afiliado a nenhum deles.
