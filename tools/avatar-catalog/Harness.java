package com.lilgoat.jammifytv;

/**
 * Prova pura (sem Android, sem rede, sem APK) do catalogo +
 * manifest de avatares: cobertura total, URL unica e na
 * allowlist, variante de celula w342, busca/categoria/kids e
 * formato guardado no perfil.
 *
 * javac -d /tmp/avatar-test \
 *   src/com/lilgoat/jammifytv/AvatarCatalogCore.java \
 *   src/com/lilgoat/jammifytv/AvatarManifestCore.java \
 *   tools/avatar-catalog/Harness.java
 * java -cp /tmp/avatar-test com.lilgoat.jammifytv.Harness
 */
public final class Harness {
    private static int checks = 0;

    private static void check(boolean ok, String msg) {
        checks++;
        if (!ok) throw new AssertionError(msg);
    }

    public static void main(String[] args) {
        check(AvatarCatalogCore.total() >= 150,
            "catalogo < 150");
        check(AvatarManifestCore.count()
                == AvatarCatalogCore.total(),
            "manifest nao cobre o catalogo inteiro");

        java.util.Set<String> ids =
            new java.util.HashSet<String>();
        java.util.Set<String> urls =
            new java.util.HashSet<String>();
        int cast = 0, art = 0;
        for (String[] e : AvatarCatalogCore.ENTRIES) {
            check(ids.add(e[1]), "id duplicado " + e[1]);
            String url = AvatarCatalogCore.manifestUrl(e);
            check(!url.isEmpty(), "sem arte no manifest " + e[1]);
            check(AvatarCatalogCore.isTmdbImageUrl(url),
                "URL fora da allowlist " + e[1] + " " + url);
            check(urls.add(url),
                "URL repetida (foto generica) " + e[1]);
            String cell = AvatarCatalogCore.cellUrl(url);
            check(cell.contains("/t/p/w342/"),
                "celula fora de w342 " + e[1] + " " + cell);
            check(AvatarCatalogCore.isTmdbImageUrl(cell),
                "celula fora da allowlist " + e[1]);
            if (url.contains("/t/p/w342/")) cast++; else art++;
            // Formato guardado/sincronizado continua o mesmo.
            String stored = AvatarCatalogCore.encode(url, e[2]);
            check(AvatarCatalogCore.isStored(stored),
                "encode/isStored quebrou " + e[1]);
            check(url.equals(AvatarCatalogCore.urlOf(stored)),
                "urlOf divergiu " + e[1]);
            check(e[2].equals(
                    AvatarCatalogCore.labelOf(stored)),
                "labelOf divergiu " + e[1]);
        }
        check(cast > 0 && art > 0,
            "manifest sem elenco ou sem arte");

        // Busca sem acento e restricao infantil intactas.
        check(!AvatarCatalogCore.filter("todos", "homem aranha",
                false).isEmpty(), "busca homem aranha vazia");
        for (String[] e : AvatarCatalogCore.filter(
                "todos", "", true))
            check("animacao".equals(e[0]),
                "kids vazou categoria " + e[1]);
        check(AvatarCatalogCore.filter("todos", "batman", true)
                .isEmpty(), "kids achou batman pela busca");

        // Allowlist continua fechada pra sync/backup hostil.
        check(!AvatarCatalogCore.isTmdbImageUrl(
                "https://evil.example/t/p/w342/x.jpg"),
            "allowlist aceitou outro host");
        check(!AvatarCatalogCore.isTmdbImageUrl(
                "https://image.tmdb.org/t/p/w342/x.jpg?y=1"),
            "allowlist aceitou query");
        check(AvatarManifestCore.urlFor("nao-existe").isEmpty(),
            "urlFor inventou URL");

        System.out.println("OK " + checks + " checks | "
            + AvatarCatalogCore.total() + " entradas | elenco "
            + cast + " | arte " + art);
    }
}
