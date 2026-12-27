#!/usr/bin/env python3
"""Gera AvatarManifestCore.java: manifest embutido de avatares.

Para cada entrada de AvatarCatalogCore.ENTRIES resolve UMA URL
image.tmdb.org especifica e grava so a URL no codigo (nenhuma
imagem e baixada pro repositorio):

- elenco: foto do ator/atriz cujo personagem casa com o rotulo
  (app_extras.cast do meta do addon TMDB pt-BR que o app ja usa),
  em w342. E o caso do protagonista humano reconhecivel.
- arte: backdrop w780 (ou poster w500) do titulo exato
  (casamento titulo+ano), para animacao/anime (foto seria do
  dublador), criatura/mascara/CGI, grupo/dupla e rotulo=titulo.

Uso manual (NAO roda no build; bate ~2 requisicoes por entrada
no addon, com cache retomavel):

  python3 tools/avatar-catalog/generate_manifest.py \
      [--cache /tmp/avatar-manifest-cache.json] [--from-cache]

--from-cache so reemite o Java a partir do cache ja buscado.
Depois de gerar, rode tools/avatar-catalog/validate.py.
"""
import argparse
import concurrent.futures
import json
import os
import pathlib
import re
import unicodedata
import urllib.parse
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parents[2]
CORE = ROOT / "src/com/lilgoat/jammifytv/AvatarCatalogCore.java"
OUT = ROOT / "src/com/lilgoat/jammifytv/AvatarManifestCore.java"
CFG = urllib.parse.quote(
    '{"language":"pt-BR","provideImdbId":true}', safe="")
HOSTS = ["https://tmdb.elfhosted.com",
         "https://94c8cb9f702d-tmdb-addon.baby-beamup.club"]
# Busca pelo titulo nao casa sozinha nestes (nome pt-BR da fonte
# difere do catalogo); id conferido na fonte (nome+ano).
ID_OVERRIDES = {
    "dominic-toretto": ("movie", "tmdb:168259"),  # Velozes & Furiosos 7 (2015)
    "sam-e-dean": ("series", "tmdb:1622"),        # Sobrenatural (2005)
}
ART_CATS = {"animacao", "anime"}
# Arte do titulo em vez de foto de elenco: criatura/mascara/CGI,
# grupo/dupla, rotulo=titulo, ator fora do elenco atual da fonte
# (rick/ragnar/michael) e mesmo ator de outra entrada (foto
# identica em dois personagens: arlequina/neo/maverick/
# doutor-estranho/oppenheimer/ae-sun ficam com a arte).
ART_IDS = {
    "hulk", "guardioes", "x-men", "quarteto-fantastico",
    "miles-morales", "thanos", "venom", "darth-vader", "neytiri",
    "caca-fantasmas", "noa-macacos", "godzilla", "king-kong",
    "optimus-prime", "detetive-pikachu", "jack-e-rose",
    "bella-e-edward", "joel-e-ellie", "friends", "sam-e-dean",
    "jinx", "pennywise", "annabelle", "ed-e-lorraine", "a-freira",
    "michael-myers", "jason", "freddy-krueger", "ghostface",
    "jigsaw", "art-o-palhaco", "o-exorcista", "hereditario",
    "corra", "um-lugar-silencioso", "a-bruxa", "sorria",
    "fale-comigo", "descendentes-do-sol", "beleza-verdadeira",
    "rainha-das-lagrimas", "meu-demonio-favorito", "sorriso-real",
    "pretendente-surpresa", "hometown-cha-cha-cha", "amor-oculto",
    "tudo-bem-nao-ser-normal", "nosso-eterno-verao", "rick-grimes",
    "ragnar", "michael-scott", "bridgerton", "arlequina", "neo",
    "maverick", "doutor-estranho", "oppenheimer", "ae-sun",
}
# Personagem no elenco TMDB (nome original) quando o rotulo
# pt-BR nao casa sozinho.
ALIASES = {
    "homem-aranha": ["peter parker", "spider man"],
    "batman": ["bruce wayne", "batman"],
    "mulher-maravilha": ["diana"],
    "homem-de-ferro": ["tony stark", "iron man"],
    "capitao-america": ["steve rogers"],
    "viuva-negra": ["natasha romanoff"],
    "pantera-negra": ["t challa", "black panther"],
    "coringa": ["arthur fleck", "joker"],
    "homem-formiga": ["scott lang", "ant man"],
    "capita-marvel": ["carol danvers"],
    "wanda": ["wanda maximoff"],
    "demolidor": ["matt murdock", "daredevil"],
    "justiceiro": ["frank castle", "punisher"],
    "owen-jurassic": ["owen grady"],
    "katniss": ["katniss everdeen"],
    "onze": ["eleven"],
    "round-6": ["seong gi hun"],
    "professor": ["profesor", "professor"],
    "daenerys": ["daenerys targaryen"],
    "rhaenyra": ["rhaenyra targaryen"],
    "capitao-patria": ["homelander"],
    "lucy-fallout": ["lucy maclean", "lucy"],
    "doutor-who": ["the doctor", "doctor"],
    "emily-paris": ["emily cooper"],
    "woo-young-woo": ["woo young woo"],
    "jang-man-wol": ["jang man wol"],
    "yoon-se-ri": ["yoon se ri"],
    "kim-shin": ["kim shin"],
    "vincenzo": ["vincenzo cassano"],
    "wandinha": ["wednesday addams"],
    "saul-goodman": ["jimmy mcgill", "saul goodman"],
    "tommy-shelby": ["thomas shelby"],
    "lupin": ["assane diop"],
    "wolverine": ["logan"],
}
ENTRY_RE = re.compile(
    r'\{"([a-z]+)",\s*"([a-z0-9-]+)",\s*"([^"]+)",\s*"([^"]+)",'
    r'\s*"([^"]+)",\s*"(movie|series)",\s*"(\d{4})"\}')


