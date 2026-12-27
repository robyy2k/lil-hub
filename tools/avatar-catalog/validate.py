#!/usr/bin/env python3
"""Valida catalogo + manifest de avatares sem compilar o app.

Confere, direto nas fontes:
- total de entradas >= 150 e contagem por categoria;
- ids unicos e estaveis (slug), categoria conhecida;
- campos completos, tipo movie/series, ano plausivel;
- manifest embutido cobre TODAS as entradas, na mesma ordem,
  com URL image.tmdb.org unica por personagem (elenco w342 ou
  arte w780/w500) -- picker nao busca nada no aparelho;
- picker sem busca TMDB, sem nota tecnica e sem "Carregando"
  por celula; prefetch paralelo de todas + cache em disco;
- editor e abertura do app disparam o prefetch;
- picker/editor/PC ligados no mesmo formato tmdbimg:.

Uso: python3 tools/avatar-catalog/validate.py
Sai com codigo != 0 se algo falhar.
"""
import pathlib
import re
import sys
from collections import Counter

ROOT = pathlib.Path(__file__).resolve().parents[2]
SRC = ROOT / "src/com/lilgoat/jammifytv"
CORE = SRC / "AvatarCatalogCore.java"
MANIFEST = SRC / "AvatarManifestCore.java"
PICKER = SRC / "AvatarPicker.java"
EDITOR = SRC / "ProfileEditor.java"
MAIN = SRC / "MainActivity.java"
PC = ROOT / "pc/app.js"

errors = []


def check(cond, msg):
    if not cond:
        errors.append(msg)


core = CORE.read_text(encoding="utf-8")

cats = re.findall(r'\{"([a-z]+)",\s*"([^"]+)"\},', core.split("ENTRIES")[0])
cat_keys = [c[0] for c in cats]
check(len(cat_keys) >= 5, f"categorias insuficientes: {cat_keys}")

entry_re = re.compile(
    r'\{"([a-z]+)",\s*"([a-z0-9-]+)",\s*"([^"]+)",\s*"([^"]+)",'
    r'\s*"([^"]+)",\s*"(movie|series)",\s*"(\d{4})"\}'
)
entries = entry_re.findall(core)
raw_lines = [ln for ln in core.split("ENTRIES", 1)[1].splitlines()
             if re.match(r'\s+\{"(herois|cinema|series|animacao|'
                         r'anime|dorama|terror)"', ln)]
check(len(raw_lines) == len(entries),
      f"linhas de entrada fora do formato: "
      f"{len(raw_lines)} linhas x {len(entries)} validas")

check(len(entries) >= 150,
      f"catalogo com {len(entries)} entradas (< 150)")

per_cat = Counter(e[0] for e in entries)
for key in cat_keys:
    check(per_cat.get(key, 0) >= 10,
          f"categoria {key} com so {per_cat.get(key, 0)} entradas")
for key in per_cat:
    check(key in cat_keys, f"categoria desconhecida: {key}")

ids = [e[1] for e in entries]
check(len(set(ids)) == len(ids), "ids duplicados no catalogo")

for cat, eid, label, query, alias, typ, year in entries:
    check(bool(label.strip()) and bool(query.strip()),
          f"{eid}: rotulo/busca vazio")
    check(1930 <= int(year) <= 2027, f"{eid}: ano estranho {year}")
    check("http" not in label + query + alias,
          f"{eid}: URL dentro da entrada (arte fica no manifest)")

check("image.tmdb.org" in core and "isTmdbImageUrl" in core,
      "allowlist image.tmdb.org ausente no core")
check("cellUrl" in core and "/t/p/w342/" in core,
      "variante de celula w342 ausente no core")
chunk = re.search(r"static final int CHUNK = (\d+);", core)
check(chunk and 12 <= int(chunk.group(1)) <= 36,
      "CHUNK da grade fora da faixa performatica (12-36)")

# Manifest: cobertura total, mesma ordem, URL unica e valida.
manifest = MANIFEST.read_text(encoding="utf-8")
rows = re.findall(
    r'\{"([a-z0-9-]+)",\s*"(https://image\.tmdb\.org/t/p/'
    r'(w342|w500|w780)/[A-Za-z0-9._-]+\.(?:jpg|jpeg|png|webp))"\}',
    manifest)
check(len(rows) == len(entries),
      f"manifest com {len(rows)} URLs x {len(entries)} entradas")
check([r[0] for r in rows] == ids,
      "manifest fora da ordem/sem cobertura do catalogo")
urls = [r[1] for r in rows]
check(len(set(urls)) == len(urls),
      "URL repetida no manifest (foto generica em 2 personagens)")
sizes = Counter(r[2] for r in rows)
check(sizes.get("w342", 0) > 0 and sizes.get("w780", 0) > 0,
      f"manifest sem elenco w342 ou sem arte w780: {dict(sizes)}")
check(not re.search(r'https?://(?!image\.tmdb\.org/)', manifest),
      "manifest com URL fora de image.tmdb.org")

picker = PICKER.read_text(encoding="utf-8")
for needle in ("manifestUrl", "prefetchAll", "cellUrl",
               "diskCacheHas", "diskCacheWriteNow", "loadImg",
               "kidsOnly", "newFixedThreadPool"):
    check(needle in picker, f"AvatarPicker sem {needle}")
for banned in ("tmdb.search", "TMDB_HOSTS", '"Carregando',
               "Arte do título via", "avatar_tmdb_cache"):
    check(banned not in picker,
          f"AvatarPicker ainda tem {banned!r} (busca/nota/espera)")

editor = EDITOR.read_text(encoding="utf-8")
check("moreAvatarsBtn" in editor and "avatarPicker()" in editor,
      "editor sem botao/catalogo de personagens")
check("AvatarPicker.prefetchAll(a, true)" in editor,
      "editor nao dispara prefetch ao abrir")

main = MAIN.read_text(encoding="utf-8")
check("AvatarCatalogCore.isStored" in main
      and '"avatarPicker"' in main,
      "MainActivity sem render tmdbimg ou Voltar do catalogo")
check("AvatarPicker.prefetchAll(self, false)" in main,
      "abertura do app nao dispara prefetch ocioso")
for needle in ("diskCacheHas", "diskCacheWriteNow",
               "diskCachePruneNow"):
    check(needle in main, f"MainActivity sem {needle}")

pc = PC.read_text(encoding="utf-8")
check("tmdbimg:" in pc and "image\\.tmdb\\.org" in pc,
      "PC sem render tmdbimg com allowlist")

print(f"entradas: {len(entries)} | manifest: {len(rows)} URLs "
      f"unicas {dict(sizes)}")
for key in cat_keys:
    print(f"  {key}: {per_cat.get(key, 0)}")
print(f"categorias: {len(cat_keys)} | ids unicos: {len(set(ids))} "
      f"| chunk: {chunk.group(1) if chunk else '?'}")

if errors:
    print("\nFALHOU:")
    for e in errors:
        print(" -", e)
    sys.exit(1)
print("OK: manifest cobre tudo, picker sem busca/nota/espera, "
      "prefetch ligado.")
