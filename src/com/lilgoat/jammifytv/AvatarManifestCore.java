package com.lilgoat.jammifytv;

import java.util.HashMap;
import java.util.Map;

/**
 * Manifest embutido de avatares de personagem: uma URL
 * image.tmdb.org especifica por entrada do catalogo,
 * resolvida na geracao (tools/avatar-catalog/
 * generate_manifest.py) e nao no aparelho. Elenco = foto
 * do ator/atriz do personagem (w342); arte = backdrop
 * w780/poster w500 do titulo exato (animacao/anime,
 * criatura/mascara, grupo/dupla). Nenhuma imagem e
 * embutida no app: so as URLs; o prefetch baixa a
 * variante w342 de todas pro cache em disco e o picker
 * abre sem buscar nada. Regenerar e manual (o gerador
 * bate no addon TMDB); validate.py confere cobertura,
 * unicidade e allowlist sem rede.
 */
final class AvatarManifestCore {
    private AvatarManifestCore() {}

    // {id do catalogo, URL TMDB} na ordem do catalogo.
    static final String[][] ART = {
        {"homem-aranha",
            "https://image.tmdb.org/t/p/w342/5OK84Wn1bIEIThFKcVoaN087mLj.jpg"}, // elenco: Tom Holland (Peter Parker / Spider-Man)
        {"batman",
            "https://image.tmdb.org/t/p/w342/cyzRERgdQO1qXDRN8vWnaDXdIi4.jpg"}, // elenco: Robert Pattinson (Bruce Wayne / The Batman)
        {"superman",
            "https://image.tmdb.org/t/p/w342/yoQxpUPt3le9zY4Sab3g2ANy4CE.jpg"}, // elenco: David Corenswet (Superman)
        {"mulher-maravilha",
            "https://image.tmdb.org/t/p/w342/AbXKtWQwuDiwhoQLh34VRglwuBE.jpg"}, // elenco: Gal Gadot (Diana)
        {"homem-de-ferro",
            "https://image.tmdb.org/t/p/w342/5qHNjhtjMD4YWH3UP0rm4tKwxCL.jpg"}, // elenco: Robert Downey Jr. (Tony Stark)
        {"capitao-america",
            "https://image.tmdb.org/t/p/w342/3bOGNsHlrswhyW79uvIHH1V43JI.jpg"}, // elenco: Chris Evans (Captain America / Steve Rogers)
        {"thor",
            "https://image.tmdb.org/t/p/w342/piQGdoIQOF3C1EI5cbYZLAW1gfj.jpg"}, // elenco: Chris Hemsworth (Thor)
        {"hulk",
            "https://image.tmdb.org/t/p/w780/xfBnQ4mgf1jYZsscJGJjr6ce0Ar.jpg"}, // arte do titulo
        {"viuva-negra",
            "https://image.tmdb.org/t/p/w342/mjReG6rR7NPMEIWb1T4YWtV11ty.jpg"}, // elenco: Scarlett Johansson (Natasha Romanoff / Black Widow)
        {"pantera-negra",
            "https://image.tmdb.org/t/p/w342/nL16SKfyP1b7Hk6LsuWiqMfbdb8.jpg"}, // elenco: Chadwick Boseman (T'Challa / Black Panther)
        {"doutor-estranho",
            "https://image.tmdb.org/t/p/w780/kkoiH8ZWxJ9WSAjOadGtuHUQxbm.jpg"}, // arte do titulo
        {"deadpool",
            "https://image.tmdb.org/t/p/w342/trzgptffGvAlAT6MEu01fz47cLW.jpg"}, // elenco: Ryan Reynolds (Wade / Deadpool)
        {"wolverine",
            "https://image.tmdb.org/t/p/w342/4Xujtewxqt6aU0Y81tsS9gkjizk.jpg"}, // elenco: Hugh Jackman (Logan / X-24)
        {"coringa",
            "https://image.tmdb.org/t/p/w342/u38k3hQBDwNX0VA22aQceDp9Iyv.jpg"}, // elenco: Joaquin Phoenix (Arthur Fleck)
        {"aquaman",
            "https://image.tmdb.org/t/p/w342/rsdpJXHtKDq4oAlWQyF01N4neBV.jpg"}, // elenco: Jason Momoa (Arthur Curry / Aquaman)
        {"flash",
            "https://image.tmdb.org/t/p/w342/hLtxNK8eeWZkFSeaAASFWm15Qv0.jpg"}, // elenco: Ezra Miller (Barry Allen / The Flash)
        {"shazam",
            "https://image.tmdb.org/t/p/w342/1W8L3kEMMPF9umT3ZGaNIiCYKfZ.jpg"}, // elenco: Zachary Levi (Shazam)
        {"homem-formiga",
            "https://image.tmdb.org/t/p/w342/6jtwNOLKy0LdsRAKwZqgYMAfd5n.jpg"}, // elenco: Paul Rudd (Scott Lang / Ant-Man)
        {"capita-marvel",
            "https://image.tmdb.org/t/p/w342/xSGvMwNNJcEQvVcjiIUTyxyMfkZ.jpg"}, // elenco: Brie Larson (Carol Danvers / Vers / Captain Marvel)
        {"guardioes",
            "https://image.tmdb.org/t/p/w780/uLtVbjvS1O7gXL8lUOwsFOH4man.jpg"}, // arte do titulo
        {"loki",
            "https://image.tmdb.org/t/p/w342/mclHxMm8aPlCPKptP67257F5GPo.jpg"}, // elenco: Tom Hiddleston (Loki)
        {"wanda",
            "https://image.tmdb.org/t/p/w342/vXz0E5lQKZS1RnlmcHSGbdR0CzG.jpg"}, // elenco: Elizabeth Olsen (Wanda Maximoff / Scarlet Witch)
        {"venom",
            "https://image.tmdb.org/t/p/w780/VuukZLgaCrho2Ar8Scl9HtV3yD.jpg"}, // arte do titulo
        {"arlequina",
            "https://image.tmdb.org/t/p/w780/3zBjU7mXlzxJKAStRzlNDZRGT0m.jpg"}, // arte do titulo
        {"x-men",
            "https://image.tmdb.org/t/p/w780/3czpqXzFy5UcNuD1AubecRLWkwD.jpg"}, // arte do titulo
        {"quarteto-fantastico",
            "https://image.tmdb.org/t/p/w780/s94NjfKkcSczZ1FembwmQZwsuwY.jpg"}, // arte do titulo
        {"miles-morales",
            "https://image.tmdb.org/t/p/w780/kVd3a9YeLGkoeR50jGEXM6EqseS.jpg"}, // arte do titulo
        {"thanos",
            "https://image.tmdb.org/t/p/w780/mDfJG3LC3Dqb67AZ52x3Z0jU0uB.jpg"}, // arte do titulo
        {"demolidor",
            "https://image.tmdb.org/t/p/w342/91fFBazOvuNjwjcES2b199Ukspn.jpg"}, // elenco: Charlie Cox (Matt Murdock / Daredevil)
        {"justiceiro",
            "https://image.tmdb.org/t/p/w342/aSH27tGD4PJoCO54RQnARSSSIQy.jpg"}, // elenco: Jon Bernthal (Frank Castle / Punisher)
        {"harry-potter",
            "https://image.tmdb.org/t/p/w342/uUFfo8RANo7tuckB6AZAnESne55.jpg"}, // elenco: Daniel Radcliffe (Harry Potter)
        {"john-wick",
            "https://image.tmdb.org/t/p/w342/8RZLOyYGsoRe9p44q3xin9QkMHv.jpg"}, // elenco: Keanu Reeves (John Wick)
        {"dominic-toretto",
            "https://image.tmdb.org/t/p/w342/nZdVry7lnUkE24PnXakok9okvL4.jpg"}, // elenco: Vin Diesel (Dominic Toretto)
        {"ethan-hunt",
            "https://image.tmdb.org/t/p/w342/maf8PhSvDCdEwjEMbYfGpojR5RP.jpg"}, // elenco: Tom Cruise (Ethan Hunt)
        {"james-bond",
            "https://image.tmdb.org/t/p/w342/iFerDZUmC5Fu26i4qI8xnUVEHc7.jpg"}, // elenco: Daniel Craig (James Bond)
        {"jack-sparrow",
            "https://image.tmdb.org/t/p/w342/k2xt6EUxQDwYRKIyI4IBdZxfs8n.jpg"}, // elenco: Johnny Depp (Jack Sparrow)
        {"frodo",
            "https://image.tmdb.org/t/p/w342/7UKRbJBNG7mxBl2QQc5XsAh6F8B.jpg"}, // elenco: Elijah Wood (Frodo)
        {"bilbo",
            "https://image.tmdb.org/t/p/w342/nrO54AzrxiNgCjBUOSz6ebyxDZY.jpg"}, // elenco: Martin Freeman (Bilbo Baggins)
        {"rey",
            "https://image.tmdb.org/t/p/w342/9XO1HIKhefHCn7t1D568XcAlHyS.jpg"}, // elenco: Daisy Ridley (Rey)
        {"darth-vader",
            "https://image.tmdb.org/t/p/w780/6t8ES1d12OzWyCGxBeDYLHoaDrT.jpg"}, // arte do titulo
        {"owen-jurassic",
            "https://image.tmdb.org/t/p/w342/cRH6HPAQ98PlOwwEvhYO4CM9lwu.jpg"}, // elenco: Chris Pratt (Owen)
        {"neytiri",
            "https://image.tmdb.org/t/p/w780/8rpDcsfLJypbO6vREc0547VKqEv.jpg"}, // arte do titulo
        {"paul-atreides",
            "https://image.tmdb.org/t/p/w342/dFxpwRpmzpVfP1zjluH68DeQhyj.jpg"}, // elenco: Timothée Chalamet (Paul Atreides)
        {"neo",
            "https://image.tmdb.org/t/p/w780/bFrAd2tAgmuS81EOSrNobqZ0eks.jpg"}, // arte do titulo
        {"maximus",
            "https://image.tmdb.org/t/p/w342/3IBZF0qCZMZ7zJYlgrH0sQzNZV.jpg"}, // elenco: Russell Crowe (Maximus)
        {"jack-e-rose",
            "https://image.tmdb.org/t/p/w780/sCzcYW9h55WcesOqA12cgEr9Exw.jpg"}, // arte do titulo
        {"barbie",
            "https://image.tmdb.org/t/p/w342/6w5Cz14aOkCb4MhARrN9NuBkwsv.jpg"}, // elenco: Margot Robbie (Barbie)
        {"oppenheimer",
            "https://image.tmdb.org/t/p/w780/neeNHeXjMF5fXoCJRsOmkNGC7q.jpg"}, // arte do titulo
        {"maverick",
            "https://image.tmdb.org/t/p/w780/AaV1YIdWKnjAIAOe8UUKBFm327v.jpg"}, // arte do titulo
        {"indiana-jones",
            "https://image.tmdb.org/t/p/w342/pjBMJVPpcZK23Vt1nzr1zEBTWrP.jpg"}, // elenco: Harrison Ford (Indiana Jones)
        {"marty-mcfly",
            "https://image.tmdb.org/t/p/w342/2JB4FMgQmnhbBlQ4SxWFN9EIVDi.jpg"}, // elenco: Michael J. Fox (Marty McFly)
        {"caca-fantasmas",
            "https://image.tmdb.org/t/p/w780/c6yfABGVKuB5cjoOwdX4AJMlzUz.jpg"}, // arte do titulo
        {"furiosa",
            "https://image.tmdb.org/t/p/w342/gd7ShD0yt4bsR2STeQ19KQ6hvXL.jpg"}, // elenco: Charlize Theron (Imperator Furiosa)
        {"noa-macacos",
            "https://image.tmdb.org/t/p/w780/fqv8v6AycXKsivp1T5yKtLbGXce.jpg"}, // arte do titulo
        {"godzilla",
            "https://image.tmdb.org/t/p/w780/vlmiJOeDMbiyaJCAjFPtlkDcOEv.jpg"}, // arte do titulo
        {"king-kong",
            "https://image.tmdb.org/t/p/w780/nVodCGKYLpqNC8YwQAbivKlWCgZ.jpg"}, // arte do titulo
        {"optimus-prime",
            "https://image.tmdb.org/t/p/w780/2vFuG6bWGyQUzYS9d69E5l85nIz.jpg"}, // arte do titulo
        {"katniss",
            "https://image.tmdb.org/t/p/w342/6WTY6HjXMGxnHilJRVC3eLnu43F.jpg"}, // elenco: Jennifer Lawrence (Katniss Everdeen)
        {"bella-e-edward",
            "https://image.tmdb.org/t/p/w780/weAYfu6FfrNxEDJ3xH1XpgQcqUv.jpg"}, // arte do titulo
        {"detetive-pikachu",
            "https://image.tmdb.org/t/p/w780/yXybBEC45p84D0Ky7GmQQYrclVr.jpg"}, // arte do titulo
        {"wandinha",
            "https://image.tmdb.org/t/p/w342/lftmmrZSSHfWpPxBUEc20On8GH0.jpg"}, // elenco: Jenna Ortega (Wednesday Addams)
        {"onze",
            "https://image.tmdb.org/t/p/w342/7dTkMQCAX8Fi4DuNTmyLrbZUUie.jpg"}, // elenco: Millie Bobby Brown (Eleven / Jane Hopper)
        {"round-6",
            "https://image.tmdb.org/t/p/w342/lx8oiTXL9lIx78KOXlrlvNfoz43.jpg"}, // elenco: Lee Jung-jae (Seong Gi-hun / Player 456)
        {"professor",
            "https://image.tmdb.org/t/p/w342/2TGPhdpRC5wjdFEJqnLYiN5kbwg.jpg"}, // elenco: Álvaro Morte (Profesor)
        {"walter-white",
            "https://image.tmdb.org/t/p/w342/kNyTXGkiSP8W4Gs60hF7UoxZnWN.jpg"}, // elenco: Bryan Cranston (Walter White)
        {"saul-goodman",
            "https://image.tmdb.org/t/p/w342/rF0Lb6SBhGSTvjRffmlKRSeI3jE.jpg"}, // elenco: Bob Odenkirk (Jimmy McGill)
        {"rick-grimes",
            "https://image.tmdb.org/t/p/w780/rAOjnEFTuNysY7bot8zonhImGMh.jpg"}, // arte do titulo
        {"daenerys",
            "https://image.tmdb.org/t/p/w342/iFY6t7Ux9r70WB7Sp0TTVz6eGtm.jpg"}, // elenco: Emilia Clarke (Daenerys Targaryen)
        {"rhaenyra",
            "https://image.tmdb.org/t/p/w342/9Zlmb7VmtVCxkLq5yqFFRRxCaED.jpg"}, // elenco: Emma D'Arcy (Queen Rhaenyra Targaryen)
        {"joel-e-ellie",
            "https://image.tmdb.org/t/p/w780/lY2DhbA7Hy44fAKddr06UrXWWaQ.jpg"}, // arte do titulo
        {"geralt",
            "https://image.tmdb.org/t/p/w342/7UIm9RoBnlqS1uLlbElAY8urdWD.jpg"}, // elenco: Liam Hemsworth (Geralt of Rivia)
        {"tommy-shelby",
            "https://image.tmdb.org/t/p/w342/llkbyWKwpfowZ6C8peBjIV9jj99.jpg"}, // elenco: Cillian Murphy (Thomas Shelby)
        {"ragnar",
            "https://image.tmdb.org/t/p/w780/13kblIK8DnxMurcRDkeyy2sGR7v.jpg"}, // arte do titulo
        {"jonas-dark",
            "https://image.tmdb.org/t/p/w342/m3Mo38afbKmy9EOsfmUagvTFM9q.jpg"}, // elenco: Louis Hofmann (Jonas Kahnwald)
        {"lupin",
            "https://image.tmdb.org/t/p/w342/Uuy6WuizieB4fOIGFp0gY90Yq2.jpg"}, // elenco: Omar Sy (Assane Diop)
        {"bridgerton",
            "https://image.tmdb.org/t/p/w780/6umsRLI7t0ydFwCl0JNEIO0q2LH.jpg"}, // arte do titulo
        {"emily-paris",
            "https://image.tmdb.org/t/p/w342/5bhcp0CyTdHgfW8x45ZKewDnjMc.jpg"}, // elenco: Lily Collins (Emily Cooper)
        {"johnny-lawrence",
            "https://image.tmdb.org/t/p/w342/1n1a8jM9lmk7lfDxtZoOesTkIIU.jpg"}, // elenco: William Zabka (Johnny Lawrence)
        {"capitao-patria",
            "https://image.tmdb.org/t/p/w342/xx3As5SWcE8vYOKZgtjDjqmT3jc.jpg"}, // elenco: Antony Starr (Homelander)
        {"lucy-fallout",
            "https://image.tmdb.org/t/p/w342/5PscK9HNXGFQMIxkpbR8ObB7vuR.jpg"}, // elenco: Ella Purnell (Lucy MacLean)
        {"sherlock",
            "https://image.tmdb.org/t/p/w342/wz3MRiMmoz6b5X3oSzMRC9nLxY1.jpg"}, // elenco: Benedict Cumberbatch (Sherlock Holmes)
        {"doutor-who",
            "https://image.tmdb.org/t/p/w342/zS6EO1GsfOiuyaa66YqmUPWDX78.jpg"}, // elenco: Jodie Whittaker (The Doctor)
        {"friends",
            "https://image.tmdb.org/t/p/w780/l0qVZIpXtIo7km9u5Yqh0nKPOr5.jpg"}, // arte do titulo
        {"michael-scott",
            "https://image.tmdb.org/t/p/w780/bY2J2Jq8rSrKm5xCFtzYzqFh44o.jpg"}, // arte do titulo
        {"jake-peralta",
            "https://image.tmdb.org/t/p/w342/1IMFL7zYX793TsKOeGbIrlB0uiZ.jpg"}, // elenco: Andy Samberg (Jake Peralta)
        {"meredith-grey",
            "https://image.tmdb.org/t/p/w342/yPd4G2RcjXQPNWkKUPbWh5v1flC.jpg"}, // elenco: Ellen Pompeo (Meredith Grey)
        {"sam-e-dean",
            "https://image.tmdb.org/t/p/w780/lirPqYLTtd6XZqGn4cS1wiesTq0.jpg"}, // arte do titulo
        {"lucifer",
            "https://image.tmdb.org/t/p/w342/zhjIyqpk5bsYgxsh5bSeS6VZtHm.jpg"}, // elenco: Tom Ellis (Lucifer Morningstar)
        {"joe-goldberg",
            "https://image.tmdb.org/t/p/w342/3ekfkoj3YmRlCtez4OOZoVPiO7a.jpg"}, // elenco: Penn Badgley (Joe Goldberg)
        {"jinx",
            "https://image.tmdb.org/t/p/w780/5cvnxEHT3e39DvT6ARw4GNCFrB0.jpg"}, // arte do titulo
        {"mickey",
            "https://image.tmdb.org/t/p/w780/89BPrKS6BoktBPTfWcHMQrFNo8s.jpg"}, // arte do titulo
        {"moana",
            "https://image.tmdb.org/t/p/w780/qLVNZFHYUR6Li64He67SWl6BHQe.jpg"}, // arte do titulo
        {"elsa",
            "https://image.tmdb.org/t/p/w780/rj58WQ9ImI0mYDptXdM7euX1Wjt.jpg"}, // arte do titulo
        {"simba",
            "https://image.tmdb.org/t/p/w780/wXsQvli6tWqja51pYxXNG1LFIGV.jpg"}, // arte do titulo
        {"woody",
            "https://image.tmdb.org/t/p/w780/8AqWECiUHnz1Crj69uB9vhiK9Le.jpg"}, // arte do titulo
        {"buzz",
            "https://image.tmdb.org/t/p/w780/q62bpQ67qaXY0u6b2wFEnQYIbPd.jpg"}, // arte do titulo
        {"nemo",
            "https://image.tmdb.org/t/p/w780/eCynaAOgYYiw5yN5lBwz3IxqvaW.jpg"}, // arte do titulo
        {"dory",
            "https://image.tmdb.org/t/p/w780/wijltj1toRcicHlCn8Cpsp4yPXe.jpg"}, // arte do titulo
        {"shrek",
            "https://image.tmdb.org/t/p/w780/2Biv1mSzaaxWOqvcnDZn4GcYEAb.jpg"}, // arte do titulo
        {"fiona",
            "https://image.tmdb.org/t/p/w780/b33E34IywGC4NWYY3G1ck7uehNF.jpg"}, // arte do titulo
        {"po",
            "https://image.tmdb.org/t/p/w780/qdthf9WrRDSaIkGVQGhhJ9pz1hn.jpg"}, // arte do titulo
        {"sonic",
            "https://image.tmdb.org/t/p/w780/stmYfCUGd8Iy6kAMBr6AmWqx8Bq.jpg"}, // arte do titulo
        {"mario",
            "https://image.tmdb.org/t/p/w780/9n2tJBplPbgR2ca05hS5CKXwP2c.jpg"}, // arte do titulo
        {"minions",
            "https://image.tmdb.org/t/p/w780/wKrxeY6lbu7KFBsWVcMH6M8avwr.jpg"}, // arte do titulo
        {"gru",
            "https://image.tmdb.org/t/p/w780/2XSeKDmIa2KxaiJy4J9e8FrIZhk.jpg"}, // arte do titulo
        {"stitch",
            "https://image.tmdb.org/t/p/w780/AcxbOWUbwtIEDisfuhNGHQNfnMK.jpg"}, // arte do titulo
        {"mirabel",
            "https://image.tmdb.org/t/p/w780/3G1Q5xF40HkUBJXxt2DQgQzKTp5.jpg"}, // arte do titulo
        {"miguel-coco",
            "https://image.tmdb.org/t/p/w780/g7CHF8gTLGooTbP4GznIGwaqAGL.jpg"}, // arte do titulo
        {"alegria",
            "https://image.tmdb.org/t/p/w780/jJKZaTBNenlFclQyjrnvzkRmvWE.jpg"}, // arte do titulo
        {"ansiedade",
            "https://image.tmdb.org/t/p/w780/xg27NrXi7VXCGUr7MG75UqLl6Vg.jpg"}, // arte do titulo
        {"mcqueen",
            "https://image.tmdb.org/t/p/w780/sd4xN5xi8tKRPrJOWwNiZEile7f.jpg"}, // arte do titulo
        {"bob-esponja",
            "https://image.tmdb.org/t/p/w780/6ZnHQKcqQ8nmfP6woZu2v5EtXoW.jpg"}, // arte do titulo
        {"chase-patrulha",
            "https://image.tmdb.org/t/p/w780/a17F3zXnmuwqxfiDa46mtlosjrv.jpg"}, // arte do titulo
        {"bluey",
            "https://image.tmdb.org/t/p/w780/tWdNZ3xuFBhJ2ZoQ9vShNGHTb85.jpg"}, // arte do titulo
        {"peppa",
            "https://image.tmdb.org/t/p/w780/r9QAxAW2KGQaVnEOxXKJuZ6RSJe.jpg"}, // arte do titulo
        {"masha",
            "https://image.tmdb.org/t/p/w780/mZmxNM7XMMT1QroznAQWmRf7duP.jpg"}, // arte do titulo
        {"monica",
            "https://image.tmdb.org/t/p/w780/zN5eohKqT9Rww6m7PQOfyCXPi4.jpg"}, // arte do titulo
        {"aladdin",
            "https://image.tmdb.org/t/p/w780/nenJjvfe2Eq8uBMXFJnWj5mw4bi.jpg"}, // arte do titulo
        {"mulan",
            "https://image.tmdb.org/t/p/w780/mUYV0ZdsDEliGaQahcQH1F3grsP.jpg"}, // arte do titulo
        {"tarzan",
            "https://image.tmdb.org/t/p/w780/a0E1mbejev56Ii51hCnYUDj4tZS.jpg"}, // arte do titulo
        {"rapunzel",
            "https://image.tmdb.org/t/p/w780/cWczNud8Y8i8ab0Z4bxos4myWYO.jpg"}, // arte do titulo
        {"bela-e-a-fera",
            "https://image.tmdb.org/t/p/w780/fW4ZCoEZRBqLAJGFQ2g5AdAfPQR.jpg"}, // arte do titulo
        {"cinderela",
            "https://image.tmdb.org/t/p/w780/puJKgNcWaGgMk5VHanSSomUTpmw.jpg"}, // arte do titulo
        {"branca-de-neve",
            "https://image.tmdb.org/t/p/w780/4yWayBvwl9gHXaWrDrAslxjL7mh.jpg"}, // arte do titulo
        {"pinoquio",
            "https://image.tmdb.org/t/p/w780/ikpwuaK0yzNhXO24OeB7cKulhZE.jpg"}, // arte do titulo
        {"aang",
            "https://image.tmdb.org/t/p/w780/kU98MbVVgi72wzceyrEbClZmMFe.jpg"}, // arte do titulo
        {"ben-10",
            "https://image.tmdb.org/t/p/w780/eIRe2cNOhvwPPtGDjFVEXGaMkVg.jpg"}, // arte do titulo
        {"meninas-superpoderosas",
            "https://image.tmdb.org/t/p/w780/gnK2nptRXra4RnKgGqAWFSqP5aG.jpg"}, // arte do titulo
        {"finn-e-jake",
            "https://image.tmdb.org/t/p/w780/d8rse1RgMzXwmZvBpDvcG1VUO2Y.jpg"}, // arte do titulo
        {"gumball",
            "https://image.tmdb.org/t/p/w780/gmO3aezFgDcrhcymhNSJLGZ3CT.jpg"}, // arte do titulo
        {"steven-universo",
            "https://image.tmdb.org/t/p/w780/e5YSF0Inv9eL77jv2WQtNOOB3Bg.jpg"}, // arte do titulo
        {"naruto",
            "https://image.tmdb.org/t/p/w780/mpsYIytXhDXjI9yYC1Fp1S3PxsS.jpg"}, // arte do titulo
        {"sasuke",
            "https://image.tmdb.org/t/p/w780/z0YhJvomqedHF85bplUJEotkN5l.jpg"}, // arte do titulo
        {"goku",
            "https://image.tmdb.org/t/p/w780/ydf1CeiBLfdxiyNTpskM0802TKl.jpg"}, // arte do titulo
        {"vegeta",
            "https://image.tmdb.org/t/p/w780/qA2UwUQbj05aeBMCuC0mHSQ4loE.jpg"}, // arte do titulo
        {"luffy",
            "https://image.tmdb.org/t/p/w780/2rmK7mnchw9Xr3XdiTFSxTTLXqv.jpg"}, // arte do titulo
        {"shanks",
            "https://image.tmdb.org/t/p/w780/wghKvEjM7UzQzQcKnGbDjOyQO13.jpg"}, // arte do titulo
        {"tanjiro",
            "https://image.tmdb.org/t/p/w780/nTvM4mhqNlHIvUkI1gVnW6XP7GG.jpg"}, // arte do titulo
        {"gojo",
            "https://image.tmdb.org/t/p/w780/gmECX1DvFgdUPjtio2zaL8BPYPu.jpg"}, // arte do titulo
        {"itadori",
            "https://image.tmdb.org/t/p/w780/rcEDPOOOUTLFxLLQJggfLffbofe.jpg"}, // arte do titulo
        {"eren",
            "https://image.tmdb.org/t/p/w780/rqbCbjB19amtOtFQbb3K2lgm2zv.jpg"}, // arte do titulo
        {"deku",
            "https://image.tmdb.org/t/p/w780/3ILMlmC30QUnYkY3XEBOyJ82Dqu.jpg"}, // arte do titulo
        {"pikachu",
            "https://image.tmdb.org/t/p/w780/eA0qc5ihjSKG05tdJO4QPgYPAwY.jpg"}, // arte do titulo
        {"sailor-moon",
            "https://image.tmdb.org/t/p/w780/sNCpbcCcRadDBMTh6An1dBMakqr.jpg"}, // arte do titulo
        {"gon",
            "https://image.tmdb.org/t/p/w780/bFKKyCI89Xq98Gul8cGox8K3sZa.jpg"}, // arte do titulo
        {"edward-elric",
            "https://image.tmdb.org/t/p/w780/2UG177tWHy7xRmMKWJHB7nAUmKd.jpg"}, // arte do titulo
        {"l-death-note",
            "https://image.tmdb.org/t/p/w780/z8IPicmEKXUO4I2UDdMEqw7RqOE.jpg"}, // arte do titulo
        {"saitama",
            "https://image.tmdb.org/t/p/w780/s0w8JbuNNxL1YgaHeDWih12C3jG.jpg"}, // arte do titulo
        {"mob",
            "https://image.tmdb.org/t/p/w780/kP5duNJEbTfXpBs6CITsaZ88pQi.jpg"}, // arte do titulo
        {"anya",
            "https://image.tmdb.org/t/p/w780/lysUnU6V0VfcthDbviuVlIqgHOR.jpg"}, // arte do titulo
        {"frieren",
            "https://image.tmdb.org/t/p/w780/rBOnrVlck7BIlGeWVlzYiZeg4l2.jpg"}, // arte do titulo
        {"denji",
            "https://image.tmdb.org/t/p/w780/5DUMPBSnHOZsbBv81GFXZXvDpo6.jpg"}, // arte do titulo
        {"ichigo",
            "https://image.tmdb.org/t/p/w780/o0NsbcIvsllg6CJX0FBFY8wWbsn.jpg"}, // arte do titulo
        {"natsu",
            "https://image.tmdb.org/t/p/w780/bifZUqMGfI2WdPMLKQAiTsJbwCj.jpg"}, // arte do titulo
        {"asta",
            "https://image.tmdb.org/t/p/w780/AsaEmDMgrt9MCCTXxUzY9PtFZko.jpg"}, // arte do titulo
        {"hinata",
            "https://image.tmdb.org/t/p/w780/zr1MDQCPVB5uJEHxiO6Tukn4OjH.jpg"}, // arte do titulo
        {"totoro",
            "https://image.tmdb.org/t/p/w780/zkThiZAaAie8Lw7RAc5yPTOewBV.jpg"}, // arte do titulo
        {"chihiro",
            "https://image.tmdb.org/t/p/w780/mSDsSDwaP3E7dEfUPWy4J0djt4O.jpg"}, // arte do titulo
        {"howl",
            "https://image.tmdb.org/t/p/w780/nv5wwZou159v5OC61i4ElR7OqyY.jpg"}, // arte do titulo
        {"yoon-se-ri",
            "https://image.tmdb.org/t/p/w342/i6fASFvO3mUceZJvipn4RiLHA44.jpg"}, // elenco: 손예진 (Yoon Se-ri)
        {"kim-shin",
            "https://image.tmdb.org/t/p/w342/ocGoFb6TrK3uWGXt4WnuibUG1vD.jpg"}, // elenco: Gong Yoo (Goblin / Kim Shin)
        {"descendentes-do-sol",
            "https://image.tmdb.org/t/p/w780/4ODaZrnKT7iM6sfgDB8ud8FdrVr.jpg"}, // arte do titulo
        {"beleza-verdadeira",
            "https://image.tmdb.org/t/p/w780/3E1GroTJCRdIYHa5n62GqjmqxQR.jpg"}, // arte do titulo
        {"vincenzo",
            "https://image.tmdb.org/t/p/w342/kgjb5OppOVTh5tz3hhnfDVnTvDv.jpg"}, // elenco: Song Joong-ki (Vincenzo Cassano / Park Joo-hyung)
        {"rainha-das-lagrimas",
            "https://image.tmdb.org/t/p/w780/wcP3FsRLog4GNEs9PFrDKKQdcof.jpg"}, // arte do titulo
        {"meu-demonio-favorito",
            "https://image.tmdb.org/t/p/w780/eSB0fD6CbNW3LT8Z55V07fmYFpo.jpg"}, // arte do titulo
        {"sorriso-real",
            "https://image.tmdb.org/t/p/w780/rHiz6GHA2bUPEtTDZvhbTmzlNm6.jpg"}, // arte do titulo
        {"pretendente-surpresa",
            "https://image.tmdb.org/t/p/w780/9XvDKzoFqDLepuC3K3FFXCuD8jc.jpg"}, // arte do titulo
        {"hometown-cha-cha-cha",
            "https://image.tmdb.org/t/p/w780/2avhn5tACIdOp9F5EhNytbChJib.jpg"}, // arte do titulo
        {"ae-sun",
            "https://image.tmdb.org/t/p/w780/a9qlroMOHewiDsUR93PYMVfpbF5.jpg"}, // arte do titulo
        {"amor-oculto",
            "https://image.tmdb.org/t/p/w780/wQlJJJ50gKphCci0SmoetUXmJN4.jpg"}, // arte do titulo
        {"tudo-bem-nao-ser-normal",
            "https://image.tmdb.org/t/p/w780/2PwRiIWNJFcKIQtIdTChq0IeSlx.jpg"}, // arte do titulo
        {"jang-man-wol",
            "https://image.tmdb.org/t/p/w342/moZiUEc02xTy0qI038ZoS9o5szf.jpg"}, // elenco: IU (Jang Man-wol)
        {"woo-young-woo",
            "https://image.tmdb.org/t/p/w342/2PqeVq0KV1pEUgeeSquk2ljfMR0.jpg"}, // elenco: 박은빈 (Woo Young-woo)
        {"nosso-eterno-verao",
            "https://image.tmdb.org/t/p/w780/A4WAgjXnuCHWdY5TYyLf2wvAIPD.jpg"}, // arte do titulo
        {"pennywise",
            "https://image.tmdb.org/t/p/w780/tcheoA2nPATCm2vvXw2hVQoaEFD.jpg"}, // arte do titulo
        {"annabelle",
            "https://image.tmdb.org/t/p/w780/pWZ0srAfPx4XyJMlFkKBlmYfx3C.jpg"}, // arte do titulo
        {"ed-e-lorraine",
            "https://image.tmdb.org/t/p/w780/ecKQlAEG95k62SMGhvX83oEqANK.jpg"}, // arte do titulo
        {"a-freira",
            "https://image.tmdb.org/t/p/w780/cMnVmutb5mVgIBeiMOncAbwNjvG.jpg"}, // arte do titulo
        {"michael-myers",
            "https://image.tmdb.org/t/p/w780/8VjIXC2x8SHwAO52rfFpejKL4wc.jpg"}, // arte do titulo
        {"jason",
            "https://image.tmdb.org/t/p/w780/c8nLNYQICkUhx1F2MakabvVJORS.jpg"}, // arte do titulo
        {"freddy-krueger",
            "https://image.tmdb.org/t/p/w780/nzSjTiecdosBfwMGAdpt9CxltCI.jpg"}, // arte do titulo
        {"ghostface",
            "https://image.tmdb.org/t/p/w780/4w6nQYAY0eb7B0VVRDXilXcgAUV.jpg"}, // arte do titulo
        {"jigsaw",
            "https://image.tmdb.org/t/p/w780/ok4ot3YbfDYZcINXf91JUfq3maB.jpg"}, // arte do titulo
        {"o-exorcista",
            "https://image.tmdb.org/t/p/w780/xcjJ5khg2yzOa282mza39Lbrm7j.jpg"}, // arte do titulo
        {"hereditario",
            "https://image.tmdb.org/t/p/w780/pS9Aub8MPyQbENblGD8mHeaqMuv.jpg"}, // arte do titulo
        {"corra",
            "https://image.tmdb.org/t/p/w780/bBQHALHRAaaORlPNXv7fNcRXYdx.jpg"}, // arte do titulo
        {"um-lugar-silencioso",
            "https://image.tmdb.org/t/p/w780/nHRUtBwFNnNN70vcQ7lAsjc2T6S.jpg"}, // arte do titulo
        {"a-bruxa",
            "https://image.tmdb.org/t/p/w780/nKtwArjSVoS5EmOfVhlMid9SWRv.jpg"}, // arte do titulo
        {"sorria",
            "https://image.tmdb.org/t/p/w780/kMZIMqEXO5MFd5Y1Ha2jZZF4pvF.jpg"}, // arte do titulo
        {"fale-comigo",
            "https://image.tmdb.org/t/p/w780/46Os8U0DEPmI0OnvKDxucl6SLVZ.jpg"}, // arte do titulo
        {"art-o-palhaco",
            "https://image.tmdb.org/t/p/w780/4QJtcL4D3abqdX6Snrk8ciRkroa.jpg"}, // arte do titulo
    };

    private static final Map<String, String> BY_ID =
        new HashMap<String, String>();

    static {
        for (String[] row : ART) BY_ID.put(row[0], row[1]);
    }

    /** URL do manifest pro id, ou "" se nao houver. */
    static String urlFor(String id) {
        String url = id == null ? null : BY_ID.get(id);
        return AvatarCatalogCore.isTmdbImageUrl(url)
            ? url : "";
    }

    static int count() { return ART.length; }
}