def norm(s):
    s = unicodedata.normalize("NFD", s or "")
    s = "".join(c for c in s if unicodedata.category(c) != "Mn")
    return re.sub(r"\s+", " ",
                  re.sub(r"[^a-z0-9]+", " ", s.lower())).strip()


def entries():
    core = CORE.read_text(encoding="utf-8")
    return [dict(cat=a, id=b, label=c, pt=d, orig=e, typ=f,
                 year=int(g))
            for a, b, c, d, e, f, g in ENTRY_RE.findall(core)]


def score(e, name, year):
    """Mesmo casamento titulo+ano do catalogo: remake xara fora."""
    n = norm(name)
    if not n:
        return -1
    pt, orig = norm(e["pt"]), norm(e["orig"])
    if n in (pt, orig):
        sc = 100
    elif (n.startswith(pt) or pt.startswith(n)
          or n.startswith(orig) or orig.startswith(n)):
        sc = 62
    elif pt in n or n in pt or orig in n or n in orig:
        sc = 45
    else:
        toks = [t for t in pt.split() if len(t) >= 3]
        sc = (sum(1 for t in toks if t in n) * 40) // len(toks) \
            if toks else 0
    if year:
        d = abs(e["year"] - year)
        sc += 25 if d == 0 else 8 if d == 1 else -45
    return sc


def get(url):
    req = urllib.request.Request(
        url, headers={"User-Agent": "Mozilla/5.0 LilHub/1.0"})
    with urllib.request.urlopen(req, timeout=40) as r:
        return json.load(r)


def fetch(e, cache):
    if (cache.get(e["id"]) or {}).get("meta"):
        return e["id"], "cache"
    last = None
    if e["id"] in ID_OVERRIDES:
        typ, tid = ID_OVERRIDES[e["id"]]
        for host in HOSTS:
            try:
                meta = get(f"{host}/{CFG}/meta/{typ}/"
                           f"{urllib.parse.quote(tid, safe='')}"
                           ".json").get("meta")
                if meta:
                    cache[e["id"]] = {
                        "entry": e, "score": 125,
                        "search": {"id": tid,
                                   "name": meta.get("name"),
                                   "releaseInfo":
                                       meta.get("releaseInfo"),
                                   "poster": meta.get("poster"),
                                   "background":
                                       meta.get("background")},
                        "meta": meta}
                    return e["id"], "ok (id)"
            except Exception as ex:
                last = str(ex)
        cache[e["id"]] = {"entry": e, "error": last}
        return e["id"], f"FAIL {last}"
    for host in HOSTS:
        try:
            metas = get(
                f"{host}/{CFG}/catalog/{e['typ']}/tmdb.search/"
                f"search={urllib.parse.quote(e['pt'])}.json"
            ).get("metas") or []
            best, bs = None, 69
            for m in metas:
                y = re.search(r"(19|20)\d\d", str(
                    m.get("releaseInfo") or m.get("year") or ""))
                sc = score(e, m.get("name"),
                           int(y.group()) if y else 0)
                if sc > bs and (m.get("background")
                                or m.get("poster")):
                    bs, best = sc, m
            if not best:
                last = f"sem casamento ({len(metas)} metas)"
                continue
            meta = get(
                f"{host}/{CFG}/meta/{e['typ']}/"
                f"{urllib.parse.quote(str(best['id']), safe='')}"
                ".json").get("meta")
            if not meta:
                last = "meta vazio"
                continue
            cache[e["id"]] = {
                "entry": e, "score": bs,
                "search": {k: best.get(k) for k in (
                    "id", "name", "releaseInfo", "poster",
                    "background")},
                "meta": meta}
            return e["id"], f"ok score={bs} {best.get('name')}"
        except Exception as ex:
            last = f"{type(ex).__name__} {ex}"
    cache[e["id"]] = {"entry": e, "error": last}
    return e["id"], f"FAIL {last}"


def sized(url, size):
    return re.sub(r"/t/p/[^/]+/", "/t/p/" + size + "/", url or "")


