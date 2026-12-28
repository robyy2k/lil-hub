#!/usr/bin/env bash
set -euo pipefail
if gh release view v2.37.120 --repo robyy2k/lil-hub >/dev/null 2>&1; then
  echo "Release v2.37.120 ja existe; abortando para nao duplicar."
  gh release view v2.37.120 --repo robyy2k/lil-hub --json tagName,name,isDraft,isPrerelease,url,assets
  exit 0
fi
mkdir -p /tmp/droppi120 && cd /tmp/droppi120
curl -fL -o Droppi-TV.apk 'https://muse.ai/files/1480943815103387/1876020460094039/om1liuf5icpefn6sg0j73cnl/Droppi-TV.apk'
curl -fL -o Droppi-celular.apk 'https://muse.ai/files/1480943815103387/1575574161107982/svtgh3mxbky17su6vhamo5q4/Droppi-celular.apk'
curl -fL -o Droppi-AndroidTV-Segura.apk 'https://muse.ai/files/1480943815103387/1653322009296561/qip73r9wp43dx7ap65158jcj/Droppi-AndroidTV-Segura.apk'
curl -fL -o win.part00 'https://muse.ai/files/1480943815103387/1149798731199961/nmh77x4valsrec2j2yxp7ts2/win.part00'
curl -fL -o win.part01 'https://muse.ai/files/1480943815103387/1923547755469294/d6882z2257znexw9nmuut65y/win.part01'
curl -fL -o win.part02 'https://muse.ai/files/1480943815103387/1473730938305310/dvr0febv41w05bif94odv3nd/win.part02'
cat win.part00 win.part01 win.part02 > Droppi-PC-Windows.zip
curl -fL -o linux.part00 'https://muse.ai/files/1480943815103387/1861707448412686/gar0jqp1e0h606yz1zvahvaz/linux.part00'
curl -fL -o linux.part01 'https://muse.ai/files/1480943815103387/937673852706188/ezmu28qu6jgv3fdyva38kec0/linux.part01'
curl -fL -o linux.part02 'https://muse.ai/files/1480943815103387/1788931395502539/pejkttbthr1mq0tp4m54qg7l/linux.part02'
cat linux.part00 linux.part01 linux.part02 > Droppi-PC-Linux.tar.gz
curl -fL -o droppi-pc-update.json 'https://muse.ai/files/1480943815103387/1621638656667413/c2pk7ln5d380c4aj7wd0upwe/droppi-pc-update.json'
curl -fL -o lil-hub-pc-update.json 'https://muse.ai/files/1480943815103387/1442351271304501/qwla32uj12q2qtgpp892zfp1/lil-hub-pc-update.json'
curl -fL -o lil-hub-remote-config.json 'https://muse.ai/files/1480943815103387/1022826547118272/b0wrsh2nk6dhqeha3dwwwh8h/lil-hub-remote-config.json'
cat > /tmp/droppi120.sha256 <<'EOF'
6f725bd68c5c6f1eaa8ccb5d2728d163e51b5b38001941f88c1489f8748c68d0  Droppi-TV.apk
8d45c6834d2e3ac7694f813cd71cf0c9ef70aaa6821021935f238f0c6156b62a  Droppi-celular.apk
89b7d432f30788212796f9e0961ffc112632c8655808f02b1ddedf3ce3984ab5  Droppi-AndroidTV-Segura.apk
c950269d4ad9276486bdcd63547e1a8879dd359bdd7051c5a7cb671c55eb1cb4  Droppi-PC-Windows.zip
124c445ed9564ce348c45765cb49b0dda681502d39343c5865ed7e30d539c2ca  Droppi-PC-Linux.tar.gz
fad09f7a1aee55eb612baf22e46f3e62b4f85e97f3e0c4bd235d1baf6f4deadd  droppi-pc-update.json
fad09f7a1aee55eb612baf22e46f3e62b4f85e97f3e0c4bd235d1baf6f4deadd  lil-hub-pc-update.json
3b8a5697a0cbdec78aefa62c7e60906bc99a111212a0182e1e287c7cacd1b331  lil-hub-remote-config.json
EOF
sha256sum -c /tmp/droppi120.sha256
cp Droppi-TV.apk LilHub-TV.apk
cp Droppi-celular.apk LilHub-celular.apk
cp Droppi-AndroidTV-Segura.apk LilHub-AndroidTV-Segura.apk
cp Droppi-PC-Windows.zip LilHub-PC-Windows.zip
cp Droppi-PC-Linux.tar.gz LilHub-PC-Linux.tar.gz
cat > /tmp/droppi120-notes.md <<'EOF'
# Droppi v2.37.120 (Android) / PC v2.0.100
## O que muda
- Agora é Droppi
- Logo vivo premium
- Fonte mais estável
- Fontes de todos os addons
- Ícone e tela arrumados
- Carregamento sem travar
- Tablet sem corte
- Atualizar todos os addons
- MKV e HEVC no PC
- HBO Max no projetor
EOF
gh release create v2.37.120 --repo robyy2k/lil-hub --target cc22681bb7ca623e703325eb9a1bc9163216a95a --title 'Droppi v2.37.120' --notes-file /tmp/droppi120-notes.md --latest Droppi-TV.apk Droppi-celular.apk Droppi-AndroidTV-Segura.apk Droppi-PC-Windows.zip Droppi-PC-Linux.tar.gz droppi-pc-update.json LilHub-TV.apk LilHub-celular.apk LilHub-AndroidTV-Segura.apk LilHub-PC-Windows.zip LilHub-PC-Linux.tar.gz lil-hub-pc-update.json lil-hub-remote-config.json
gh release view v2.37.120 --repo robyy2k/lil-hub --json tagName,name,isDraft,isPrerelease,url,assets