def select(e, v):
    """(kind, url, comentario) da entrada a partir do meta."""
    meta = v["meta"] or {}
    cast = [c for c in ((meta.get("app_extras") or {})
                        .get("cast") or []) if c.get("photo")]
    bg = sized(meta.get("background")
               or v["search"].get("background"), "w780")
    poster = sized(meta.get("poster")
                   or v["search"].get("poster"), "w500")
    art = bg if bg.startswith("https://image.tmdb.org/") else poster
    if e["cat"] in ART_CATS or e["id"] in ART_IDS or not cast:
        return "arte", art, "arte do titulo"
    for want in ALIASES.get(e["id"], [norm(e["label"])]):
        for c in cast:
            if norm(want) and norm(want) in norm(c.get("character")):
                return ("elenco", sized(c["photo"], "w342"),
                        f"elenco: {c.get('name')} "
                        f"({c.get('character')})")
    for c in cast:
        ch = norm(c.get("character"))
        if ch and (norm(e["label"]) in ch
                   or ch in norm(e["label"])):
            return ("elenco", sized(c["photo"], "w342"),
                    f"elenco: {c.get('name')} "
                    f"({c.get('character')})")
    # Sem casamento de personagem: arte do titulo, nunca foto
    # de outra pessoa do elenco.
    return "arte", art, "arte do titulo (sem elenco casado)"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--cache",
                    default="/tmp/avatar-manifest-cache.json")
    ap.add_argument("--from-cache", action="store_true")
    args = ap.parse_args()
    ents = entries()
    cache = {}
    if os.path.exists(args.cache):
        cache = json.load(open(args.cache, encoding="utf-8"))
    if not args.from_cache:
        todo = [e for e in ents
                if not (cache.get(e["id"]) or {}).get("meta")]
        print(f"entradas {len(ents)} | buscar {len(todo)}")
        with concurrent.futures.ThreadPoolExecutor(
                max_workers=6) as ex:
            futs = [ex.submit(fetch, e, cache) for e in todo]
            for i, fut in enumerate(
                    concurrent.futures.as_completed(futs), 1):
                eid, msg = fut.result()
                print(i, eid, msg, flush=True)
                if i % 20 == 0:
                    json.dump(cache, open(args.cache, "w"),
                              ensure_ascii=False)
        json.dump(cache, open(args.cache, "w"),
                  ensure_ascii=False)
    missing = [e["id"] for e in ents
               if not (cache.get(e["id"]) or {}).get("meta")]
    if missing:
        raise SystemExit(f"sem meta, manifest nao gerado: "
                         f"{missing}")
    rows, seen = [], {}
    for e in ents:
        kind, url, note = select(e, cache[e["id"]])
        if not re.fullmatch(
                r"https://image\.tmdb\.org/t/p/(w342|w500|w780)/"
                r"[A-Za-z0-9._-]+\.(jpg|jpeg|png|webp)", url or ""):
            raise SystemExit(f"{e['id']}: URL invalida {url!r}")
        if url in seen:
            raise SystemExit(
                f"{e['id']}: URL repetida de {seen[url]}")
        seen[url] = e["id"]
        rows.append((e, kind, url, note))
    lines = [
        "package com.lilgoat.jammifytv;",
        "",
        "import java.util.HashMap;",
        "import java.util.Map;",
        "",
        "/**",
        " * Manifest embutido de avatares de personagem: uma URL",
        " * image.tmdb.org especifica por entrada do catalogo,",
        " * resolvida na geracao (tools/avatar-catalog/",
        " * generate_manifest.py) e nao no aparelho. Elenco = foto",
        " * do ator/atriz do personagem (w342); arte = backdrop",
        " * w780/poster w500 do titulo exato (animacao/anime,",
        " * criatura/mascara, grupo/dupla). Nenhuma imagem e",
        " * embutida no app: so as URLs; o prefetch baixa a",
        " * variante w342 de todas pro cache em disco e o picker",
        " * abre sem buscar nada. Regenerar e manual (o gerador",
        " * bate no addon TMDB); validate.py confere cobertura,",
        " * unicidade e allowlist sem rede.",
        " */",
        "final class AvatarManifestCore {",
        "    private AvatarManifestCore() {}",
        "",
        "    // {id do catalogo, URL TMDB} na ordem do catalogo.",
        "    static final String[][] ART = {",
    ]
    for e, kind, url, note in rows:
        lines.append(f'        {{"{e["id"]}",')
        lines.append(f'            "{url}"}}, // {note}')
    lines += [
        "    };",
        "",
        "    private static final Map<String, String> BY_ID =",
        "        new HashMap<String, String>();",
        "",
        "    static {",
        "        for (String[] row : ART) BY_ID.put(row[0], row[1]);",
        "    }",
        "",
        "    /** URL do manifest pro id, ou \"\" se nao houver. */",
        "    static String urlFor(String id) {",
        "        String url = id == null ? null : BY_ID.get(id);",
        "        return AvatarCatalogCore.isTmdbImageUrl(url)",
        "            ? url : \"\";",
        "    }",
        "",
        "    static int count() { return ART.length; }",
        "}",
        "",
    ]
    OUT.write_text("\n".join(lines), encoding="utf-8")
    from collections import Counter
    print(Counter(kind for _, kind, _, _ in rows))
    print(f"{OUT}: {len(rows)} URLs unicas")


if __name__ == "__main__":
    main()
