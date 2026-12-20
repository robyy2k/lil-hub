'use strict';
/* Lil Hub PC v2.0.19 - Windows/Linux, no nivel do Android.
   Mesma conta/perfis/curtidas/playlists/continuar/fila do
   celular e do projetor (sync.js + merge.js), titulo/sinopse
   PT-BR, fontes dubladas, musica com radio do YouTube Music,
   letra karaoke, crossfade/EQ, sleep timer, videoclipe,
   download offline e TV ao vivo. */
const $ = s => document.querySelector(s);
const esc = s => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;');
/* Tipo de titulo vindo de fora (sync/backup/catalogo) so pode
   ser movie ou series: qualquer outra coisa vira movie, nunca
   entra cru em HTML/atributo. */
const normType = t => t === 'series' ? 'series' : 'movie';
const numOr0 = v => Number.isFinite(Number(v)) ? Number(v) : 0;
/* Fundo via CSS so com https parseado e atribuido pelo DOM
   (sem url(...) montado em string de HTML). */
function setCssBg(el, url, gradient) {
  if (!el) return;
  let u = null;
  try { u = new URL(String(url || '')); } catch (e) {}
  if (!u || u.protocol !== 'https:') return;
  el.style.backgroundImage = (gradient ? gradient + ',' : '')
    + 'url(' + JSON.stringify(u.href) + ')';
}
const norm = s => String(s || '').toLowerCase()
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-z0-9 ]/g, ' ').replace(/ +/g, ' ').trim();
const P = window.Prefs;
let toastTimer = 0;
window.toast = function (msg) {
  const t = $('#toast'); t.textContent = msg;
  t.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.add('hidden'), 3400);
};
const toast = window.toast;
/* Logo quebrada some sem handler inline (CSP bloqueia). */
document.addEventListener('error', e => {
  const t = e.target;
  if (t && t.tagName === 'IMG'
      && t.classList.contains('js-remove-on-error')) t.remove();
}, true);
async function fetchTimed(url, ms, signal) {
  const c = new AbortController();
  const to = setTimeout(() => c.abort(), ms || 15000);
  const onAbort = () => c.abort();
  if (signal) {
    if (signal.aborted) c.abort();
    else signal.addEventListener('abort', onAbort, { once: true });
  }
  try { return await fetch(url, { signal: c.signal }); }
  finally {
    clearTimeout(to);
    if (signal) signal.removeEventListener('abort', onAbort);
  }
}
async function getJson(url, ms, signal) {
  try {
    const r = await fetchTimed(url, ms || 15000, signal);
    if (!r.ok) return null;
    return await r.json();
  } catch (e) { return null; }
}
async function getText(url, ms, signal) {
  try {
    const r = await fetchTimed(url, ms || 20000, signal);
    if (!r.ok) return '';
    return await r.text();
  } catch (e) { return ''; }
}
const fmtT = s => {
  s = Math.max(0, Math.floor(s || 0));
  const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h ? h + ':' + String(m).padStart(2, '0') + ':' + ss
    : m + ':' + ss;
};

/* Icones desenhados, mesmo traco minimalista, sem emote. */
const ICONS = {
  play: '<path class="fill" d="M8 5v14l11-7z"/>',
  pause: '<rect class="fill" x="6" y="5" width="4" height="14" rx="1"/><rect class="fill" x="14" y="5" width="4" height="14" rx="1"/>',
  next: '<path class="fill" d="M6 6l8 6-8 6z"/><rect class="fill" x="16" y="6" width="2.6" height="12" rx="1"/>',
  prev: '<path class="fill" d="M18 6l-8 6 8 6z"/><rect class="fill" x="5.4" y="6" width="2.6" height="12" rx="1"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  fwd: '<path d="M9 5l7 7-7 7"/>',
  heart: '<path d="M12 20.2C5.2 15.8 3.2 12.4 3.2 8.9c0-3.1 2.3-5.1 5-5.1 1.6 0 3 .9 3.8 2.3.8-1.4 2.2-2.3 3.8-2.3 2.7 0 5 2 5 5.1 0 3.5-2 6.9-8.8 11.3z"/>',
  heartFill: '<path class="fill" d="M12 20.2C5.2 15.8 3.2 12.4 3.2 8.9c0-3.1 2.3-5.1 5-5.1 1.6 0 3 .9 3.8 2.3.8-1.4 2.2-2.3 3.8-2.3 2.7 0 5 2 5 5.1 0 3.5-2 6.9-8.8 11.3z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  download: '<path d="M12 4v11m0 0l-4.5-4.5M12 15l4.5-4.5M5 20h14"/>',
  noDownload: '<circle cx="12" cy="12" r="8.5"/><path d="M6 6l12 12"/>',
  queue: '<path d="M4 6.5h9.5M4 11.5h9.5M4 16.5h5.5"/><path class="fill" d="M14.5 13.5l6 3.5-6 3.5z"/>',
  expand: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  shrink: '<path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/>',
  shuffle: '<path d="M4 7h4l8 10h4m0 0l-3-3m3 3l-3 3M4 17h4l2.5-3M13.5 10L16 7h4m0 0l-3-3m3 3l-3 3"/>',
  repeat: '<path d="M17 3l3 3-3 3"/><path d="M20 6H8a4 4 0 0 0-4 4v1M7 21l-3-3 3-3"/><path d="M4 18h12a4 4 0 0 0 4-4v-1"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
  sliders: '<path d="M5 7h9M18 7h1M5 12h3M12 12h7M5 17h11M20 17h-1"/><circle cx="16" cy="7" r="2.2"/><circle cx="10" cy="12" r="2.2"/><circle cx="18" cy="17" r="2.2"/>',
  moon: '<path d="M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5z"/>',
  film: '<rect x="3.8" y="4.2" width="16.4" height="15.6" rx="2.6"/><path d="M8.2 4.2v15.6M15.8 4.2v15.6"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3.5 2"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/>',
  share: '<path d="M12 15V4m0 0L8 8m4-4l4 4"/><path d="M5 13v7h14v-7"/>',
  volume: '<path d="M4 10v4h3l5 4V6l-5 4z"/><path d="M15.5 9.5a4 4 0 0 1 0 5M18 7a7.5 7.5 0 0 1 0 10"/>',
  pip: '<rect x="3" y="5" width="18" height="14" rx="2.5"/><rect class="fill" x="12.5" y="12" width="6" height="4.5" rx="1.2"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  search: '<circle cx="10.8" cy="10.8" r="6.4"/><path d="M15.6 15.6L20.4 20.4"/>',
  layers: '<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/>',
  panel: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M15 5v14"/>',
  star: '<path class="fill" d="M12 3.6l2.5 5.2 5.7.8-4.1 4 1 5.7-5.1-2.7-5.1 2.7 1-5.7-4.1-4 5.7-.8z"/>',
  note: '<path d="M9.6 17.6V5.2c2.8 1.4 5.8 2 8.6 2v8"/><ellipse class="fill" cx="7.4" cy="17.7" rx="2.8" ry="2.1"/><ellipse class="fill" cx="16" cy="15.3" rx="2.8" ry="2.1"/>',
  tv: '<rect x="3.2" y="5.6" width="17.6" height="12" rx="2.8"/><path d="M12 17.6v2.8M8.2 20.4h7.6"/>',
  library: '<rect x="4.2" y="4.2" width="6.2" height="15.6" rx="1.6"/><rect x="13.6" y="4.2" width="6.2" height="15.6" rx="1.6"/><path d="M4.2 8.6h6.2"/>',
  gear: '<circle cx="12" cy="12" r="3.1"/><path d="M12 2.8v3M12 18.2v3M2.8 12h3M18.2 12h3M5.5 5.5l2.1 2.1M16.4 16.4l2.1 2.1M18.5 5.5l-2.1 2.1M7.6 16.4l-2.1 2.1"/>',
  user: '<circle cx="12" cy="8" r="3.6"/><path d="M4.8 20.2c.8-3.6 3.6-5.4 7.2-5.4s6.4 1.8 7.2 5.4"/>',
  info: '<circle cx="12" cy="12" r="8.8"/><circle class="fill" cx="12" cy="7.8" r="1.4"/><path d="M12 11v5.8"/>',
  dotsH: '<circle class="fill" cx="5" cy="12" r="1.8"/><circle class="fill" cx="12" cy="12" r="1.8"/><circle class="fill" cx="19" cy="12" r="1.8"/>',
  dotsV: '<circle class="fill" cx="12" cy="5" r="1.8"/><circle class="fill" cx="12" cy="12" r="1.8"/><circle class="fill" cx="12" cy="19" r="1.8"/>',
  clip: '<rect x="2.8" y="5.2" width="18.4" height="13.6" rx="3"/><path class="fill" d="M10.2 8.6l6 3.4-6 3.4z"/><path d="M7.2 21.2h9.6"/>',
  home: '<path d="M4.2 10.8L12 3.8l7.8 7M6.4 9.4v10.4h11.2V9.4M10.1 19.8V15h3.8v4.8"/>',
  subs: '<rect x="3.2" y="5.4" width="17.6" height="13.2" rx="3"/><path d="M6.6 10.6h10.8M6.6 14.6h6.8"/>',
  puzzle: '<path d="M9.5 4.2c0 2.2 1.1 3.2 2.5 3.2s2.5-1 2.5-3.2h5.3v5.3c-2.2 0-3.2 1.1-3.2 2.5s1 2.5 3.2 2.5v5.3H4.2V4.2z"/>',
  key: '<circle cx="7.6" cy="16" r="4.6"/><path d="M11.2 12.4L19.8 3.8M16.4 7.2l3.2 3.2"/>',
};
const icon = name => '<svg class="icon" viewBox="0 0 24 24">'
  + (ICONS[name] || '') + '</svg>';
document.querySelectorAll('.nav[data-icon]').forEach(b => {
  b.insertAdjacentHTML('afterbegin', icon(b.dataset.icon));
});
/* Busca sem barra fixa no topo: cada menu tem o icone num lugar
   proprio e ele abre o campo flutuante perto dali. */
const searchBtn = (pos, label) =>
  '<button class="search-open pos-' + pos + '" data-search-pos="'
  + pos + '" title="' + esc(label || 'Buscar') + '" aria-label="'
  + esc(label || 'Buscar') + '">' + icon('search') + '</button>';
const SEARCH_PLACEHOLDER = {
  cine: 'Buscar filme, série ou dorama…',
  music: 'Buscar música, artista ou álbum…',
  tv: 'Buscar canal…',
  library: 'Buscar na biblioteca e no Lil Hub…',
  downloads: 'Buscar filme, série ou música…',
  settings: 'Buscar filme, série, dorama, música ou canal…',
  search: 'Buscar de novo…' };
function openSearch(pos) {
  if (pos === 'cine' || view === 'cine' || view === 'cine-search') {
    if (typeof renderCineSearch === 'function') renderCineSearch();
    return;
  }
  if (view === 'music' && $('#music-q')) {
    $('#music-q').focus(); $('#music-q').select();
    return;
  }
  const pop = $('#search-pop'), input = $('#search');
  if (!pop || !input) return;
  pop.className = 'pos-' + (pos || view);
  input.placeholder = SEARCH_PLACEHOLDER[view]
    || SEARCH_PLACEHOLDER.settings;
  input.focus(); input.select();
}
function closeSearch() {
  const pop = $('#search-pop');
  if (pop) pop.className = 'hidden';
  hideSuggest();
}

/* ---------- dados curados + PT-BR (igual Android) ---------- */
let DATA = { known: {}, doramas: [], cdramas: [] };
const GENRE_PT = { Action: 'Ação', Adventure: 'Aventura',
  Animation: 'Animação', Comedy: 'Comédia', Crime: 'Crime',
  Documentary: 'Documentário', Drama: 'Drama', Family: 'Família',
  Fantasy: 'Fantasia', History: 'Histórico', Horror: 'Terror',
  Music: 'Música', Mystery: 'Mistério', Romance: 'Romance',
  'Science Fiction': 'Ficção científica', 'Sci-Fi': 'Ficção científica',
  Thriller: 'Suspense', War: 'Guerra', Western: 'Faroeste',
  Reality: 'Reality', Talk: 'Talk show', News: 'Notícias',
  Kids: 'Infantil', Biography: 'Biografia', Sport: 'Esporte' };
const genrePt = g => {
  const name = String(g || '').trim();
  if (!name || /^undefined$/i.test(name) || /^null$/i.test(name))
    return 'Outros';
  return GENRE_PT[name] || name;
};
const TMDB_HOSTS = [
  'https://tmdb.elfhosted.com',
  'https://94c8cb9f702d-tmdb-addon.baby-beamup.club'];
const tmdbBase = h => h + '/' + encodeURIComponent(
  JSON.stringify({ language: 'pt-BR', provideImdbId: true }));
function looksPt(t) {
  const x = ' ' + norm(t) + ' ';
  if (x.trim().length < 25) return false;
  const pt = [' de ', ' da ', ' do ', ' das ', ' dos ', ' em ',
    ' uma ', ' um ', ' que ', ' para ', ' com ', ' sua ', ' seu ',
    ' ao ', ' na ', ' no ', ' nas ', ' nos ', ' por ', ' pelo ',
    ' pela ', ' quando ', ' depois ', ' sobre '];
  const en = [' the ', ' and ', ' of ', ' to ', ' in ', ' his ',
    ' her ', ' with ', ' when ', ' after ', ' from ', ' who ',
    ' their ', ' he ', ' she ', ' they ', ' is ', ' are '];
  let p = 0, e = 0;
  pt.forEach(w => { if (x.includes(w)) p++; });
  en.forEach(w => { if (x.includes(w)) e++; });
  const accent = /[áàâãéêíóôõúç]/i.test(t || '');
  return (p >= 3 && p >= e) || (accent && p >= 2 && p > e);
}
const ANIME_KNOWN = {"attack on titan": "Attack on Titan", "shingeki no kyojin": "Attack on Titan", "demon slayer": "Demon Slayer: Kimetsu no Yaiba", "demon slayer kimetsu no yaiba": "Demon Slayer: Kimetsu no Yaiba", "kimetsu no yaiba": "Demon Slayer: Kimetsu no Yaiba", "jujutsu kaisen": "Jujutsu Kaisen", "frieren beyond journeys end": "Frieren e a Jornada para o Além", "sousou no frieren": "Frieren e a Jornada para o Além", "solo leveling": "Solo Leveling", "one piece": "One Piece", "naruto": "Naruto", "naruto shippuden": "Naruto Shippuden", "boruto naruto next generations": "Boruto: Naruto Next Generations", "dragon ball": "Dragon Ball", "dragon ball z": "Dragon Ball Z", "dragon ball super": "Dragon Ball Super", "dragon ball daima": "Dragon Ball Daima", "death note": "Death Note", "fullmetal alchemist brotherhood": "Fullmetal Alchemist: Brotherhood", "fullmetal alchemist": "Fullmetal Alchemist", "hunter x hunter": "Hunter x Hunter", "bleach": "Bleach", "bleach thousand year blood war": "Bleach: A Guerra Sangrenta de Mil Anos", "tokyo ghoul": "Tokyo Ghoul", "my hero academia": "My Hero Academia", "boku no hero academia": "My Hero Academia", "chainsaw man": "Chainsaw Man", "spy x family": "Spy x Family", "one punch man": "One Punch Man", "mob psycho 100": "Mob Psycho 100", "vinland saga": "Vinland Saga", "berserk": "Berserk", "cowboy bebop": "Cowboy Bebop", "neon genesis evangelion": "Neon Genesis Evangelion", "code geass": "Code Geass", "steins gate": "Steins;Gate", "re zero starting life in another world": "Re:Zero - Começando uma Vida em Outro Mundo", "re zero kara hajimeru isekai seikatsu": "Re:Zero - Começando uma Vida em Outro Mundo", "sword art online": "Sword Art Online", "fairy tail": "Fairy Tail", "black clover": "Black Clover", "haikyu": "Haikyu!!", "haikyuu": "Haikyu!!", "slam dunk": "Slam Dunk", "yu yu hakusho": "Yu Yu Hakusho", "saint seiya": "Os Cavaleiros do Zodíaco", "knights of the zodiac": "Os Cavaleiros do Zodíaco", "sailor moon": "Sailor Moon", "pokemon": "Pokémon", "digimon adventure": "Digimon Adventure", "yu gi oh": "Yu-Gi-Oh!", "doraemon": "Doraemon", "detective conan": "Detetive Conan", "case closed": "Detetive Conan", "gintama": "Gintama", "jojos bizarre adventure": "JoJo's Bizarre Adventure", "kaguya sama love is war": "Kaguya-sama: O Amor é Guerra", "the promised neverland": "The Promised Neverland", "yakusoku no neverland": "The Promised Neverland", "dr stone": "Dr. Stone", "fire force": "Fire Force", "enen no shouboutai": "Fire Force", "that time i got reincarnated as a slime": "That Time I Got Reincarnated as a Slime", "tensei shitara slime datta ken": "That Time I Got Reincarnated as a Slime", "mushoku tensei jobless reincarnation": "Mushoku Tensei", "overlord": "Overlord", "classroom of the elite": "Classroom of the Elite", "youkoso jitsuryoku shijou shugi no kyoushitsu e": "Classroom of the Elite", "horimiya": "Horimiya", "your lie in april": "Your Lie in April", "shigatsu wa kimi no uso": "Your Lie in April", "a silent voice": "A Voz do Silêncio", "koe no katachi": "A Voz do Silêncio", "weathering with you": "O Tempo com Você", "tenki no ko": "O Tempo com Você", "suzume": "Suzume", "suzume no tojimari": "Suzume", "howls moving castle": "O Castelo Animado", "my neighbor totoro": "Meu Amigo Totoro", "princess mononoke": "Princesa Mononoke", "grave of the fireflies": "Túmulo dos Vagalumes", "ponyo": "Ponyo", "arrietty": "O Mundo dos Pequeninos", "the wind rises": "Vidas ao Vento", "demon slayer kimetsu no yaiba the movie mugen train": "Demon Slayer: Mugen Train - O Filme", "kaiju no 8": "Kaiju No. 8", "dandadan": "Dandadan", "sakamoto days": "Sakamoto Days", "blue lock": "Blue Lock", "wind breaker": "Wind Breaker", "mashle": "Mashle", "the apothecary diaries": "Diários de uma Apotecária", "kusuriya no hitorigoto": "Diários de uma Apotecária", "delicious in dungeon": "Delicious in Dungeon", "dungeon meshi": "Delicious in Dungeon", "tower of god": "Tower of God", "parasyte the maxim": "Parasyte: The Maxim", "kiseijuu sei no kakuritsu": "Parasyte: The Maxim", "made in abyss": "Made in Abyss", "violet evergarden": "Violet Evergarden", "a place further than the universe": "Um Lugar Além do Universo", "sora yori mo tooi basho": "Um Lugar Além do Universo", "the rising of the shield hero": "The Rising of the Shield Hero", "tate no yuusha no nariagari": "The Rising of the Shield Hero", "konosuba": "KonoSuba", "kono subarashii sekai ni shukufuku wo": "KonoSuba", "no game no life": "No Game No Life", "the quintessential quintuplets": "As Quíntuplas", "gotoubun no hanayome": "As Quíntuplas", "rent a girlfriend": "Rent-A-Girlfriend", "kanojo okarishimasu": "Rent-A-Girlfriend", "tokyo revengers": "Tokyo Revengers", "jujutsu kaisen 0": "Jujutsu Kaisen 0", "one piece film red": "One Piece Film: Red", "dragon ball super super hero": "Dragon Ball Super: Super Hero", "spy x family code white": "Spy x Family: Código Branco", "the boy and the heron": "O Menino e a Garça", "kimi tachi wa dou ikiru ka": "O Menino e a Garça", "look back": "Look Back", "chainsaw man the movie reze arc": "Chainsaw Man: O Filme - Arco da Reze"};
/* Nome brasileiro conhecido (mapa geral + animes), casando
   tambem sem sufixo de temporada/arco, igual Android. */
const FILM_KNOWN = {
  'avengers endgame': 'Vingadores: Ultimato',
  'avengers infinity war': 'Vingadores: Guerra Infinita',
  'the avengers': 'Os Vingadores',
  'spider man no way home': 'Homem-Aranha: Sem Volta para Casa',
  'spider man far from home': 'Homem-Aranha: Longe de Casa',
  'spider man homecoming': 'Homem-Aranha: De Volta ao Lar',
  'the batman': 'Batman', 'the dark knight': 'Batman: O Cavaleiro das Trevas',
  'dune': 'Duna', 'dune part two': 'Duna: Parte Dois',
  'the lord of the rings the fellowship of the ring':
    'O Senhor dos Anéis: A Sociedade do Anel',
  'the lord of the rings the two towers':
    'O Senhor dos Anéis: As Duas Torres',
  'the lord of the rings the return of the king':
    'O Senhor dos Anéis: O Retorno do Rei',
  'harry potter and the philosopher s stone':
    'Harry Potter e a Pedra Filosofal',
  'harry potter and the sorcerer s stone':
    'Harry Potter e a Pedra Filosofal',
  'the shawshank redemption': 'Um Sonho de Liberdade',
  'the hunger games catching fire': 'Jogos Vorazes: Em Chamas',
  'the hunger games': 'Jogos Vorazes',
  'interstellar': 'Interestelar', 'inception': 'A Origem',
  'the matrix': 'Matrix', 'john wick': 'John Wick: De Volta ao Jogo',
  'top gun maverick': 'Top Gun: Maverick',
  'the super mario bros movie': 'Super Mario Bros.: O Filme',
  'inside out': 'Divertida Mente', 'inside out 2': 'Divertida Mente 2',
  'coco': 'Viva: A Vida é uma Festa', 'up': 'Up: Altas Aventuras',
  'finding nemo': 'Procurando Nemo', 'toy story': 'Toy Story',
  'the lion king': 'O Rei Leão', 'frozen': 'Frozen: Uma Aventura Congelante',
  'beauty and the beast': 'A Bela e a Fera',
  'stranger things': 'Stranger Things',
  'the last of us': 'The Last of Us',
  'house of the dragon': 'A Casa do Dragão',
  'game of thrones': 'Game of Thrones',
  'the boys': 'The Boys', 'wednesday': 'Wandinha',
  'money heist': 'La Casa de Papel',
  'la casa de papel': 'La Casa de Papel',
  'the witcher': 'The Witcher', 'breaking bad': 'Breaking Bad',
  'the office': 'The Office', 'friends': 'Friends' };
function knownTitle(orig) {
  const lookup = k => DATA.known[k] || ANIME_KNOWN[k]
    || FILM_KNOWN[k] || '';
  let t = norm(orig).replace(/ s /g, 's ');
  let k = lookup(t);
  if (k) return k;
  for (let i = 0; i < 4; i++) {
    const stripped = t
      .replace(/ (the )?(final )?season( \d+)?$/, '')
      .replace(/ temporada( \d+)?$/, '')
      .replace(/ (part|parte|cour)( \d+)?$/, '')
      .replace(/ \d+(st|nd|rd|th) season$/, '').trim();
    if (stripped === t) break;
    t = stripped;
    k = lookup(t);
    if (k) return k;
  }
  if (t.endsWith(' arc')) {
    const words = t.split(' ');
    for (let drop = 2; drop <= 5 && drop < words.length; drop++) {
      k = lookup(words.slice(0, words.length - drop).join(' '));
      if (k) return k;
    }
  }
  return '';
}
function looksPtName(t) {
  if (!t || !String(t).trim()) return false;
  if (looksPt(t)) return true;
  const x = ' ' + norm(t) + ' ';
  const pt = [' de ', ' do ', ' da ', ' dos ', ' das ', ' em ',
    ' no ', ' na ', ' nos ', ' nas ', ' um ', ' uma ', ' que ',
    ' para ', ' com ', ' sem ', ' ao ', ' os ', ' as ', ' meu ',
    ' minha ', ' seu ', ' sua ', ' volta ', ' retorno ',
    ' comeco ', ' fim ', ' noite ', ' amor ', ' coracao ',
    ' segredo ', ' verdade ', ' mundo ', ' cidade ', ' escola ',
    ' amizade ', ' grande ', ' pequeno ', ' ultima ',
    ' primeiro ', ' batalha ', ' poder ', ' destino ', ' sonho '];
  let hits = 0;
  pt.forEach(w => { if (x.includes(w)) hits++; });
  return hits >= 2
    || (/[áàâãéêíóôõúç]/i.test(t) && hits >= 1);
}
/* Anime comprovado/marcado; Animacao sozinha pode ser
   ocidental e nao entra na traducao literal. */
function isStrongAnimePc(it) {
  if (!it) return false;
  const gs = (it.genres || []).join(' ').toLowerCase();
  const id = String(it.id || '').toLowerCase();
  if (it.animeOrigin || gs.includes('anime')
      || id.startsWith('afhd:') || id.startsWith('anilist:')
      || id.startsWith('kitsu:') || id.startsWith('mal:')
      || id.startsWith('nikaanime')) return true;
  const orig = it.origTitle || it.title || '';
  if (knownTitle(orig)) return true;
  if (/[\u3040-\u30ff\u3400-\u9fff]/.test(orig)) return true;
  return /anim/.test(gs)
    && (gs.includes('japan') || gs.includes('japones'));
}
async function translateTextPc(text) {
  try {
    const r = await fetchTimed(
      'https://translate.googleapis.com/translate_a/single'
      + '?client=gtx&sl=auto&tl=pt-BR&dt=t&q='
      + encodeURIComponent(text), 12000);
    if (!r.ok) return '';
    const a = await r.json();
    return ((a && a[0]) || []).map(p => p && p[0] || '')
      .join('').trim();
  } catch (e) { return ''; }
}
function fallbackSyn(it) {
  const series = it.type === 'series';
  const gs = (it.genres || []).slice(0, 3).map(genrePt)
    .filter((v, i, a) => a.indexOf(v) === i).join(', ');
  let s = (series ? 'Série' : 'Filme')
    + (gs ? ' de ' + gs.toLowerCase() : '')
    + (it.year ? ', de ' + it.year : '') + '. ';
  s += series
    ? 'Uma história pra acompanhar episódio a episódio, com '
      + 'personagens e reviravoltas que prendem do começo ao '
      + 'fim de cada temporada. '
    : 'Uma história completa pra assistir de uma vez, daquelas '
      + 'que prendem a atenção até o fim. ';
  if (it.rating > 0)
    s += 'Nota ' + it.rating.toFixed(1).replace('.', ',')
      + ' no catálogo. ';
  return s + 'Disponível dublado e legendado no Lil Cine.';
}
let ptCache = {};
try {
  ptCache = JSON.parse(localStorage.getItem('ptmeta2') || 'null')
    || JSON.parse(localStorage.getItem('ptmeta') || '{}');
} catch (e) {}
function ptPrepare(it) {
  it.type = normType(it.type);
  if (it.seasonHint != null) it.seasonHint = numOr0(it.seasonHint);
  if (it.episodeHint != null)
    it.episodeHint = numOr0(it.episodeHint);
  it.origTitle = it.origTitle || it.title;
  const known = knownTitle(it.origTitle) || knownTitle(it.title);
  if (known) it.title = known;
  if (!looksPt(it.syn)) it.syn = fallbackSyn(it);
  const c = ptCache[it.type + '|' + it.id];
  if (c) {
    /* Nome brasileiro conhecido manda: cache antigo com o
       titulo original (ex.: Kusuriya no Hitorigoto) nao pode
       sobrescrever "Diarios de uma Apotecaria". */
    if (c.title && !known) it.title = c.title;
    if (known) it.title = known;
    if (c.detailTitle && !known) it.detailTitle = c.detailTitle;
    if (c.syn) it.syn = c.syn;
    if (c.imdbId) it.imdbId = c.imdbId;
    if (c.videos) it.ptVideos = c.videos;
    const anime = c.anime != null ? !!c.anime
      : isStrongAnimePc(it);
    const titleOk = !!known || !!c.detailTitle
      || (!!c.title && norm(c.title) !== norm(it.origTitle))
      || looksPtName(c.title || it.title);
    /* Sem titulo PT (anime, dorama, filme ou serie) o cache
       nao congela: tenta de novo ate achar o nome brasileiro
       ou a traducao do detalhe. */
    it.ptDone = !!c.complete && titleOk;
  }
  return it;
}
/* Localize com fila (max. 4 por vez) e dedupe por titulo:
   antes cada card disparava o seu e callbacks se perdiam
   quando ja havia um em andamento. Prioridade (detalhe/
   fontes) fura a fila. Falha nao repete por 5 min. */
const localizeJobs = new Map(), localizeQueue = [];
let localizeActive = 0;
const localizeFailAt = new Map();
function localize(it, refresh, priority) {
  if (!it || (it.ptDone
      && !(priority && it.type === 'series' && !it.ptVideos)))
    return Promise.resolve(it);
  const key = it.type + '|' + it.id;
  const failAt = localizeFailAt.get(key) || 0;
  if (!priority && Date.now() - failAt < 5 * 60 * 1000)
    return Promise.resolve(it);
  let job = localizeJobs.get(key);
  if (job) {
    if (refresh && !job.callbacks.includes(refresh))
      job.callbacks.push(refresh);
    // mesmo titulo, objeto novo (card re-renderizado): o
    // resultado tambem vale pra ele
    if (job.it !== it && !job.also.includes(it)) job.also.push(it);
    return job.promise;
  }
  job = { it, also: [], callbacks: refresh ? [refresh] : [] };
  job.promise = new Promise(resolve => { job.resolve = resolve; });
  localizeJobs.set(key, job);
  if (priority) localizeQueue.unshift(job);
  else localizeQueue.push(job);
  pumpLocalize();
  return job.promise;
}
function pumpLocalize() {
  while (localizeActive < 4 && localizeQueue.length) {
    const job = localizeQueue.shift();
    localizeActive++;
    runLocalize(job).catch(() => {}).finally(() => {
      localizeActive--;
      localizeJobs.delete(job.it.type + '|' + job.it.id);
      job.resolve(job.it);
      pumpLocalize();
    });
  }
}
async function runLocalize(job) {
  const it = job.it;
  if (it.ptDone && !(it.type === 'series' && !it.ptVideos)) return;
  it.ptBusy = true;
  try {
    let info = null;
    const ids = [it.id, it.imdbId].filter(Boolean);
    for (const id of ids) {
      for (const host of TMDB_HOSTS) {
        const o = await getJson(tmdbBase(host) + '/meta/'
          + it.type + '/' + encodeURIComponent(id) + '.json', 8000);
        const m = o && o.meta;
        if (!m) continue;
        const syn = String(m.description || m.overview || '')
          .replace(/<[^>]+>/g, ' ').trim();
        info = { title: m.name || '', syn: looksPt(syn) ? syn : '',
          imdbId: m.imdb_id || (String(m.id).startsWith('tt')
            ? m.id : ''), videos: m.videos || null };
        if (info.syn || (info.title
            && norm(info.title) !== norm(it.origTitle))) break;
        info = null;
      }
      if (info) break;
    }
    const anime = isStrongAnimePc(it);
    if (!info && (anime || knownTitle(it.origTitle)
        || knownTitle(it.title)))
      info = { title: knownTitle(it.origTitle)
          || knownTitle(it.title), syn: '',
        imdbId: '', videos: null };
    if (info) {
      if (!info.title) info.title = knownTitle(it.origTitle);
      info.anime = anime;
      info.detailTitle = '';
      const known = knownTitle(it.origTitle) || knownTitle(it.title);
      if (known) info.title = known;
      {
        if (!known
            && (!info.title
              || norm(info.title) === norm(it.origTitle))) {
          const t = String(it.origTitle || '').trim();
          if (t.length >= 4 && t.includes(' ')
              && !looksPtName(t)) {
            const out = await translateTextPc(t);
            if (out && norm(out) !== norm(t))
              info.detailTitle = out.charAt(0).toUpperCase()
                + out.slice(1);
          }
        }
        if (anime && info.videos && info.videos.length) {
          const idx = [], names = [];
          info.videos.forEach((v, i) => {
            const name = String((v && v.name) || '').trim();
            if (!name || looksPtName(name)
                || /^episode/i.test(name) || idx.length >= 240)
              return;
            idx.push(i); names.push(name.replace(/\n/g, ' '));
          });
          let at = 0;
          while (at < idx.length) {
            let batch = '', end = at;
            while (end < idx.length
                && batch.length + names[end].length + 1 <= 3000) {
              batch += (batch ? '\n' : '') + names[end];
              end++;
            }
            if (end === at) end = at + 1;
            const out = await translateTextPc(batch);
            const lines = out ? out.split('\n') : [];
            if (lines.length === end - at)
              for (let j = at; j < end; j++) {
                const t = lines[j - at].trim();
                if (t) info.videos[idx[j]].name = t;
              }
            at = end;
          }
        }
      }
      info.titleOk = !!known
        || !!info.detailTitle
        || (!!info.title
          && norm(info.title) !== norm(it.origTitle))
        || looksPtName(info.title);
      if (!info.videos) info.videos = [];
      const apply = x => {
        if (info.title) x.title = info.title;
        if (info.detailTitle) x.detailTitle = info.detailTitle;
        if (info.syn) x.syn = info.syn;
        if (info.imdbId) x.imdbId = info.imdbId;
        x.ptVideos = info.videos;
        x.ptDone = !!info.syn && info.titleOk;
      };
      apply(it);
      job.also.forEach(apply);
      ptCache[it.type + '|' + it.id] = {
        title: it.title, detailTitle: info.detailTitle || '',
        syn: info.syn || '', imdbId: it.imdbId || '',
        anime: info.anime, titleOk: info.titleOk,
        videos: (info.videos || []).map(v => ({
          season: v.season, episode: v.episode || v.number,
          name: v.name || '',
          overview: String(v.overview || v.description || '')
            .slice(0, 400) })),
        complete: !!info.syn && info.titleOk, at: Date.now() };
      const keys = Object.keys(ptCache);
      if (keys.length > 900)
        keys.slice(0, keys.length - 900)
          .forEach(k => delete ptCache[k]);
      try { localStorage.setItem('ptmeta2', JSON.stringify(ptCache)); }
      catch (e) {}
      job.callbacks.forEach(cb => { try { cb(it); } catch (e) {} });
    } else {
      localizeFailAt.set(it.type + '|' + it.id, Date.now());
    }
  } finally { it.ptBusy = false; }
}

/* ---------- catalogo ---------- */
function parseMeta(m, type) {
  if (!m || !m.id) return null;
  const yearM = String(m.releaseInfo || m.year || '')
    .match(/(19|20)\d\d/);
  const it = {
    id: m.id, type: normType(type), title: m.name || '',
    origTitle: m.name || '',
    poster: m.poster || '', backdrop: m.background || m.poster || '',
    syn: m.description || '', genres: m.genres || m.genre || [],
    year: yearM ? yearM[0] : '',
    rating: parseFloat(m.imdbRating) || 0,
    imdbId: String(m.id).startsWith('tt') ? m.id : (m.imdb_id || ''),
  };
  if (!it.poster || !it.title) return null;
  return ptPrepare(it);
}
const catalogCache = new Map();
async function catalog(type, spec, skip) {
  const key = type + '|' + (spec || '') + '|' + (skip || 0);
  const hit = catalogCache.get(key);
  if (hit && Date.now() - hit.at < 10 * 60 * 1000)
    return hit.promise;
  const extra = [spec, skip ? 'skip=' + skip : '']
    .filter(Boolean).join('&');
  const promise = (async () => {
    const o = await getJson('https://v3-cinemeta.strem.io/catalog/'
      + type + '/top' + (extra ? '/' + extra : '') + '.json', 15000);
    const out = [], seen = new Set();
    ((o && o.metas) || []).forEach(m => {
      const it = parseMeta(m, type);
      if (it && !seen.has(it.id)) { seen.add(it.id); out.push(it); }
    });
    if (!out.length) catalogCache.delete(key);
    return out;
  })();
  catalogCache.set(key, { at: Date.now(), promise });
  if (catalogCache.size > 80) catalogCache.clear();
  return promise;
}
async function curatedRow(titles) {
  const found = await Promise.all(titles.slice(0, 24).map(async t => {
    const items = await catalog('series',
      'search=' + encodeURIComponent(t));
    return items.find(i => norm(i.origTitle) === norm(t))
      || items[0] || null;
  }));
  const seen = new Set();
  return found.filter(i => i && !seen.has(i.id) && seen.add(i.id));
}
const metaLineHtml = it => [it.year ? esc(it.year) : '',
  it.rating > 0 ? '<span class="meta-rating">' + icon('star')
    + esc(it.rating.toFixed(1).replace('.', ',')) + '</span>' : '',
  esc((it.genres || []).slice(0, 3).map(genrePt).join(', '))]
  .filter(Boolean).join('  ·  ');
const itemByKey = {};
/* Poster no tamanho do card: baixar/decodificar imagem grande
   pra card de 158px travava a rolagem. */
function posterSmall(url) {
  return String(url || '')
    .replace('images.metahub.space/poster/medium/',
      'images.metahub.space/poster/small/')
    .replace('images.metahub.space/poster/large/',
      'images.metahub.space/poster/small/')
    .replace(/image\.tmdb\.org\/t\/p\/(w500|w780|original)\//,
      'image.tmdb.org/t/p/w342/');
}
function cardHtml(it) {
  const cont = it.continueInfo;
  const dur = cont ? numOr0(cont.dur) : 0;
  const pos = cont ? numOr0(cont.pos) : 0;
  const pct = dur > 0
    ? Math.max(0, Math.min(100, pos / dur * 100)) : 0;
  return '<div class="card" data-id="' + esc(it.id)
    + '" data-type="' + esc(normType(it.type)) + '">'
    + '<div class="poster-wrap"><img loading="lazy" '
    + 'decoding="async" fetchpriority="low" src="'
    + esc(posterSmall(it.poster)) + '" alt="">'
    + (it.has4k ? '<span class="badge4k">4K</span>' : '')
    + '<span class="card-play">' + icon('play') + '</span>'
    + (pct ? '<div class="prog"><i style="width:' + pct
      + '%"></i></div>' : '') + '</div>'
    + '<div class="t">' + esc(it.title) + '</div>'
    + '<div class="s">' + (cont && normType(it.type) === 'series'
      ? esc('T' + numOr0(cont.season) + ':E'
        + numOr0(cont.episode) + ' · faltam '
        + fmtT(Math.max(0, (dur - pos) / 1000)))
      : metaLineHtml(it)) + '</div></div>';
}
function rowHtml(title, items) {
  if (!items.length) return '';
  items.forEach(it => { itemByKey[it.type + '|' + it.id] = it; });
  return '<div class="row-wrap"><h2 class="sec">' + esc(title)
    + '</h2><div class="row-arrows">'
    + '<button data-dir="-1" title="Voltar">' + icon('back') + '</button>'
    + '<button data-dir="1" title="Avançar">' + icon('fwd')
    + '</button></div><div class="row">'
    + items.map(cardHtml).join('') + '</div></div>';
}
function gridHtml(title, items) {
  if (!items.length) return '';
  items.forEach(it => { itemByKey[it.type + '|' + it.id] = it; });
  return '<h2 class="sec">' + esc(title) + '</h2>'
    + '<div class="cine-grid">' + items.map(cardHtml).join('')
    + '</div>';
}
function bindCards(root) {
  // So liga o que ainda nao foi ligado: religar tudo a cada leva
  // da rolagem infinita (com localize por card) congelava a tela.
  root.querySelectorAll('.row-arrows button:not([data-bound])')
    .forEach(b => { b.dataset.bound = '1';
    b.onclick = () => {
      const row = b.closest('.row-wrap').querySelector('.row');
      row.scrollBy({ left: Number(b.dataset.dir) * 720,
        behavior: 'smooth' });
    };
  });
  root.querySelectorAll('.card:not([data-bound])').forEach(c => {
    c.dataset.bound = '1';
    const it = itemByKey[c.dataset.type + '|' + c.dataset.id];
    if (!it) return;
    c.onclick = () => openDetail(it);
    /* Traduzir so quando o card chega perto da tela: disparar
       pra centenas de cards fora da tela disputava rede/CPU
       com a rolagem e engasgava a interface. */
    const run = () => localize(it, () => {
      const t = c.querySelector('.t');
      if (t) t.textContent = it.title;
    });
    if (window.IntersectionObserver && !it.ptDone) {
      if (!bindCards.io) bindCards.io = new IntersectionObserver(
        entries => entries.forEach(e => {
          if (!e.isIntersecting) return;
          bindCards.io.unobserve(e.target);
          if (e.target.__localize) e.target.__localize();
        }), { root: $('#view'), rootMargin: '700px' });
      c.__localize = run;
      bindCards.io.observe(c);
    } else run();
  });
}

/* ---------- sugestoes + rolagem infinita (v2.0.1) ----------
   Gosto no mesmo formato do Android (taste_<perfil>): PC le e
   grava, entao aprender aqui melhora celular/projetor e vice-
   versa. feedSeen garante que nada repete na mesma tela, nem
   rolando pra sempre: cada leva pagina o catalogo (skip) e
   ranqueia por gosto/nota/ano com diversidade de genero. */
const R = window.LilReco;
let feedSeen = new Set(), feedToken = 0, feedLoading = false;
let feedTopics = [], feedTopicAt = 0;
function activeTaste() {
  return R.taste(P.getJson('taste_'
    + window.Profiles.active().id, null));
}
function saveTaste(o) {
  P.set('taste_' + window.Profiles.active().id, o);
}
function recordSongTaste(song, weight, event) {
  if (!P.get('taste_enabled', true)) return;
  saveTaste(R.recordSong(activeTaste(), song, weight, event));
}
function recordVideoTaste(it, weight) {
  if (!P.get('taste_enabled', true) || !it) return;
  saveTaste(R.recordVideo(activeTaste(), it, weight));
}
/* Semente do dia (data + perfil): a home renova todo dia, mas
   fica estavel nas reaberturas do mesmo dia e igual nos
   aparelhos com o mesmo perfil/gosto sincronizado. */
function dayKey(d) {
  const x = d || new Date();
  return x.getFullYear() + '-'
    + String(x.getMonth() + 1).padStart(2, '0') + '-'
    + String(x.getDate()).padStart(2, '0');
}
function hashStr(str) {
  let h = 2166136261;
  const t = String(str || '');
  for (let i = 0; i < t.length; i++) {
    h ^= t.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
function daySeed(salt) {
  let prof = '';
  try { prof = window.Profiles.active().id; } catch (e) {}
  return hashStr(dayKey() + '|' + prof + '|' + (salt || ''));
}
function seededShuffle(arr, salt) {
  const out = (arr || []).slice();
  let seed = daySeed(salt) || 1;
  const rnd = () => {
    seed = (seed + 0x6D2B79F5) >>> 0;
    let t = seed;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
function dailyRotate(arr, salt) {
  const list = arr || [];
  if (list.length < 2) return list.slice();
  const at = daySeed(salt) % list.length;
  return list.slice(at).concat(list.slice(0, at));
}
function dailySkip(salt, pages) {
  const list = pages && pages.length ? pages : [0];
  return list[daySeed(salt) % list.length];
}
function tasteWeight(map, key) {
  const n = norm(key);
  for (const k of Object.keys(map || {}))
    if (norm(k) === n) return Number(map[k]) || 0;
  return 0;
}
function markSeen(items) {
  (items || []).forEach(it => {
    feedSeen.add(R.itemKey(it)); feedSeen.add(it.id);
  });
  return items;
}
function rankedRow(title, items, limit) {
  const ranked = R.rankItems(items, activeTaste(),
    { seen: feedSeen, limit: limit || 24, explore: true,
      seed: daySeed('row|' + title) });
  return rowHtml(title, ranked);
}
function ownRow(title, items) {
  markSeen(items);
  return rowHtml(title, items);
}
const FEED_GENRES = ['Action', 'Comedy', 'Drama', 'Horror',
  'Romance', 'Thriller', 'Science Fiction', 'Animation',
  'Crime', 'Fantasy', 'Adventure', 'Mystery', 'Family',
  'Documentary', 'War', 'Western', 'History', 'Music'];
function resetFeed(viewName) {
  feedSeen = new Set();
  feedToken++;
  feedLoading = false;
  const taste = activeTaste();
  const topGenres = R.topKeys(taste.videoGenres, 4)
    .map(g => R.GENRE_EN[g]).filter(Boolean);
  // Favoritos na frente; o resto renova de ordem todo dia.
  const restGenres = seededShuffle(FEED_GENRES
    .filter(g => !topGenres.includes(g)), 'feed-genres');
  const genres = topGenres.concat(restGenres);
  feedTopics = [];
  const exploreTopics = [];
  // Genero favorito entra mais vezes no ciclo (sem repetir titulo:
  // cada volta pagina mais fundo no catalogo). O skip inicial
  // gira por dia pra nao comecar sempre na mesma pagina.
  genres.forEach((g, i) => {
    const fav = i < topGenres.length;
    const topic = { type: i % 2 ? 'series' : 'movie',
      spec: 'genre=' + encodeURIComponent(g),
      skip: 50 + dailySkip('feed|' + g, [0, 50, 100]),
      title: (fav ? 'Do seu estilo: ' : 'Mais de ')
        + genrePt(g).toLowerCase() };
    if (fav) {
      feedTopics.push(topic);
      feedTopics.push({ type: i % 2 ? 'movie' : 'series',
        spec: 'genre=' + encodeURIComponent(g),
        skip: 50 + dailySkip('feed2|' + g, [0, 50, 100]),
        title: 'Mais de ' + genrePt(g).toLowerCase() });
    } else exploreTopics.push(topic);
  });
  exploreTopics.push(
    { type: 'movie', spec: '', skip: 100, title: 'Filmes pra descobrir' },
    { type: 'series', spec: '', skip: 100, title: 'Séries pra descobrir' },
    { type: 'series', spec: 'genre=Animation', skip: 100,
      title: 'Animes e animações' });
  feedTopics = feedTopics.concat(
    seededShuffle(exploreTopics, 'feed-topics'));
  feedTopicAt = 0;
  return feedToken;
}
async function loadMoreFeed(el, token, viewName) {
  if (feedLoading || token !== feedToken || view !== viewName)
    return;
  const sentinel = el.querySelector('#feed-more');
  if (!sentinel) return;
  feedLoading = true;
  sentinel.textContent = 'Carregando mais pra você…';
  try {
    let added = 0, tries = 0;
    while (added < 2 && tries < 6 && token === feedToken
        && view === viewName) {
      tries++;
      const batch = [0, 1].map(() => {
        const t = feedTopics[feedTopicAt % feedTopics.length];
        feedTopicAt++;
        const job = { ...t };
        t.skip += 50;
        return job;
      });
      const rows = await Promise.all(batch.map(t =>
        catalog(t.type, t.spec, t.skip)));
      if (token !== feedToken || view !== viewName) return;
      rows.forEach((items, i) => {
        const html = rankedRow(batch[i].title, items, 18);
        if (html) {
          sentinel.insertAdjacentHTML('beforebegin', html);
          added++;
        }
      });
      if (added) bindCards(el);
    }
    if (token === feedToken && view === viewName)
      sentinel.textContent = added
        ? 'Continue rolando pra ver mais'
        : 'Você viu tudo por aqui por enquanto.';
  } finally { feedLoading = false; }
}
let feedIo = null;
function armInfiniteFeed(el, token, viewName) {
  el.insertAdjacentHTML('beforeend',
    '<div id="feed-more" class="loading">Continue rolando '
    + 'pra ver mais</div>');
  const sentinel = el.querySelector('#feed-more');
  if (!sentinel) return;
  let queued = false, lastLoad = 0;
  const check = () => {
    if (token !== feedToken || view !== viewName || feedLoading)
      return;
    // Cooldown: sem isso, leva rapida + sentinela perto do fim
    // virava loop de carregamento e congelava a rolagem.
    const wait = 700 - (Date.now() - lastLoad);
    if (wait > 0) { setTimeout(check, wait); return; }
    if (sentinel.getBoundingClientRect().top
        < window.innerHeight + 700) {
      lastLoad = Date.now();
      loadMoreFeed(el, token, viewName);
    }
  };
  const onScroll = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; check(); });
  };
  if (feedIo) feedIo.disconnect();
  if (window.IntersectionObserver) {
    feedIo = new IntersectionObserver(entries => {
      if (entries.some(e => e.isIntersecting)) check();
    }, { root: el, rootMargin: '700px' });
    feedIo.observe(sentinel);
  }
  el.onscroll = onScroll;
  check();
}
async function personalizedRows() {
  const taste = activeTaste();
  const cont = continueEntries();
  const jobs = [];
  const topGenres = R.topKeys(taste.videoGenres, 2)
    .map(g => R.GENRE_EN[g]).filter(Boolean);
  // Generos do que esta assistindo/minha lista tambem contam.
  const watchedGenres = [];
  cont.concat(P.getJson('jam_mylist', [])).forEach(o => {
    String(o.extra || '').split(',').forEach(g => {
      const en = R.GENRE_EN[R.parseGenres([g])[0]];
      if (en && !watchedGenres.includes(en)) watchedGenres.push(en);
    });
  });
  const genres = [...new Set(topGenres.concat(watchedGenres))]
    .slice(0, 3);
  genres.forEach((g, i) => {
    jobs.push(catalog(i % 2 ? 'series' : 'movie',
      'genre=' + encodeURIComponent(g),
      dailySkip('pers|' + g, [0, 0, 50])));
    jobs.push(catalog(i % 2 ? 'movie' : 'series',
      'genre=' + encodeURIComponent(g),
      dailySkip('pers2|' + g, [50, 100, 0])));
  });
  const rows = jobs.length ? await Promise.all(jobs) : [];
  const pool = rows.flat();
  let html = '';
  if (pool.length)
    html += rankedRow('Feito pra você', pool, 24);
  // Uma fileira por genero do gosto (mesmas buscas, sem rede
  // extra; o dedupe da tela garante titulos diferentes).
  genres.forEach((g, i) => {
    html += rankedRow('Do seu estilo: '
      + genrePt(g).toLowerCase(),
      (rows[i * 2] || []).concat(rows[i * 2 + 1] || []), 18);
  });
  if (cont.length && genres.length) {
    const last = cont[0];
    const lastGenres = String(last.extra || '').split(',')
      .map(x => R.GENRE_EN[R.parseGenres([x])[0]]).filter(Boolean);
    const g = genres.find(x => lastGenres.includes(x)) || genres[0];
    const similar = await catalog(
      last.type === 'series' ? 'series' : 'movie',
      'genre=' + encodeURIComponent(g),
      dailySkip('because-video', [50, 100, 150]));
    html += rankedRow('Porque você assistiu ' + last.title,
      similar, 18);
  }
  return html;
}

/* ---------- dados da conta (formatos do Android) ---------- */
function myList() {
  const raw = P.getJson('jam_mylist', []);
  return (Array.isArray(raw) ? raw : [])
    .filter(o => o && typeof o === 'object')
    .map(o => ptPrepare({
    id: o.id, type: normType(o.kind2), title: o.title,
    origTitle: o.origTitle || o.title, poster: o.image,
    backdrop: o.backdrop, syn: o.origSyn || '',
    genres: String(o.extra || '').split(',').map(s => s.trim())
      .filter(Boolean), year: (String(o.sub || '')
      .match(/(19|20)\d\d/) || [''])[0],
    rating: numOr0(o.rating),
    imdbId: String(o.id).startsWith('tt') ? o.id : '',
  }));
}
function inList(it) {
  return P.getJson('jam_mylist', []).some(x => x.id === it.id);
}
function toggleList(it) {
  let list = P.getJson('jam_mylist', []);
  const had = list.some(x => x.id === it.id);
  list = list.filter(x => x.id !== it.id);
  if (!had) list.unshift(window.LilData.itemJson(Object.assign({},
    it, { kind2: normType(it.type), image: it.poster,
      extra: (it.genres || []).join(', '), origSyn: it.syn })));
  P.set('jam_mylist', list.slice(0, 200));
  if (!had) recordVideoTaste(it, 0.7);
  toast(had ? 'Removido da Minha lista' : 'Adicionado à Minha lista');
  return !had;
}
function favorites() { return P.getJson('jam_favorites', []); }
function isFavorite(it) { return favorites().includes(it.id); }
function toggleFavorite(it) {
  let fav = favorites().filter(x => x !== it.id);
  const now = fav.length === favorites().length;
  if (now) fav.push(it.id);
  P.set('jam_favorites', fav);
  toast(now ? 'Favoritado' : 'Removido dos favoritos');
  return now;
}
function continueEntries() {
  const prof = window.Profiles.active().id;
  const raw = P.getJson('jam_continue', []);
  return (Array.isArray(raw) ? raw : [])
    .filter(o => o && typeof o === 'object'
      && (!o.profile || o.profile === prof))
    .map(o => Object.assign({}, o, {
      type: normType(o.type),
      season: numOr0(o.season), episode: numOr0(o.episode),
      pos: numOr0(o.pos), dur: numOr0(o.dur),
      updatedAt: numOr0(o.updatedAt) }))
    .sort((a, b) => b.updatedAt - a.updatedAt);
}
function continueItems() {
  return continueEntries().slice(0, 15).map(o => {
    const it = ptPrepare({
      id: o.id, type: normType(o.type), title: o.title,
      origTitle: o.origTitle || o.title, poster: o.image,
      backdrop: o.backdrop, syn: o.origSyn || '',
      genres: String(o.extra || '').split(',').map(s => s.trim())
        .filter(Boolean), year: '', rating: 0,
      imdbId: String(o.id).startsWith('tt') ? o.id : '',
      seasonHint: numOr0(o.season),
      episodeHint: numOr0(o.episode),
    });
    it.continueInfo = o;
    return it;
  });
}
function savedProgress(it, season, episode) {
  const prof = window.Profiles.active().id;
  const o = P.getJson('jam_continue', []).find(x =>
    (!x.profile || x.profile === prof) && x.id === it.id
    && (x.season || 0) === season && (x.episode || 0) === episode);
  return o ? o.pos / 1000 : 0;
}
function saveContinue(it, season, episode, posSec, durSec) {
  season = numOr0(season); episode = numOr0(episode);
  if (!it || durSec <= 0) return;
  const pos = Math.floor(posSec * 1000), dur = Math.floor(durSec * 1000);
  const finished = pos > dur * 0.95;
  const old = P.getJson('jam_continue', []);
  const out = [];
  if (pos > 60000 && !finished) out.push({
    id: it.id, type: normType(it.type), title: it.title,
    image: it.poster,
    backdrop: it.backdrop || '', season, episode,
    profile: window.Profiles.active().id, pos, dur,
    updatedAt: Date.now(), extra: (it.genres || []).join(', '),
    extra2: '', origTitle: it.origTitle || it.title,
    origSyn: it.syn || '' });
  old.forEach(o => {
    if (out.length >= 20) return;
    if (o.id === it.id && (o.season || 0) === season
        && (o.episode || 0) === episode) {
      if (pos <= 5000 && !finished) out.push(o);
      return;
    }
    out.push(o);
  });
  P.set('jam_continue', out);
}
const likedSongs = () => P.getJson('liked', []);
const historySongs = () => P.getJson('history', []);
const playlists = () => P.getJson('playlists', {});
function isLiked(s) { return likedSongs().some(x => x.id === s.id); }
function toggleLike(s) {
  let list = likedSongs();
  const had = list.some(x => x.id === s.id);
  list = list.filter(x => x.id !== s.id);
  if (!had) list.unshift(window.LilData.songJson(s));
  P.set('liked', list.slice(0, 500));
  recordSongTaste(s, had ? -2 : 2, had ? 'unlike' : 'like');
  toast(had ? 'Removida das curtidas' : 'Adicionada às curtidas');
  updateMusicUi();
}
function addHistory(s) {
  const h = historySongs().filter(x => x.id !== s.id);
  h.unshift(window.LilData.songJson(s));
  P.set('history', h.slice(0, 30));
}

/* ---------- telas ---------- */
let view = 'cine', heroTimer = 0, heroItems = [], heroIdx = 0;
/* Subtela do Cine (home/categoria/4k/busca): sync nao pode
   fechar categoria nem jogar a rolagem pro topo. */
let cineSub = { kind: 'home', key: '' };
let cineHomeScroll = 0, cineRestoreScroll = -1;
function setView(v) {
  view = v;
  document.querySelectorAll('.nav').forEach(b =>
    b.classList.toggle('on', b.dataset.view === v));
  clearInterval(heroTimer);
  if (typeof feedIo !== 'undefined' && feedIo) feedIo.disconnect();
  const el = $('#view');
  el.onscroll = null;
  el.scrollTop = 0;
  closeSearch();
  if (v === 'cine') { cineSub = { kind: 'home', key: '' }; renderCine(el); }
  else if (v === 'music') renderMusic(el);
  else if (v === 'tv') renderTv(el);
  else if (v === 'library') renderLibrary(el);
  else if (v === 'downloads') renderDownloads(el);
  else renderSettings(el);
}
function drawHero() {
  const box = $('#hero');
  const it = heroItems[heroIdx];
  if (!box || !it) return;
  itemByKey[it.type + '|' + it.id] = it;
  box.innerHTML = '<img class="bg" src="' + esc(it.backdrop) + '" alt="">'
    + '<div class="shade"></div><div class="info">'
    + '<div class="tag">DESTAQUE</div><h1>' + esc(it.title) + '</h1>'
    + '<div class="meta">' + metaLineHtml(it) + '</div>'
    + '<p>' + esc(it.syn) + '</p>'
    + '<button class="btn green" id="hero-play">' + icon('play')
    + 'Assistir</button>'
    + '<button class="btn" id="hero-info">Detalhes</button></div>'
    + '<div class="hero-dots">' + heroItems.map((_, i) =>
      '<span data-i="' + i + '" class="' + (i === heroIdx ? 'on' : '')
      + '"></span>').join('') + '</div>';
  $('#hero-play').onclick = () => openDetail(it, true);
  $('#hero-info').onclick = () => openDetail(it);
  box.querySelectorAll('.hero-dots span').forEach(d =>
    d.onclick = () => { heroIdx = Number(d.dataset.i); drawHero(); });
  localize(it, () => { if (view === 'cine') drawHero(); });
}
const CINE_ROWS = [
  ['Filmes em alta', 'movie', ''],
  ['Séries em alta', 'series', ''],
  ['Terror', 'movie', 'genre=Horror'],
  ['Comédia', 'movie', 'genre=Comedy'],
  ['Ação', 'movie', 'genre=Action'],
  ['Romance', 'series', 'genre=Romance'],
  ['Animação', 'series', 'genre=Animation'],
  ['Suspense', 'movie', 'genre=Thriller'],
  ['Ficção científica', 'movie', 'genre=Science Fiction'],
  ['Drama', 'series', 'genre=Drama'],
];
/* Fileiras do Cine ordenadas pelo gosto: genero ouvido sobe,
   nao ouvido desce pra exploracao (nao some). */
function orderedCineRows() {
  const taste = activeTaste();
  const head = CINE_ROWS.slice(0, 2);
  const rest = CINE_ROWS.slice(2).map((r, i) => {
    const m = /genre=(.+)/.exec(r[2] || '');
    const w = m ? tasteWeight(taste.videoGenres,
      genrePt(decodeURIComponent(m[1]))) : 0;
    return { r, i, score: w * 2
      + ((daySeed('cine-row|' + r[0]) % 100) / 100 - 0.5) * 0.2 };
  }).sort((a, b) => b.score - a.score || a.i - b.i)
    .map(x => x.r);
  return head.concat(rest);
}
/* hero_seen: { profiles: { <perfil>: { day, picks, seen } } }.
   Pref generica: sem login fica no aparelho; com login sobe
   pela conta com merge proprio (merge.js mergeHeroSeen: seen
   une por id, picks do dia com desempate deterministico) e o
   outro aparelho reaproveita os picks do dia. A escolha tambem e deterministica
   (semente do dia + gosto sincronizado), entao mesmo abrindo os
   dois aparelhos antes do sync, o destaque tende a ser o mesmo. */
function heroState() {
  let raw = P.getJson('hero_seen', {});
  if (!raw || typeof raw !== 'object' || Array.isArray(raw))
    raw = {};
  if (!raw.profiles || typeof raw.profiles !== 'object')
    raw.profiles = {};
  const profId = window.Profiles.active().id;
  let prof = raw.profiles[profId];
  if (!prof || typeof prof !== 'object')
    prof = { day: '', picks: [], seen: {} };
  if (!Array.isArray(prof.picks)) prof.picks = [];
  if (!prof.seen || typeof prof.seen !== 'object'
      || Array.isArray(prof.seen)) prof.seen = {};
  raw.profiles[profId] = prof;
  return { raw, prof };
}
function heroSave(state) {
  const cutoff = Date.now() - 30 * 86400000;
  Object.keys(state.prof.seen).forEach(id => {
    if (!(Number(state.prof.seen[id]) >= cutoff))
      delete state.prof.seen[id];
  });
  const ids = Object.keys(state.prof.seen)
    .sort((a, b) => state.prof.seen[b] - state.prof.seen[a]);
  ids.slice(400).forEach(id => delete state.prof.seen[id]);
  P.set('hero_seen', state.raw);
}
function heroPickItem(it) {
  return { id: it.id, type: it.type, title: it.title,
    origTitle: it.origTitle || it.title, poster: it.poster,
    backdrop: it.backdrop, syn: it.syn || '',
    genres: it.genres || [], year: it.year || '',
    rating: it.rating || 0, imdbId: it.imdbId || '' };
}
/* Pool do destaque: o que esta em alta de verdade nas fontes do
   app (top do catalogo = popularidade, filmes e series, pagina
   1 e 2) + generos do gosto. Pontuacao prioriza posicao no top
   (em alta), lancamento recente (ano atual/anterior) e boa
   nota; gosto entra como empurrao, nao como dono do destaque.
   Nao ha fonte de bilheteria/estreia de streaming no app: titulo
   futuro (ano > atual) fica fora, e recente sem nota perde
   forca ate ter avaliacao. */
async function pickHeroItems(extraItems) {
  const state = heroState();
  const today = dayKey();
  const stored = state.prof.picks
    .filter(x => x && x.id && x.backdrop)
    .map(x => ptPrepare(Object.assign({}, x)));
  if (state.prof.day === today && stored.length >= 3) {
    let dirty = false;
    stored.forEach(it => {
      if (!state.prof.seen[it.id]) {
        state.prof.seen[it.id] = Date.now(); dirty = true;
      }
    });
    if (dirty) heroSave(state);
    return stored.slice(0, 6);
  }
  const taste = activeTaste();
  const favGenres = R.topKeys(taste.videoGenres, 2)
    .map(g => R.GENRE_EN[g]).filter(Boolean);
  const jobs = [
    catalog('movie', '', 0).then(x => [x, 1]),
    catalog('series', '', 0).then(x => [x, 1]),
    catalog('movie', '', 50).then(x => [x, 0.55]),
    catalog('series', '', 50).then(x => [x, 0.55]),
  ];
  favGenres.forEach((g, i) => jobs.push(
    catalog(i % 2 ? 'series' : 'movie',
      'genre=' + encodeURIComponent(g), 0).then(x => [x, 0.7])));
  let sources = [];
  try { sources = await Promise.all(jobs); } catch (e) {}
  sources.push([extraItems || [], 0.4]);
  const nowYear = new Date().getFullYear();
  const pool = new Map();
  sources.forEach(([items, weight]) => {
    (items || []).forEach((it, pos) => {
      if (!it || !it.id || !it.backdrop) return;
      const year = parseInt(it.year, 10) || 0;
      if (year > nowYear) return; // ainda nao lancou
      let score = weight * 2 + Math.max(0, 1.2 - pos * 0.02);
      const age = year ? nowYear - year : 99;
      score += age === 0 ? 1.6 : age === 1 ? 1.2
        : age === 2 ? 0.7 : age === 3 ? 0.35
        : age <= 5 ? 0.15 : 0;
      if (it.rating >= 7) score += (it.rating - 6.5) * 0.45;
      else if (it.rating > 0 && it.rating < 5.5) score -= 0.6;
      else if (!it.rating) score -= 0.5;
      if (it.backdrop === it.poster) score -= 0.4;
      score += 1.1 * R.scoreVideo(taste, it);
      // Jitter alinhado com o Android: mesma formula
      // data|perfil|hero|id (FNV-1a % 1000), mesmo empurrao
      // nos dois aparelhos pro mesmo titulo no mesmo dia.
      score += ((hashStr(today + '|'
          + window.Profiles.active().id + '|hero|' + it.id)
          % 1000) / 1000 - 0.5) * 0.5;
      const old = pool.get(it.id);
      if (!old || score > old.score) pool.set(it.id, { it, score });
    });
  });
  const all = [...pool.values()]
    .sort((a, b) => b.score - a.score);
  if (!all.length) return stored.slice(0, 6); // sem rede: ontem
  const cutoff = Date.now() - 30 * 86400000;
  const fresh = all.filter(x =>
    !(Number(state.prof.seen[x.it.id]) >= cutoff));
  // Pool fresco curto: recicla o destaque mais antigo da janela,
  // nunca o de ontem se houver alternativa.
  const recycled = all.filter(x => !fresh.includes(x))
    .sort((a, b) => (Number(state.prof.seen[a.it.id]) || 0)
      - (Number(state.prof.seen[b.it.id]) || 0));
  // Reciclado so entra se faltar fresco, e o mais antigo primeiro.
  const ranked = fresh.concat(recycled.map(x => ({ it: x.it,
    score: -100 + (Date.now()
      - (Number(state.prof.seen[x.it.id]) || 0)) / 86400000 })));
  const picked = [], genreCount = {};
  const take = type => {
    let best = null, bestScore = -Infinity;
    ranked.forEach(x => {
      if (picked.includes(x)) return;
      if (type && x.it.type !== type) return;
      let v = x.score;
      (x.it.genres || []).forEach(g =>
        { v -= (genreCount[g] || 0) * 0.25; });
      if (v > bestScore) { bestScore = v; best = x; }
    });
    if (!best) return false;
    picked.push(best);
    (best.it.genres || []).forEach(g =>
      { genreCount[g] = (genreCount[g] || 0) + 1; });
    return true;
  };
  // Filme e serie em alta no mesmo destaque (4 + 2 quando der).
  ['movie', 'series', 'movie', 'movie', 'series', 'movie']
    .forEach(t => { if (!take(t)) take(null); });
  const items = picked.map(x => x.it);
  if (items.length) {
    state.prof.day = today;
    state.prof.picks = items.map(heroPickItem);
    items.forEach(it => { state.prof.seen[it.id] = Date.now(); });
    heroSave(state);
  }
  return items;
}
async function renderCine(el) {
  const token = resetFeed('cine');
  el.innerHTML = '<h2 class="sec">Lil Cine</h2>'
    + '<div class="chips">'
    + ['4K', 'Dorama', 'Anime', 'Terror', 'Comédia', 'Ação',
       'Romance', 'Suspense', 'Drama', 'Animação']
      .map(c => '<button class="chip' + (c === '4K' ? ' chip4k' : '')
        + '">' + c + '</button>').join('')
    + searchBtn('cine', 'Buscar filme, série ou dorama')
    + '</div><div class="hero" id="hero" style="min-height:300px"></div>'
    + '<div class="loading">Carregando…</div>';
  el.querySelectorAll('.chip').forEach(c =>
    c.onclick = () => {
      const label = c.textContent.trim();
      if (label === '4K') render4k(el);
      else if (CAT_LABEL_KEY[norm(label)])
        renderCategory(el, CAT_LABEL_KEY[norm(label)]);
      else runSearch(label, true);
    });
  const cineRows = orderedCineRows();
  const rowSkip = r => dailySkip('cine-skip|' + r[0],
    r[2] ? [0, 50, 100, 50] : [0, 0, 0, 50]);
  const rows = await Promise.all(cineRows.slice(0, 4)
    .map(r => catalog(r[1], r[2], rowSkip(r))));
  if (view !== 'cine' || token !== feedToken) return;
  heroItems = await pickHeroItems(rows.flat());
  if (view !== 'cine' || token !== feedToken) return;
  heroIdx = 0;
  markSeen(heroItems);
  drawHero();
  heroTimer = setInterval(() => {
    if (view !== 'cine' || !heroItems.length) return;
    heroIdx = (heroIdx + 1) % heroItems.length;
    drawHero();
  }, 12000);
  const loading = el.querySelector('.loading');
  if (loading) loading.remove();
  if (!rows.flat().length && !heroItems.length) {
    const hero = el.querySelector('#hero');
    if (hero) {
      hero.innerHTML = '<div class="mempty"><b>Não carregou agora</b>'
        + '<p>Confira a internet e tente de novo. Sua lista e '
        + 'seu progresso continuam salvos.</p>'
        + '<button class="btn green" id="cine-retry">'
        + 'Tentar de novo</button></div>';
      const rb = el.querySelector('#cine-retry');
      if (rb) rb.onclick = () => renderCine(el);
    }
  }
  const cont = continueItems();
  const mine = myList();
  if (mine.length) markSeen(mine);
  el.insertAdjacentHTML('beforeend',
    (cont.length ? ownRow('Continuar assistindo', cont) : ''));
  bindCards(el);
  const [personal, dor, cdr, rest] = await Promise.all([
    personalizedRows(), curatedRow(DATA.doramas),
    curatedRow(DATA.cdramas),
    Promise.all(cineRows.slice(4)
      .map(r => catalog(r[1], r[2], rowSkip(r))))]);
  if (view !== 'cine' || token !== feedToken) return;
  let more = personal;
  cineRows.slice(0, 4).forEach((r, i) => {
    more += rankedRow(r[0], rows[i], 24);
  });
  more += rankedRow('Doramas e K-dramas',
    seededShuffle(dor, 'doramas'), 24);
  more += rankedRow('C-dramas', seededShuffle(cdr, 'cdramas'), 24);
  cineRows.slice(4).forEach((r, i) => {
    more += rankedRow(r[0], rest[i], 24);
  });
  if (mine.length) more += rowHtml('Minha lista', mine);
  el.insertAdjacentHTML('beforeend', more);
  bindCards(el);
  if (cineRestoreScroll >= 0) {
    el.scrollTop = cineRestoreScroll;
    cineRestoreScroll = -1;
  }
  armInfiniteFeed(el, token, 'cine');
}
function renderLibrary(el) {
  const liked = likedSongs(), hist = historySongs();
  const pls = playlists(), mine = myList();
  const favIds = favorites();
  el.innerHTML = '<div class="view-head"><h2 class="sec">Biblioteca</h2>'
    + searchBtn('library', 'Buscar') + '</div>'
    + '<div class="lib-grid">'
    + '<button class="lib-card" data-go="liked" '
    + 'style="background:linear-gradient(135deg,#450af5,#8e8ee5)">'
    + '<b>Curtidas</b><span>' + liked.length + ' músicas</span></button>'
    + '<button class="lib-card" data-go="playlists" '
    + 'style="background:linear-gradient(135deg,#0e5c36,#1ed760)">'
    + '<b>Minhas playlists</b><span>' + Object.keys(pls).length
    + ' playlists</span></button>'
    + '<button class="lib-card" data-go="history" '
    + 'style="background:linear-gradient(135deg,#7a2c0e,#f59e0b)">'
    + '<b>Recentes</b><span>' + hist.length + ' músicas</span></button>'
    + '<button class="lib-card" data-go="mylist" '
    + 'style="background:linear-gradient(135deg,#123a6d,#3b82f6)">'
    + '<b>Minha lista</b><span>' + mine.length
    + ' filmes e séries</span></button></div>'
    + '<div id="lib-out"></div>';
  const out = $('#lib-out');
  const showSongs = (title, songs, empty) => {
    out.innerHTML = '<h2 class="sec">' + esc(title) + '</h2>'
      + (songs.length ? songs.map((s, i) => songRow(s, i)).join('')
        : '<p class="muted">' + esc(empty) + '</p>');
    bindSongs(out, songs);
  };
  const showPlaylists = () => {
    const names = Object.keys(pls);
    out.innerHTML = '<h2 class="sec">Minhas playlists</h2>'
      + '<button class="btn green" id="pl-new">+ Nova playlist</button>'
      + '<div style="height:16px"></div>'
      + (names.length ? names.map(n =>
        '<div class="dl-row" data-pl="' + esc(n) + '">'
        + '<div class="grow"><div class="t">' + esc(n) + '</div>'
        + '<div class="s">' + pls[n].length + ' músicas</div></div>'
        + '<button class="round-btn" data-act="play" title="Tocar">'
        + icon('play') + '</button>'
        + '<button class="round-btn" data-act="del" title="Apagar">'
        + icon('trash') + '</button></div>').join('')
        : '<p class="muted">Nenhuma playlist ainda.</p>');
    $('#pl-new').onclick = () => promptModal('Nova playlist',
      'Nome da playlist', name => {
        const all = playlists();
        if (all[name]) { toast('Já existe uma playlist com esse nome.'); return; }
        all[name] = [];
        P.set('playlists', all);
        renderLibrary(el);
      });
    out.querySelectorAll('[data-pl]').forEach(row => {
      const name = row.dataset.pl;
      row.querySelector('[data-act=play]').onclick = () => {
        const songs = playlists()[name] || [];
        if (songs.length) playQueue(songs, 0, 'ordered');
      };
      row.querySelector('[data-act=del]').onclick = () => {
        const all = playlists();
        delete all[name];
        P.set('playlists', all);
        renderLibrary(el);
      };
      row.onclick = e => {
        if (e.target.closest('button')) return;
        showSongs(name, playlists()[name] || [],
          'Playlist vazia. Adicione músicas pelo menu de cada uma.');
      };
    });
  };
  el.querySelectorAll('.lib-card').forEach(c => {
    c.onclick = () => {
      const go = c.dataset.go;
      if (go === 'liked') showSongs('Curtidas', likedSongs(),
        'Nada curtido ainda. Aperte o coração numa música.');
      else if (go === 'history') showSongs('Recentes', historySongs(),
        'Nada tocado ainda neste perfil.');
      else if (go === 'playlists') showPlaylists();
      else {
        const items = myList();
        out.innerHTML = '<h2 class="sec">Minha lista</h2>'
          + (items.length ? '<div class="grid">'
            + items.map(cardHtml).join('') + '</div>'
            : '<p class="muted">Nada por aqui ainda.</p>');
        items.forEach(it => {
          itemByKey[it.type + '|' + it.id] = it;
        });
        bindCards(out);
      }
    };
  });
  if (favIds.length) {
    out.innerHTML = '<p class="muted">' + favIds.length
      + ' título(s) favoritado(s) no Lil Cine.</p>';
  }
  showSongs('Curtidas', liked, 'Nada curtido ainda.');
}

/* ---------- downloads (so neste PC, igual Android) ---------- */
function downloadIndex(kind) {
  return P.getJson(kind === 'music' ? 'music_downloads'
    : 'movie_downloads', []);
}
function saveDownloadIndex(kind, list) {
  P.set(kind === 'music' ? 'music_downloads' : 'movie_downloads',
    list);
}
function upsertDownload(kind, entry) {
  const list = downloadIndex(kind)
    .filter(x => x.id !== entry.id);
  list.unshift(entry);
  saveDownloadIndex(kind, list.slice(0, 100));
}
function downloadedEntry(kind, id) {
  return downloadIndex(kind)
    .find(x => x.id === id && x.state === 'done' && x.file);
}
async function downloadSong(s) {
  if (downloadedEntry('music', s.id)) {
    toast('Já está baixada: ' + s.title); return;
  }
  toast('Baixando ' + s.title + '…');
  upsertDownload('music', Object.assign(
    window.LilData.songJson(s), { state: 'downloading', pct: 0 }));
  const res = await resolveSong(s);
  const r = await window.lilhub.downloadStart({
    id: s.id, title: s.title, kind: 'music', urls: res.audio });
  upsertDownload('music', Object.assign(
    window.LilData.songJson(s),
    r.ok ? { state: 'done', pct: 100, file: r.file, url: r.url,
        size: r.size }
      : { state: 'failed', pct: 0 }));
  if (view === 'downloads') renderDownloads($('#view'));
}
async function downloadTitle(it, season, episode) {
  const id = it.id + (it.type === 'series'
    ? ':' + season + ':' + episode : '');
  if (downloadedEntry('movie', id)) {
    toast('Já está baixado.'); return;
  }
  const title = it.title + (it.type === 'series'
    ? ' T' + season + ' E' + episode : '');
  toast('Buscando fonte pra baixar…');
  const sources = await fetchSources(it, season, episode, 'dubbed');
  const files = sources.filter(s => !/\.m3u8(\?|$)/i.test(s.url)
    && !s.url.includes('/m3u8/'));
  if (!files.length) {
    toast('Este título só tem fonte de streaming, não baixa como arquivo.');
    return;
  }
  upsertDownload('movie', { id, title, image: it.poster,
    type: it.type, season, episode, state: 'downloading', pct: 0,
    item: window.LilData.itemJson(Object.assign({}, it,
      { kind2: it.type, image: it.poster })) });
  const r = await window.lilhub.downloadStart({
    id, title, kind: 'movie', urls: files });
  upsertDownload('movie', { id, title, image: it.poster,
    type: it.type, season, episode,
    state: r.ok ? 'done' : 'failed', pct: r.ok ? 100 : 0,
    file: r.file || '', url: r.url || '', size: r.size || 0,
    item: window.LilData.itemJson(Object.assign({}, it,
      { kind2: it.type, image: it.poster })) });
  if (view === 'downloads') renderDownloads($('#view'));
}
const fmtSize = n => !n ? '' : n > 1073741824
  ? (n / 1073741824).toFixed(1).replace('.', ',') + ' GB'
  : Math.round(n / 1048576) + ' MB';
function renderDownloads(el) {
  const songs = downloadIndex('music');
  const movies = downloadIndex('movie');
  const row = (x, kind) => '<div class="dl-row" data-kind="' + kind
    + '" data-id="' + esc(x.id) + '">'
    + '<img src="' + esc(x.image || '') + '" alt="">'
    + '<div class="grow"><div class="t">' + esc(x.title) + '</div>'
    + '<div class="s">' + (x.state === 'done'
      ? 'Baixado · ' + fmtSize(x.size)
      : x.state === 'downloading' ? 'Baixando… ' + (x.pct || 0) + '%'
      : 'Não concluído') + '</div></div>'
    + (x.state === 'done'
      ? '<button class="round-btn" data-act="play" title="Tocar offline">'
        + icon('play') + '</button>' : '')
    + '<button class="round-btn" data-act="del" title="Apagar">'
    + icon('trash') + '</button></div>';
  el.innerHTML = '<div class="view-head"><h2 class="sec">Downloads</h2>'
    + searchBtn('downloads', 'Buscar') + '</div>'
    + '<p class="muted" style="margin-bottom:14px">Ficam só neste '
    + 'PC, pra ouvir e assistir sem internet. Não vão pra conta.</p>'
    + '<h2 class="sec">Músicas</h2>'
    + (songs.length ? songs.map(x => row(x, 'music')).join('')
      : '<p class="muted">Nenhuma música baixada. No player em tela '
        + 'cheia, aperte Baixar.</p>')
    + '<h2 class="sec">Filmes e episódios</h2>'
    + (movies.length ? movies.map(x => row(x, 'movie')).join('')
      : '<p class="muted">Nada baixado. Ao assistir, escolha Baixar.</p>');
  el.querySelectorAll('.dl-row').forEach(r => {
    const kind = r.dataset.kind, id = r.dataset.id;
    const entry = downloadIndex(kind).find(x => x.id === id);
    const play = r.querySelector('[data-act=play]');
    if (play) play.onclick = () => {
      if (kind === 'music') playQueue([entry], 0, 'ordered');
      else playOfflineMovie(entry);
    };
    r.querySelector('[data-act=del]').onclick = async () => {
      if (entry && entry.file)
        await window.lilhub.downloadDelete(entry.file);
      saveDownloadIndex(kind,
        downloadIndex(kind).filter(x => x.id !== id));
      renderDownloads(el);
      toast('Download apagado.');
    };
  });
}
function playOfflineMovie(entry) {
  const o = entry.item || {};
  const it = ptPrepare({ id: o.id || entry.id,
    type: entry.type || 'movie', title: entry.title,
    origTitle: o.origTitle || entry.title, poster: entry.image,
    backdrop: o.backdrop || entry.image, syn: o.origSyn || '',
    genres: [], year: '', rating: 0, imdbId: '' });
  playCtx = { it, season: entry.season || 0,
    episode: entry.episode || 0, title: entry.title,
    sources: [{ url: entry.url, origin: 'Download offline',
      label: entry.title }], at: 0,
    resume: savedProgress(it, entry.season || 0, entry.episode || 0),
    offline: true };
  openPlayerUi(entry.title);
  playSourceAt(0);
}

/* ---------- busca ---------- */
const GENRE_WORDS = { terror: 'Horror', horror: 'Horror',
  comedia: 'Comedy', acao: 'Action', romance: 'Romance',
  suspense: 'Thriller', drama: 'Drama', animacao: 'Animation',
  crime: 'Crime', aventura: 'Adventure', fantasia: 'Fantasy',
  misterio: 'Mystery', familia: 'Family', guerra: 'War',
  faroeste: 'Western', documentario: 'Documentary',
  ficcao: 'Science Fiction', fantasia: 'Fantasy',
  aventura: 'Adventure', familia: 'Family', misterio: 'Mystery',
  guerra: 'War', historico: 'History', biografia: 'Biography',
  infantil: 'Kids', musica: 'Music' };
async function tmdbSearch(q, type) {
  for (const host of TMDB_HOSTS) {
    const o = await getJson(tmdbBase(host) + '/catalog/' + type
      + '/tmdb.search/search=' + encodeURIComponent(q) + '.json',
      12000);
    const out = [];
    ((o && o.metas) || []).forEach(m => {
      const it = parseMeta(m, type);
      if (it) out.push(it);
    });
    if (out.length) return out;
  }
  return [];
}
const CINE_SEARCH_CATS = ['4K', 'Dorama', 'Anime', 'Terror',
  'Comédia', 'Ação', 'Romance', 'Suspense', 'Drama', 'Animação',
  'C-drama', 'Ficção científica'];
function cineSearchHead(q) {
  return '<div class="cine-search-head">'
    + '<button class="mback" id="cs-back">' + icon('back')
    + ' Lil Cine</button>'
    + '<h1 class="cs-title">Buscar</h1>'
    + '<div class="cs-box">' + icon('search')
    + '<input id="cs-q" type="text" autocomplete="off" value="'
    + esc(q || '') + '" placeholder="Filme, série ou dorama…">'
    + (q ? '<button class="cs-clear" id="cs-clear" title="Limpar">'
      + icon('x') + '</button>' : '')
    + '</div><div id="cs-suggest" class="hidden"></div></div>';
}
function bindCineSearchHead() {
  const back = $('#cs-back'), input = $('#cs-q'),
    box = $('#cs-suggest'), clear = $('#cs-clear');
  if (back) back.onclick = () => setView('cine');
  if (clear) clear.onclick = () => renderCineSearch();
  if (!input) return;
  const hide = () => { if (box) { box.classList.add('hidden');
    box.innerHTML = ''; } };
  input.oninput = () => {
    const q = input.value.trim();
    if (!box || q.length < 2) { hide(); return; }
    const all = CINE_SEARCH_CATS.concat(recentSearches())
      .filter(x => norm(x).startsWith(norm(q))
        && norm(x) !== norm(q)).slice(0, 4);
    if (!all.length) { hide(); return; }
    box.innerHTML = all.map(x =>
      '<div data-q="' + esc(x) + '">' + icon('search') + '<span>'
      + esc(x.slice(0, q.length)) + '<b>'
      + esc(x.slice(q.length)) + '</b></span></div>').join('');
    box.classList.remove('hidden');
    box.querySelectorAll('div').forEach(d => {
      d.onclick = () => runSearch(d.dataset.q, true);
    });
  };
  input.onkeydown = e => {
    if (e.key === 'Enter' && input.value.trim())
      runSearch(input.value, true);
    else if (e.key === 'Escape') { hide(); input.blur(); }
  };
  input.onblur = () => setTimeout(hide, 180);
}
async function renderCineSearch() {
  view = 'cine-search';
  document.querySelectorAll('.nav').forEach(b =>
    b.classList.toggle('on', b.dataset.view === 'cine'));
  closeSearch();
  const el = $('#view');
  el.onscroll = null; el.scrollTop = 0;
  const token = ++feedToken;
  const recent = recentSearches();
  el.innerHTML = cineSearchHead('')
    + (recent.length ? '<h2 class="sec">Buscas recentes</h2>'
      + '<div class="chips">' + recent.map(q =>
        '<button class="chip cs-recent">' + esc(q)
        + '</button>').join('') + '</div>' : '')
    + '<h2 class="sec">Explorar categorias</h2>'
    + '<div class="cs-cats">' + CINE_SEARCH_CATS.map((c, i) =>
      '<button class="cs-cat" data-cat="' + esc(c)
      + '" style="background:linear-gradient(135deg,'
      + ['#14532d','#7a1f3d','#1e3a5f','#4c1d95','#8a5a12',
         '#7c2d12'][i % 6] + ',#101017)"><span>' + esc(c)
      + '</span></button>').join('') + '</div>'
    + '<div id="cs-pop"><div class="loading">Carregando…</div></div>';
  bindCineSearchHead();
  el.querySelectorAll('.cs-recent').forEach(b =>
    b.onclick = () => runSearch(b.textContent, true));
  el.querySelectorAll('.cs-cat').forEach(b =>
    b.onclick = () => {
      if (b.dataset.cat === '4K') render4k(el);
      else if (CAT_LABEL_KEY[norm(b.dataset.cat)])
        renderCategory(el, CAT_LABEL_KEY[norm(b.dataset.cat)]);
      else runSearch(b.dataset.cat, true);
    });
  const input = $('#cs-q');
  if (input) input.focus();
  try {
    const items = await catalog('movie', '');
    if (view !== 'cine-search' || token !== feedToken) return;
    const pop = $('#cs-pop');
    if (pop) {
      pop.innerHTML = gridHtml('Em alta agora', items.slice(0, 18));
      bindCards(pop);
    }
  } catch (e) {
    const pop = $('#cs-pop');
    if (pop) pop.innerHTML = '';
  }
}
async function runSearch(rawQ, cineOnly) {
  const q = String(rawQ || '').trim();
  if (!q) return;
  $('#suggest').style.display = 'none';
  view = cineOnly ? 'cine-search' : 'search';
  document.querySelectorAll('.nav').forEach(b =>
    b.classList.toggle('on',
      cineOnly && b.dataset.view === 'cine'));
  const el = $('#view');
  el.innerHTML = (cineOnly ? cineSearchHead(q)
    : '<div class="view-head"><h2 class="sec">Busca: '
    + esc(q) + '</h2>' + searchBtn('search', 'Buscar de novo')
    + '</div>') + '<div class="loading">Buscando…</div>';
  if (cineOnly) bindCineSearchHead();
  const nq = norm(q);
  if (nq === '4k' || nq === 'filme 4k' || nq === 'filmes 4k') {
    render4k(el); return;
  }
  if (cineOnly && CAT_LABEL_KEY[nq]) {
    renderCategory(el, CAT_LABEL_KEY[nq]); return;
  }
  let special = '';
  if (/(^| )c ?drama/.test(nq) || nq.includes('drama chines')
      || nq.includes('serie chinesa')) special = 'cdrama';
  else if (nq.includes('dorama') || nq.includes('kdrama')
      || nq.includes('k drama')) special = 'dorama';
  else if (nq.includes('anime')) special = 'anime';
  const genres = Object.keys(GENRE_WORDS)
    .filter(w => new RegExp('(^| )' + w + '( |$)').test(nq))
    .map(w => GENRE_WORDS[w]);
  const wantMovie = /(^| )filme/.test(nq);
  const wantSeries = /(^| )(serie|series)/.test(nq);
  let sections = [];
  const songJob = cineOnly
    ? Promise.resolve(['Músicas', [], 'songs'])
    : musicSearch(q).then(songs => ['Músicas',
        sortSongsForQuery(R.rankSongs(songs, activeTaste(),
          { limit: 30 }), q), 'songs']);
  const albumJob = cineOnly ? Promise.resolve([])
    : window.lilhub.ytmAlbums(q, 12).catch(() => []);
  if (special === 'dorama' || special === 'cdrama') {
    let items = await curatedRow(
      special === 'cdrama' ? DATA.cdramas : DATA.doramas);
    if (genres.length) items = items.filter(i =>
      (i.genres || []).some(g => genres.includes(g)));
    sections.push([special === 'cdrama' ? 'C-dramas' : 'Doramas',
      items]);
  } else if (genres.length && nq.split(' ').length <= 4 && !special) {
    const types = wantMovie ? ['movie']
      : wantSeries ? ['series'] : ['movie', 'series'];
    for (const t of types) {
      let items = await catalog(t, 'genre='
        + encodeURIComponent(genres[0]));
      if (genres.length > 1) items = items.filter(i =>
        genres.every(g => (i.genres || []).includes(g)));
      sections.push([(t === 'movie' ? 'Filmes' : 'Séries')
        + ' · ' + genres.map(genrePt).join(' + '), items]);
    }
  } else {
    const types = wantMovie ? ['movie']
      : wantSeries ? ['series'] : ['movie', 'series'];
    const jobs = [];
    types.forEach(t => {
      jobs.push(catalog(t, 'search=' + encodeURIComponent(q))
        .then(items => [(t === 'movie' ? 'Filmes' : 'Séries'), items]));
      jobs.push(tmdbSearch(q, t).then(items =>
        ['Em português · ' + (t === 'movie' ? 'Filmes' : 'Séries'),
          items]));
    });
    if (special === 'anime')
      jobs.push(catalog('series', 'search=' + encodeURIComponent(q)
        + '&genre=Animation').then(items => ['Animes', items]));
    sections = await Promise.all(jobs);
  }
  const songSection = await songJob;
  sections.push(songSection);
  const searchAlbums = cineOnly ? []
    : sortAlbumsForQuery(
        mergeSongAlbums(await albumJob, songSection[1]), q)
        .slice(0, 12);
  const bestAlbum = exactAlbumForQuery(searchAlbums, q);
  const restAlbums = bestAlbum
    ? searchAlbums.filter(a => a !== bestAlbum) : searchAlbums;
  const artistHit = cineOnly ? null
    : artistHitForQuery(songSection[1], q);
  if (view !== (cineOnly ? 'cine-search' : 'search')) return;
  const seen = new Set();
  let html = cineOnly ? cineSearchHead(q)
    : '<div class="view-head"><h2 class="sec">Busca: '
    + esc(q) + '</h2>' + searchBtn('search', 'Buscar de novo')
    + '</div>';
  let any = false;
  const songSections = [];
  if (bestAlbum || artistHit) {
    any = true;
    if (bestAlbum)
      html += '<button class="artist-hit" id="s-album-open">'
        + (bestAlbum.image
          ? '<img style="border-radius:8px" src="'
            + esc(bestAlbum.image) + '" alt="">' : '')
        + '<span><b>' + esc(bestAlbum.title) + '</b>'
        + '<small>Melhor resultado · '
        + esc(bestAlbum.subtitle
          || ('Álbum · ' + albumArtistName(bestAlbum)))
        + '</small></span>' + icon('fwd') + '</button>';
    if (artistHit)
      html += '<button class="artist-hit" id="s-artist-open">'
        + '<img src="' + esc(songImage(artistHit)) + '" alt="">'
        + '<span><b>' + esc(R.cleanArtist(artistHit.artist))
        + '</b><small>Artista · ver página com álbuns, '
        + 'populares e história</small></span>'
        + icon('fwd') + '</button>';
  }
  sections.forEach(([title, items, kind]) => {
    if (kind === 'songs') {
      if (restAlbums.length) {
        any = true;
        html += musicSection('Álbuns',
          '<div class="mrow" id="s-albums">'
          + restAlbums.map((a, i) => browseCard(a, i)).join('')
          + '</div>');
      }
      if (items.length) {
        any = true;
        songSections.push(items);
        html += '<h2 class="sec">' + esc(title) + '</h2>'
          + '<div class="search-songs">'
          + items.map((s, i) => songRow(s, i)).join('') + '</div>';
      }
      return;
    }
    const fresh = items.filter(i => {
      const k = i.type + '|' + (i.imdbId || i.id);
      if (seen.has(k)) return false;
      seen.add(k); return true;
    }).slice(0, 24);
    if (fresh.length) { any = true; html += cineOnly
      ? gridHtml(title, fresh) : rowHtml(title, fresh); }
  });
  if (!any) html += '<p class="muted">Nada encontrado pra “'
    + esc(q) + '”. Tenta o nome em português ou o original.</p>';
  el.innerHTML = html;
  if (cineOnly) bindCineSearchHead();
  bindCards(el);
  const sab = $('#s-album-open');
  if (sab && bestAlbum) sab.onclick = () =>
    openBrowseCollection(bestAlbum, false, () => runSearch(q));
  const sah = $('#s-artist-open');
  if (sah && artistHit) sah.onclick = () => openArtist(
    { name: R.cleanArtist(artistHit.artist),
      id: artistHit.artistId || '', image: songImage(artistHit) },
    { back: () => runSearch(q) });
  bindBrowseCards($('#s-albums'), restAlbums, () => runSearch(q));
  songSections.forEach(songs =>
    bindSongs(el.querySelector('.search-songs'), songs));
}


/* ---------- categorias pre-carregadas + 4K ----------
   Ao abrir o app, em segundo plano e sem mostrar nada, as
   categorias enchem o cache (centenas de titulos certos do
   genero, conferidos um a um) e a conferencia 4K roda junto.
   Apertar numa categoria abre de cara do cache e rola infinito
   paginando mais. Nas aberturas seguintes so as primeiras
   paginas sao conferidas de novo, pra entrar o que e novo. */
const CAT_DEFS = [
  { key: 'dorama', label: 'Dorama', sub: 'Séries coreanas pra maratonar',
    sources: [{ kind: 'tmdb-lang', type: 'series', lang: 'Korean' },
      { kind: 'curated', titles: 'doramas' }] },
  { key: 'anime', label: 'Anime', sub: 'Animação japonesa, dublado e legendado',
    sources: [{ kind: 'tmdb-lang', type: 'series', lang: 'Japanese',
        needAnim: true },
      { kind: 'tmdb-lang', type: 'movie', lang: 'Japanese',
        needAnim: true }] },
  { key: 'cdrama', label: 'C-drama', sub: 'Séries chinesas',
    sources: [{ kind: 'tmdb-lang', type: 'series', lang: 'Chinese' },
      { kind: 'curated', titles: 'cdramas' }] },
  { key: 'terror', label: 'Terror', genre: 'Horror' },
  { key: 'comedia', label: 'Comédia', genre: 'Comedy' },
  { key: 'acao', label: 'Ação', genre: 'Action' },
  { key: 'romance', label: 'Romance', genre: 'Romance' },
  { key: 'suspense', label: 'Suspense', genre: 'Thriller' },
  { key: 'drama', label: 'Drama', genre: 'Drama' },
  { key: 'animacao', label: 'Animação', genre: 'Animation' },
  { key: 'ficcao', label: 'Ficção científica',
    genre: 'Science Fiction', alias: 'Sci-Fi' },
];
CAT_DEFS.forEach(d => {
  if (d.genre && !d.sources) {
    d.sub = 'Filmes e séries de ' + d.label.toLowerCase();
    d.sources = [{ kind: 'cinemeta', type: 'movie', genre: d.genre,
        alias: d.alias },
      { kind: 'cinemeta', type: 'series', genre: d.genre,
        alias: d.alias }];
  }
});
const catByKey = k => CAT_DEFS.find(d => d.key === k);
const CAT_LABEL_KEY = {};
CAT_DEFS.forEach(d => { CAT_LABEL_KEY[norm(d.label)] = d.key; });
CAT_LABEL_KEY['c drama'] = 'cdrama';
CAT_LABEL_KEY['k drama'] = 'dorama';
CAT_LABEL_KEY['kdrama'] = 'dorama';
CAT_LABEL_KEY['doramas'] = 'dorama';
CAT_LABEL_KEY['animes'] = 'anime';

let catCache = {};
try { catCache = JSON.parse(
  localStorage.getItem('pc_cat_cache_v1') || '{}'); } catch (e) {}
let catCacheSaveTimer = 0;
function saveCatCache() {
  clearTimeout(catCacheSaveTimer);
  catCacheSaveTimer = setTimeout(() => {
    try { localStorage.setItem('pc_cat_cache_v1',
      JSON.stringify(catCache)); } catch (e) {}
  }, 800);
}
function compactItem(it) {
  return { id: it.id, type: it.type, title: it.title,
    origTitle: it.origTitle || it.title, poster: it.poster,
    backdrop: it.backdrop, genres: (it.genres || []).slice(0, 4),
    year: it.year || '', rating: it.rating || 0,
    imdbId: it.imdbId || '', animeOrigin: !!it.animeOrigin,
    syn: String(it.syn || '').slice(0, 220),
    has4k: !!it.has4k };
}
function catEntry(key) {
  if (!catCache[key]) catCache[key] = { at: 0, skips: {},
    done: {}, items: [] };
  return catCache[key];
}
const itemDedupeKey = it => it.type + '|'
  + (it.imdbId || it.id);
function catAddItems(entry, items, front) {
  const seen = new Set(entry.items.map(itemDedupeKey));
  const fresh = [];
  items.forEach(it => {
    const k = itemDedupeKey(it);
    if (!seen.has(k) && it.poster && it.title) {
      seen.add(k); fresh.push(compactItem(it));
    }
  });
  if (front) entry.items = fresh.concat(entry.items);
  else entry.items = entry.items.concat(fresh);
  entry.items = entry.items.slice(0, 600);
  if (fresh.length) saveCatCache();
  return fresh.length;
}
async function catFetchPage(def, srcIdx, skip) {
  const src = def.sources[srcIdx];
  if (!src) return [];
  if (src.kind === 'curated') {
    if (skip > 0) return [];
    return curatedRow(DATA[src.titles] || []);
  }
  if (src.kind === 'cinemeta') {
    const items = await catalog(src.type,
      'genre=' + encodeURIComponent(src.genre), skip);
    /* Sem errar nenhum: so entra quem tem o genero na ficha. */
    return items.filter(it => (it.genres || [])
      .some(g => g === src.genre || g === src.alias));
  }
  if (src.kind === 'tmdb-lang') {
    for (const host of TMDB_HOSTS) {
      const o = await getJson(tmdbBase(host) + '/catalog/'
        + src.type + '/tmdb.language/genre='
        + encodeURIComponent(src.lang)
        + (skip ? '&skip=' + skip : '') + '.json', 9000);
      const out = [];
      ((o && o.metas) || []).forEach(m => {
        const it = parseMeta(m, src.type);
        if (!it) return;
        const gs = it.genres || [];
        if (gs.some(g => /reality|news|talk/i.test(g))) return;
        if (src.needAnim && !gs.some(g =>
            /anim/i.test(g))) return;
        if (src.lang === 'Japanese' && src.needAnim)
          it.animeOrigin = true;
        out.push(it);
      });
      if (out.length) return out;
    }
    return [];
  }
  return [];
}
const catPageStep = src => src.kind === 'cinemeta' ? 50
  : src.kind === 'tmdb-lang' ? 20 : 1;
const idleWait = ms => new Promise(r =>
  setTimeout(r, ms || 0));
const mediaBusy = () => {
  const v = $('#video');
  return (v && !v.paused && !$('#player').classList
      .contains('hidden'))
    || (typeof audio === 'function' && currentSong()
      && !audio().paused);
};
/* Enche uma categoria ate o alvo, pagina a pagina, cedendo a
   vez pra interface entre paginas. */
const catFillLocks = {};
async function catFill(def, target, refreshNew, onProgress) {
  if (catFillLocks[def.key]) {
    await catFillLocks[def.key].catch(() => {});
    if (catEntry(def.key).items.length >= target)
      return catEntry(def.key);
  }
  const job = (async () => {
    const entry = catEntry(def.key);
    if (refreshNew) {
      await Promise.all(def.sources.map(async (src, s) => {
        if (src.kind === 'curated') return;
        const items = await catFetchPage(def, s, 0)
          .catch(() => []);
        if (items.length) catAddItems(entry, items, true);
      }));
      entry.at = Date.now();
      saveCatCache();
    }
    const fillSource = async s => {
      let guard = 0;
      while (entry.items.length < target && guard++ < 40) {
        if (entry.done[s]) return;
        while (mediaBusy()) await idleWait(1500);
        const step = catPageStep(def.sources[s]);
        const base = entry.skips[s] || 0;
        const skips = def.sources[s].kind === 'curated'
          ? [0] : [base, base + step, base + step * 2];
        const pages = await Promise.all(skips.map(skip =>
          catFetchPage(def, s, skip).catch(() => [])));
        entry.skips[s] = base + step * skips.length;
        let added = 0;
        pages.forEach(items => {
          added += catAddItems(entry, items, false);
        });
        if (added && onProgress) onProgress(entry);
        if (!added && base > 0) { entry.done[s] = true; return; }
        if (!added) await idleWait(600);
        saveCatCache();
        await idleWait(80);
      }
    };
    await Promise.all(def.sources.map((_, s) => fillSource(s)));
    entry.at = Date.now();
    saveCatCache();
    return entry;
  })();
  catFillLocks[def.key] = job;
  try { return await job; }
  finally {
    if (catFillLocks[def.key] === job)
      delete catFillLocks[def.key];
  }
}
let catPreloadStarted = false;
async function preloadCategories() {
  if (catPreloadStarted) return;
  catPreloadStarted = true;
  await idleWait(600);
  /* Tres categorias por vez, sem pesar: a tela abre normal e
     o cache enche por tras. Primeira passada deixa todas com
     centenas; a segunda aprofunda. */
  const pass = async target => {
    const queue = CAT_DEFS.slice();
    const worker = async () => {
      while (queue.length) {
        const def = queue.shift();
        const had = catEntry(def.key).items.length;
        try {
          await catFill(def, target, had > 0 && target <= 160);
        } catch (e) {}
        await idleWait(200);
      }
    };
    await Promise.all([worker(), worker(), worker()]);
  };
  await pass(160);
  preload4k(72).catch(() => {});
  await pass(360);
}
function catHeadHtml(title, sub, count) {
  return '<div class="cat-head">'
    + '<button class="cat-back" id="cat-back" title="Voltar '
    + 'para o Lil Cine">' + icon('back')
    + '<span>Voltar</span></button>'
    + '<div class="cat-head-info">'
    + '<div class="cat-tag">Lil Cine</div>'
    + '<h1>' + esc(title) + '</h1>'
    + '<p>' + esc(sub || '') + '</p></div>'
    + '<div class="cat-count"><b>' + count + '</b><span>'
    + (count === 1 ? 'título' : 'títulos') + '</span></div>'
    + searchBtn('cine', 'Buscar filme, série ou dorama')
    + '</div>';
}
function bindCatBack(el) {
  const b = el.querySelector('#cat-back');
  if (b) b.onclick = () => {
    cineRestoreScroll = cineHomeScroll;
    view = 'cine';
    cineSub = { kind: 'home', key: '' };
    document.querySelectorAll('.nav').forEach(x =>
      x.classList.toggle('on', x.dataset.view === 'cine'));
    clearInterval(heroTimer);
    el.onscroll = null;
    closeSearch();
    renderCine(el);
  };
}
async function renderCategory(el, key) {
  const def = catByKey(key);
  if (!def) return;
  const token = ++feedToken;
  if (cineSub.kind === 'home') cineHomeScroll = el.scrollTop;
  view = 'cine';
  cineSub = { kind: 'category', key };
  document.querySelectorAll('.nav').forEach(b =>
    b.classList.toggle('on', b.dataset.view === 'cine'));
  closeSearch();
  el.onscroll = null;
  el.scrollTop = 0;
  const entry = catEntry(key);
  let shown = 0;
  el.innerHTML = catHeadHtml(def.label, def.sub,
      entry.items.length)
    + '<div class="cine-grid cat-grid" id="cat-grid"></div>'
    + (entry.items.length ? ''
      : '<div class="loading cat-loading">Carregando '
        + esc(def.label) + '…'
        + '<div class="cat-skeleton">'
        + '<span></span>'.repeat(12) + '</div></div>');
  bindCatBack(el);
  const grid = el.querySelector('#cat-grid');
  const countEl = el.querySelector('.cat-count b');
  const drawMore = () => {
    const slice = entry.items.slice(shown, shown + 60)
      .map(it => {
        const x = Object.assign({}, it);
        if (key === 'anime') x.animeOrigin = true;
        return ptPrepare(x);
      });
    if (!slice.length) return 0;
    slice.forEach(it => {
      itemByKey[it.type + '|' + it.id] = it;
    });
    grid.insertAdjacentHTML('beforeend',
      slice.map(cardHtml).join(''));
    shown += slice.length;
    bindCards(grid);
    if (countEl) countEl.textContent = entry.items.length;
    return slice.length;
  };
  drawMore();
  let filling = false;
  const ensure = async () => {
    if (filling) return;
    filling = true;
    try {
      /* Progressivo: desenha a cada leva que chega, sem
         esperar encher centenas de titulos (era a lentidao
         da primeira abertura). */
      const paint = () => {
        if (token !== feedToken || view !== 'cine'
            || cineSub.key !== key) return;
        const loading = el.querySelector('.loading');
        if (loading && entry.items.length) loading.remove();
        drawMore();
      };
      await catFill(def, Math.max(160, shown + 120),
        false, paint);
      paint();
      /* Aprofunda por tras sem segurar a tela. */
      catFill(def, 360, false, paint).catch(() => {});
    } catch (e) {} finally { filling = false; }
  };
  ensure();
  let scrollRaf = 0;
  el.onscroll = () => {
    if (token !== feedToken || scrollRaf) return;
    scrollRaf = requestAnimationFrame(() => {
      scrollRaf = 0;
      if (token !== feedToken) return;
      if (el.scrollTop + el.clientHeight
          > el.scrollHeight - 900) {
        if (!drawMore()) ensure();
        else if (shown > entry.items.length - 120) ensure();
      }
    });
  };
}

/* ---------- categoria 4K ----------
   So entra filme com fonte 2160p/4K confirmada nos addons
   (rotulo da fonte). A conferencia comeca ao abrir o app, por
   tras, sem mostrar nada; apertar em 4K abre de cara com os
   confirmados (semente embutida + cache deste PC). */
const SEED_4K = [{"id":"tt4154796","type":"movie","title":"Avengers: Endgame","origTitle":"Avengers: Endgame","poster":"https://images.metahub.space/poster/small/tt4154796/img","backdrop":"https://images.metahub.space/background/medium/tt4154796/img","genres":["Action","Adventure","Sci-Fi"],"year":"2019","rating":8.4,"imdbId":"tt4154796","syn":"After the devastating events of Avengers: Infinity War (2018), the universe is in ruins. With the help of remaining allies, the Avengers assemble once more in order to reverse Thanos' actions and restore balance to the u","has4k":true},{"id":"tt26657236","type":"movie","title":"Backrooms","origTitle":"Backrooms","poster":"https://images.metahub.space/poster/small/tt26657236/img","backdrop":"https://images.metahub.space/background/medium/tt26657236/img","genres":["Horror","Sci-Fi","Thriller"],"year":"2026","rating":6.7,"imdbId":"tt26657236","syn":"Clark, an angry architect, chases the source of impossible power failures when a glowing gap opens in his basement, but the yellow maze beyond it threatens his sanity, his friends, and Mary.","has4k":true},{"id":"tt4481414","type":"movie","title":"Gifted","origTitle":"Gifted","poster":"https://images.metahub.space/poster/small/tt4481414/img","backdrop":"https://images.metahub.space/background/medium/tt4481414/img","genres":["Drama"],"year":"2017","rating":7.6,"imdbId":"tt4481414","syn":"Frank, a single man raising his child prodigy niece Mary, is drawn into a custody battle with his mother.","has4k":true},{"id":"tt32261958","type":"movie","title":"Verity","origTitle":"Verity","poster":"https://images.metahub.space/poster/small/tt32261958/img","backdrop":"https://images.metahub.space/background/medium/tt32261958/img","genres":["Crime","Drama","Mystery"],"year":"2026","rating":0,"imdbId":"tt32261958","syn":"Lowen Ashleigh gets hired by Jeremy Crawford to ghostwrite novels for his bestselling author wife Verity, who's unable to finish after an accident. Lowen uncovers Verity's disturbing truths while residing at the Crawford","has4k":true},{"id":"tt14413964","type":"movie","title":"Steps","origTitle":"Steps","poster":"https://images.metahub.space/poster/small/tt14413964/img","backdrop":"https://images.metahub.space/background/medium/tt14413964/img","genres":["Animation","Adventure","Comedy"],"year":"2026","rating":0,"imdbId":"tt14413964","syn":"Blamed for magical mischief at the Royal Ball, stepsister Lilith turns her sister into a frog. She must work with Cinderella and a troll to save the kingdom and prove villains deserve happy endings too.","has4k":true},{"id":"tt20969586","type":"movie","title":"Thunderbolts*","origTitle":"Thunderbolts*","poster":"https://images.metahub.space/poster/small/tt20969586/img","backdrop":"https://images.metahub.space/background/medium/tt20969586/img","genres":["Action","Adventure","Crime"],"year":"2025","rating":7.1,"imdbId":"tt20969586","syn":"After finding themselves ensnared in a death trap, an unconventional team of antiheroes must go on a dangerous mission that will force them to confront the darkest corners of their pasts.","has4k":true},{"id":"tt4729430","type":"movie","title":"Klaus","origTitle":"Klaus","poster":"https://images.metahub.space/poster/small/tt4729430/img","backdrop":"https://images.metahub.space/background/medium/tt4729430/img","genres":["Animation","Adventure","Comedy"],"year":"2019","rating":8.2,"imdbId":"tt4729430","syn":"A simple act of kindness always sparks another, even in a frozen, faraway place. When Smeerensburg's new postman, Jesper, befriends toymaker Klaus, their gifts melt an age-old feud and deliver a sleigh full of holiday tr","has4k":true},{"id":"tt0338348","type":"movie","title":"The Polar Express","origTitle":"The Polar Express","poster":"https://images.metahub.space/poster/small/tt0338348/img","backdrop":"https://images.metahub.space/background/medium/tt0338348/img","genres":["Animation","Adventure","Family"],"year":"2004","rating":6.6,"imdbId":"tt0338348","syn":"On Christmas Eve, a young boy embarks on a magical adventure to the North Pole on the Polar Express, while learning about friendship, bravery, and the spirit of Christmas.","has4k":true},{"id":"tt34379051","type":"movie","title":"By Any Means","origTitle":"By Any Means","poster":"https://images.metahub.space/poster/small/tt34379051/img","backdrop":"https://images.metahub.space/background/medium/tt34379051/img","genres":["Action","Crime","Thriller"],"year":"2026","rating":0,"imdbId":"tt34379051","syn":"A notorious mafia hitman and a young Black FBI agent team up to investigate the murders of civil rights leaders in 1966 Mississippi.","has4k":true},{"id":"tt0111161","type":"movie","title":"The Shawshank Redemption","origTitle":"The Shawshank Redemption","poster":"https://images.metahub.space/poster/small/tt0111161/img","backdrop":"https://images.metahub.space/background/medium/tt0111161/img","genres":["Drama"],"year":"1994","rating":9.3,"imdbId":"tt0111161","syn":"After a banker is sentenced to life in Shawshank Prison, he forms an unlikely friendship with a seasoned inmate and clings to hope amid cruelty and corruption.","has4k":true},{"id":"tt3850590","type":"movie","title":"Krampus","origTitle":"Krampus","poster":"https://images.metahub.space/poster/small/tt3850590/img","backdrop":"https://images.metahub.space/background/medium/tt3850590/img","genres":["Comedy","Fantasy","Horror"],"year":"2015","rating":6.2,"imdbId":"tt3850590","syn":"A boy who has a bad Christmas accidentally summons a festive demon to his family home.","has4k":true},{"id":"tt14849194","type":"movie","title":"The Holdovers","origTitle":"The Holdovers","poster":"https://images.metahub.space/poster/small/tt14849194/img","backdrop":"https://images.metahub.space/background/medium/tt14849194/img","genres":["Comedy","Drama"],"year":"2023","rating":7.9,"imdbId":"tt14849194","syn":"In 1970, a curmudgeonly history teacher at a New England boarding school remains on campus during Christmas break to supervise held over students, and ends up forming an unlikely bond with a brainy but damaged troublemak","has4k":true},{"id":"tt32547691","type":"movie","title":"Pressure","origTitle":"Pressure","poster":"https://images.metahub.space/poster/small/tt32547691/img","backdrop":"https://images.metahub.space/background/medium/tt32547691/img","genres":["Drama","History","Thriller"],"year":"2026","rating":7.3,"imdbId":"tt32547691","syn":"In the tense 72 hours before D-Day, General Dwight D. Eisenhower and Captain James Stagg face an impossible choice--launch the most dangerous seaborne invasion in history or risk losing the war altogether.","has4k":true},{"id":"tt1951264","type":"movie","title":"The Hunger Games: Catching Fire","origTitle":"The Hunger Games: Catching Fire","poster":"https://images.metahub.space/poster/small/tt1951264/img","backdrop":"https://images.metahub.space/background/medium/tt1951264/img","genres":["Action","Adventure","Romance"],"year":"2013","rating":7.5,"imdbId":"tt1951264","syn":"Katniss Everdeen and Peeta Mellark become targets of the Capitol after their victory in the 74th Hunger Games sparks a rebellion in the Districts of Panem.","has4k":true},{"id":"tt0241527","type":"movie","title":"Harry Potter and the Sorcerer's Stone","origTitle":"Harry Potter and the Sorcerer's Stone","poster":"https://images.metahub.space/poster/small/tt0241527/img","backdrop":"https://images.metahub.space/background/medium/tt0241527/img","genres":["Adventure","Family","Fantasy"],"year":"2001","rating":7.7,"imdbId":"tt0241527","syn":"An orphaned boy enrolls in a school of wizardry, where he learns the truth about himself, his family and the terrible evil that haunts the magical world.","has4k":true},{"id":"tt33071426","type":"movie","title":"The Drama","origTitle":"The Drama","poster":"https://images.metahub.space/poster/small/tt33071426/img","backdrop":"https://images.metahub.space/background/medium/tt33071426/img","genres":["Comedy","Drama","Romance"],"year":"2026","rating":7.1,"imdbId":"tt33071426","syn":"A happily-engaged couple is put to the test when an unexpected turn sends their wedding week off the rails.","has4k":true},{"id":"tt11378946","type":"movie","title":"Michael","origTitle":"Michael","poster":"https://images.metahub.space/poster/small/tt11378946/img","backdrop":"https://images.metahub.space/background/medium/tt11378946/img","genres":["Biography","Drama","History"],"year":"2026","rating":7.3,"imdbId":"tt11378946","syn":"The early life of musician Michael Jackson, from the discovery of his talent as the lead of the Jackson Five to the artist whose creative ambition fueled a pursuit to become the biggest entertainer in the world.","has4k":true},{"id":"tt27369017","type":"movie","title":"Hope","origTitle":"Hope","poster":"https://images.metahub.space/poster/small/tt27369017/img","backdrop":"https://images.metahub.space/background/medium/tt27369017/img","genres":["Action","Drama","Horror"],"year":"2026","rating":6.9,"imdbId":"tt27369017","syn":"A mysterious discovery is made on the outskirts of the remote harbor town. The residents find themselves in a desperate fight for survival against something they have never encountered before.","has4k":true},{"id":"tt34385689","type":"movie","title":"Paper Tiger","origTitle":"Paper Tiger","poster":"https://images.metahub.space/poster/small/tt34385689/img","backdrop":"https://images.metahub.space/background/medium/tt34385689/img","genres":["Crime","Drama","Thriller"],"year":"2026","rating":7,"imdbId":"tt34385689","syn":"Two brothers pursue the American Dream but get entangled in a dangerous Russian mafia scheme that terrorizes their family, testing their bond as betrayal becomes possible.","has4k":true},{"id":"tt0120737","type":"movie","title":"The Lord of the Rings: The Fellowship of the Ring","origTitle":"The Lord of the Rings: The Fellowship of the Ring","poster":"https://images.metahub.space/poster/small/tt0120737/img","backdrop":"https://images.metahub.space/background/medium/tt0120737/img","genres":["Adventure","Drama","Fantasy"],"year":"2001","rating":8.9,"imdbId":"tt0120737","syn":"A meek Hobbit from the Shire and eight companions set out on a journey to destroy the powerful One Ring and save Middle-earth from the Dark Lord Sauron.","has4k":true},{"id":"tt37267166","type":"movie","title":"The Hunchback, Soul of Paris","origTitle":"The Hunchback, Soul of Paris","poster":"https://images.metahub.space/poster/small/tt37267166/img","backdrop":"https://images.metahub.space/background/medium/tt37267166/img","genres":["Drama"],"year":"2026","rating":0,"imdbId":"tt37267166","syn":"As cholera threatens to ravage the city of Paris in 1830, a hunchback hunted for medical experiments is caught between political turmoil and impossible love.","has4k":true},{"id":"tt0816692","type":"movie","title":"Interstellar","origTitle":"Interstellar","poster":"https://images.metahub.space/poster/small/tt0816692/img","backdrop":"https://images.metahub.space/background/medium/tt0816692/img","genres":["Adventure","Sci-Fi"],"year":"2014","rating":8.7,"imdbId":"tt0816692","syn":"In a dystopian future where Earth has become near-uninhabitable, a team of astronauts embark on a mission to find a new home for humanity.","has4k":true},{"id":"tt37281055","type":"movie","title":"Buddy","origTitle":"Buddy","poster":"https://images.metahub.space/poster/small/tt37281055/img","backdrop":"https://images.metahub.space/background/medium/tt37281055/img","genres":["Fantasy","Horror","Thriller"],"year":"2026","rating":6.6,"imdbId":"tt37281055","syn":"A brave girl and her friends must escape a kids television show.","has4k":true},{"id":"tt33095251","type":"movie","title":"Tony","origTitle":"Tony","poster":"https://images.metahub.space/poster/small/tt33095251/img","backdrop":"https://images.metahub.space/background/medium/tt33095251/img","genres":["Biography","Comedy","Drama"],"year":"2026","rating":7.6,"imdbId":"tt33095251","syn":"A 19-year-old Anthony Bourdain travels to Provincetown and stumbles into the chaotic world of a restaurant kitchen, setting off a summer that will shape the course of his life.","has4k":true}];
let fourKCache = {};
try { fourKCache = JSON.parse(
  localStorage.getItem('pc_4k_cache') || '{}'); } catch (e) {}
let fourKItems = [];
try { fourKItems = JSON.parse(
  localStorage.getItem('pc_4k_items') || '[]'); } catch (e) {}
if (!Array.isArray(fourKItems)) fourKItems = [];
SEED_4K.forEach(it => {
  if (!fourKItems.some(x => itemDedupeKey(x)
      === itemDedupeKey(it))) fourKItems.push(it);
  fourKCache[it.imdbId || it.id] = { ok: true, at: Date.now() };
});
function save4kCache() {
  const keys = Object.keys(fourKCache);
  if (keys.length > 900) keys.slice(0, keys.length - 900)
    .forEach(k => delete fourKCache[k]);
  try {
    localStorage.setItem('pc_4k_cache',
      JSON.stringify(fourKCache));
    localStorage.setItem('pc_4k_items',
      JSON.stringify(fourKItems.slice(0, 240)));
  } catch (e) {}
}
const has4kJobs = new Map();
function has4k(it) {
  const id = it.imdbId || it.id;
  if (has4kJobs.has(id)) return has4kJobs.get(id);
  const job = has4kOnce(it, id).finally(() => {
    if (has4kJobs.get(id) === job) has4kJobs.delete(id);
  });
  has4kJobs.set(id, job);
  return job;
}
async function has4kOnce(it, id) {
  const hit = fourKCache[id];
  if (hit && Date.now() - hit.at
      < (hit.ok ? 7 : 1) * 24 * 3600 * 1000)
    return !!hit.ok;
  /* HdHub primeiro (rotula 4K de verdade) e corrida: o
     primeiro addon que confirmar encerra e aborta os
     perdedores, sem esperar todos. */
  const addons = addonList()
    .filter(a => a.name !== 'AnimesFHD')
    .sort((a, b) => (b.name === 'HdHub') - (a.name === 'HdHub'));
  const ctl = new AbortController();
  let answered = 0;
  const jobs = addons.map(async addon => {
    const o = await getJson(addon.base + '/stream/movie/'
      + encodeURIComponent(id) + '.json', 8000, ctl.signal);
    if (o) answered++;
    const ok = ((o && o.streams) || []).some(st => st.url
      && /(2160p?|4k|uhd)/.test(norm((st.name || '') + ' '
        + (st.title || '') + ' ' + (st.description || ''))));
    if (ok) return true;
    throw new Error('sem 4k');
  });
  let ok = false;
  try { ok = await Promise.any(jobs); } catch (e) { ok = false; }
  ctl.abort();
  if (ok || answered > 0) {
    fourKCache[id] = { ok, at: Date.now() };
    save4kCache();
  }
  return ok;
}
let fourKPreloadStarted = false, fourKSkip = 0;
let fourKRunning = null, fourKTarget = 0;
function preload4k(target) {
  fourKTarget = Math.max(fourKTarget, target || 72);
  if (fourKRunning) return fourKRunning;
  if (fourKItems.length >= fourKTarget && fourKPreloadStarted)
    return Promise.resolve();
  fourKPreloadStarted = true;
  const seen = new Set(fourKItems.map(itemDedupeKey));
  fourKRunning = (async () => {
    while (fourKItems.length < fourKTarget && fourKSkip <= 600) {
      while (mediaBusy()) await idleWait(1500);
      const pool = (await catalog('movie', '', fourKSkip)
        .catch(() => []))
        .filter(it => !seen.has(itemDedupeKey(it)));
      fourKSkip += 50;
      if (!pool.length) break;
      /* Seis conferencias por vez, cedendo pra interface. */
      for (let i = 0; i < pool.length
          && fourKItems.length < fourKTarget; i += 6) {
        const batch = pool.slice(i, i + 6);
        const oks = await Promise.all(batch.map(has4k));
        batch.forEach((it, j) => {
          if (!oks[j]) return;
          const k = itemDedupeKey(it);
          if (seen.has(k)) return;
          it.has4k = true;
          seen.add(k);
          fourKItems.push(compactItem(it));
        });
        save4kCache();
        await idleWait(120);
      }
    }
  })().finally(() => { fourKRunning = null; });
  return fourKRunning;
}
async function render4k(el) {
  const token = ++feedToken;
  if (cineSub.kind === 'home') cineHomeScroll = el.scrollTop;
  view = 'cine';
  cineSub = { kind: '4k', key: '' };
  document.querySelectorAll('.nav').forEach(b =>
    b.classList.toggle('on', b.dataset.view === 'cine'));
  closeSearch();
  el.onscroll = null;
  el.scrollTop = 0;
  let shown = 0;
  el.innerHTML = catHeadHtml('Filmes em 4K',
      'Só filmes com fonte 4K (2160p) confirmada nas fontes',
      fourKItems.length)
    + '<div class="cine-grid cat-grid" id="k4-grid"></div>';
  bindCatBack(el);
  const grid = el.querySelector('#k4-grid');
  const countEl = el.querySelector('.cat-count b');
  const drawMore = () => {
    const slice = fourKItems.slice(shown, shown + 60)
      .map(it => ptPrepare(Object.assign({}, it,
        { has4k: true })));
    if (!slice.length) return 0;
    slice.forEach(it => {
      itemByKey[it.type + '|' + it.id] = it;
    });
    grid.insertAdjacentHTML('beforeend',
      slice.map(cardHtml).join(''));
    shown += slice.length;
    bindCards(grid);
    if (countEl) countEl.textContent = fourKItems.length;
    return slice.length;
  };
  drawMore();
  preload4k(120).then(() => {
    if (token === feedToken && view === 'cine') drawMore();
  }).catch(() => {});
  let scrollRaf4k = 0;
  el.onscroll = () => {
    if (token !== feedToken || scrollRaf4k) return;
    scrollRaf4k = requestAnimationFrame(() => {
      scrollRaf4k = 0;
      if (token !== feedToken) return;
      if (el.scrollTop + el.clientHeight
          > el.scrollHeight - 900) {
        if (!drawMore())
          preload4k(fourKItems.length + 48).then(() => {
            if (token === feedToken) drawMore();
          }).catch(() => {});
      }
    });
  };
}

/* ---------- detalhe ---------- */
let detailItem = null, detailEps = [];
async function openDetail(it, autoplay) {
  detailItem = it;
  detailEps = [];
  const d = $('#detail');
  d.classList.remove('hidden');
  const draw = () => {
    const cont = continueEntries().find(o => o.id === it.id);
    const dlId = it.id + (it.type === 'series' && cont
      ? ':' + cont.season + ':' + cont.episode : '');
    const downloaded = !!downloadedEntry('movie', dlId)
      || !!downloadedEntry('movie', it.id);
    d.innerHTML = '<div class="detail-card">'
      + '<div class="detail-hero">'
      + '<img class="bg" src="' + esc(it.backdrop || it.poster)
      + '" alt=""><div class="shade"></div>'
      + '<button class="x" id="d-close">' + icon('x') + '</button>'
      + '<div class="info"><h1>' + esc(it.title) + '</h1>'
      + '<div class="meta muted">' + metaLineHtml(it)
      + (it.detailTitle
          && norm(it.detailTitle) !== norm(it.title)
        ? '  ·  ' + esc(it.detailTitle) : '')
      + '<span class="dl-icon ' + (downloaded ? 'yes' : 'yes')
      + '" title="Baixável">' + icon(downloaded ? 'check' : 'download')
      + '</span></div></div></div>'
      + '<div class="detail-body"><p class="syn">' + esc(it.syn) + '</p>'
      + '<div class="detail-actions">'
      + '<button class="btn green" id="d-play">' + icon('play')
      + (cont ? 'Continuar' : 'Assistir') + '</button>'
      + '<button class="round-btn' + (inList(it) ? ' on' : '')
      + '" id="d-list" title="Minha lista">'
      + icon(inList(it) ? 'check' : 'plus') + '</button>'
      + '<button class="round-btn' + (isFavorite(it) ? ' on' : '')
      + '" id="d-fav" title="Favoritar">'
      + icon(isFavorite(it) ? 'heartFill' : 'heart') + '</button>'
      + '<button class="round-btn" id="d-share" title="Compartilhar">'
      + icon('share') + '</button></div>'
      + '<div id="d-eps"></div></div></div>';
    $('#d-close').onclick = closeDetail;
    $('#d-list').onclick = () => { toggleList(it); draw(); };
    $('#d-fav').onclick = () => { toggleFavorite(it); draw(); };
    $('#d-share').onclick = () => {
      const text = it.title + ' — no Lil Hub';
      if (navigator.clipboard) navigator.clipboard.writeText(text);
      toast('Copiado pra compartilhar.');
    };
    $('#d-play').onclick = () => {
      if (it.type === 'movie') watchChoice(it, 0, 0);
      else if (cont) watchChoice(it, cont.season, cont.episode);
      else if (detailEps.length)
        watchChoice(it, detailEps[0].season, detailEps[0].episode);
      else toast('Carregando episódios…');
    };
    if (it.type === 'series') drawEps();
  };
  const drawEps = () => {
    const box = $('#d-eps');
    if (!box) return;
    if (!detailEps.length) {
      box.innerHTML = '<div class="loading">Carregando episódios…</div>';
      return;
    }
    const seasons = [...new Set(detailEps.map(e => e.season))]
      .sort((a, b) => a - b);
    let cur = seasons.includes(it.seasonHint || 1)
      ? (it.seasonHint || 1) : seasons[0];
    const drawSeason = () => {
      box.innerHTML = '<h2 class="sec">Episódios</h2>'
        + '<div class="season-pick">' + seasons.map(s =>
          '<button data-s="' + s + '" class="'
          + (s === cur ? 'on' : '') + '">Temporada ' + s
          + '</button>').join('') + '</div>'
        + detailEps.filter(e => e.season === cur).map(e => {
          const dl = downloadedEntry('movie',
            it.id + ':' + e.season + ':' + e.episode);
          return '<div class="ep" data-s="' + e.season + '" data-e="'
            + e.episode + '"><img loading="lazy" src="'
            + esc(e.thumb || it.backdrop || it.poster) + '" alt="">'
            + '<div><div class="et">' + e.episode + '. '
            + esc(e.name || ('Episódio ' + e.episode)) + '</div>'
            + '<div class="es">' + esc(e.overview) + '</div></div>'
            + '<button class="round-btn ep-dl' + (dl ? ' on' : '')
            + '" data-dl="1" title="Baixar episódio">'
            + icon(dl ? 'check' : 'download') + '</button></div>';
        }).join('');
      box.querySelectorAll('.season-pick button').forEach(b =>
        b.onclick = () => { cur = Number(b.dataset.s); drawSeason(); });
      box.querySelectorAll('.ep').forEach(row => {
        row.onclick = e => {
          if (e.target.closest('[data-dl]')) {
            downloadTitle(it, Number(row.dataset.s),
              Number(row.dataset.e));
            return;
          }
          watchChoice(it, Number(row.dataset.s),
            Number(row.dataset.e));
        };
      });
    };
    drawSeason();
  };
  draw();
  localize(it, () => { if (detailItem === it) draw(); }, true);
  /* Pre-busca as fontes dubladas enquanto le a sinopse:
     apertar Assistir cai no cache (20 min) em vez de esperar. */
  if (it.type === 'movie')
    fetchSources(it, 0, 0, 'dubbed').catch(() => {});
  if (it.type === 'series') {
    const metaId = it.imdbId || it.id;
    const metaUrl = String(it.id || '').startsWith('afhd:')
      ? 'https://animesfhd.net/stremio/meta/series/'
        + encodeURIComponent(it.id) + '.json'
      : 'https://v3-cinemeta.strem.io/meta/series/'
        + encodeURIComponent(metaId) + '.json';
    const o = await getJson(metaUrl, 15000);
    const vids = (o && o.meta && o.meta.videos) || [];
    detailEps = vids.map(v => ({
      season: numOr0(v.season) || 1,
      episode: numOr0(v.episode || v.number),
      name: v.name || v.title || '', thumb: v.thumbnail || '',
      overview: looksPt(v.overview || v.description)
        ? (v.overview || v.description) : '',
    })).filter(e => e.season > 0 && e.episode > 0)
      .sort((a, b) => a.season - b.season || a.episode - b.episode);
    const mergePt = () => {
      (it.ptVideos || []).forEach(v => {
        const ep = detailEps.find(e => e.season === v.season
          && e.episode === (v.episode || v.number));
        if (!ep) return;
        if (v.name) ep.name = v.name;
        const ov = v.overview || v.description || '';
        if (looksPt(ov)) ep.overview = ov;
      });
      detailEps.forEach(e => {
        if (!e.overview) e.overview = 'Episódio ' + e.episode
          + ' da temporada ' + e.season + ' de ' + it.title
          + '. A história continua com novos conflitos e reviravoltas.';
      });
    };
    mergePt();
    if (detailItem === it) drawEps();
    const contEp = continueEntries().find(o => o.id === it.id);
    const firstEp = detailEps[0];
    if (contEp)
      fetchSources(it, contEp.season, contEp.episode, 'dubbed')
        .catch(() => {});
    else if (firstEp)
      fetchSources(it, firstEp.season, firstEp.episode, 'dubbed')
        .catch(() => {});
    localize(it, () => {
      if (detailItem === it) { mergePt(); draw(); }
    });
  }
  if (autoplay) {
    const cont = continueEntries().find(o => o.id === it.id);
    if (it.type === 'movie') watchChoice(it, 0, 0);
    else if (cont) watchChoice(it, cont.season, cont.episode);
  }
}
function closeDetail() {
  detailItem = null;
  $('#detail').classList.add('hidden');
  $('#detail').innerHTML = '';
}
/* Assistir pergunta igual episodio de serie no Android:
   Dublado / Legendado / Personalizado / Baixar. */
function watchChoice(it, season, episode) {
  season = numOr0(season); episode = numOr0(episode);
  const label = it.title + (it.type === 'series'
    ? ' · T' + season + ' E' + episode : '');
  openModal('<h1 style="text-align:left;font-size:23px">'
    + esc(label) + '</h1>'
    + '<p class="sub" style="text-align:left">Como você quer assistir?</p>'
    + '<div class="choice-list">'
    + '<button class="choice" data-m="dubbed">' + icon('play')
    + '<span>Dublado<small>Áudio em português, direto</small></span></button>'
    + '<button class="choice" data-m="subbed">' + icon('layers')
    + '<span>Legendado<small>Áudio original com legenda</small></span></button>'
    + '<button class="choice" data-m="custom">' + icon('sliders')
    + '<span>Personalizado<small>Escolher a fonte na lista</small></span></button>'
    + '<button class="choice" data-m="download">' + icon('download')
    + '<span>Baixar<small>Guardar neste PC pra ver sem internet</small></span></button>'
    + '</div>');
  document.querySelectorAll('#modal .choice').forEach(b => {
    b.onclick = () => {
      closeModal();
      if (b.dataset.m === 'download')
        downloadTitle(it, season, episode);
      else playTitle(it, season, episode, b.dataset.m);
    };
  });
}

/* ---------- fontes (addons PT-BR + addons da conta) ---------- */
/* Fontes embutidas: entram sozinhas, ocultas nos Ajustes.
   AnimesFHD (17/12): manifest publico sem conta, anime dublado
   conferido; IDs proprios afhd:, casa por titulo em fetchSources. */
const BUILTIN_ADDONS = [
  { name: 'King Cine', base: 'https://king-cine.onrender.com' },
  { name: 'AnimesFHD', base: 'https://animesfhd.net/stremio' },
  { name: 'FenixFlix', base: 'https://fenixflix.fenixhub.online',
    dubbedOnly: true },
  { name: 'Kydra Web',
    base: 'https://kydra-web-addon-ljv0.onrender.com' },
  { name: 'Nika (anime dublado)',
    base: 'https://b4b91c1c2864-nika.baby-beamup.club',
    dubbedOnly: true },
  { name: 'HdHub', base: 'https://hdhub.thevolecitor.qzz.io' },
  { name: 'Brazuca',
    base: 'https://94c8cb9f702d-brazuca-torrents.baby-beamup.club' },
  { name: 'MediaFusion', base: 'https://mediafusion.elfhosted.com' },
];
/* Addons que exigem link pessoal: nao da pra embutir. */
const PERSONAL_ADDONS = [
  { name: 'FrostStream', desc: 'Filmes e séries dublados PT-BR',
    get: 'https://froststream.cc', dubbedOnly: true },
  { name: 'Sessão Fechada',
    desc: 'Filmes e séries dublados, acesso grátis',
    get: 'https://sessaofechada.duckdns.org', dubbedOnly: true },
  { name: 'BXStream', desc: 'Filmes e séries em português',
    get: 'https://bxstream.fun/configure' },
  { name: 'PenguPlay', desc: 'Reserva legendada/original',
    get: 'https://pengu.uk/configure' },
  { name: 'Flix-Streams', desc: 'Reserva legendada/original',
    get: 'https://flixnest.app/flix-streams/configure' },
  { name: 'NoirPlus', desc: 'Filme, série, anime e dorama' },
  { name: 'FastCine', desc: 'Filmes e séries dublados PT-BR',
    dubbedOnly: true },
];
function addonBase(u) {
  return String(u || '').replace(/\/manifest\.json$/, '')
    .replace(/\/+$/, '');
}
/* Base de addon so http/https parseada e sem credencial.
   Instalado antigo em http continua (grandfather); instalacao
   nova exige https, com excecao consciente pra addon na rede
   local (loopback/privado literal, ex.: servidor em casa). */
function parseAddonUrl(raw) {
  try {
    const u = new URL(addonBase(String(raw || '').trim()));
    if ((u.protocol !== 'http:' && u.protocol !== 'https:')
        || u.username || u.password) return null;
    return u;
  } catch (e) { return null; }
}
function isLanHost(host) {
  const h = String(host || '').toLowerCase()
    .replace(/^\[|\]$/g, '');
  if (h === 'localhost' || h.endsWith('.localhost')
      || h.endsWith('.local')) return true;
  const m = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(h);
  if (m) {
    const a = Number(m[1]), b = Number(m[2]);
    return a === 10 || a === 127 || (a === 192 && b === 168)
      || (a === 172 && b >= 16 && b <= 31)
      || (a === 169 && b === 254);
  }
  return h === '::1' || h.startsWith('fe8') || h.startsWith('fe9')
    || h.startsWith('fea') || h.startsWith('feb')
    || h.startsWith('fc') || h.startsWith('fd');
}
const validAddonBase = raw => {
  const u = parseAddonUrl(raw);
  return u ? addonBase(u.href) : '';
};
/* Ajustes mostra so o host do addon: o caminho do link pessoal
   costuma carregar a chave da pessoa. */
const addonHostLabel = raw => {
  const u = parseAddonUrl(raw);
  return u ? u.host : 'link pessoal guardado';
};
function addonList() {
  const out = [];
  const rd = String(P.get('rd_token', '') || '').trim();
  if (rd) out.push({ name: 'Torrentio/RD',
    base: 'https://torrentio.strem.fun/realdebrid='
      + encodeURIComponent(rd) });
  const fromAccount = P.getJson('addons_v2', null);
  const account = Array.isArray(fromAccount) ? fromAccount : [];
  const disabledBases = new Set(account
    .filter(a => a && a.builtin && a.enabled === false)
    .map(a => addonBase(a.base)));
  BUILTIN_ADDONS.forEach(a => {
    if (!disabledBases.has(a.base)) out.push({ ...a });
  });
  account.filter(a => a && a.base && !a.builtin
      && a.enabled !== false)
    .forEach(a => {
      const base = validAddonBase(a.base);
      if (base) out.push({ name: a.name || 'Addon',
        base, dubbedOnly: !!a.dubbedOnly });
    });
  const extraRaw = String(P.get('extra_manifests', '')
    || P.get('pc_extra_addon', '') || '');
  extraRaw.split(/[\n,]/).map(x => x.trim()).filter(Boolean)
    .forEach((u, i) => {
      const base = validAddonBase(u);
      if (base) out.push({
        name: 'Addon extra' + (i ? ' ' + (i + 1) : ''),
        base });
    });
  const seen = new Set();
  return out.filter(a => !seen.has(a.base) && seen.add(a.base));
}
/* Instala addon colado (generico ou de link pessoal), conferindo
   o manifest antes. Embutido nao instala de novo. */
async function installAddonLink(raw, forced) {
  const parsed = parseAddonUrl(String(raw || '').trim()
    .replace(/^stremio:\/\//, 'https://'));
  if (!parsed) {
    toast('Cole o link inteiro do addon.'); return false;
  }
  if (parsed.protocol !== 'https:'
      && !isLanHost(parsed.hostname)) {
    toast('Por segurança, addon novo só com link https '
      + '(ou da sua rede local). Gere o link https e cole '
      + 'de novo.');
    return false;
  }
  const base = addonBase(parsed.href);
  toast('Conferindo addon…');
  const m = await getJson(base + '/manifest.json', 20000);
  if (!m || !m.name) {
    toast(forced ? 'Link do ' + forced.name
        + ' não respondeu. Gere de novo e cole inteiro.'
      : 'Esse link não respondeu. Confira e tente de novo.');
    return false;
  }
  if (m.behaviorHints && m.behaviorHints.configurationRequired) {
    toast(forced ? 'Esse é o link público do ' + forced.name
        + '. Gere seu link pessoal configurado e cole ele aqui.'
      : 'Esse addon pede configuração: gere o link configurado '
        + 'na página dele e cole aqui.');
    return false;
  }
  if (BUILTIN_ADDONS.some(a => a.base === base)) {
    toast('Esse já vem no app, não precisa instalar.');
    return false;
  }
  const list = P.getJson('addons_v2', []);
  const arr = Array.isArray(list) ? list : [];
  const name = forced ? forced.name : m.name;
  const entry = { name, base, enabled: true,
    updatedAt: Date.now(),
    dubbedOnly: !!(forced && forced.dubbedOnly),
    version: m.version || '',
    catalogs: (m.catalogs || []).length,
    types: (m.types || []).join(','),
    logo: m.logo || '' };
  const idx = arr.findIndex(a => a && !a.builtin
    && (addonBase(a.base) === base
      || (forced && a.name === forced.name)));
  if (idx >= 0) arr[idx] = entry; else arr.push(entry);
  P.set('addons_v2', arr);
  toast(name + (idx >= 0
    ? ' atualizado com seu novo link' : ' instalado'));
  return true;
}
function sourceInfo(st, addon) {
  const label = norm((st.name || '') + ' ' + (st.title || '')
    + ' ' + (st.description || ''));
  const spanish = /(espanol|castellano|latino|spanish)/.test(label)
    && !/(portugues|dublado|pt br|ptbr)/.test(label);
  const dubbed = /(dublado|portugues|pt br|ptbr|audio pt)/.test(label)
    || !!addon.dubbedOnly;
  const subbed = /(legendado|legenda|subtitled|subs)/.test(label)
    || (!dubbed && !spanish);
  let s = 0;
  if (dubbed) s += 100;
  const org = norm(addon.name || '');
  if (org.includes('king')) s += 30;
  else if (org.includes('animesfhd')) s += 28;
  if (/2160|4k/.test(label)) s += 12;
  else if (/1080/.test(label)) s += 16;
  else if (/720/.test(label)) s += 8;
  if (/hevc|x265|h265/.test(label)) s -= 25;
  if (/\.mkv/.test(label)) s -= 10;
  if (/\.mp4/.test(label)) s += 6;
  if (/\.m3u8|hls/.test(label)) s += 6;
  if (/cam|tsrip|hdcam/.test(label)) s -= 60;
  return { score: spanish ? -999 : s, dubbed, subbed };
}
/* AnimesFHD usa IDs proprios (afhd:): casa o titulo no catalogo
   dele (dublado primeiro), pega o episodio no meta e a fonte. */
async function animesFhdSources(it, season, episode, mode, signal) {
  const base = 'https://animesfhd.net/stremio';
  const addon = { name: 'AnimesFHD' };
  const toSrc = o => ((o && o.streams) || [])
    .filter(st => st.url && /^https?:/.test(st.url))
    .map(st => {
      const info = sourceInfo(st, addon);
      return { url: st.url, origin: 'AnimesFHD',
        label: String(st.name || 'AnimesFHD').replace(/\n/g, ' ')
          + (st.title ? ' · ' + String(st.title).split('\n')[0] : ''),
        score: info.score, dubbed: info.dubbed,
        subbed: info.subbed };
    }).filter(x => x.score > -900);
  try {
    let metaId = String(it.id || '').startsWith('afhd:')
      ? it.id : null;
    if (!metaId) {
      const titles = [...new Set([it.origTitle, it.title]
        .filter(Boolean))];
      const cat = it.type === 'series' ? 'afhd-populares'
        : 'afhd-filmes';
      const clean = x => norm(String(x || '')
        .replace(/\((dublado|legendado)\)/gi, ''));
      const results = await Promise.all(titles.map(t =>
        getJson(base + '/catalog/' + it.type + '/'
          + cat + '/search=' + encodeURIComponent(t) + '.json',
          7000, signal)));
      for (let i = 0; i < titles.length && !metaId; i++) {
        const metas = (results[i] && results[i].metas) || [];
        const want = clean(titles[i]);
        const matches = metas.filter(m => clean(m.name) === want);
        const pick = matches.find(m => mode === 'subbed'
            ? /legendado/i.test(m.name || '')
            : /dublado/i.test(m.name || ''))
          || matches[0];
        if (pick) metaId = pick.id;
      }
      if (!metaId) return [];
    }
    if (it.type !== 'series')
      return toSrc(await getJson(base + '/stream/movie/'
        + encodeURIComponent(metaId) + '.json', 7000, signal));
    const meta = await getJson(base + '/meta/series/'
      + encodeURIComponent(metaId) + '.json', 7000, signal);
    const vids = (meta && meta.meta && meta.meta.videos) || [];
    const ep = vids.find(v => (v.season || 1) === season
      && (v.episode || v.number) === episode)
      || vids.find(v => (v.episode || v.number) === episode);
    if (!ep || !ep.id) return [];
    return toSrc(await getJson(base + '/stream/series/'
      + encodeURIComponent(ep.id) + '.json', 7000, signal));
  } catch (e) { return []; }
}
/* Fontes com deadline global de 8s (antes esperava o addon
   mais lento por ate 25s), saida antecipada quando ja tem
   fonte dublada de addon confiavel, cache de 20 min e
   dedupe de busca em andamento. Localize roda em paralelo,
   fora do caminho critico (so espera ate 1,2s se ainda nao
   tem imdbId pra consultar os addons). */
const sourcesCache = new Map();
const TRUSTED_DUBBED = new Set(['King Cine', 'AnimesFHD',
  'FenixFlix', 'Nika (anime dublado)']);
function fetchSources(it, season, episode, mode) {
  const key = it.type + '|' + it.id + '|' + season + '|'
    + episode + '|' + (mode || 'dubbed');
  const hit = sourcesCache.get(key);
  if (hit) {
    if (hit.promise) return hit.promise;
    const ttl = hit.sources.length ? 20 * 60 * 1000 : 60 * 1000;
    if (Date.now() - hit.at < ttl)
      return Promise.resolve(hit.sources.map(s => ({ ...s })));
    sourcesCache.delete(key);
  }
  const promise = fetchSourcesOnce(it, season, episode, mode)
    .then(sources => {
      sourcesCache.set(key, { at: Date.now(), sources });
      if (sourcesCache.size > 120)
        sourcesCache.delete(sourcesCache.keys().next().value);
      return sources.map(s => ({ ...s }));
    })
    .catch(() => {
      sourcesCache.delete(key);
      return [];
    });
  sourcesCache.set(key, { promise });
  return promise;
}
async function fetchSourcesOnce(it, season, episode, mode) {
  const loc = localize(it, null, true);
  if (!it.imdbId)
    await Promise.race([loc,
      new Promise(r => setTimeout(r, 1200))]);
  const id = it.imdbId || it.id;
  const streamId = it.type === 'series'
    ? id + ':' + season + ':' + episode : id;
  const ctl = new AbortController();
  const startedAt = Date.now();
  const collected = [];
  let answered = 0, finished = false;
  const finish = () => {
    if (finished) return null;
    finished = true;
    ctl.abort();
    let all = collected.slice();
    if (mode === 'dubbed') {
      const d = all.filter(s => s.dubbed);
      if (d.length) all = d;
    } else if (mode === 'subbed') {
      const s2 = all.filter(s => s.subbed && !s.dubbed);
      if (s2.length) all = s2;
      all.forEach(s => { s.score += s.dubbed ? 0 : 50; });
    }
    all.sort((a, b) => b.score - a.score);
    const seen = new Set();
    return all.filter(s => !seen.has(s.url) && seen.add(s.url))
      .slice(0, 40);
  };
  return new Promise(resolve => {
    const done = () => { const r = finish(); if (r) resolve(r); };
    const deadline = setTimeout(done, 8000);
    const maybeEarly = () => {
      if (finished) return;
      const elapsed = Date.now() - startedAt;
      const good = mode === 'dubbed'
        ? collected.filter(s => s.dubbed)
        : collected;
      const trusted = mode !== 'dubbed'
        || good.some(s => TRUSTED_DUBBED.has(s.origin)
          || s.score >= 120);
      if (good.length && trusted
          && (answered >= 3 || elapsed >= 2500)) {
        clearTimeout(deadline);
        done();
      }
    };
    /* AnimesFHD sai da lista generica: ele entra uma vez so,
       pelo caminho proprio (casa por titulo). Antes rodava
       duplicado (BUILTIN + job dedicado). */
    const addons = addonList().filter(a =>
      a.name !== 'AnimesFHD'
      && addonBase(a.base) !== 'https://animesfhd.net/stremio');
    const jobs = addons.map(async addon => {
      const o = await getJson(addon.base + '/stream/' + it.type
        + '/' + encodeURIComponent(streamId) + '.json',
        8000, ctl.signal);
      return ((o && o.streams) || [])
        .filter(st => st.url && /^https?:/.test(st.url))
        .map(st => {
          const info = sourceInfo(st, addon);
          return { url: st.url, origin: addon.name,
            label: String(st.name || addon.name).replace(/\n/g, ' ')
              + (st.title ? ' · ' + String(st.title).split('\n')[0] : ''),
            score: info.score, dubbed: info.dubbed,
            subbed: info.subbed };
        }).filter(s => s.score > -900);
    });
    jobs.push(animesFhdSources(it, season, episode, mode,
      ctl.signal));
    let pending = jobs.length;
    if (!pending) { clearTimeout(deadline); done(); return; }
    jobs.forEach(job => job.catch(() => []).then(list => {
      if (finished) return;
      answered++;
      (list || []).forEach(s => collected.push(s));
      pending--;
      if (pending <= 0) { clearTimeout(deadline); done(); }
      else maybeEarly();
    }));
  });
}

/* ---------- player de video ---------- */
let hls = null, playCtx = null, saveTimer = 0, idleTimer = 0;
let videoGen = 0, videoWatchdog = 0;
let nextEpTimer = 0, nextEpCancelled = '', skipShownFor = '';
let skipExternal = [], skipExternalLoaded = false,
  skipExternalNoIntro = false, skipExternalKey = '';
let lastSkipAt = 0, lastSkipTarget = -1, lastSkipKind = -1,
  lastSkipStart = -1, skipSeeking = false;
let burstFrom = -1, burstTarget = -1, burstAt = 0, burstKey = '',
  burstTimer = 0;
function openPlayerUi(title) {
  $('#player').classList.remove('hidden');
  $('#player-title').textContent = title;
  $('#player-msg').textContent = '';
  $('#skip-intro').classList.add('hidden');
  $('#next-ep').classList.add('hidden');
  drawPlayerControls();
  pokePlayerUi();
}
function pokePlayerUi() {
  const p = $('#player');
  p.classList.remove('idle');
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    if (!$('#video').paused) p.classList.add('idle');
  }, 3200);
}
function stopVideo() {
  const v = $('#video');
  videoGen++;
  clearInterval(saveTimer);
  clearInterval(nextEpTimer);
  clearInterval(videoWatchdog);
  if (hls) { hls.destroy(); hls = null; }
  v.onerror = null;
  v.onloadedmetadata = null;
  v.pause(); v.removeAttribute('src'); v.load();
}
function drawPlayerControls() {
  const v = $('#video');
  const c = $('#player-controls');
  c.innerHTML =
    '<button class="ctl" id="vc-back10" title="Voltar 10s">-10s</button>'
    + '<button class="ctl main" id="vc-play" title="Tocar/pausar">'
    + icon(v.paused ? 'play' : 'pause') + '</button>'
    + '<button class="ctl" id="vc-fwd10" title="Avançar 10s">+10s</button>'
    + '<button class="ctl" id="vc-vol" title="Volume">' + icon('volume')
    + '</button><input id="vc-volrange" type="range" min="0" max="100" '
    + 'value="' + Math.round(v.volume * 100) + '" style="width:84px;'
    + 'accent-color:var(--green)">'
    + '<span class="spacer"></span>'
    + (playCtx && playCtx.it && playCtx.it.type === 'series'
      ? '<button class="ctl" id="vc-next" title="Próximo episódio">'
        + icon('next') + '</button>' : '')
    + '<button class="ctl" id="vc-speed" title="Velocidade">'
    + (v.playbackRate || 1) + 'x</button>'
    + '<button class="ctl" id="vc-dl" title="Baixar">' + icon('download')
    + '</button>'
    + '<button class="ctl" id="vc-pip" title="Miniplayer">'
    + icon('pip') + '</button>'
    + '<button class="ctl" id="vc-full" title="Tela cheia">'
    + icon('expand') + '</button>';
  $('#vc-play').onclick = toggleVideoPlay;
  $('#vc-back10').onclick = () => videoSeekTo(v.currentTime - 10);
  $('#vc-fwd10').onclick = () => videoSeekTo(v.currentTime + 10);
  $('#vc-vol').onclick = () => { v.muted = !v.muted; };
  $('#vc-volrange').oninput = e => {
    v.volume = Number(e.target.value) / 100; v.muted = false;
  };
  const nx = $('#vc-next');
  if (nx) nx.onclick = () => playNextEpisode();
  $('#vc-speed').onclick = () => {
    const opts = [0.75, 1, 1.25, 1.5, 2];
    const i = opts.indexOf(v.playbackRate);
    v.playbackRate = opts[(i + 1) % opts.length];
    drawPlayerControls();
  };
  $('#vc-dl').onclick = () => {
    if (playCtx && playCtx.it)
      downloadTitle(playCtx.it, playCtx.season, playCtx.episode);
  };
  $('#vc-pip').onclick = async () => {
    try {
      if (document.pictureInPictureElement)
        await document.exitPictureInPicture();
      else await v.requestPictureInPicture();
    } catch (e) { toast('Miniplayer não disponível nesta fonte.'); }
  };
  $('#vc-full').onclick = () => {
    const p = $('#player');
    if (document.fullscreenElement) document.exitFullscreen();
    else if (p.requestFullscreen) p.requestFullscreen();
  };
}
function toggleVideoPlay() {
  const v = $('#video');
  if (v.paused) v.play().catch(() => {});
  else v.pause();
  pokePlayerUi();
}
function playSourceAt(at) {
  if (!playCtx || !playCtx.sources[at]) return;
  playCtx.at = at;
  const s = playCtx.sources[at];
  const v = $('#video');
  const resume = playCtx.resume || 0;
  stopVideo();
  $('#player-src').value = String(at);
  $('#player-msg').textContent = 'Fonte: ' + s.origin
    + (s.dubbed ? ' · dublado' : '') + ' · se travar, troca a fonte acima.';
  const gen = videoGen;
  const isHls = /\.m3u8(\?|$)/i.test(s.url) || s.url.includes('/m3u8/');
  if (isHls && window.Hls && Hls.isSupported()) {
    hls = new Hls({ enableWorker: true,
      maxBufferLength: 60, maxMaxBufferLength: 120,
      startFragPrefetch: true, capLevelToPlayerSize: true,
      startPosition: resume > 30 ? resume : -1,
      manifestLoadingTimeOut: 10000, levelLoadingTimeOut: 10000,
      fragLoadingTimeOut: 20000 });
    hls.loadSource(s.url);
    hls.attachMedia(v);
    hls.on(Hls.Events.MANIFEST_PARSED, () => {
      if (gen === videoGen) v.play().catch(() => {});
    });
    hls.on(Hls.Events.ERROR, (_e, data) => {
      if (data && data.fatal) nextSource(gen);
    });
  } else {
    v.src = s.url;
    v.play().catch(() => {});
  }
  v.onloadedmetadata = () => {
    if (gen !== videoGen) return;
    if (!isHls && resume > 30 && v.duration > resume + 60)
      v.currentTime = resume;
    // HLS retomou pelo startPosition; se esta fonte e mais
    // curta que a posicao guardada, volta pro comeco
    if (isHls && resume > 30 && v.duration
        && v.duration <= resume + 60
        && v.currentTime > resume - 5)
      v.currentTime = 0;
    drawPlayerControls();
  };
  v.onerror = () => nextSource(gen);
  /* Watchdog de stall: fonte que nao comeca em 12s ou congela
     por 10s no meio cai pra proxima (retomando a posicao). */
  clearInterval(videoWatchdog);
  let lastPos = -1, lastAdvanceAt = Date.now();
  videoWatchdog = setInterval(() => {
    if (gen !== videoGen || !playCtx) {
      clearInterval(videoWatchdog); return;
    }
    if (v.paused || v.ended || v.seeking) {
      lastAdvanceAt = Date.now();
      lastPos = v.currentTime;
      return;
    }
    if (v.currentTime > lastPos + 0.25) {
      lastPos = v.currentTime;
      lastAdvanceAt = Date.now();
      return;
    }
    const limit = v.currentTime < 1 ? 12000 : 10000;
    if (Date.now() - lastAdvanceAt > limit) {
      clearInterval(videoWatchdog);
      nextSource(gen);
    }
  }, 1000);
  clearInterval(saveTimer);
  saveTimer = setInterval(() => {
    saveVideoProgress();
    videoTick();
  }, 1000);
}
function nextSource(gen) {
  if (gen !== undefined && gen !== videoGen) return;
  if (!playCtx || !playCtx.sources) return;
  const v = $('#video');
  if (v.currentTime > 30) playCtx.resume = v.currentTime;
  if (playCtx.at + 1 >= playCtx.sources.length) {
    $('#player-msg').textContent = 'Nenhuma fonte tocou aqui. '
      + 'Tenta outra na lista acima (fonte HEVC/MKV pode não '
      + 'tocar no PC).';
    return;
  }
  toast('Fonte falhou, tentando a próxima…');
  playSourceAt(playCtx.at + 1);
}
function saveVideoProgress() {
  if (!playCtx || !playCtx.it) return;
  const v = $('#video');
  if (!v.duration || v.currentTime < 5) return;
  saveContinue(playCtx.it, playCtx.season, playCtx.episode,
    v.currentTime, v.duration);
}
/* Pular abertura/resumo (v2.0.1), igual Android: correcao
   exata do episodio > timestamps IntroDB/TheIntroDB > janela
   aprendida da temporada (mediana, sincronizada em
   skip_segments_v2) > padrao curto. Antes era janela fixa
   8-93s e o aprendizado nem era gravado (pc_intro_ era chave
   so deste PC). Recap e abertura sao botoes separados. */
const SS = window.SkipSegments;
function skipEpisodeKey() {
  return playCtx && playCtx.it
    ? playCtx.it.id + ':' + playCtx.season + ':' + playCtx.episode : '';
}
async function fetchExternalSegs() {
  if (!playCtx || !playCtx.it || playCtx.it.type !== 'series') return;
  const m = String(playCtx.it.id || '').match(/tt\d{5,}/);
  const season = Math.max(1, playCtx.season || 1);
  const episode = Math.max(1, playCtx.episode || 1);
  const key = (m ? m[0] : '') + '|' + season + '|' + episode;
  if (!m) { skipExternalLoaded = true; return; }
  if (key === skipExternalKey) return;
  skipExternalKey = key;
  skipExternal = []; skipExternalLoaded = false;
  skipExternalNoIntro = false;
  const cacheKey = 'skip_cache_' + m[0] + '_' + season + '_' + episode;
  const cached = P.getJson(cacheKey, null);
  if (cached && cached.at) {
    const age = Date.now() - cached.at;
    const positive = (cached.segs || []).length > 0;
    if (age < (positive ? 30 : 2) * 24 * 3600 * 1000) {
      skipExternal = SS.sorted((cached.segs || []).map(x =>
        SS.seg(x[0], x[1], x[2], 3, 0)).filter(Boolean));
      skipExternalNoIntro = !!cached.noIntro;
      skipExternalLoaded = true;
      return;
    }
  }
  const v = $('#video');
  const durMs = v && v.duration ? Math.floor(v.duration * 1000) : 0;
  const [a, b] = await Promise.all([
    getJson('https://api.introdb.app/segments?imdb_id=' + m[0]
      + '&season=' + season + '&episode=' + episode, 10000),
    getJson('https://api.theintrodb.org/v4/media?imdb_id=' + m[0]
      + '&season=' + season + '&episode=' + episode
      + (durMs ? '&duration_ms=' + durMs : ''), 10000),
  ]);
  if (key !== skipExternalKey) return;
  const merged = SS.mergeExternal(
    a ? SS.parseIntroDb(a, durMs) : [],
    b && !b.error ? SS.parseTheIntroDb(b, durMs) : [], durMs);
  skipExternal = merged;
  skipExternalNoIntro = !!(a && a.no_intro && a.no_recap
    && !merged.length);
  skipExternalLoaded = true;
  P.set(cacheKey, { at: Date.now(),
    segs: merged.map(x => [x.start, x.end, x.kind]),
    noIntro: skipExternalNoIntro });
}
function skipSegments() {
  if (!playCtx || !playCtx.it || playCtx.it.type !== 'series')
    return [];
  const v = $('#video');
  const durMs = v && v.duration ? v.duration * 1000 : 0;
  if (durMs && durMs < 8 * 60 * 1000) return [];
  fetchExternalSegs();
  const learned = SS.learned(P.getJson('skip_segments_v2', null),
    playCtx.it.id, playCtx.season, playCtx.episode, durMs);
  const out = [];
  const add = x => {
    if (x && !out.some(y => y.kind === x.kind)) out.push(x);
  };
  learned.filter(x => x.source === 4).forEach(add);
  skipExternal.forEach(add);
  learned.forEach(add);
  if (!out.length) {
    const old = P.getJson('pc_intro_' + playCtx.it.id, null);
    if (old && old.end > old.start)
      add(SS.seg(old.start * 1000, old.end * 1000, 0, 2, durMs));
  }
  if (!out.length && skipExternalLoaded && !skipExternalNoIntro)
    add({ start: 0, end: durMs ? Math.min(100000, durMs * 0.2) : 100000,
      kind: playCtx.episode > 1 ? 2 : 0, source: 0 });
  return SS.sorted(out);
}
function skipSegmentAt(posMs, upcoming) {
  let next = null;
  for (const seg of skipSegments()) {
    if (posMs >= seg.start - 2000 && posMs < seg.end - 3000)
      return seg;
    if (upcoming && posMs < seg.start && !next) next = seg;
  }
  return next;
}
function saveSkipLearn(kind, startMs, endMs, exact) {
  if (!playCtx || !playCtx.it) return;
  const store = SS.learn(P.getJson('skip_segments_v2', null),
    playCtx.it.id, playCtx.season, playCtx.episode, kind,
    startMs, endMs, exact);
  P.set('skip_segments_v2', store);
}
function learnSkipFromSeek(targetSec) {
  if (skipSeeking || !playCtx || !playCtx.it
      || playCtx.it.type !== 'series') return;
  const v = $('#video');
  const from = v.currentTime * 1000, target = targetSec * 1000;
  const durMs = v.duration ? v.duration * 1000 : 0;
  if (durMs && durMs < 8 * 60 * 1000) return;
  if (lastSkipAt && Date.now() - lastSkipAt < 30000
      && Math.abs(target - lastSkipTarget) > 8000
      && target > 10000 && target < 25 * 60 * 1000) {
    if (target > lastSkipStart + 10000)
      saveSkipLearn(lastSkipKind >= 0 ? lastSkipKind : 0,
        lastSkipStart, target, true);
    lastSkipAt = 0;
    return;
  }
  if (target > from + 5000 && from < 15 * 60 * 1000
      && target < 25 * 60 * 1000) {
    const key = skipEpisodeKey();
    if (burstFrom < 0 || key !== burstKey
        || Date.now() - burstAt > 4000) burstFrom = from;
    burstKey = key; burstTarget = target; burstAt = Date.now();
    clearTimeout(burstTimer);
    burstTimer = setTimeout(finalizeBurst, 2500);
  } else if (target < from - 5000) {
    burstFrom = -1; clearTimeout(burstTimer);
  }
}
function finalizeBurst() {
  const from = burstFrom, target = burstTarget;
  burstFrom = -1;
  if (from < 0 || skipEpisodeKey() !== burstKey) return;
  const v = $('#video');
  const durMs = v.duration ? v.duration * 1000 : 0;
  if (target - from < 20000 || target > 25 * 60 * 1000
      || (durMs && target > durMs * 0.45)) return;
  let kind = -1, start = -1;
  for (const seg of skipSegments()) {
    if (from <= seg.end - 5000 && target >= seg.end - 15000
        && from < seg.end) { kind = seg.kind; start = seg.start; break; }
  }
  if (kind < 0) {
    kind = playCtx.episode > 1 && from < 30000 && target <= 110000
      ? SS.COMBINED : SS.INTRO;
    start = from <= 20000 ? Math.max(0, from - 2000) : -1;
  }
  saveSkipLearn(kind, start, target, true);
}
function videoSeekTo(sec) {
  const v = $('#video');
  if (!v.duration) { v.currentTime = Math.max(0, sec); return; }
  const target = Math.max(0, Math.min(sec, v.duration - 5));
  learnSkipFromSeek(target);
  v.currentTime = target;
  pokePlayerUi();
}
function doSkipIntro() {
  const v = $('#video');
  const seg = skipSegmentAt(v.currentTime * 1000, true);
  if (!seg) { videoSeekTo(v.currentTime + 85); return; }
  skipSeeking = true;
  lastSkipAt = Date.now();
  lastSkipTarget = seg.end + 300;
  lastSkipKind = seg.kind; lastSkipStart = seg.start;
  skipShownFor = skipEpisodeKey() + '|' + seg.kind;
  $('#skip-intro').classList.add('hidden');
  v.currentTime = (seg.end + 300) / 1000;
  skipSeeking = false;
  pokePlayerUi();
}
function videoTick() {
  const v = $('#video');
  if (!playCtx || !v.duration) return;
  $('#v-cur').textContent = fmtT(v.currentTime);
  $('#v-dur').textContent = fmtT(v.duration);
  if (document.activeElement !== $('#v-seek'))
    $('#v-seek').value = Math.floor(v.currentTime / v.duration * 1000);
  const skip = $('#skip-intro');
  const seg = P.get('set_skip_intro', true)
    ? skipSegmentAt(v.currentTime * 1000, false) : null;
  const key = skipEpisodeKey();
  if (seg && skipShownFor !== key + '|' + seg.kind) {
    skip.textContent = SS.label(seg.kind);
    skip.classList.remove('hidden');
    skip.onclick = doSkipIntro;
  } else skip.classList.add('hidden');
  maybeNextEpisodeCard(v);
}
function nextEpisodeOf() {
  if (!playCtx || !playCtx.it || playCtx.it.type !== 'series')
    return null;
  const eps = detailEps.length && detailItem === playCtx.it
    ? detailEps : [];
  const i = eps.findIndex(e => e.season === playCtx.season
    && e.episode === playCtx.episode);
  if (i >= 0 && eps[i + 1]) return eps[i + 1];
  return { season: playCtx.season, episode: playCtx.episode + 1,
    name: '' };
}
function maybeNextEpisodeCard(v) {
  const card = $('#next-ep');
  if (!P.get('set_auto_episode', true) || !playCtx
      || !playCtx.it || playCtx.it.type !== 'series'
      || !v.duration) { card.classList.add('hidden'); return; }
  const left = v.duration - v.currentTime;
  if (left <= 60 && left > 30 && !v.paused) {
    const early = nextEpisodeOf();
    if (early) prefetchNextSources(early);
  }
  const key = playCtx.it.id + ':' + playCtx.season + ':'
    + playCtx.episode;
  if (left > 30 || left <= 0 || nextEpCancelled === key
      || v.paused) {
    if (left > 30) card.classList.add('hidden');
    return;
  }
  const nx = nextEpisodeOf();
  if (!nx) { card.classList.add('hidden'); return; }
  if (card.dataset.key !== key) {
    card.dataset.key = key;
    card.innerHTML = '<div class="tag">A SEGUIR</div>'
      + '<h3>T' + nx.season + ' E' + nx.episode
      + (nx.name ? ' · ' + esc(nx.name) : '') + '</h3>'
      + '<div class="bar"><i></i></div>'
      + '<div class="row-btns"><button class="btn green" '
      + 'id="nx-now">Assistir agora</button>'
      + '<button class="btn" id="nx-cancel">Cancelar</button></div>';
    $('#nx-now').onclick = () => playNextEpisode();
    $('#nx-cancel').onclick = () => {
      nextEpCancelled = key;
      card.classList.add('hidden');
    };
    prefetchNextSources(nx);
  }
  card.classList.remove('hidden');
  const bar = card.querySelector('.bar i');
  if (bar) bar.style.width = Math.max(0, Math.min(100,
    left / 30 * 100)) + '%';
}
let prefetchedNext = null;
function prefetchNextSources(nx) {
  if (!playCtx || !nx) return null;
  const it = playCtx.it;
  const key = it.id + ':' + nx.season + ':' + nx.episode;
  if (prefetchedNext && prefetchedNext.key === key)
    return prefetchedNext.promise;
  const promise = fetchSources(it, nx.season, nx.episode,
    playCtx.mode || 'dubbed').catch(() => []);
  prefetchedNext = { key, promise };
  return promise;
}
function playNextEpisode() {
  const nx = nextEpisodeOf();
  if (!nx || !playCtx) return;
  saveVideoProgress();
  const it = playCtx.it, mode = playCtx.mode || 'dubbed';
  const key = it.id + ':' + nx.season + ':' + nx.episode;
  const pre = prefetchedNext && prefetchedNext.key === key
    ? prefetchedNext.promise : null;
  prefetchedNext = null;
  playTitle(it, nx.season, nx.episode, mode, pre);
}
async function playTitle(it, season, episode, mode, preSources) {
  mode = mode || 'dubbed';
  const title = it.title + (it.type === 'series'
    ? ' · T' + season + ' E' + episode : '');
  playCtx = { it, season, episode, title, sources: [], at: 0,
    mode, resume: savedProgress(it, season, episode) };
  recordVideoTaste(it, 1);
  nextEpCancelled = '';
  skipShownFor = '';
  skipExternalKey = ''; skipExternal = [];
  skipExternalLoaded = false; lastSkipAt = 0; burstFrom = -1;
  fetchExternalSegs();
  openPlayerUi(title);
  $('#player-src').innerHTML = '';
  $('#player-msg').textContent = 'Buscando fontes '
    + (mode === 'subbed' ? 'legendadas' : 'dubladas') + '…';
  stopVideo();
  pauseMusic();
  let sources = preSources
    ? await Promise.resolve(preSources).catch(() => []) : [];
  if (!sources.length)
    sources = await fetchSources(it, season, episode, mode);
  if (!playCtx || playCtx.it !== it
      || playCtx.season !== season || playCtx.episode !== episode)
    return;
  playCtx.sources = sources;
  if (!sources.length) {
    $('#player-msg').textContent = 'Nenhuma fonte encontrada '
      + 'agora. Tenta de novo em instantes.';
    return;
  }
  $('#player-src').innerHTML = sources.map((s, i) =>
    '<option value="' + i + '">' + esc(s.origin)
    + (s.dubbed ? ' · dublado' : '') + ' · '
    + esc(s.label.slice(0, 90)) + '</option>').join('');
  if (mode === 'custom') {
    $('#player-msg').textContent = 'Escolha a fonte na lista acima.';
    $('#player-src').focus();
    playSourceAt(0);
  } else playSourceAt(0);
}
function closePlayer() {
  saveVideoProgress();
  stopVideo();
  playCtx = null;
  $('#player').classList.add('hidden');
  if (document.fullscreenElement) document.exitFullscreen();
  /* Sem setView: voltar do player mantem a tela e a rolagem
     onde estavam (categoria continua aberta). */
}

/* ---------- TV ao vivo (desktop) ----------
   Mesmas fontes do Android: Brasil, Portugues e Portugal
   (iptv-org), Samsung TV Plus Brasil, LG Channels Brasil (so
   os BR da lista mundial) e Pluto TV Brasil. Todos os canais
   aparecem: nada de corte em 300. Menu pensado pra desktop:
   categorias a esquerda com contagem, busca e ordenacao no
   topo, grade de canais a direita. */
const TV_LISTS = [
  { label: 'Brasil', group: '',
    url: 'https://iptv-org.github.io/iptv/countries/br.m3u' },
  { label: 'Português', group: '',
    url: 'https://iptv-org.github.io/iptv/languages/por.m3u' },
  { label: 'Portugal', group: '',
    url: 'https://iptv-org.github.io/iptv/countries/pt.m3u' },
  { label: 'Samsung TV Plus Brasil',
    group: 'Samsung TV Plus Brasil',
    url: 'https://apsattv.com/ssungbra.m3u' },
  { label: 'LG Channels Brasil', group: 'LG Channels Brasil',
    url: 'https://apsattv.com/lg.m3u', filterBr: true },
];
/* Vistoria 19/12/2026: canais novos testados um a um
   (manifesto HLS + segmento) das listas publicas iptv-org;
   mortos = 404/manifesto vazio nas duas tentativas.
   Timeout/403 ficaram: trava de regiao pode abrir no
   Brasil. Favorito e por nome e nao some. */
const TV_EXTRAS = [{"name": "A&E Latin America", "group": "Variedades", "url": "http://138.121.15.230:9002/A&E/index.m3u8", "logo": "https://upload.wikimedia.org/wikipedia/commons/thumb/d/df/A%26E_Network_logo.svg/960px-A%26E_Network_logo.svg.png", "source": "Mais canais"}, {"name": "AMC Series Latin America", "group": "Séries", "url": "http://45.171.64.30:6060/play/a005/index.m3u8", "logo": "https://amc-series.s3.amazonaws.com/menu/hbfen1Gom0_k1cyqi7rw4-amc-series-train-w.png", "source": "Mais canais"}, {"name": "AXN Latin America", "group": "Filmes", "url": "http://138.121.15.230:9002/AXN/index.m3u8", "logo": "https://upload.wikimedia.org/wikipedia/commons/thumb/5/52/AXN_logo_%282015%29.svg/960px-AXN_logo_%282015%29.svg.png", "source": "Mais canais"}, {"name": "AXN Latin America South", "group": "Filmes", "url": "http://45.184.109.10/live/69393EAE6ADBC65A68F942022362A202/10.m3u8", "logo": "https://upload.wikimedia.org/wikipedia/commons/thumb/5/52/AXN_logo_%282015%29.svg/960px-AXN_logo_%282015%29.svg.png", "source": "Mais canais"}, {"name": "Animal Planet Latin America HD", "group": "Documentários", "url": "https://cdnbarinas.tvzamora.com/animal_planet/index.m3u8", "logo": "https://upload.wikimedia.org/wikipedia/commons/thumb/2/20/2018_Animal_Planet_logo.svg/960px-2018_Animal_Planet_logo.svg.png", "source": "Mais canais"}, {"name": "CNN International Latin America", "group": "Notícias", "url": "http://168.228.44.241:9997/play/a073/index.m3u8", "logo": "https://thumb.wikimedia.org/wikipedia/commons/thumb/b/b8/CNN-International-Logo.svg/960px-CNN-International-Logo.svg.png", "source": "Mais canais"}, {"name": "Cartoon Network Latin America South Pacific", "group": "Animação", "url": "https://cdnbarinas.tvzamora.com/cartoon_network/index.m3u8", "logo": "https://upload.wikimedia.org/wikipedia/commons/thumb/8/80/Cartoon_Network_2010_logo.svg/960px-Cartoon_Network_2010_logo.svg.png", "source": "Mais canais"}, {"name": "Cinemax Latin America", "group": "Filmes", "url": "https://streaming.onnethn.com/CINEMAX/playlist.m3u8", "logo": "https://i.imgur.com/cZWoJWD.png", "source": "Mais canais"}, {"name": "Cinemax Latin America HD", "group": "Filmes", "url": "https://cdnbarinas.tvzamora.com/cinemax/index.m3u8", "logo": "https://i.imgur.com/cZWoJWD.png", "source": "Mais canais"}, {"name": "De Pelicula Latin America", "group": "Filmes", "url": "http://15.204.196.147:22880/RECEPCION-DPELICULA-LATAM-FHD/video.m3u8", "logo": "https://i.imgur.com/aksM8pa.png", "source": "Mais canais"}, {"name": "Discovery Kids Latin America", "group": "Infantil", "url": "http://181.224.200.5:2277/play/a00o/index.m3u8", "logo": "https://thumb.wikimedia.org/wikipedia/commons/thumb/7/7f/Discovery_Kids_2021_2D_sin_wordmark.svg/960px-Discovery_Kids_2021_2D_sin_wordmark.svg.png", "source": "Mais canais"}, {"name": "Discovery Kids Latin America Chile", "group": "Infantil", "url": "http://38.224.231.176:8000/play/a01j/index.m3u8", "logo": "https://thumb.wikimedia.org/wikipedia/commons/thumb/7/7f/Discovery_Kids_2021_2D_sin_wordmark.svg/960px-Discovery_Kids_2021_2D_sin_wordmark.svg.png", "source": "Mais canais"}, {"name": "Discovery Kids Latin America Colombia", "group": "Infantil", "url": "http://38.134.250.110:8000/play/a003/index.m3u8", "logo": "https://thumb.wikimedia.org/wikipedia/commons/thumb/7/7f/Discovery_Kids_2021_2D_sin_wordmark.svg/960px-Discovery_Kids_2021_2D_sin_wordmark.svg.png", "source": "Mais canais"}, {"name": "Disney Channel Latin America Center", "group": "Animação", "url": "http://181.78.8.199:8000/play/a0dn/index.m3u8", "logo": "https://upload.wikimedia.org/wikipedia/commons/f/ff/2024_Disney_Channel_text_logo.svg", "source": "Mais canais"}, {"name": "Disney Channel Latin America North", "group": "Animação", "url": "http://138.121.15.230:9002/DISNEY-CHANNEL/index.m3u8", "logo": "https://upload.wikimedia.org/wikipedia/commons/f/ff/2024_Disney_Channel_text_logo.svg", "source": "Mais canais"}, {"name": "Disney Jr. Latin America South", "group": "Animação", "url": "http://45.185.163.75:8000/play/a016/index.m3u8", "logo": "https://upload.wikimedia.org/wikipedia/commons/e/e3/2024_Disney_Jr._Logo.svg", "source": "Mais canais"}, {"name": "ESPN 5 Latin America", "group": "Esportes", "url": "http://181.78.12.119:16123/play/ch19/index.m3u8", "logo": "https://upload.wikimedia.org/wikipedia/commons/thumb/c/c7/ESPN_5_logo.svg/960px-ESPN_5_logo.svg.png", "source": "Mais canais"}, {"name": "ESPN 6 Latin America", "group": "Esportes", "url": "http://38.250.174.39:8199/play/a01a/index.m3u8", "logo": "https://thumb.wikimedia.org/wikipedia/commons/thumb/3/33/ESPN_6_logo.svg/960px-ESPN_6_logo.svg.png", "source": "Mais canais"}, {"name": "FX Latin America", "group": "Variedades", "url": "http://15.204.246.24:8080/FXHD/index.m3u8", "logo": "https://upload.wikimedia.org/wikipedia/commons/thumb/4/4d/FX_International_logo.svg/960px-FX_International_logo.svg.png", "source": "Mais canais"}, {"name": "Golf Channel Latin America", "group": "Esportes", "url": "http://15.204.246.24:8080/GolfChannelHD/index.m3u8", "logo": "https://upload.wikimedia.org/wikipedia/commons/thumb/2/23/Golf_Channel_Logo_2018.png/960px-Golf_Channel_Logo_2018.png", "source": "Mais canais"}, {"name": "HBO 2 Latin America HD", "group": "Filmes", "url": "http://45.171.64.30:6060/play/a00i/index.m3u8", "logo": "https://upload.wikimedia.org/wikipedia/commons/thumb/6/6c/HBO2_logo.svg/960px-HBO2_logo.svg.png", "source": "Mais canais"}, {"name": "HBO Latin America", "group": "Filmes", "url": "https://cdnbarinas.tvzamora.com/hbohd/index.m3u8", "logo": "https://upload.wikimedia.org/wikipedia/commons/thumb/d/de/HBO_logo.svg/960px-HBO_logo.svg.png", "source": "Mais canais"}, {"name": "HBO Latin America SD", "group": "Filmes", "url": "https://streaming.onnethn.com/HBO/playlist.m3u8", "logo": "https://upload.wikimedia.org/wikipedia/commons/thumb/d/de/HBO_logo.svg/960px-HBO_logo.svg.png", "source": "Mais canais"}, {"name": "HBO Xtreme Latin America", "group": "Filmes", "url": "https://cdnbarinas.tvzamora.com/hboxtreme/index.m3u8", "logo": "https://upload.wikimedia.org/wikipedia/commons/thumb/f/fc/HBO_Xtreme.svg/960px-HBO_Xtreme.svg.png", "source": "Mais canais"}, {"name": "HBO+ Latin America", "group": "Filmes", "url": "https://cdnbarinas.tvzamora.com/hbomas/index.m3u8", "logo": "https://upload.wikimedia.org/wikipedia/commons/thumb/f/f9/Logohboplus2019.svg/960px-Logohboplus2019.svg.png", "source": "Mais canais"}, {"name": "History 2 Latin America", "group": "Documentários", "url": "http://138.121.15.230:9002/HISTORY-2/index.m3u8", "logo": "https://upload.wikimedia.org/wikipedia/commons/thumb/c/c9/History2_logo_%282022%29.svg/500px-History2_logo_%282022%29.svg.png", "source": "Mais canais"}, {"name": "History Latin America", "group": "Documentários", "url": "http://15.204.246.24:8080/HistoryHD/index.m3u8", "logo": "https://upload.wikimedia.org/wikipedia/commons/thumb/0/01/History_%282021%29.svg/500px-History_%282021%29.svg.png", "source": "Mais canais"}, {"name": "Investigation Discovery Latin America", "group": "Documentários", "url": "http://38.250.174.39:8199/play/a03f/index.m3u8", "logo": "https://upload.wikimedia.org/wikipedia/commons/thumb/3/35/InvestigationDiscoveryLogo2020.svg/960px-InvestigationDiscoveryLogo2020.svg.png", "source": "Mais canais"}, {"name": "Lifetime Latin America", "group": "Variedades", "url": "http://138.121.15.230:9002/LIFETIME/index.m3u8", "logo": "https://upload.wikimedia.org/wikipedia/commons/thumb/9/9c/Logo_Lifetime_2020.svg/960px-Logo_Lifetime_2020.svg.png", "source": "Mais canais"}, {"name": "Lifetime Latin America Mexico", "group": "Variedades", "url": "https://streaming.onnethn.com/LIFETIME/index.m3u8", "logo": "https://upload.wikimedia.org/wikipedia/commons/thumb/9/9c/Logo_Lifetime_2020.svg/960px-Logo_Lifetime_2020.svg.png", "source": "Mais canais"}, {"name": "MTV Latin America", "group": "Variedades", "url": "http://15.204.246.24:8080/MTVHD/index.m3u8", "logo": "https://upload.wikimedia.org/wikipedia/commons/thumb/6/68/MTV_2021_%28brand_version%29.svg/960px-MTV_2021_%28brand_version%29.svg.png", "source": "Mais canais"}, {"name": "National Geographic Latin America", "group": "Documentários", "url": "http://15.204.246.24:8080/NatGeoHD/index.m3u8", "logo": "https://upload.wikimedia.org/wikipedia/commons/thumb/f/fc/Natgeologo.svg/960px-Natgeologo.svg.png", "source": "Mais canais"}, {"name": "Nick Jr. Latin America", "group": "Infantil", "url": "https://streaming.onnethn.com/NICK_JR/playlist.m3u8", "logo": "https://i.imgur.com/KT4tdQs.png", "source": "Mais canais"}, {"name": "Nickelodeon Latin America", "group": "Infantil", "url": "http://181.78.79.131:8000/play/a0qm", "logo": "https://i.imgur.com/E84jnP8.png", "source": "Mais canais"}, {"name": "Pasiones Latin America", "group": "Variedades", "url": "http://15.204.246.24:8080/PasionesHD/index.m3u8", "logo": "https://i.imgur.com/VGnbWjO.png", "source": "Mais canais"}, {"name": "Pasiones Latin America HD", "group": "Variedades", "url": "https://cdnbarinas.tvzamora.com/pasiones/index.m3u8", "logo": "https://i.imgur.com/VGnbWjO.png", "source": "Mais canais"}, {"name": "Sony Movies Latin America", "group": "Filmes", "url": "https://cdnbarinas.tvzamora.com/sonymovies/index.m3u8", "logo": "https://upload.wikimedia.org/wikipedia/commons/thumb/9/9b/Sony_Movies_Logo.svg/500px-Sony_Movies_Logo.svg.png", "source": "Mais canais"}, {"name": "Star Channel Latin America", "group": "Filmes", "url": "http://15.204.246.24:8080/STARCHANNELHD/index.m3u8", "logo": "https://upload.wikimedia.org/wikipedia/commons/thumb/8/89/Star_Channel_2020.svg/960px-Star_Channel_2020.svg.png", "source": "Mais canais"}, {"name": "TNT Latin America", "group": "Variedades", "url": "http://45.171.64.30:6060/play/a03i/index.m3u8", "logo": "https://upload.wikimedia.org/wikipedia/commons/thumb/2/24/TNT_Logo_2016.svg/960px-TNT_Logo_2016.svg.png", "source": "Mais canais"}, {"name": "TNT Latin America Colombia", "group": "Variedades", "url": "http://181.78.211.244:8005/play/a09g/index.m3u8", "logo": "https://upload.wikimedia.org/wikipedia/commons/thumb/2/24/TNT_Logo_2016.svg/960px-TNT_Logo_2016.svg.png", "source": "Mais canais"}, {"name": "TNT Latin America Pacific", "group": "Variedades", "url": "https://cdnbarinas.tvzamora.com/tnthd/index.m3u8", "logo": "https://upload.wikimedia.org/wikipedia/commons/thumb/2/24/TNT_Logo_2016.svg/960px-TNT_Logo_2016.svg.png", "source": "Mais canais"}, {"name": "Tlnovelas Latin America", "group": "Séries", "url": "http://138.121.15.230:9002/TELENOVELAS/index.m3u8", "logo": "https://i.imgur.com/Rvm38Mu.png", "source": "Mais canais"}, {"name": "Adult Swim Samurai Jack", "group": "Animação", "url": "https://adultswim-vodlive.cdn.turner.com/live/samurai-jack/stream.m3u8", "logo": "https://i.imgur.com/UOZ4VTH.png", "source": "Mais canais"}, {"name": "Cartoon Cartoons", "group": "Animação", "url": "https://cartooncartoons.thatsoretro.com/hls/stream.m3u8", "logo": "https://cartooncartoons.thatsoretro.com/logo", "source": "Mais canais"}, {"name": "Cartoon Network (United States)", "group": "Animação", "url": "https://turnerlive.warnermediacdn.com/hls/live/2023160/tooneast/noslate/VIDEO_1_5128000.m3u8", "logo": "https://upload.wikimedia.org/wikipedia/commons/thumb/8/80/Cartoon_Network_2010_logo.svg/960px-Cartoon_Network_2010_logo.svg.png", "source": "Mais canais"}, {"name": "MAX Anime", "group": "Animação", "url": "https://cdnlive.klicgo.net/maxanime/live/playlist.m3u8", "logo": "https://i.imgur.com/Oj3hEBh.jpg", "source": "Mais canais"}, {"name": "MeTV Toons", "group": "Animação", "url": "https://sr-live-weigel1.akamaized.net/out/v1/0d1dbf29e64e47bc991796cc24fbeb97/index_2.m3u8", "logo": "https://upload.wikimedia.org/wikipedia/commons/thumb/2/2b/MeTV_Toons.png/250px-MeTV_Toons.png", "source": "Mais canais"}, {"name": "Mr Bean Animated", "group": "Animação", "url": "https://amg00627-amg00627c23-samsung-au-4110.playouts.now.amagi.tv/playlist.m3u8", "logo": "https://static.wikia.nocookie.net/logopedia/images/2/25/Mr._Bean_Animated_Series_stacked_logo.png", "source": "Mais canais"}, {"name": "Naruto", "group": "Animação", "url": "https://d21vn5eki5qsdi.cloudfront.net/playlist.m3u8", "logo": "https://i.imgur.com/M8X3Kvc.png", "source": "Mais canais"}, {"name": "RetroCrush", "group": "Animação", "url": "https://linear-899.frequency.stream/dist/cineverse/899/hls/master/playlist.m3u8", "logo": "https://i.imgur.com/M40b4YI.png", "source": "Mais canais"}, {"name": "Sonic TV", "group": "Animação", "url": "https://stream-us-east-1.getpublica.com/playlist.m3u8?network_id=2260", "logo": "https://i.imgur.com/TKhRlrR.png", "source": "Mais canais"}, {"name": "Toon Time", "group": "Animação", "url": "https://playout.vidiyo.com/api/v1/streams/m9a4ueygv2dtetpxmjicauwey8mn3e0c/playlist/1080p.m3u8", "logo": "https://static.wikia.nocookie.net/logofanon2/images/8/8c/ToonTime_%28Europe%29_%282004-2007%29.png/revision/latest?cb=20240424122956", "source": "Mais canais"}, {"name": "Xtrema Cartoons", "group": "Animação", "url": "https://stmv6.voxtvhd.com.br/xtremacartoons/xtremacartoons/playlist.m3u8", "logo": "https://i.imgur.com/X2d8y4e.png", "source": "Mais canais"}, {"name": "Yu-Gi-Oh!", "group": "Animação", "url": "https://amg01796-amg01796c19-rakuten-gb-7486.playouts.now.amagi.tv/playlist/amg01796-fastmediafast-yugioh2en-rakutengb/playlist.m3u8", "logo": "https://i.imgur.com/Tl6aW2u.png", "source": "Mais canais"}, {"name": "Yu-Gi-Oh! en espanol", "group": "Animação", "url": "https://amg01796-amg01796c18-rakuten-es-7491.playouts.now.amagi.tv/playlist/amg01796-fastmediafast-yugiohees-rakutenes/playlist.m3u8", "logo": "https://i.imgur.com/VH8RiHg.png", "source": "Mais canais"}];
const TV_DEAD = new Set(["https://cdn.live.br1.jmvstream.com/w/LVW-11668/ngrp:LVW11668_wiJpjbMrks_all/playlist.m3u8", "https://stmv2.srvif.com/foratedio/foratedio/playlist.m3u8", "https://vs20.live.opencaster.com/globiosat_73a904af/index.m3u8", "http://168.205.87.198:8555/live/1368/123456/150.m3u8", "https://stmv1.video.brstream.com.br/retrotv/retrotv/chunklist_w1069200121.m3u8", "http://187.102.210.46/universo/index.m3u8", "https://183.giatvcdn.com/ssh101/ssh101/tele6/playlist.m3u8", "http://hls1.sua.tv/live/globotvbahiafhdbr2/s.m3u8", "https://stream3.camara.gov.br/tv2/manifest.m3u8", "https://tv02.zas.media:1936/tvfuturo/tvfuturo/playlist.m3u8", "https://5ad482a77183d.streamlock.net/tvnordesteegmail.com/tvnordesteegmail.com/playlist.m3u8", "https://5a2b083e9f360.streamlock.net/tvpantanal/tvpantanal.sdp/playlist.m3u8", "https://video09.logicahost.com.br/tvparaense/tvparaense/playlist.m3u", "https://5cf4a2c2512a2.streamlock.net/8104/8104/playlist.m3u8", "https://5cf4a2c2512a2.streamlock.net/8236/8236/playlist.m3u8", "http://streaming03.zas.media:1935/tvsol/tvsol/playlist.m3u8", "https://5cf4a2c2512a2.streamlock.net/tvsuldeminas/tvsuldeminas/playlist.m3u8", "http://flash.softhost.com.br:1935/ufg/tvufgweb/playlist.m3u8", "https://video05.logicahost.com.br/comunitariario/comunitariario/playlist.m3u8", "https://playout172.livextend.cloud/liveiframe/_definst_/liveartvabr/playlist.m3u8", "http://50.7.120.34:8080/DAZN1/index.m3u8", "https://www.khuwemultimedia.com/hls/mntv/mntv.m3u8", "https://streaming-live.rtp.pt/liverepeater/smil:rtpmem.smil/playlist.m3u8", "https://stmv1.srvif.com/tvvitoriamz/tvvitoriamz/playlist.m3u8", "https://f593663c.wurl.com/master/f36d25e7e52f1ba8d7e56eb859c636563214f541/TEctYnJfVGltZXNCcmFzaWxsaWNlbmNpYWRvZXhjbHVzaXZvQ05CQ19ITFM/playlist.m3u8", "https://jmp2.uk/plu-63dac28760bc8f0008a7654b.m3u8"]);
const TV_CAT_PT = { General: 'Geral', Undefined: 'Outros',
  Movies: 'Filmes', Entertainment: 'Variedades', News: 'Notícias',
  Series: 'Séries', Kids: 'Infantil', Religious: 'Religioso',
  Sports: 'Esportes', Education: 'Educação',
  Documentary: 'Documentários', Music: 'Música',
  Animation: 'Animação', Legislative: 'Legislativo',
  Outdoor: 'Natureza', Lifestyle: 'Estilo de vida',
  Comedy: 'Comédia', Business: 'Negócios', Cooking: 'Culinária',
  Culture: 'Cultura', Family: 'Família', Travel: 'Viagem',
  Weather: 'Tempo', Shop: 'Compras', Science: 'Ciência' };
const tvCatPt = g => {
  const name = String(g || '').trim();
  if (!name || /^undefined$/i.test(name) || /^null$/i.test(name))
    return 'Outros';
  return TV_CAT_PT[name] || name;
};
// Grupo do canal ja seguro p/ tela (cache antigo pode trazer
// 'Undefined'/vazio): chip, filtro e card usam sempre este.
const tvGroup = c => tvCatPt(c && c.group);
function parseM3u(text, def) {
  const out = [];
  let name = '', logo = '', group = '';
  String(text || '').split('\n').forEach(raw => {
    const line = raw.trim();
    if (line.startsWith('#EXTINF')) {
      name = line.slice(line.lastIndexOf(',') + 1).trim();
      logo = (line.match(/tvg-logo="([^"]*)"/) || [])[1] || '';
      group = (line.match(/group-title="([^"]*)"/) || [])[1] || '';
    } else if (/^https?:/.test(line) && name) {
      const isBr = name.includes('(BR)');
      if (!def.filterBr || isBr) {
        let clean = name.replace(/\s*\(\d+p\)/g, '')
          .replace(/\s*\[[^\]]*\]/g, '')
          .replace(/\s*\(BR\)\s*$/, '').trim();
        if (def.group.startsWith('Samsung'))
          clean = clean.replace(/^\d{3,5}\s+/, '');
        if (clean === 'TV Globo Brasilia') clean = 'Globo';
        out.push({ name: clean, logo,
          group: def.group || tvCatPt(group.split(';')[0].trim()),
          url: line.replace(
            'cdn.live.br1.jmvstream.com/w/LVW-10801/LVW10801_Xvg4R0u57n/chunklist.m3u8',
            'cdn.jmvstream.com/w/LVW-10801/LVW10801_Xvg4R0u57n/playlist.m3u8'),
          source: def.label });
      }
      name = ''; logo = ''; group = '';
    }
  });
  return out;
}
let plutoSess = null;
async function plutoSessionPc() {
  if (plutoSess && Date.now() < plutoSess.expiry - 300000)
    return plutoSess;
  const cid = P.get('pluto_client_id', '')
    || (crypto.randomUUID ? crypto.randomUUID()
      : String(Date.now()) + Math.random());
  P.set('pluto_client_id', cid);
  const q = new URLSearchParams({ appName: 'web',
    appVersion: '9.0.0', deviceVersion: 'unknown',
    deviceModel: 'web', deviceMake: 'chrome', deviceType: 'web',
    clientID: cid, clientModelNumber: '1.0.0',
    serverSideAds: 'false', constraints: '',
    drmCapabilities: 'widevine:L3', blockingMode: '',
    advertisingId: '',
    sessionID: crypto.randomUUID ? crypto.randomUUID()
      : String(Date.now()), userId: '' });
  const boot = await getJson('https://boot.pluto.tv/v4/start?' + q,
    20000);
  if (!boot || !boot.sessionToken) throw new Error('pluto');
  const srv = boot.servers || {};
  /* Token da sessao so vai pra host *.pluto.tv em https: o
     boot nao pode redirecionar o Bearer pra outro dominio. */
  const plutoUrl = raw => {
    try {
      const u = new URL(String(raw || ''));
      const h = u.hostname.toLowerCase();
      return u.protocol === 'https:'
        && (h === 'pluto.tv' || h.endsWith('.pluto.tv'))
        ? addonBase(u.href) : '';
    } catch (e) { return ''; }
  };
  plutoSess = { token: boot.sessionToken,
    stitcher: plutoUrl(srv.stitcher),
    params: boot.stitcherParams || '',
    channels: plutoUrl(srv.channels)
      || 'https://service-channels.clusters.pluto.tv',
    expiry: Date.now()
      + Math.min(28800, boot.refreshInSec || 28800) * 1000 };
  return plutoSess;
}
async function plutoChannelsPc() {
  const sess = await plutoSessionPc();
  const c = new AbortController();
  const to = setTimeout(() => c.abort(), 20000);
  try {
    const r = await fetch(sess.channels + '/v2/guide/channels',
      { signal: c.signal,
        headers: { Authorization: 'Bearer ' + sess.token } });
    if (!r.ok) return [];
    const d = await r.json();
    return (d.data || []).filter(o => o.id && o.name).map(o => {
      let logo = '';
      (o.images || []).forEach(im => {
        if (im.url && !im.url.endsWith('.svg')
            && (im.type === 'colorLogoPNG' || im.type === 'logo'))
          logo = im.url;
      });
      return { name: o.name, logo, group: 'Pluto TV Brasil',
        url: 'pluto-tv:' + o.id, source: 'Pluto TV Brasil' };
    });
  } catch (e) { return []; } finally { clearTimeout(to); }
}
async function plutoChannelUrl(id) {
  const sess = await plutoSessionPc();
  if (!sess.stitcher) throw new Error('pluto');
  return sess.stitcher + '/v2/stitch/hls/channel/'
    + encodeURIComponent(id) + '/master.m3u8?'
    + (sess.params ? sess.params + '&' : '')
    + 'jwt=' + encodeURIComponent(sess.token)
    + '&masterJWTPassthrough=true&includeExtendedEvents=true';
}
const TV_TOP = ['Globo', 'GloboNews', 'SBT', 'Record', 'Band',
  'TV Cultura', 'Cultura', 'TV Brasil', 'CNN', 'Jovem Pan',
  'RedeTV', 'Gazeta', 'Futura', 'Senado', 'Câmara'];
const tvRank = c => {
  const n = norm(c.name);
  for (let i = 0; i < TV_TOP.length; i++)
    if (n.includes(norm(TV_TOP[i]))) return i;
  return 100;
};
/* Favorito por nome normalizado (igual Android): acento/
   caixa/pontuacao nao orfanam o canal. */
const tvFavNames = () => P.getJson('tv_favorites', []);
const tvFavKeys = () => new Set(tvFavNames().map(norm));
const tvIsFav = (c, keys) => (keys || tvFavKeys()).has(norm(c.name));
/* Fonte mais confiavel primeiro (igual Android). */
const tvSrcPrio = c => {
  const src = String(c.source || '');
  if (src.startsWith('Samsung')) return 0;
  if (src.startsWith('LG Channels')) return 1;
  if (src.startsWith('Pluto')) return 2;
  if (src.startsWith('Mais canais')) return 3;
  return 4;
};
/* Uma copia confiavel por favorito (maior prioridade). */
function tvFavChannels(all) {
  const keys = tvFavKeys();
  const best = new Map();
  (all || []).forEach(c => {
    const k = norm(c.name);
    if (!keys.has(k)) return;
    const cur = best.get(k);
    if (!cur || tvSrcPrio(c) < tvSrcPrio(cur)) best.set(k, c);
  });
  return tvFavNames().map(n => best.get(norm(n)))
    .filter(Boolean);
}
let tvChannels = null, tvCat = 'Todos', tvSort = 'destaque';
let tvLoading = null;
/* TV rapida: cache local mostra na hora e atualiza por tras;
   sem cache, fontes em paralelo com timeout curto (antes
   esperava a mais lenta, ate 25s). */
async function fetchTvChannels() {
  const lists = await Promise.all(TV_LISTS.map(async def =>
    parseM3u(await getText(def.url, 8000), def))
    .concat([plutoChannelsPc().catch(() => []),
      Promise.resolve(TV_EXTRAS)]));
  const seen = new Set();
  const favKeys = tvFavKeys();
  const chans = lists.flat().filter(c => {
    /* Favorito imune ao esconde-morto. */
    if (!c.name || seen.has(c.url)
        || (TV_DEAD.has(c.url) && !tvIsFav(c, favKeys)))
      return false;
    seen.add(c.url); return true;
  });
  if (chans.length) {
    tvChannels = chans;
    try {
      P.setJson('tv_channels_cache',
        { at: Date.now(), v: 3, vistoria: '19dez',
          channels: chans });
    } catch (e) {}
  }
  return tvChannels || chans;
}
async function loadTvChannels() {
  if (tvChannels) return tvChannels;
  if (!tvLoading) {
    tvLoading = (async () => {
      let cached = null;
      try { cached = P.getJson('tv_channels_cache', null); }
      catch (e) {}
      if (cached && cached.v === 3 && cached.vistoria === '19dez'
          && cached.channels && cached.channels.length) {
        tvChannels = cached.channels;
        if (Date.now() - (cached.at || 0) > 30 * 60 * 1000)
          fetchTvChannels().then(() => {
            if (view === 'tv') setView('tv');
          }).catch(() => {});
        return tvChannels;
      }
      return fetchTvChannels();
    })().finally(() => { tvLoading = null; });
  }
  return tvLoading;
}
async function renderTv(el) {
  el.innerHTML = '<div class="view-head"><h2 class="sec">TV ao vivo</h2>'
    + searchBtn('tv', 'Buscar canal') + '</div>'
    + '<div class="loading">Carregando canais…</div>';
  const all = await loadTvChannels();
  if (view !== 'tv') return;
  const draw = q => {
    const favs = tvFavNames();
    const favKeys = tvFavKeys();
    const favChans = tvFavChannels(all);
    const cats = new Map();
    all.forEach(c => cats.set(tvGroup(c),
      (cats.get(tvGroup(c)) || 0) + 1));
    const catNames = [...cats.keys()].sort((a, b) =>
      cats.get(b) - cats.get(a) || a.localeCompare(b, 'pt-BR'));
    let items = (tvCat === 'Favoritos' ? favChans : all)
      .filter(c =>
        (tvCat === 'Todos' || tvCat === 'Favoritos'
          || tvGroup(c) === tvCat)
        && (!q || norm(c.name + ' ' + tvGroup(c) + ' ' + c.source)
          .includes(norm(q))));
    items = items.slice().sort((a, b) => tvSort === 'az'
      ? a.name.localeCompare(b.name, 'pt-BR')
        || tvSrcPrio(a) - tvSrcPrio(b)
      : (tvIsFav(b, favKeys) ? 1 : 0)
        - (tvIsFav(a, favKeys) ? 1 : 0)
        || tvRank(a) - tvRank(b)
        || norm(a.name).localeCompare(norm(b.name))
        || tvSrcPrio(a) - tvSrcPrio(b)
        || a.name.localeCompare(b.name, 'pt-BR'));
    const sideBtn = (name, count) =>
      '<button class="tv-cat' + (tvCat === name ? ' on' : '')
      + '" data-cat="' + esc(name) + '"><span>' + esc(name)
      + '</span><b>' + count + '</b></button>';
    el.innerHTML = '<div class="tv-head"><h2 class="sec">TV ao vivo'
      + '</h2><span class="muted">' + all.length
      + ' canais</span>'
      + '<input id="tv-q" type="search" placeholder="Buscar canal…"'
      + ' value="' + esc(q || '') + '">'
      + '<select id="tv-sort"><option value="destaque"'
      + (tvSort === 'destaque' ? ' selected' : '')
      + '>Em destaque</option><option value="az"'
      + (tvSort === 'az' ? ' selected' : '')
      + '>A–Z</option></select></div>'
      + '<div class="tv-layout"><aside class="tv-side">'
      + sideBtn('Todos', all.length)
      + (favs.length ? sideBtn('Favoritos', favChans.length)
          : '')
      + catNames.map(n => sideBtn(n, cats.get(n))).join('')
      + '</aside><div class="tv-main">'
      + '<div class="muted tv-count">' + items.length
      + (items.length === 1 ? ' canal' : ' canais')
      + (tvCat !== 'Todos' ? ' em ' + esc(tvCat) : '') + '</div>'
      + '<div class="chan-grid">' + items.map((c, i) =>
        '<div class="chan" data-i="' + i + '">'
        + (c.logo ? '<img loading="lazy" decoding="async" src="'
          + esc(c.logo) + '" alt="" class="js-remove-on-error">'
          : '<div class="chan-noimg">'
            + esc(c.name.slice(0, 1).toUpperCase()) + '</div>')
        + '<div class="chan-meta"><div class="ct">' + esc(c.name)
        + '</div><div class="cs">' + esc(tvGroup(c)) + ' · '
        + esc(c.source) + '</div></div>'
        + '<button class="round-btn'
        + (tvIsFav(c, favKeys) ? ' on' : '')
        + '" data-fav="1" title="Favoritar">'
        + icon(tvIsFav(c, favKeys) ? 'heartFill' : 'heart')
        + '</button></div>').join('') + '</div>'
      + (items.length ? '' : '<p class="muted">Nenhum canal '
        + 'com esse nome.</p>')
      + '</div></div>';
    const input = el.querySelector('#tv-q');
    input.oninput = () => {
      const v = input.value, pos = input.selectionStart;
      draw(v);
      const n = el.querySelector('#tv-q');
      n.focus(); n.setSelectionRange(pos, pos);
    };
    el.querySelector('#tv-sort').onchange = e => {
      tvSort = e.target.value; draw(q);
    };
    el.querySelectorAll('.tv-cat').forEach(b =>
      b.onclick = () => { tvCat = b.dataset.cat; draw(q); });
    el.querySelectorAll('.chan').forEach(ch => {
      const c = items[Number(ch.dataset.i)];
      ch.onclick = async e => {
        if (e.target.closest('[data-fav]')) {
          let f = tvFavNames();
          const was = tvIsFav(c);
          f = f.filter(x => norm(x) !== norm(c.name));
          if (!was) f = [c.name].concat(f);
          P.set('tv_favorites', f);
          draw(q);
          return;
        }
        let url = c.url;
        if (url.startsWith('pluto-tv:')) {
          try { url = await plutoChannelUrl(url.slice(9)); }
          catch (err) {
            toast('Pluto TV não respondeu agora. Tente de novo.');
            return;
          }
        }
        playCtx = { it: null, title: c.name, sources: [{
          url, origin: c.source, label: c.name }],
          at: 0, resume: 0, season: 0, episode: 0 };
        $('#player-src').innerHTML = '';
        openPlayerUi(c.name);
        pauseMusic();
        playSourceAt(0);
      };
    });
  };
  draw('');
  window.__tvDraw = draw;
}

/* ---------- musica ---------- */
const INV = 'https://yt.chocolatemoo53.com';
let queue = [], queueAt = -1, queueMode = 'radio';
let shuffleOn = false, repeatMode = 0;
let clipMode = false, clipPref = false, onlyClips = false, clipUrl = '';
let sleepAtMs = 0, sleepEndOfTrack = false, sleepTimerUi = 0;
let crossfading = false, fadeNextAt = -1, crossfadeGen = 0;
let musicWantPlay = false; // intencao, igual Android
const audios = () => [$('#audio-a'), $('#audio-b')];
let activeAudio = 0;
const audio = () => audios()[activeAudio];
const otherAudio = () => audios()[1 - activeAudio];
const currentSong = () => queue[queueAt] || null;
const songImage = s => s.image || s.cover
  || 'https://i.ytimg.com/vi/' + s.id + '/hqdefault.jpg';
function songRow(s, i) {
  const playing = currentSong() && currentSong().id === s.id;
  return '<div class="song' + (playing ? ' playing' : '')
    + '" data-i="' + i + '" data-song-id="' + esc(s.id) + '"><img loading="lazy" decoding="async" src="'
    + esc(songImage(s)) + '" alt=""><div><div class="st">'
    + esc(s.title) + '</div><div class="sa">' + esc(s.artist)
    + (s.album ? ' · ' + esc(s.album) : '') + '</div></div>'
    + '<div class="acts">'
    + '<button data-act="like" class="' + (isLiked(s) ? 'on' : '')
    + '" title="Curtir">' + icon(isLiked(s) ? 'heartFill' : 'heart')
    + '</button>'
    + '<button data-act="menu" title="Mais opções">'
    + icon('queue') + '</button></div>'
    + '<div class="dur">' + fmtT(s.duration || s.dur) + '</div></div>';
}
function bindSongs(root, songs) {
  if (!root) return;
  root._songs = songs;
  root.querySelectorAll('.song:not([data-bound])').forEach(row => {
    row.dataset.bound = '1';
    const s = songs[Number(row.dataset.i)];
    if (!s) return;
    row.onclick = e => {
      const act = e.target.closest('[data-act]');
      if (act && act.dataset.act === 'like') {
        toggleLike(s);
        act.classList.toggle('on', isLiked(s));
        act.innerHTML = icon(isLiked(s) ? 'heartFill' : 'heart');
        return;
      }
      if (act && act.dataset.act === 'menu') { songMenu(s); return; }
      playQueue(songs, Number(row.dataset.i), 'radio');
    };
  });
}
const musicSearchCache = new Map();
const musicSearchInflight = new Map();
async function musicSearch(q) {
  const key = norm(q);
  if (musicSearchCache.has(key)) return musicSearchCache.get(key);
  if (musicSearchInflight.has(key))
    return musicSearchInflight.get(key);
  const run = (async () => {
    let songs = [];
    try { songs = await window.lilhub.ytmSearch(q, 30); }
    catch (e) {}
    if (!songs || !songs.length) {
      const arr = await getJson(INV + '/api/v1/search?q='
        + encodeURIComponent(q) + '&type=video&region=BR'
        + '&sort_by=relevance', 6000);
      songs = (Array.isArray(arr) ? arr : [])
        .filter(v => v.videoId && v.lengthSeconds > 30
          && v.lengthSeconds < 900)
        .map(v => ({ id: v.videoId, title: v.title || '',
          artist: (v.author || '').replace(/ - Topic$/, ''),
          album: '', albumId: '', artistId: v.authorId || '',
          image: 'https://i.ytimg.com/vi/' + v.videoId
            + '/hqdefault.jpg', enc: '',
          duration: v.lengthSeconds || 0, source: 'yt' }));
    }
    if (songs.length) {
      if (musicSearchCache.size > 120) musicSearchCache.clear();
      musicSearchCache.set(key, songs);
    }
    return songs;
  })().finally(() => musicSearchInflight.delete(key));
  musicSearchInflight.set(key, run);
  return run;
}
let musicFeedSongs = [], musicFeedSeen = new Set(),
  musicFeedLoading = false, musicSeedAt = 0;
function musicSeeds() {
  const taste = activeTaste();
  const topArtists = R.topKeys(taste.artists, 5).map(norm);
  const skippedArtists = Object.entries(taste.artists || {})
    .filter(([, v]) => Number(v) < -0.5).map(([k]) => norm(k));
  const pool = likedSongs().concat(historySongs(),
    Object.values(playlists()).flat());
  const seen = new Set(), seeds = [];
  pool.forEach(s => {
    if (!s || !s.id || seen.has(s.id)) return;
    seen.add(s.id);
    seeds.push(s);
  });
  const seedScore = x => {
    const a = norm(R.cleanArtist(x.artist));
    return (topArtists.includes(a) ? 1 : 0)
      - (skippedArtists.includes(a) ? 2 : 0);
  };
  seeds.sort((a, b) => seedScore(b) - seedScore(a));
  return seeds;
}
async function radioOf(seed) {
  try {
    const r = await window.lilhub.ytmRadio(seed.id, seed.artist);
    if (r && r.length) return r;
  } catch (e) {}
  return musicSearch((seed.artist || '') + ' '
    + (seed.title || ''));
}
async function musicForYou(limit, seenExtra) {
  const seeds = musicSeeds();
  const taste = activeTaste();
  const knownIds = new Set(likedSongs().map(s => s.id));
  const recentIds = new Set(historySongs().slice(0, 15)
    .map(s => s.id));
  let pool = [];
  if (seeds.length) {
    // Uma semente ancora (a melhor) e duas giram com o dia:
    // a fileira renova sem perder a cara do gosto.
    const start = daySeed('foryou') % seeds.length;
    const picks = [...new Map([seeds[0],
      seeds[(start + 3) % seeds.length],
      seeds[(start + 7) % seeds.length]]
      .filter(Boolean).map(x => [x.id, x])).values()];
    pool = (await Promise.all(picks.map(radioOf))).flat();
  }
  if (pool.length < 8) {
    const terms = R.topKeys(taste.terms, 2);
    const artists = R.topKeys(taste.artists, 2);
    const q = artists[0] || terms[0] || 'hits brasil';
    pool = pool.concat(await musicSearch(q + ' oficial'));
  }
  const seen = new Set(seenExtra || []);
  recentIds.forEach(id => seen.add(id));
  // Conhecida em minoria: curtida antiga pode voltar, recente nao.
  const ranked = R.rankSongs(pool, taste,
    { seen, limit: limit || 20, knownIds });
  return ranked;
}
/* ---------- musica estilo Spotify (opcao 1) ---------- */
let musicTab = 'tudo', musicData = null, musicViewSeq = 0;
const MUSIC_TABS = [['tudo', 'Tudo'], ['musica', 'Música'],
  ['albuns', 'Álbuns'], ['playlists', 'Playlists'],
  ['artistas', 'Artistas']];
const MUSIC_GENRES = [
  ['Top Songs Brasil', 'O que tá tocando agora', '#14532d'],
  ['Trap brasileiro', 'Só as pesadas', '#1e3a5f'],
  ['Funk', 'Pra agitar', '#7a1f3d'],
  ['Sertanejo', 'Modão e universitário', '#8a5a12'],
  ['Pagode', 'Roda de samba e pagode', '#7c2d12'],
  ['Rock clássico', 'Pra variar', '#4c1d95']];
function greeting() {
  const h = new Date().getHours();
  return h >= 5 && h < 12 ? 'Bom dia' : h >= 12 && h < 18 ? 'Boa tarde' : 'Boa noite';
}
const GRADS = ['#14532d', '#7a1f3d', '#1e3a5f', '#4c1d95',
  '#8a5a12', '#7c2d12', '#0e5c36', '#123a6d'];
function gradFor(name) {
  let n = 0;
  String(name || '').split('').forEach(c => { n += c.charCodeAt(0); });
  return GRADS[n % GRADS.length];
}
function coverHtml(songs, name, cls) {
  const imgs = [];
  (songs || []).forEach(s => {
    const u = songImage(s);
    if (u && !imgs.includes(u)) imgs.push(u);
  });
  if (imgs.length >= 4 && !(cls || '').includes('tile'))
    return '<div class="mcov collage ' + (cls || '') + '">'
      + imgs.slice(0, 4).map(u => '<img loading="lazy" '
        + 'decoding="async" src="' + esc(u) + '" alt="">').join('')
      + '</div>';
  if (imgs.length)
    return '<div class="mcov ' + (cls || '') + '"><img loading="lazy" '
      + 'decoding="async" src="' + esc(imgs[0]) + '" alt=""></div>';
  return '<div class="mcov grad ' + (cls || '')
    + '" style="background:linear-gradient(140deg,'
    + gradFor(name) + ',#0b0b10)"><span class="mcov-ico">'
    + esc(String(name || '?').split(' ').filter(Boolean)
      .slice(0, 2).map(w => w[0]).join('').toUpperCase())
    + '</span></div>';
}
function playBtnHtml() {
  return '<button class="mplay" data-act="play" title="Tocar" '
    + 'aria-label="Tocar">' + icon('play') + '</button>';
}
function songCard(s, i) {
  const cur = currentSong();
  const playing = cur && cur.id === s.id;
  return '<article class="mcard' + (playing ? ' playing' : '')
    + '" data-i="' + i + '" data-song-id="' + esc(s.id) + '">'
    + '<div class="mcov-wrap">' + coverHtml([s], s.title)
    + '<span class="eq" aria-hidden="true"><i></i><i></i><i></i></span>'
    + playBtnHtml()
    + '<button class="mmenu" data-act="menu" title="Mais opções" '
    + 'aria-label="Mais opções">' + icon('queue') + '</button></div>'
    + '<div class="mt" title="' + esc(s.title) + '">' + esc(s.title)
    + '</div><div class="ma" title="' + esc(s.artist) + '">'
    + esc(s.artist) + '</div></article>';
}
function bindSongCards(root, songs) {
  if (!root) return;
  root._songs = songs;
  root.querySelectorAll('.mcard:not([data-bound])').forEach(card => {
    card.dataset.bound = '1';
    const s = songs[Number(card.dataset.i)];
    if (!s) return;
    card.onclick = e => {
      const act = e.target.closest('[data-act]');
      if (act && act.dataset.act === 'menu') { songMenu(s); return; }
      const cur = currentSong();
      if (cur && cur.id === s.id) { toggleMusicPlay(); return; }
      playQueue(songs, Number(card.dataset.i), 'radio');
    };
  });
  updateMusicUi();
}
function collectionCard(c, i) {
  return '<article class="mcard pcard" data-ci="' + i
    + '" data-key="' + esc(c.key || '') + '">'
    + '<div class="mcov-wrap">' + coverHtml(c.songs, c.title)
    + playBtnHtml() + '</div>'
    + '<div class="mt" title="' + esc(c.title) + '">' + esc(c.title)
    + '</div><div class="ma">' + esc(c.desc || '') + '</div></article>';
}
function artistCard(a, i) {
  return '<article class="mcard acard2" data-ai="' + i + '">'
    + '<div class="mcov-wrap round">'
    + (a.image
      ? '<div class="mcov round"><img loading="lazy" decoding="async" '
        + 'src="' + esc(a.image) + '" alt=""></div>'
      : '<div class="mcov grad round" style="background:'
        + 'linear-gradient(140deg,' + gradFor(a.name)
        + ',#0b0b10)"><span class="mcov-ico">' + icon('mic')
        + '</span></div>')
    + playBtnHtml() + '</div>'
    + '<div class="mt" title="' + esc(a.name) + '">' + esc(a.name)
    + '</div><div class="ma">Artista</div></article>';
}
function musicSection(title, inner, moreIdx) {
  if (!inner) return '';
  return '<section class="msec"><div class="msec-head"><h2 class="sec">'
    + esc(title) + '</h2>'
    + (moreIdx != null
      ? '<button class="mmore" data-more="' + moreIdx
        + '">Mostrar tudo</button>' : '')
    + '</div>' + inner + '</section>';
}
const songRowCards = (songs, id) =>
  '<div class="mrow" id="' + id + '">'
  + songs.map((s, i) => songCard(s, i)).join('') + '</div>';
const songGridCards = (songs, id) =>
  '<div class="mgrid" id="' + id + '">'
  + songs.map((s, i) => songCard(s, i)).join('') + '</div>';

function musicArtists(data) {
  const map = new Map();
  const add = (s, w) => {
    if (!s || !s.artist) return;
    const name = R.cleanArtist(s.artist);
    const k = norm(name);
    if (!k || k.length < 2) return;
    const cur = map.get(k) || { name, image: songImage(s), n: 0,
      artistId: '' };
    cur.n += w;
    if (!cur.image) cur.image = songImage(s);
    if (!cur.artistId && s.artistId) cur.artistId = s.artistId;
    map.set(k, cur);
  };
  data.liked.forEach(s => add(s, 3));
  data.recent.forEach(s => add(s, 2));
  Object.values(data.pls).flat().forEach(s => add(s, 2));
  data.forYou.forEach(s => add(s, 1));
  data.because.forEach(s => add(s, 1));
  R.topKeys(activeTaste().artists, 8).forEach(name => {
    const k = norm(name);
    if (!map.has(k)) map.set(k, { name, image: '', n: 2 });
  });
  return [...map.values()].sort((a, b) => b.n - a.n).slice(0, 24);
}
const GENRE_TERM = { 'Trap brasileiro': 'trap', 'Funk': 'funk',
  'Sertanejo': 'sertanejo', 'Pagode': 'pagode',
  'Rock clássico': 'rock' };
function musicCollections(data) {
  const cols = [];
  if (data.forYou.length) cols.push({ key: 'foryou',
    title: 'Feito pra você', songs: data.forYou,
    desc: 'Do seu gosto, pra agora' });
  if (data.because.length) cols.push({ key: 'because',
    title: 'Porque você ouve ' + data.topArtist,
    songs: data.because, desc: 'Na mesma vibe' });
  cols.push({ key: 'discover', title: 'Descobertas',
    songs: musicFeedSongs.slice(),
    desc: 'Rádio do seu gosto', fetch: 'discover' });
  if (data.liked.length) cols.push({ key: 'liked', title: 'Curtidas',
    songs: data.liked, desc: data.liked.length + ' músicas · Suas favoritas' });
  if (data.recent.length) cols.push({ key: 'recent',
    title: 'Tocadas recentemente', songs: data.recent,
    desc: data.recent.length + ' músicas' });
  Object.keys(data.pls).forEach(name => cols.push({
    key: 'pl:' + name, title: name, songs: data.pls[name] || [],
    desc: (data.pls[name] || []).length + ' músicas · Sua playlist',
    mine: true }));
  /* Genero ouvido fica perto do topo; Top Songs Brasil e genero
     nao ouvido descem pra exploracao (nao somem) e giram de
     ordem todo dia. Comeco frio (sem gosto): Brasil em alta
     continua em cima, como sempre foi. */
  const taste = activeTaste();
  const cold = !data.liked.length && !data.recent.length
    && !R.topKeys(taste.artists, 1).length
    && !R.topKeys(taste.terms, 1).length;
  const genreCols = MUSIC_GENRES.map(g => {
    const term = GENRE_TERM[g[0]];
    const w = term ? tasteWeight(taste.terms, term) : 0;
    return { key: 'genre:' + g[0], title: g[0], songs: [],
      desc: g[1] + ' · Coleção', fetch: g[0], genre: true,
      heard: w > 0, weight: w,
      explore: !cold && !(w > 0) };
  });
  const heardCols = genreCols.filter(c => c.heard)
    .sort((a, b) => b.weight - a.weight);
  let exploreCols = dailyRotate(
    genreCols.filter(c => !c.heard), 'explore-genres');
  if (cold) {
    const brasil = exploreCols
      .find(c => c.title === 'Top Songs Brasil');
    exploreCols = (brasil ? [brasil] : []).concat(
      exploreCols.filter(c => c !== brasil));
  }
  return cols.concat(heardCols, exploreCols);
}
async function collectionSongs(c) {
  if (c.songs && c.songs.length) return c.songs;
  if (c.fetch === 'discover') {
    const songs = await musicForYou(24, new Set());
    c.songs = songs;
    return songs;
  }
  if (c.fetch) {
    const songs = R.rankSongs(await musicSearch(c.fetch),
      activeTaste(), { limit: 30 });
    c.songs = songs;
    return songs;
  }
  return [];
}
async function openCollection(c, play) {
  const out = $('#music-out');
  if (!out) return;
  const seq = ++musicViewSeq;
  out.innerHTML = '<div class="loading">Carregando “'
    + esc(c.title) + '”…</div>';
  let songs = [];
  try { songs = await collectionSongs(c); } catch (e) {}
  if (seq !== musicViewSeq || view !== 'music' || !$('#music-out'))
    return;
  if (play && songs.length) playQueue(songs, 0, 'context');
  const out2 = $('#music-out');
  out2.innerHTML = '<button class="mback" id="m-back">'
    + icon('back') + ' Voltar</button>'
    + '<div class="mcoll-head">' + coverHtml(songs, c.title, 'big')
    + '<div class="mcoll-info"><div class="mcoll-kind">'
    + (c.mine ? 'Sua playlist' : 'Playlist') + '</div>'
    + '<h1>' + esc(c.title) + '</h1><p class="muted">'
    + esc(c.desc || '') + (songs.length
      ? ' · ' + songs.length + ' músicas' : '') + '</p>'
    + (songs.length
      ? '<button class="btn green mcoll-play" id="m-coll-play">'
        + icon('play') + ' Tocar</button>' : '')
    + '</div></div>'
    + (songs.length ? songGridCards(songs, 'm-coll-grid')
      : '<div class="mempty"><b>Nada por aqui ainda</b>'
        + '<p>Adicione músicas pelo menu de cada música e elas '
        + 'aparecem nesta playlist.</p></div>');
  $('#m-back').onclick = () => drawMusicTab();
  const pb = $('#m-coll-play');
  if (pb) pb.onclick = () => playQueue(songs, 0, 'context');
  bindSongCards($('#m-coll-grid'), songs);
  $('#view').scrollTop = 0;
}
function bindCollectionCards(root, cols) {
  if (!root) return;
  root.querySelectorAll('.pcard:not([data-bound])').forEach(card => {
    card.dataset.bound = '1';
    const c = cols[Number(card.dataset.ci)];
    if (!c) return;
    card.onclick = e => {
      const act = e.target.closest('[data-act]');
      openCollection(c, !!(act && act.dataset.act === 'play')
        || !!(c.songs && c.songs.length) || !!c.fetch);
    };
  });
}
function bindArtistCards(root, artists) {
  if (!root) return;
  root.querySelectorAll('.acard2:not([data-bound])').forEach(card => {
    card.dataset.bound = '1';
    const a = artists[Number(card.dataset.ai)];
    if (!a) return;
    card.onclick = e => {
      const act = e.target.closest('[data-act]');
      openArtist({ name: a.name, id: a.artistId || '',
        image: a.image },
        { autoplay: !!(act && act.dataset.act === 'play') });
    };
  });
}
function dedupeSongs(songs, seen) {
  const out = [];
  (songs || []).forEach(s => {
    if (!s || !s.id || seen.has(s.id)) return;
    seen.add(s.id);
    out.push(s);
  });
  return out;
}
/* Albuns salvos: mesma pref generica que sincroniza entre
   aparelhos (key_at), igual followed_artists. */
const savedAlbums = () => {
  const list = P.getJson('saved_albums', []);
  return Array.isArray(list) ? list : [];
};
const isSavedAlbum = id => !!id
  && savedAlbums().some(a => a.browseId === id);
function toggleSaveAlbum(item) {
  const list = savedAlbums();
  const at = list.findIndex(a => a.browseId === item.browseId);
  if (at >= 0) list.splice(at, 1);
  else list.unshift({ browseId: item.browseId,
    title: item.title || '', subtitle: item.subtitle || '',
    image: item.image || '', kind: 'album',
    artist: item.artist || '', artistId: item.artistId || '',
    year: item.year || '', type: item.type || 'Álbum' });
  P.set('saved_albums', list.slice(0, 200));
  return at < 0;
}
function savedAlbumsSection(id, grid) {
  const items = savedAlbums();
  if (!items.length) return null;
  return { html: musicSection('Álbuns salvos',
      '<div class="' + (grid ? 'mgrid' : 'mrow') + '" id="' + id
      + '">' + items.map((it, i) => browseCard(it, i)).join('')
      + '</div>'),
    bind: () => bindBrowseCards($('#' + id), items, musicHome) };
}
function drawMusicTab() {
  const out = $('#music-out');
  if (!out || !musicData) return;
  const sug = $('#music-suggest');
  if (sug) { sug.classList.add('hidden'); sug.innerHTML = ''; }
  musicViewSeq++;
  document.querySelectorAll('.mtab').forEach(b =>
    b.classList.toggle('on', b.dataset.tab === musicTab));
  const d = musicData;
  const cols = musicCollections(d);
  const artists = musicArtists(d);
  const seen = new Set();
  const recent = dedupeSongs(d.recent.slice(0, 12), seen);
  const forYou = dedupeSongs(d.forYou, seen).slice(0, 12);
  const because = dedupeSongs(d.because, seen).slice(0, 12);
  const liked = dedupeSongs(d.liked.slice(0, 12), seen);
  let html = '';
  const binds = [];
  const feedHtml = musicSection('Descobertas pra você',
    '<div class="mgrid" id="music-feed">'
    + musicFeedSongs.map((s, i) => songCard(s, i)).join('')
    + '</div><div id="music-more" class="loading">Continue rolando '
    + 'pra descobrir mais</div>');
  const quick = cols.filter(c => c.songs && c.songs.length
    && !c.explore).slice(0, 8);
  if (musicTab === 'tudo' || musicTab === 'musica') {
    if (musicTab === 'tudo' && quick.length) {
      html += '<div class="mquick">' + quick.map((c, i) =>
        '<button class="mquick-tile" data-qi="' + i + '">'
        + coverHtml(c.songs, c.title, 'tile')
        + '<span>' + esc(c.title) + '</span>'
        + '<span class="mquick-play">' + icon('play')
        + '</span></button>').join('') + '</div>';
      binds.push(() => {
        out.querySelectorAll('.mquick-tile').forEach(t => {
          t.onclick = () => {
            const c = quick[Number(t.dataset.qi)];
            if (c && c.songs.length) playQueue(c.songs, 0, 'context');
          };
        });
      });
    }
    if (musicTab === 'tudo') {
      const feat = cols.filter(c => !c.explore).slice(0, 12);
      html += musicSection('Feito pra você',
        '<div class="mrow" id="m-feat">'
        + feat.map((c, i) => collectionCard(c, i)).join('') + '</div>');
      binds.push(() => bindCollectionCards($('#m-feat'), feat));
    }
    if (recent.length) {
      html += musicSection('Tocadas recentemente',
        songRowCards(recent, 'm-recent'));
      binds.push(() => bindSongCards($('#m-recent'), recent));
    }
    if (forYou.length) {
      html += musicSection('Pra você agora',
        songRowCards(forYou, 'm-foryou'));
      binds.push(() => bindSongCards($('#m-foryou'), forYou));
    }
    if (because.length) {
      html += musicSection('Porque você ouve ' + d.topArtist,
        songRowCards(because, 'm-because'));
      binds.push(() => bindSongCards($('#m-because'), because));
    }
    if (musicTab === 'tudo') {
      // Fileiras geradas do gosto, renovando com a semente do dia.
      (d.dailyRows || []).forEach((r, i) => {
        if (r.albums && r.albums.length) {
          const items = r.albums.slice(0, 12);
          html += musicSection(r.title,
            '<div class="mrow" id="m-daily-' + i + '">'
            + items.map((it, j) => browseCard(it, j)).join('')
            + '</div>');
          binds.push(() => bindBrowseCards(
            $('#m-daily-' + i), items, musicHome));
        } else if (r.songs && r.songs.length) {
          const songs = dedupeSongs(r.songs, seen).slice(0, 12);
          if (!songs.length) return;
          html += musicSection(r.title,
            songRowCards(songs, 'm-daily-' + i));
          binds.push(() => bindSongCards(
            $('#m-daily-' + i), songs));
        }
      });
    }
    if (musicTab === 'tudo' && artists.length) {
      const top = artists.slice(0, 12);
      html += musicSection('Artistas que você ouve',
        '<div class="mrow" id="m-artists">'
        + top.map((a, i) => artistCard(a, i)).join('') + '</div>');
      binds.push(() => bindArtistCards($('#m-artists'), top));
    }
    if (musicTab === 'tudo') {
      const saved = savedAlbumsSection('m-saved-albums', false);
      if (saved) { html += saved.html; binds.push(saved.bind); }
      const explore = cols.filter(c => c.explore);
      if (explore.length) {
        html += musicSection('Pra explorar',
          '<div class="mrow" id="m-explore">'
          + explore.map((c, i) => collectionCard(c, i)).join('')
          + '</div>');
        binds.push(() => bindCollectionCards(
          $('#m-explore'), explore));
      }
    }
    if (liked.length && musicTab === 'musica') {
      html += musicSection('Curtidas',
        songRowCards(liked, 'm-liked'));
      binds.push(() => bindSongCards($('#m-liked'), liked));
    }
    if (!recent.length && !forYou.length && !because.length
        && !liked.length && musicTab === 'musica')
      html += '<div class="mempty"><b>Nenhuma música ainda</b>'
        + '<p>Busque uma música ou artista no topo, ou explore '
        + 'as descobertas aqui embaixo.</p></div>';
    html += feedHtml;
  } else if (musicTab === 'playlists') {
    const mine = cols.filter(c => c.mine);
    html += '<div class="msec-head"><h2 class="sec">Suas playlists</h2>'
      + '<button class="btn green" id="m-new-pl">+ Nova playlist</button>'
      + '</div>';
    if (!mine.length)
      html += '<div class="mempty"><b>Você ainda não criou playlists</b>'
        + '<p>Crie uma e adicione músicas pelo menu de cada música. '
        + 'Enquanto isso, as coleções abaixo já estão prontas.</p></div>';
    const savedPl = savedAlbumsSection('m-saved-albums', true);
    if (savedPl) { html += savedPl.html; binds.push(savedPl.bind); }
    html += musicSection('Playlists e coleções',
      '<div class="mgrid" id="m-cols">'
      + cols.map((c, i) => collectionCard(c, i)).join('') + '</div>');
    binds.push(() => {
      bindCollectionCards($('#m-cols'), cols);
      const nb = $('#m-new-pl');
      if (nb) nb.onclick = () => promptModal('Nova playlist',
        'Nome da playlist', name => {
          const all = playlists();
          if (all[name]) {
            toast('Já existe uma playlist com esse nome.');
            return;
          }
          all[name] = [];
          P.set('playlists', all);
          renderMusic($('#view'));
        });
    });
  } else if (musicTab === 'albuns') {
    const saved = savedAlbumsSection('m-saved-albums', true);
    if (saved) { html += saved.html; binds.push(saved.bind); }
    else html += '<div class="mempty"><b>Nenhum álbum salvo ainda</b>'
      + '<p>Busque pelo nome do álbum no topo (ex.: o nome do '
      + 'disco), abra a página dele e toque em Salvar álbum. '
      + 'Ele fica aqui pra ouvir quando quiser.</p></div>';
  } else if (musicTab === 'artistas') {
    if (!artists.length) {
      html += '<div class="mempty"><b>Nenhum artista ainda</b>'
        + '<p>Ouça e curta algumas músicas que os artistas que '
        + 'você ouve aparecem aqui.</p></div>';
    } else {
      html += musicSection('Artistas que você ouve',
        '<div class="mgrid" id="m-artists">'
        + artists.map((a, i) => artistCard(a, i)).join('') + '</div>');
      binds.push(() => bindArtistCards($('#m-artists'), artists));
    }
  }
  out.innerHTML = html;
  binds.forEach(f => f());
  bindSongCards($('#music-feed'), musicFeedSongs);
  hydrateGenreCovers(cols);
  armMusicFeed();
}
const musicGenreCache = {};
async function hydrateGenreCovers(cols) {
  const targets = (cols || []).filter(c =>
    c.fetch && c.fetch !== 'discover'
    && !(c.songs && c.songs.length));
  await Promise.all(targets.map(async c => {
    try {
      if (!musicGenreCache[c.fetch])
        musicGenreCache[c.fetch] = R.rankSongs(
          await musicSearch(c.fetch), activeTaste(), { limit: 12 });
      c.songs = musicGenreCache[c.fetch];
    } catch (e) { return; }
    if (view !== 'music' || !c.songs.length) return;
    document.querySelectorAll(
      '.pcard[data-key="' + CSS.escape(c.key) + '"] .mcov-wrap')
      .forEach(wrap => {
        const play = wrap.querySelector('.mplay');
        wrap.innerHTML = coverHtml(c.songs, c.title)
          + (play ? playBtnHtml() : '');
      });
  }));
}
let musicFeedCheck = null;
function armMusicFeed() {
  const el = $('#view');
  if (!el) return;
  let queued = false, lastLoad = 0;
  const check = () => {
    if (view !== 'music' || musicFeedLoading) return;
    const sentinel = $('#music-more');
    if (!sentinel) return;
    const wait = 700 - (Date.now() - lastLoad);
    if (wait > 0) { setTimeout(check, wait); return; }
    if (sentinel.getBoundingClientRect().top
        < window.innerHeight + 700) {
      lastLoad = Date.now();
      loadMoreMusic(feedToken);
    }
  };
  musicFeedCheck = check;
  el.onscroll = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; check(); });
  };
  check();
}
/* Fileiras do dia da home de Musica, geradas do Taste
   sincronizado: outro artista favorito, estilo mais ouvido e
   albuns do artista numero 1, em ordem que gira por dia.
   Comeco frio: Top Songs Brasil (Brasil em alta manda). */
async function loadDailyMusicRows(info) {
  const taste = activeTaste();
  if (info.cold) {
    const songs = R.rankSongs(
      await musicSearch('top songs brasil oficial').catch(() => []),
      taste, { limit: 16 });
    return songs.length
      ? [{ title: 'Top Songs Brasil', songs }] : [];
  }
  const jobs = [];
  const other = dailyRotate(info.topArtists
    .filter(a => norm(a) !== norm(info.becauseArtist)),
    'daily-artist')[0];
  if (other) jobs.push((async () => {
    const found = await musicSearch(other + ' oficial')
      .catch(() => []);
    const mine = found.filter(x => artistMatch(x, other, ''));
    const songs = R.rankSongs(mine.length >= 4 ? mine : found,
      taste, { limit: 16 });
    return songs.length
      ? { title: 'Mais de ' + other, songs } : null;
  })());
  const term = dailyRotate(info.topTerms, 'daily-term')[0];
  if (term) jobs.push((async () => {
    const q = term === 'trap' ? 'trap brasileiro oficial'
      : term + ' oficial';
    const songs = R.rankSongs(
      await musicSearch(q).catch(() => []), taste, { limit: 16 });
    return songs.length
      ? { title: 'Do seu estilo: ' + term, songs } : null;
  })());
  const fav = info.topArtists[0];
  if (fav) jobs.push((async () => {
    let albums = [];
    try { albums = await window.lilhub.ytmAlbums(fav, 16); }
    catch (e) {}
    albums = (albums || []).filter(a => a && a.browseId
      && (!a.artist || norm(a.artist) === norm(fav)
        || norm(a.subtitle).includes(norm(fav))));
    return albums.length
      ? { title: 'Álbuns de ' + fav, albums } : null;
  })());
  const rows = (await Promise.all(jobs)).filter(Boolean);
  return seededShuffle(rows, 'daily-rows-order');
}
async function renderMusic(el) {
  const token = ++feedToken;
  const seqAtStart = musicViewSeq;
  musicFeedSongs = []; musicFeedSeen = new Set();
  musicSeedAt = daySeed('music-feed') % 7;
  musicData = null;
  el.innerHTML =
    '<div class="msearch-wrap"><div class="msearch">'
    + icon('search')
    + '<input id="music-q" type="text" autocomplete="off" '
    + 'placeholder="Buscar música, artista ou álbum…">'
    + '<kbd>Ctrl K</kbd></div>'
    + '<div id="music-suggest" class="hidden"></div></div>'
    + '<h1 class="mgreet">' + greeting() + '</h1>'
    + '<div class="chips mtabs">'
    + MUSIC_TABS.map(t => '<button class="chip mtab'
      + (t[0] === musicTab ? ' on' : '') + '" data-tab="' + t[0]
      + '">' + t[1] + '</button>').join('')
    + '</div><div id="music-out">'
    + '<div class="mgrid mskel">'
    + '<div class="mskel-card"></div>'.repeat(12)
    + '</div><div class="loading">Carregando suas músicas…</div></div>';
  bindMusicSearch();
  el.querySelectorAll('.mtab').forEach(b => {
    b.onclick = () => { musicTab = b.dataset.tab; drawMusicTab(); };
  });
  const liked = likedSongs();
  const recent = historySongs().slice(0, 20);
  recent.forEach(s => musicFeedSeen.add(s.id));
  liked.slice(0, 24).forEach(s => musicFeedSeen.add(s.id));
  let forYou = [], because = [], topArtist = '', dailyRows = [];
  const tasteNow = activeTaste();
  const topArtists = R.topKeys(tasteNow.artists, 5);
  const topTerms = R.topKeys(tasteNow.terms, 4);
  const cold = !liked.length && !recent.length
    && !topArtists.length && !topTerms.length;
  // O que o topo da home mostrou no dia anterior nao repete hoje
  // (so neste aparelho: chave pc_ nao vai pra conta).
  const homeSeen = P.getJson('pc_music_home_seen', {});
  const prevIds = homeSeen && homeSeen.date !== dayKey()
    && Array.isArray(homeSeen.ids) ? homeSeen.ids : [];
  try {
    const forYouSeen = new Set(musicFeedSeen);
    prevIds.forEach(id => forYouSeen.add(id));
    forYou = await musicForYou(20, forYouSeen);
    if (view !== 'music' || token !== feedToken) return;
    forYou.forEach(s => musicFeedSeen.add(s.id));
    // 'Porque voce ouve' gira entre os 3 artistas favoritos.
    const becausePool = topArtists.slice(0, 3);
    topArtist = becausePool.length
      ? becausePool[daySeed('because-artist') % becausePool.length]
      : '';
    if (!topArtist) {
      const counts = {};
      liked.concat(recent).forEach(x => {
        const n = R.cleanArtist(x.artist);
        if (n) counts[n] = (counts[n] || 0) + 1;
      });
      topArtist = Object.keys(counts)
        .sort((a, b) => counts[b] - counts[a])[0] || '';
    }
    const dailyPromise = loadDailyMusicRows({
      cold, topArtists, topTerms, becauseArtist: topArtist })
      .catch(() => []);
    if (topArtist) {
      const seed = musicSeeds().find(s =>
        norm(R.cleanArtist(s.artist)) === norm(topArtist));
      if (seed) {
        because = R.rankSongs(await radioOf(seed), activeTaste(),
          { seen: musicFeedSeen, limit: 14 });
        because.forEach(s => musicFeedSeen.add(s.id));
      }
    }
    dailyRows = await dailyPromise;
    dailyRows.forEach(r => {
      if (r.songs) {
        r.songs = r.songs.filter(x => !musicFeedSeen.has(x.id));
        r.songs.forEach(x => musicFeedSeen.add(x.id));
      }
    });
    dailyRows = dailyRows.filter(r =>
      (r.songs && r.songs.length) || (r.albums && r.albums.length));
  } catch (e) {}
  if (view !== 'music' || token !== feedToken) return;
  if (!homeSeen || homeSeen.date !== dayKey())
    P.set('pc_music_home_seen', { date: dayKey(),
      ids: forYou.concat(because).map(x => x.id).slice(0, 40) });
  musicData = { liked, recent, forYou, because, topArtist,
    dailyRows, cold, pls: playlists() };
  /* Abriu pagina de artista/album enquanto carregava: nao
     desenha a home por cima dela. */
  if (musicViewSeq !== seqAtStart) return;
  if (!forYou.length && !recent.length && !liked.length
      && !Object.keys(musicData.pls).length) {
    const out = $('#music-out');
    if (out) {
      out.innerHTML = '<div class="mempty"><b>Não carregou agora</b>'
        + '<p>Confira a internet e tente de novo. Suas curtidas e '
        + 'playlists continuam salvas.</p>'
        + '<button class="btn green" id="m-retry">Tentar de novo</button>'
        + '</div>';
      $('#m-retry').onclick = () => renderMusic($('#view'));
    }
    return;
  }
  drawMusicTab();
}
function bindMusicSearch() {
  const input = $('#music-q'), box = $('#music-suggest');
  if (!input || !box) return;
  let timer = 0, seq = 0;
  const hide = () => { box.classList.add('hidden'); box.innerHTML = ''; };
  const show = async q => {
    const my = ++seq;
    if (!q || q.length < 2) { hide(); return; }
    const local = MUSIC_GENRES.map(g => g[0])
      .concat(musicData ? musicArtists(musicData).map(a => a.name) : [],
        recentSearches())
      .filter(x => norm(x).startsWith(norm(q)) && norm(x) !== norm(q));
    let remote = [];
    try { remote = await window.lilhub.ytmSuggest(q); } catch (e) {}
    if (my !== seq || document.activeElement !== input) return;
    const seen = new Set();
    const all = local.concat(remote || []).filter(x => {
      const k = norm(x);
      if (!k || seen.has(k) || k === norm(q)) return false;
      seen.add(k); return true;
    }).slice(0, 4);
    if (!all.length) { hide(); return; }
    box.innerHTML = all.map(x => {
      const starts = norm(x).startsWith(norm(q));
      const label = starts
        ? esc(x.slice(0, q.length)) + '<b>' + esc(x.slice(q.length))
          + '</b>'
        : esc(x);
      return '<div data-q="' + esc(x) + '">' + icon('search')
        + '<span>' + label + '</span></div>';
    }).join('');
    box.classList.remove('hidden');
    box.querySelectorAll('div').forEach(d => {
      d.onclick = () => {
        input.value = d.dataset.q;
        hide();
        saveRecentSearch(d.dataset.q);
        musicInto(d.dataset.q);
      };
    });
  };
  input.oninput = () => {
    clearTimeout(timer);
    timer = setTimeout(() => show(input.value.trim()), 180);
  };
  input.onkeydown = e => {
    if (e.key === 'Enter') {
      const q = input.value.trim();
      if (!q) return;
      hide();
      saveRecentSearch(q);
      musicInto(q);
    } else if (e.key === 'Escape') { hide(); input.blur(); }
  };
  input.onblur = () => setTimeout(hide, 180);
}
async function loadMoreMusic(token) {
  if (musicFeedLoading || view !== 'music'
      || token !== feedToken) return;
  const feed = $('#music-feed'), sentinel = $('#music-more');
  if (!feed || !sentinel) return;
  musicFeedLoading = true;
  sentinel.textContent = 'Buscando descobertas…';
  try {
    const seeds = musicSeeds();
    const taste = activeTaste();
    let pool = [];
    if (seeds.length) {
      const picks = [0, 1].map(i =>
        seeds[(musicSeedAt + i * 3) % seeds.length]);
      musicSeedAt += 2;
      pool = (await Promise.all(picks.map(radioOf))).flat();
    }
    if (pool.length < 10) {
      const terms = R.topKeys(taste.terms, 4);
      const q = terms[musicSeedAt % Math.max(1, terms.length)]
        || 'hits brasil';
      pool = pool.concat(await musicSearch(q + ' oficial'));
    }
    if (view !== 'music' || token !== feedToken) return;
    const ranked = R.rankSongs(pool, taste,
      { seen: musicFeedSeen, limit: 18 });
    if (!ranked.length) {
      sentinel.textContent = 'Continue rolando pra descobrir mais';
      return;
    }
    ranked.forEach(s => musicFeedSeen.add(s.id));
    const at = musicFeedSongs.length;
    musicFeedSongs = musicFeedSongs.concat(ranked);
    const liveFeed = $('#music-feed');
    if (liveFeed) {
      liveFeed.insertAdjacentHTML('beforeend',
        ranked.map((s, i) => songCard(s, at + i)).join(''));
      bindSongCards(liveFeed, musicFeedSongs);
    }
    const liveSentinel = $('#music-more');
    if (liveSentinel)
      liveSentinel.textContent = 'Continue rolando pra descobrir mais';
  } catch (e) {
    const s2 = $('#music-more');
    if (s2) s2.textContent = 'Não carregou agora. Continue rolando pra tentar de novo.';
  } finally {
    musicFeedLoading = false;
    if (musicFeedCheck) setTimeout(musicFeedCheck, 750);
  }
}
/* Casamento exato manda na busca: album com nome exato no topo
   como melhor resultado, depois artista exato, depois musicas.
   Sem exato, vale a ordem por gosto/relevancia de sempre. */
function queryMatchScore(name, qn) {
  const n = norm(name);
  if (!n || !qn) return 0;
  if (n === qn) return 100;
  if (n.startsWith(qn + ' ')) return 70;
  if (qn.startsWith(n + ' ')) return 65;
  if (n.includes(qn)) return 45;
  if (qn.includes(n)) return 40;
  const words = qn.split(' ').filter(w => w.length > 2);
  const hits = words.filter(w => n.includes(w)).length;
  return words.length ? hits / words.length * 25 : 0;
}
function albumArtistName(a) {
  return a.artist || String(a.subtitle || '')
    .replace(/^[^·•]*[·•]\s*/, '').split(/[·•]/)[0].trim();
}
function albumQueryScore(a, q) {
  const qn = norm(q);
  const artist = albumArtistName(a);
  let score = queryMatchScore(a.title, qn);
  if (artist && norm(a.title + ' ' + artist) === qn) score = 110;
  if (artist && norm(artist + ' ' + a.title) === qn) score = 110;
  if (artist && norm(artist) === qn) score += 15;
  return score;
}
function sortAlbumsForQuery(albums, q) {
  const seen = new Set(), out = [];
  (albums || []).forEach(a => {
    if (!a || !a.browseId) return;
    const k = a.browseId + '|' + norm(a.title) + '|'
      + norm(albumArtistName(a));
    if (seen.has(a.browseId) || seen.has(k)) return;
    seen.add(a.browseId); seen.add(k);
    out.push(a);
  });
  return out.map((a, i) => ({ a, i, score: albumQueryScore(a, q) }))
    .sort((x, y) => y.score - x.score || x.i - y.i)
    .map(x => x.a);
}
function exactAlbumForQuery(albums, q) {
  const top = (albums || [])[0];
  return top && albumQueryScore(top, q) >= 100 ? top : null;
}
function songQueryScore(song, q) {
  const qn = norm(q);
  const artist = R.cleanArtist(song.artist);
  let score = queryMatchScore(song.title, qn);
  if (song.album)
    score = Math.max(score, queryMatchScore(song.album, qn) * 0.85);
  if (artist)
    score = Math.max(score, queryMatchScore(artist, qn) * 0.7);
  if (norm(song.title + ' ' + artist) === qn
      || norm(artist + ' ' + song.title) === qn) score = 110;
  return score;
}
function sortSongsForQuery(songs, q) {
  return (songs || []).map((song, i) => ({
      song, i, score: songQueryScore(song, q) }))
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .map(x => x.song);
}
function artistHitForQuery(songs, q) {
  const qn = norm(q);
  const exact = (songs || []).filter(x =>
    norm(R.cleanArtist(x.artist)) === qn);
  return exact.find(x => x.artistId) || exact[0] || null;
}
/* Album das proprias faixas achadas entra se a busca de albuns
   nao trouxe (sem duplicar browseId). */
function mergeSongAlbums(albums, songs) {
  const out = (albums || []).slice();
  const seen = new Set(out.map(a => a.browseId));
  (songs || []).forEach(song => {
    if (song.albumId && song.album && !seen.has(song.albumId)) {
      seen.add(song.albumId);
      out.push({ title: song.album,
        subtitle: 'Álbum • ' + R.cleanArtist(song.artist),
        image: songImage(song), browseId: song.albumId,
        params: '', kind: 'album', type: 'Álbum',
        artist: R.cleanArtist(song.artist),
        artistId: song.artistId || '', year: '' });
    }
  });
  return out;
}
async function musicInto(q, autoplay) {
  const out = $('#music-out');
  if (!out) return;
  const seq = ++musicViewSeq;
  const input = $('#music-q');
  if (input && input.value !== q) input.value = q;
  out.innerHTML = '<div class="loading">Buscando “' + esc(q)
    + '”…</div>';
  let songs = [], albums = [];
  try {
    const found = await Promise.all([
      musicSearch(q).catch(() => []),
      window.lilhub.ytmAlbums(q, 20).catch(() => [])]);
    songs = sortSongsForQuery(
      R.rankSongs(found[0], activeTaste(), { limit: 30 }), q);
    albums = found[1] || [];
  } catch (e) {}
  albums = sortAlbumsForQuery(mergeSongAlbums(albums, songs), q)
    .slice(0, 12);
  if (seq !== musicViewSeq || view !== 'music' || !$('#music-out'))
    return;
  if (autoplay && songs.length) playQueue(songs, 0, 'context');
  const renderSearch = () => {
    musicViewSeq++;
    /* Melhor resultado: album exato primeiro, artista exato
       depois, musicas em seguida. */
    const bestAlbum = exactAlbumForQuery(albums, q);
    const restAlbums = bestAlbum
      ? albums.filter(a => a !== bestAlbum) : albums;
    const artistHit = artistHitForQuery(songs, q);
    const out2 = $('#music-out');
    if (!out2) return;
    out2.innerHTML = '<button class="mback" id="m-back">'
      + icon('back') + ' Voltar</button>'
      + (bestAlbum
        ? '<button class="artist-hit" id="m-album-open">'
          + (bestAlbum.image
            ? '<img style="border-radius:8px" src="'
              + esc(bestAlbum.image) + '" alt="">' : '')
          + '<span><b>' + esc(bestAlbum.title) + '</b>'
          + '<small>Melhor resultado · '
          + esc(bestAlbum.subtitle
            || ('Álbum · ' + albumArtistName(bestAlbum)))
          + '</small></span>' + icon('fwd') + '</button>' : '')
      + (artistHit
        ? '<button class="artist-hit" id="m-artist-open">'
          + '<img src="' + esc(songImage(artistHit)) + '" alt="">'
          + '<span><b>' + esc(R.cleanArtist(artistHit.artist))
          + '</b><small>Artista · ver página com álbuns, '
          + 'populares e história</small></span>'
          + icon('fwd') + '</button>' : '')
      + (restAlbums.length
        ? musicSection('Álbuns', '<div class="mrow" id="m-albums">'
          + restAlbums.map((a, i) => browseCard(a, i)).join('')
          + '</div>') : '')
      + '<div class="msec-head"><h2 class="sec">'
      + esc(albums.length ? 'Músicas' : q) + '</h2>'
      + (songs.length
        ? '<button class="btn green" id="m-search-play">'
          + icon('play') + ' Tocar</button>' : '')
      + '</div>'
      + (songs.length ? songGridCards(songs, 'm-search-grid')
        : '<div class="mempty"><b>Nada encontrado para “' + esc(q)
          + '”</b><p>Tente outro nome de música, artista ou '
          + 'álbum.</p>'
          + '<button class="btn green" id="m-search-retry">'
          + 'Tentar de novo</button></div>');
    $('#m-back').onclick = () => drawMusicTab();
    const ab = $('#m-album-open');
    if (ab && bestAlbum) ab.onclick = () =>
      openBrowseCollection(bestAlbum, false, renderSearch);
    const ah = $('#m-artist-open');
    if (ah && artistHit) ah.onclick = () => openArtist(
      { name: R.cleanArtist(artistHit.artist),
        id: artistHit.artistId, image: songImage(artistHit) },
      { back: renderSearch });
    const pb = $('#m-search-play');
    if (pb) pb.onclick = () => playQueue(songs, 0, 'context');
    const rb = $('#m-search-retry');
    if (rb) rb.onclick = () => musicInto(q, autoplay);
    bindBrowseCards($('#m-albums'), restAlbums, renderSearch);
    bindSongCards($('#m-search-grid'), songs);
    $('#view').scrollTop = 0;
  };
  renderSearch();
}

/* ---------- pagina de artista (estilo Spotify) ---------- */
let artistRadio = null; // {name, id}: fila so com musicas dele
function musicHome() {
  if (musicData) drawMusicTab();
  else if (view === 'music') renderMusic($('#view'));
}
function artistMatch(song, name, id) {
  if (!song) return false;
  if (id && song.artistId && song.artistId === id) return true;
  const target = norm(name);
  if (!target) return false;
  return String(song.artist || '')
    .split(/,|&|\s+e\s+|\s+(?:feat\.?|ft\.?|with)\s+/i)
    .some(part => norm(R.cleanArtist(part)) === target);
}
const followedArtists = () => {
  const list = P.getJson('followed_artists', []);
  return Array.isArray(list) ? list : [];
};
const isFollowingArtist = (id, name) => followedArtists().some(a =>
  (id && a.id === id) || norm(a.name) === norm(name));
function toggleFollowArtist(page) {
  const list = followedArtists();
  const at = list.findIndex(a => (page.id && a.id === page.id)
    || norm(a.name) === norm(page.name));
  if (at >= 0) list.splice(at, 1);
  else list.push({ id: page.id || '', name: page.name,
    image: page.image || '' });
  P.set('followed_artists', list); // sincroniza generico (key_at)
  return at < 0;
}
function trackRow(s, i, showPlays) {
  const playing = currentSong() && currentSong().id === s.id;
  return '<div class="song track' + (playing ? ' playing' : '')
    + '" data-i="' + i + '" data-song-id="' + esc(s.id) + '">'
    + '<span class="track-n">' + (i + 1) + '</span>'
    + '<img loading="lazy" decoding="async" src="'
    + esc(songImage(s)) + '" alt=""><div class="track-main">'
    + '<div class="st">' + esc(s.title) + '</div>'
    + '<div class="sa">' + esc(s.artist)
    + (s.album ? ' · ' + esc(s.album) : '') + '</div></div>'
    + (showPlays && s.plays
      ? '<div class="track-plays">' + esc(s.plays) + '</div>' : '')
    + '<div class="acts">'
    + '<button data-act="like" class="' + (isLiked(s) ? 'on' : '')
    + '" title="Curtir">' + icon(isLiked(s) ? 'heartFill' : 'heart')
    + '</button>'
    + '<button data-act="menu" title="Mais opções">'
    + icon('queue') + '</button></div>'
    + '<div class="dur">' + (s.duration ? fmtT(s.duration) : '')
    + '</div></div>';
}
function browseCard(item, i) {
  const round = item.kind === 'artist';
  return '<article class="mcard bcard" data-bi="' + i + '">'
    + '<div class="mcov-wrap' + (round ? ' round' : '') + '">'
    + (item.image
      ? '<div class="mcov' + (round ? ' round' : '')
        + '"><img loading="lazy" decoding="async" src="'
        + esc(item.image) + '" alt=""></div>'
      : '<div class="mcov grad' + (round ? ' round' : '')
        + '" style="background:linear-gradient(140deg,'
        + gradFor(item.title) + ',#0b0b10)">'
        + '<span class="mcov-ico">' + icon(round ? 'mic' : 'note')
        + '</span></div>')
    + playBtnHtml() + '</div>'
    + '<div class="mt" title="' + esc(item.title) + '">'
    + esc(item.title) + '</div><div class="ma">'
    + esc(item.subtitle || (round ? 'Artista' : '')) + '</div></article>';
}
function bindBrowseCards(root, items, backFn) {
  if (!root) return;
  root.querySelectorAll('.bcard:not([data-bound])').forEach(card => {
    card.dataset.bound = '1';
    const item = items[Number(card.dataset.bi)];
    if (!item) return;
    card.onclick = e => {
      const act = e.target.closest('[data-act]');
      const play = !!(act && act.dataset.act === 'play');
      if (item.kind === 'artist')
        openArtist({ name: item.title, id: item.browseId,
          image: item.image }, { autoplay: play, back: backFn });
      else openBrowseCollection(item, play, backFn);
    };
  });
}
function artistSection(title, inner, moreKey) {
  if (!inner) return '';
  return '<section class="msec"><div class="msec-head">'
    + '<h2 class="sec">' + esc(title) + '</h2>'
    + (moreKey ? '<button class="mmore" data-disc="' + moreKey
      + '">Mostrar tudo</button>' : '')
    + '</div>' + inner + '</section>';
}
async function playArtistRadio(page) {
  toast('Montando a rádio de ' + page.name + '…');
  let pool = (page.top || []).slice();
  try {
    const found = await Promise.all([
      musicSearch(page.name), musicSearch(page.name + ' oficial')]);
    pool = pool.concat(found.flat()
      .filter(s => artistMatch(s, page.name, page.id)));
  } catch (e) {}
  const seen = new Set(), songs = [];
  pool.forEach(s => {
    if (s && s.id && !seen.has(s.id)) { seen.add(s.id); songs.push(s); }
  });
  if (!songs.length) { toast('Não achei músicas dele agora.'); return; }
  artistRadio = { name: page.name, id: page.id || '' };
  playQueue(songs, 0, 'artist');
  toast('Rádio de ' + page.name + ': só músicas dele.');
}
function renderArtistPage(page, backFn) {
  const out = $('#music-out');
  if (!out) return;
  const back = backFn || musicHome;
  const childBack = () => renderArtistPage(page, back);
  const following = isFollowingArtist(page.id, page.name);
  const meta = [page.subs ? page.subs + ' inscritos' : '',
    page.views || ''].filter(Boolean).join(' · ');
  let html = '<button class="mback" id="m-back">' + icon('back')
    + ' Voltar</button>'
    + '<div class="artist-hero" id="ar-hero">'
    + '<div class="artist-hero-info"><div class="mcoll-kind">'
    + 'Artista</div><h1>' + esc(page.name) + '</h1>'
    + (meta ? '<p>' + esc(meta) + '</p>' : '')
    + '</div></div>'
    + '<div class="artist-actions">'
    + (page.top.length
      ? '<button class="btn green" id="ar-play">' + icon('play')
        + ' Tocar</button>'
        + '<button class="btn" id="ar-radio">' + icon('layers')
        + ' Rádio do artista</button>' : '')
    + '<button class="btn' + (following ? ' following' : '')
    + '" id="ar-follow">' + icon(following ? 'check' : 'plus')
    + (following ? ' Seguindo' : ' Seguir') + '</button></div>';
  if (page.top.length)
    html += artistSection('Populares',
      '<div class="track-list" id="ar-top">'
      + page.top.map((s, i) => trackRow(s, i, true)).join('')
      + '</div>');
  const shelf = (key, title, items, more) => {
    if (!items.length) return '';
    return artistSection(title,
      '<div class="mrow" id="ar-' + key + '">'
      + items.map((it, i) => browseCard(it, i)).join('') + '</div>',
      more ? key : '');
  };
  html += shelf('albums', 'Álbuns', page.albums, page.albumsMore);
  html += shelf('singles', 'Singles e EPs', page.singles,
    page.singlesMore);
  html += shelf('playlists', 'Playlists com ' + page.name,
    page.playlists, null);
  html += shelf('related', 'Os fãs também gostam', page.related,
    null);
  if (page.about)
    html += artistSection('Sobre',
      '<div class="artist-about">'
      + page.about.split(/\n+/).filter(Boolean)
        .map(p => '<p>' + esc(p) + '</p>').join('')
      + (page.views ? '<p class="muted">' + esc(page.views)
        + '</p>' : '')
      + '</div>');
  if (!page.top.length && !page.albums.length
      && !page.singles.length && !page.playlists.length)
    html += '<div class="mempty"><b>Nada por aqui ainda</b>'
      + '<p>Não consegui carregar as músicas deste artista '
      + 'agora. Confira a internet e tente de novo.</p></div>';
  out.innerHTML = html;
  setCssBg($('#ar-hero'), page.image,
    'linear-gradient(180deg,rgba(10,10,15,.25),'
    + 'rgba(10,10,15,.92))');
  $('#m-back').onclick = back;
  const pb = $('#ar-play');
  if (pb) pb.onclick = () => playQueue(page.top, 0, 'context');
  const rb = $('#ar-radio');
  if (rb) rb.onclick = () => playArtistRadio(page);
  const fb = $('#ar-follow');
  fb.onclick = () => {
    const now = toggleFollowArtist(page);
    fb.className = 'btn' + (now ? ' following' : '');
    fb.innerHTML = icon(now ? 'check' : 'plus')
      + (now ? ' Seguindo' : ' Seguir');
    toast(now ? 'Seguindo ' + page.name + '.'
      : 'Você deixou de seguir ' + page.name + '.');
  };
  bindSongs($('#ar-top'), page.top);
  bindBrowseCards($('#ar-albums'), page.albums, childBack);
  bindBrowseCards($('#ar-singles'), page.singles, childBack);
  bindBrowseCards($('#ar-playlists'), page.playlists, childBack);
  bindBrowseCards($('#ar-related'), page.related, childBack);
  out.querySelectorAll('[data-disc]').forEach(btn => {
    btn.onclick = async () => {
      const key = btn.dataset.disc;
      const more = key === 'albums' ? page.albumsMore
        : page.singlesMore;
      if (!more) return;
      btn.disabled = true;
      btn.textContent = 'Carregando…';
      let all = [];
      try {
        all = await window.lilhub.ytmDiscography(
          more.browseId, more.params);
      } catch (e) {}
      const row = $('#ar-' + key);
      if (!row || !all || !all.length) {
        btn.disabled = false;
        btn.textContent = 'Mostrar tudo';
        if (!all || !all.length)
          toast('Não carregou a discografia agora.');
        return;
      }
      if (key === 'albums') page.albums = all;
      else page.singles = all;
      page[key + 'More'] = null;
      row.innerHTML = all.map((it, i) => browseCard(it, i)).join('');
      bindBrowseCards(row, all, childBack);
      btn.remove();
    };
  });
  $('#view').scrollTop = 0;
}
async function openArtist(ref, opts) {
  opts = opts || {};
  const name = R.cleanArtist(ref && ref.name || '');
  if (!name && !(ref && ref.id)) return;
  if (view !== 'music') setView('music');
  const out = $('#music-out');
  if (!out) return;
  const seq = ++musicViewSeq;
  out.innerHTML = '<div class="loading">Carregando '
    + esc(name || 'artista') + '…</div>';
  let id = (ref && ref.id) || '';
  let found = [];
  if (!id) {
    try { found = await musicSearch(name); } catch (e) {}
    const hit = found.find(s => s.artistId
      && artistMatch(s, name, ''))
      || found.find(s => s.artistId);
    if (hit) id = hit.artistId;
  }
  let page = null;
  if (id) {
    try { page = await window.lilhub.ytmArtist(id); } catch (e) {}
  }
  if (seq !== musicViewSeq || view !== 'music' || !$('#music-out'))
    return;
  if (!page || (!page.top.length && !page.albums.length)) {
    /* Sem pagina do YouTube Music: monta com a busca, nunca
       pagina vazia. */
    if (!found.length) {
      try { found = await musicSearch(name); } catch (e) {}
    }
    if (seq !== musicViewSeq || view !== 'music') return;
    const mine = found.filter(s => artistMatch(s, name, id));
    const top = (mine.length ? mine : found).slice(0, 10);
    page = { id, name: name || (top[0] && top[0].artist) || 'Artista',
      image: (ref && ref.image) || (top[0] && songImage(top[0]))
        || '', subs: '', views: '', about: '', top,
      albums: [], albumsMore: null, singles: [], singlesMore: null,
      playlists: [], related: [] };
  }
  if (!page.image && ref && ref.image) page.image = ref.image;
  if (opts.autoplay && page.top.length)
    playQueue(page.top, 0, 'context');
  renderArtistPage(page, opts.back);
}
const fmtTotal = sec => {
  sec = Math.round(sec || 0);
  if (!sec) return '';
  const h = Math.floor(sec / 3600), m = Math.round(sec % 3600 / 60);
  return h ? h + ' h ' + m + ' min' : m + ' min';
};
/* Pagina completa do album (estilo Spotify): capa grande,
   artista clicavel, ano/faixas/duracao, Tocar, Aleatorio,
   Salvar album, faixas numeradas na ordem, descricao e
   prateleira relacionada. Playlist usa a mesma pagina sem
   o Salvar. */
function renderCollectionPage(page, item, backFn) {
  const out = $('#music-out');
  if (!out) return;
  const back = backFn || musicHome;
  const childBack = () => renderCollectionPage(page, item, back);
  const songs = (page && page.songs) || [];
  const title = (page && page.title) || item.title;
  const isAlbum = item.kind === 'album'
    || String(item.browseId || '').startsWith('MPRE');
  const kind = (page && page.type)
    || (isAlbum ? 'Álbum' : 'Playlist');
  const artist = (page && page.artist) || item.artist || '';
  const artistId = (page && page.artistId) || item.artistId || '';
  const year = (page && page.year) || item.year || '';
  const total = (page && page.totalDuration)
    || songs.reduce((sum, x) => sum + (x.duration || 0), 0);
  const meta = [year,
    songs.length ? songs.length
      + (songs.length === 1 ? ' faixa' : ' faixas') : '',
    fmtTotal(total)].filter(Boolean).join(' · ');
  const saved = isSavedAlbum(item.browseId);
  let html = '<button class="mback" id="m-back">' + icon('back')
    + ' Voltar</button>'
    + '<div class="mcoll-head album-head">'
    + '<div class="mcov big">'
    + ((page && page.image) || item.image
      ? '<img src="' + esc((page && page.image) || item.image)
        + '" alt="">' : '')
    + '</div><div class="mcoll-info"><div class="mcoll-kind">'
    + esc(kind) + '</div><h1>' + esc(title) + '</h1>'
    + (artist
      ? '<p class="album-artist">'
        + (page && page.artistImage
          ? '<img src="' + esc(page.artistImage) + '" alt="">' : '')
        + '<button class="album-artist-name" id="m-album-artist">'
        + esc(artist) + '</button>'
        + (meta ? '<span> · ' + esc(meta) + '</span>' : '')
        + '</p>'
      : (meta ? '<p class="muted">' + esc(meta) + '</p>' : ''))
    + ((page && page.detail) && !meta
      ? '<p class="muted">' + esc(page.detail) + '</p>' : '')
    + '<div class="artist-actions album-actions">'
    + (songs.length
      ? '<button class="btn green" id="m-coll-play">'
        + icon('play') + ' Tocar</button>'
        + '<button class="btn" id="m-coll-shuffle">'
        + icon('shuffle') + ' Aleatório</button>' : '')
    + (isAlbum
      ? '<button class="btn' + (saved ? ' following' : '')
        + '" id="m-album-save">' + icon(saved ? 'check' : 'plus')
        + (saved ? ' Salvo' : ' Salvar álbum') + '</button>' : '')
    + '</div></div></div>'
    + (songs.length
      ? '<div class="track-list" id="m-coll-tracks">'
        + songs.map((x, i) => trackRow(x, i, false)).join('')
        + '</div>'
      : '<div class="mempty"><b>Não carregou agora</b>'
        + '<p>Confira a internet e tente abrir de novo.</p></div>');
  if (page && page.description)
    html += artistSection('Sobre este ' + kind.toLowerCase(),
      '<div class="artist-about">'
      + page.description.split(/\n+/).filter(Boolean)
        .map(t => '<p>' + esc(t) + '</p>').join('') + '</div>');
  const related = (page && page.related) || [];
  related.forEach((shelf, i) => {
    html += artistSection(shelf.title,
      '<div class="mrow" id="m-related-' + i + '">'
      + shelf.items.map((it, j) => browseCard(it, j)).join('')
      + '</div>');
  });
  out.innerHTML = html;
  $('#m-back').onclick = back;
  const ab = $('#m-album-artist');
  if (ab) ab.onclick = () => openArtist(
    { name: artist, id: artistId,
      image: (page && page.artistImage) || '' },
    { back: childBack });
  const pb = $('#m-coll-play');
  if (pb) pb.onclick = () => playQueue(songs, 0, 'context');
  const sb = $('#m-coll-shuffle');
  if (sb) sb.onclick = () => {
    const shuffled = songs.slice();
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    playQueue(shuffled, 0, 'context');
    toast('Tocando ' + title + ' no aleatório.');
  };
  const saveBtn = $('#m-album-save');
  if (saveBtn) saveBtn.onclick = () => {
    const now = toggleSaveAlbum({ browseId: item.browseId, title,
      subtitle: [kind, artist, year].filter(Boolean).join(' • '),
      image: (page && page.image) || item.image || '',
      artist, artistId, year, type: kind });
    saveBtn.className = 'btn' + (now ? ' following' : '');
    saveBtn.innerHTML = icon(now ? 'check' : 'plus')
      + (now ? ' Salvo' : ' Salvar álbum');
    toast(now ? 'Álbum salvo na aba Álbuns.'
      : 'Álbum removido dos salvos.');
  };
  bindSongs($('#m-coll-tracks'), songs);
  related.forEach((shelf, i) =>
    bindBrowseCards($('#m-related-' + i), shelf.items, childBack));
  $('#view').scrollTop = 0;
}
async function openBrowseCollection(item, autoplay, backFn) {
  if (view !== 'music') setView('music');
  const out = $('#music-out');
  if (!out) return;
  const seq = ++musicViewSeq;
  out.innerHTML = '<div class="loading">Carregando “'
    + esc(item.title) + '”…</div>';
  let page = null;
  try {
    page = await window.lilhub.ytmCollection(item.browseId);
  } catch (e) {}
  if (seq !== musicViewSeq || view !== 'music' || !$('#music-out'))
    return;
  const songs = (page && page.songs) || [];
  if (autoplay && songs.length) playQueue(songs, 0, 'context');
  renderCollectionPage(page, item, backFn);
}

/* Ver album: com albumId abre direto; sem ele (fila antiga,
   radio) resolve o album de verdade pela propria musica na
   busca -- nunca monta lista generica de outras musicas. */
async function openSongAlbum(s) {
  const norm = t => String(t || '').toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!s.albumId) {
    toast('Abrindo álbum…');
    try {
      const hits = await window.lilhub.ytmSearch(
        R.cleanArtist(s.artist) + ' ' + s.title, 20)
        .catch(() => []);
      let match = (hits || []).find(h => h.id === s.id && h.albumId)
        || (hits || []).find(h => h.albumId
          && norm(h.title) === norm(s.title)
          && norm(h.artist).includes(norm(R.cleanArtist(s.artist))));
      if (match) {
        s.album = match.album; s.albumId = match.albumId;
        if (!s.artistId) s.artistId = match.artistId || '';
      } else if (s.album) {
        const albums = await window.lilhub.ytmAlbums(
          R.cleanArtist(s.artist) + ' ' + s.album, 20)
          .catch(() => []);
        const exact = (albums || []).filter(
          a => norm(a.title) === norm(s.album));
        const pick = exact.find(a => norm(a.subtitle || a.artist)
          .includes(norm(R.cleanArtist(s.artist)))) || exact[0];
        if (pick) s.albumId = pick.browseId;
      }
    } catch (e) {}
  }
  if (!s.albumId) {
    toast('Não achei o álbum desta música.');
    return;
  }
  openBrowseCollection(
    { kind: 'album', browseId: s.albumId,
      title: s.album || 'Álbum',
      subtitle: 'Álbum • ' + R.cleanArtist(s.artist),
      image: songImage(s), artist: R.cleanArtist(s.artist),
      artistId: s.artistId || '' }, false, musicHome);
}
function songMenu(s) {
  openModal('<h1 style="text-align:left;font-size:21px">'
    + esc(s.title) + '</h1><p class="sub" style="text-align:left">'
    + esc(s.artist) + '</p><div class="choice-list">'
    + '<button class="choice" data-m="next">' + icon('next')
    + '<span>Tocar a seguir</span></button>'
    + '<button class="choice" data-m="queue">' + icon('plus')
    + '<span>Adicionar à fila</span></button>'
    + '<button class="choice" data-m="like">'
    + icon(isLiked(s) ? 'heartFill' : 'heart') + '<span>'
    + (isLiked(s) ? 'Remover das curtidas' : 'Curtir')
    + '</span></button>'
    + '<button class="choice" data-m="playlist">' + icon('queue')
    + '<span>Adicionar a playlist</span></button>'
    + '<button class="choice" data-m="radio">' + icon('layers')
    + '<span>Rádio desta música</span></button>'
    + '<button class="choice" data-m="artist">' + icon('mic')
    + '<span>Ver artista</span></button>'
    + '<button class="choice" data-m="album">' + icon('note')
    + '<span>Ver álbum' + (s.album ? ': ' + esc(s.album) : '')
    + '</span></button>'
    + '<button class="choice" data-m="download">' + icon('download')
    + '<span>' + (downloadedEntry('music', s.id)
      ? 'Baixada' : 'Baixar para ouvir offline') + '</span></button>'
    + '</div>');
  document.querySelectorAll('#modal .choice').forEach(b => {
    b.onclick = () => {
      closeModal();
      const m = b.dataset.m;
      if (m === 'next') {
        queue.splice(queueAt + 1, 0, Object.assign({}, s,
          { manualQueue: true, contextQueue: false,
            queueReason: '' }));
        saveQueueState(); toast('Vai tocar a seguir.');
      } else if (m === 'queue') {
        queue.push(Object.assign({}, s,
          { manualQueue: true, contextQueue: false,
            queueReason: '' }));
        saveQueueState();
        toast('Adicionada à fila.');
      } else if (m === 'like') toggleLike(s);
      else if (m === 'playlist') addToPlaylistDialog(s);
      else if (m === 'radio') playQueue([s], 0, 'radio');
      else if (m === 'artist') openArtist(
        { name: R.cleanArtist(s.artist), id: s.artistId || '',
          image: songImage(s) });
      else if (m === 'album') openSongAlbum(s);
      else if (m === 'download') downloadSong(s);
    };
  });
}
function addToPlaylistDialog(s) {
  const pls = playlists();
  const names = Object.keys(pls);
  openModal('<h1 style="text-align:left;font-size:22px">'
    + 'Adicionar a playlist</h1><div class="choice-list">'
    + names.map(n => '<button class="choice" data-pl="'
      + esc(n) + '">' + icon('queue') + '<span>' + esc(n)
      + '<small>' + pls[n].length + ' músicas</small></span></button>')
      .join('')
    + '<button class="choice" data-pl="__new">' + icon('plus')
    + '<span>Nova playlist</span></button></div>');
  document.querySelectorAll('#modal .choice').forEach(b => {
    b.onclick = () => {
      const name = b.dataset.pl;
      closeModal();
      if (name === '__new') {
        promptModal('Nova playlist', 'Nome da playlist', n => {
          const all = playlists();
          all[n] = [window.LilData.songJson(s)];
          P.set('playlists', all);
          toast('Adicionada a ' + n + '.');
        });
        return;
      }
      const all = playlists();
      if (!all[name].some(x => x.id === s.id))
        all[name].push(window.LilData.songJson(s));
      P.set('playlists', all);
      toast('Adicionada a ' + name + '.');
    };
  });
}

/* Fila: autoplay parecido com o que esta tocando (radio do
   YouTube Music da semente) + conhecida em minoria so se
   for parecida de verdade, infinita, nunca volta ao inicio
   sozinha. Gosto geral nao entra: sem segunda semente e
   sem conhecida de outro estilo (igual Spotify). */
const sessionPlayed = [];
let queueBusy = false;
async function fillQueue() {
  if (musicFollowerFresh()) return; // lider enche a fila
  const cur = currentSong();
  if (!cur || queueBusy || queue.length - queueAt > 14) return;
  /* Semente efetiva: a ultima manual/contexto a frente (o
     autoplay continua de onde o album/playlist/manual
     acabar), senao a musica atual. */
  let seed = cur;
  for (let i = queueAt + 1; i < queue.length; i++)
    if (queue[i].manualQueue || queue[i].contextQueue)
      seed = queue[i];
  queueBusy = true;
  try {
    /* Radio do artista: a fila infinita so traz musica dele
       (busca filtrada pelo artista, sem radio parecida). */
    if (artistRadio) {
      const terms = [artistRadio.name,
        artistRadio.name + ' oficial',
        artistRadio.name + ' feat'];
      const pool = (await Promise.all(
        terms.map(t => musicSearch(t).catch(() => [])))).flat()
        .filter(s => artistMatch(s, artistRadio.name,
          artistRadio.id));
      const inQueue = new Set(queue.map(s => s.id));
      const titleSeen = new Set(queue.map(s => R.songTitleKey(s)));
      let added = 0;
      [false, true].forEach(allowPlayed => {
        pool.forEach(s => {
          if (added >= 20 || inQueue.has(s.id)
              || titleSeen.has(R.songTitleKey(s))
              || (!allowPlayed && sessionPlayed.includes(s.id)))
            return;
          inQueue.add(s.id);
          titleSeen.add(R.songTitleKey(s));
          queue.push(Object.assign({}, s,
            { manualQueue: false, contextQueue: false,
              queueReason: 'Mais de ' + artistRadio.name }));
          added++;
        });
      });
      if (added) { saveQueueState(); drawSidePanel(); }
      return;
    }
    const taste = activeTaste();
    let radio = [];
    try {
      radio = await window.lilhub.ytmRadio(seed.id, seed.artist);
    } catch (e) {}
    if (!radio.length) {
      const o = await getJson(INV + '/api/v1/videos/' + seed.id, 12000);
      radio = ((o && o.recommendedVideos) || [])
        .filter(v => v.videoId && v.lengthSeconds > 30
          && v.lengthSeconds < 900)
        .map(v => ({ id: v.videoId, title: v.title || '',
          artist: (v.author || '').replace(/ - Topic$/, ''),
          album: '', albumId: '', artistId: '',
          image: 'https://i.ytimg.com/vi/' + v.videoId
            + '/hqdefault.jpg', enc: '',
          duration: v.lengthSeconds || 0, source: 'yt' }));
    }
    /* Sem segunda semente do gosto geral: a fila continua
       no estilo da semente, nao mistura o que ele ouve em
       outro momento. */
    // Conhecida em minoria: curtidas/playlists/historico so
    // entram se parecidas de verdade com a semente (mesmo
    // album/artista, ou artista do radio dela). Gosto alto
    // sozinho nao basta; entre as que passam, ele so
    // desempata (preserveOrder sobre a forca do vinculo).
    const knownPool = likedSongs().concat(
      Object.values(playlists()).flat(), historySongs());
    const knownReason = new Map();
    const knownCandidates = [];
    knownPool.forEach(s => {
      if (!s || !s.id || s.id === seed.id
          || sessionPlayed.includes(s.id)
          || knownReason.has(s.id)) return;
      const reason = R.queueKnownReason(s, seed, radio);
      if (!reason) return;
      knownReason.set(s.id, reason);
      knownCandidates.push(s);
    });
    const reasonRank = s => {
      const r = knownReason.get(s.id) || '';
      return r.startsWith('Do mesmo') ? 0
        : r.startsWith('Mais de') ? 1 : 2;
    };
    knownCandidates.sort((a, b) => reasonRank(a) - reasonRank(b));
    const knownSeen = new Set();
    const known = R.rankSongs(knownCandidates, taste,
      { seen: knownSeen, limit: 8, preserveOrder: true,
        knownIds: new Set(likedSongs().map(s => s.id)) });
    const inQueue = new Set(queue.map(s => s.id));
    sessionPlayed.forEach(id => inQueue.add(id));
    /* Ordem do radio = similaridade: preserveOrder mantem,
       gosto/curtida so mexe poucas posicoes. */
    const rankedRadio = R.rankSongs(radio, taste,
      { seen: inQueue, limit: 30, preserveOrder: true,
        knownIds: new Set(likedSongs().map(s => s.id)) });
    const out = [];
    rankedRadio.forEach((s, i) => {
      out.push(s);
      if (i % 5 === 4) {
        const k = known.find(x => !inQueue.has(x.id)
          && !out.some(y => y.id === x.id));
        if (k) out.push(k);
      }
    });
    let added = 0, lastArtist = '', sameRun = 0;
    const titleSeen = new Set(queue.map(s => R.songTitleKey(s)));
    out.forEach(s => {
      if (queue.some(x => x.id === s.id)
          || sessionPlayed.includes(s.id)
          || titleSeen.has(R.songTitleKey(s))) return;
      if (R.scoreSong(taste, s) < -1.2 && !isLiked(s)) return;
      if (norm(s.artist) === lastArtist) {
        sameRun++;
        if (sameRun > 2) return;
      } else { lastArtist = norm(s.artist); sameRun = 1; }
      titleSeen.add(R.songTitleKey(s));
      /* Motivo honesto: conhecida traz o vinculo que a
         deixou entrar; do radio, mesmo album/artista ou
         parecida com a semente. Nada de "pelo seu gosto". */
      queue.push(Object.assign({}, s,
        { manualQueue: false, contextQueue: false,
          queueReason: knownReason.get(s.id)
            || R.queueKnownReason(s, seed, radio)
            || ('Parecida com ' + seed.title) }));
      added++;
    });
    if (added) { saveQueueState(); drawSidePanel(); }
  } finally { queueBusy = false; }
}
function saveQueueState() {
  const from = Math.max(0, queueAt - 5);
  const slice = queue.slice(from, from + 80)
    .map(s => window.LilData.songJson(s));
  const a = audio();
  const cur = currentSong();
  // Posicao so da faixa atual (v2.0.9): minuto guardado de outra
  // faixa ou currentTime da faixa anterior nao viram posicao
  // desta -- era a musica nova comecando no minuto da antiga.
  let posMs = 0;
  if (cur && loadedSongId === cur.id)
    posMs = Math.floor((a.currentTime || 0) * 1000);
  else if (cur && queueResumeSongId === cur.id)
    posMs = Math.floor((queueResumeSec || 0) * 1000);
  P.set('queue_state', slice);
  P.set('queue_index', queueAt - from);
  P.set('queue_pos', posMs, 'l');
  P.set('queue_song_id', cur ? cur.id : '');
  P.set('queue_updated_at', Date.now(), 'l');
  P.set('queue_shuffle', shuffleOn);
  P.set('queue_repeat', repeatMode);
  /* Mexeu na fila (adicionar, tirar, limpar, aleatorio,
     repetir, radio encheu): pre-carregamento reajusta. */
  if (typeof schedulePreload === 'function') schedulePreload();
}
function restoreQueueState() {
  const saved = P.getJson('queue_state', []);
  if (!saved.length || currentSong()) return;
  /* Proximas automaticas de outra sessao nao continuam (a
     fila errada ja salva nao segue tocando): ficam a atual,
     manuais, contexto e sem motivo; o autoplay novo enche
     parecido com a atual quando tocar. */
  queueAt = Math.max(0, Math.min(P.get('queue_index', 0),
    saved.length - 1));
  queue = R.pruneAutoplayQueue(saved, queueAt);
  shuffleOn = !!P.get('queue_shuffle', false);
  repeatMode = P.get('queue_repeat', 0);
  const s = currentSong();
  if (s && s.id === P.get('queue_song_id', '')) {
    queueResumeSec = (P.get('queue_pos', 0) || 0) / 1000;
    queueResumeSongId = s.id;
    showMusicBar(s);
  }
}
let queueResumeSec = 0;
let queueResumeSongId = '';
let loadedSongId = '';
function clearMusicResume() {
  queueResumeSec = 0; queueResumeSongId = '';
}
function setMusicResume(sec, songId) {
  queueResumeSec = Math.max(0, sec || 0);
  queueResumeSongId = songId || '';
}

/* ---------- musica sincronizada em tempo real ----------
   Mesma musica e mesmo minuto no PC, celular e TV, nos dois
   sentidos: documento pequeno da conta (state/music_now),
   lider publica play/pause/seek/troca na hora + heartbeat de
   8s; os outros consultam a cada 2,5s, extrapolam a posicao
   e corrigem deriva > 2,5s. Acao em qualquer aparelho vira
   lideranca. Fechar libera sem pausar os outros; abrir depois
   pega pausado no mesmo minuto. Filme tocando nao e
   interrompido. Igual ao Android (HubFeatures). */
let msLeader = '', msLastRemoteAt = 0, msLastPollAt = 0;
let msLastPublishAt = 0, msApplyingUntil = 0, msSeq = 0;
let msPolling = false, msPublishing = false, msPublishAgain = false;
let msPrevSongId = null, msPrevQueueSig = null, msPrevWant = false;
let msPrevPos = 0, msPrevPosAt = 0, msPublishedQueueSig = '';
let msPending = null, msFirstApply = true, msTimer = 0;
function msDeviceId() {
  let id = P.get('sync_device_id', '');
  if (!id) {
    id = 'pc-' + Math.random().toString(16).slice(2)
      + Date.now().toString(16);
    P.setQuiet('sync_device_id', id);
  }
  return id;
}
function musicLiveOn() {
  return window.Account.state().logged
    && P.get('fb_sync_auto', true)
    && P.get('sync_music_live', true);
}
function musicFollowerFresh() {
  return musicLiveOn() && msLeader && msLeader !== msDeviceId()
    && Date.now() - msLastRemoteAt < 20000;
}
function msQueueSig() {
  return queueAt + '|' + shuffleOn + '|' + repeatMode + '|'
    + queue.map(x => x.id).join('|');
}
function msUpcomingSig() {
  return shuffleOn + '|' + repeatMode + '|'
    + queue.slice(Math.max(0, queueAt)).map(x => x.id).join('|');
}
function msRemoteUpcomingSig(q) {
  if (!q || !Array.isArray(q.songs)) return '';
  return !!q.shuffle + '|' + (q.repeat || 0) + '|'
    + q.songs.slice(Math.max(0, q.index || 0))
      .map(x => x.id).join('|');
}
async function msPublish(released) {
  if (!musicLiveOn() || !currentSong()) return;
  if (msPublishing) { msPublishAgain = true; return; }
  const a = audio(), cur = currentSong();
  const sig = msQueueSig();
  const now = {
    v: 1, device: msDeviceId(), kind: 'pc',
    song: window.LilData.songJson(cur),
    posMs: Math.floor(((loadedSongId === cur.id
      ? a.currentTime : queueResumeSongId === cur.id
        ? queueResumeSec : 0) || 0) * 1000),
    durMs: Math.floor((a.duration || cur.duration || 0) * 1000),
    playing: musicWantPlay, released: !!released,
    profile: window.Profiles.active().id,
    updatedAt: Date.now(), seq: ++msSeq,
  };
  let queueJ = null;
  if (sig !== msPublishedQueueSig) {
    const from = Math.max(0, queueAt - 5);
    queueJ = {
      songs: queue.slice(from, from + 80)
        .map(x => window.LilData.songJson(x)),
      index: queueAt - from, shuffle: shuffleOn,
      repeat: repeatMode, at: Date.now(), device: msDeviceId(),
    };
  }
  msLeader = msDeviceId();
  msLastPublishAt = Date.now();
  msPublishing = true;
  let ok = false;
  try { ok = await window.lilhub.musicNowPut(now, queueJ); }
  catch (e) {}
  msPublishing = false;
  if (ok && queueJ) msPublishedQueueSig = sig;
  if (!ok) msLastPublishAt = Date.now() - 5000;
  if (msPublishAgain) { msPublishAgain = false; msPublish(false); }
}
async function msPoll() {
  if (msPolling || !musicLiveOn()) return;
  msPolling = true;
  msLastPollAt = Date.now();
  let r = null;
  try { r = await window.lilhub.musicNowGet(); } catch (e) {}
  msPolling = false;
  if (r && r.now) msApply(r.now, r.queue);
  else if (r && r.empty && currentSong() && musicWantPlay
      && !msLeader) msPublish(false);
}
function msVideoBusy() {
  const v = $('#video');
  return v && !$('#player').classList.contains('hidden')
    && !v.paused;
}
function msAdoptQueue(queueJ, song) {
  let list = (queueJ && Array.isArray(queueJ.songs))
    ? queueJ.songs.filter(x => x && x.id) : [];
  if (!list.length) list = [song];
  let idx = Math.max(0, Math.min((queueJ && queueJ.index) || 0,
    list.length - 1));
  if (list[idx].id !== song.id) {
    const found = list.findIndex(x => x.id === song.id);
    if (found >= 0) idx = found;
    else { list = [song]; idx = 0; }
  }
  queue = list; queueAt = idx;
  if (queueJ) {
    shuffleOn = !!queueJ.shuffle;
    repeatMode = queueJ.repeat || 0;
  }
  const from = Math.max(0, queueAt - 5);
  P.setQuiet('queue_state', queue.slice(from, from + 80)
    .map(x => window.LilData.songJson(x)));
  P.setQuiet('queue_index', queueAt - from);
  P.setQuiet('queue_song_id', song.id);
  P.setQuiet('queue_shuffle', shuffleOn);
  P.setQuiet('queue_repeat', repeatMode);
  if (typeof schedulePreload === 'function') schedulePreload();
}
function msApply(nowJ, queueJ) {
  try {
    const device = nowJ.device || '';
    const updatedAt = Number(nowJ.updatedAt) || 0;
    if (!device || !updatedAt) return;
    const now = Date.now();
    if (device === msDeviceId()) {
      msLeader = device;
      msLastRemoteAt = Math.max(msLastRemoteAt, updatedAt);
      msFirstApply = false;
      return;
    }
    if (updatedAt <= msLastRemoteAt && device === msLeader) return;
    const age = now - updatedAt;
    if (msFirstApply && age > 45000
        && (P.get('queue_updated_at', 0) || 0) > updatedAt) {
      msFirstApply = false;
      return;
    }
    msFirstApply = false;
    const song = nowJ.song;
    if (!song || !song.id) return;
    const playing = !!nowJ.playing;
    const released = !!nowJ.released;
    msLeader = device; msLastRemoteAt = updatedAt;
    const cur = currentSong();
    const same = !!(cur && cur.id === song.id);
    if (released && playing && same && musicWantPlay) {
      msPublish(false); // assume sem pausar
      return;
    }
    if (msVideoBusy()) { msPending = { nowJ, queueJ }; return; }
    const effPlaying = playing && !released && age <= 45000;
    let target = (Number(nowJ.posMs) || 0)
      + (effPlaying ? Math.max(0, age) : 0);
    const dur = Number(nowJ.durMs) || 0;
    if (dur > 0) target = Math.min(target, Math.max(0, dur - 1000));
    target = Math.max(0, target);
    const targetSec = target / 1000;
    msApplyingUntil = now + 1800;
    const a = audio();
    if (!same) {
      msAdoptQueue(queueJ, song);
      setMusicResume(targetSec, song.id);
      P.setQuiet('queue_pos', target, 'l');
      showMusicBar(currentSong());
      if (effPlaying) {
        playSong();
      } else {
        musicWantPlay = false;
        loadedSongId = '';
        audios().forEach(x => {
          x.pause(); x.removeAttribute('src'); x.load();
        });
        updateMusicUi();
      }
    } else {
      if (queueJ && msUpcomingSig() !== msRemoteUpcomingSig(queueJ))
        msAdoptQueue(queueJ, song);
      if (effPlaying) {
        if (!musicWantPlay) {
          musicWantPlay = true;
          if (!a.src) { setMusicResume(targetSec, song.id); playSong(); }
          else {
            a.play().catch(() => {});
            if (a.readyState >= 2
                && Math.abs(a.currentTime - targetSec) > 2.5)
              a.currentTime = targetSec;
          }
        } else if (a.readyState >= 2 && !crossfading
            && Math.abs(a.currentTime - targetSec) > 2.5) {
          a.currentTime = targetSec;
        }
      } else {
        musicWantPlay = false;
        audios().forEach(x => x.pause());
        if (a.src && Math.abs(a.currentTime - targetSec) > 1.5)
          a.currentTime = targetSec;
        setMusicResume(targetSec, song.id);
        P.setQuiet('queue_pos', target, 'l');
      }
      showMusicBar(currentSong());
      updateMusicUi();
    }
    drawSidePanel();
    if (!$('#nowplaying').classList.contains('hidden'))
      drawNowPlaying();
    msPrevSongId = song.id; msPrevWant = effPlaying;
    msPrevPos = target; msPrevPosAt = now;
    msPrevQueueSig = msQueueSig();
  } catch (e) {}
}
function msTick() {
  if (!musicLiveOn()) return;
  const now = Date.now();
  if (msPending && !msVideoBusy()) {
    const p = msPending; msPending = null;
    msApply(p.nowJ, p.queueJ);
  }
  if (now - msLastPollAt >= 2500) msPoll();
  const cur = currentSong();
  if (!cur) { msPrevSongId = null; msPrevQueueSig = null; return; }
  const a = audio();
  const want = musicWantPlay;
  const pos = Math.floor(((loadedSongId === cur.id
    ? a.currentTime : queueResumeSongId === cur.id
      ? queueResumeSec : 0) || 0) * 1000);
  const sig = msQueueSig();
  let changed = false;
  if (msPrevSongId !== null
      && (cur.id !== msPrevSongId || want !== msPrevWant))
    changed = true;
  if (!changed && msPrevSongId !== null
      && cur.id === msPrevSongId && want === msPrevWant
      && a.readyState >= 2 && !crossfading) {
    const expected = msPrevPos + (msPrevWant ? now - msPrevPosAt : 0);
    if (Math.abs(pos - expected) > 3500) changed = true;
  }
  const queueChanged = msPrevQueueSig !== null
    && sig !== msPrevQueueSig;
  msPrevSongId = cur.id; msPrevWant = want;
  msPrevPos = pos; msPrevPosAt = now; msPrevQueueSig = sig;
  if ((changed || queueChanged) && now > msApplyingUntil) {
    msPublish(false);
    return;
  }
  if (want && msLeader === msDeviceId()
      && now - msLastPublishAt >= 8000) {
    msPublish(false);
    return;
  }
  if (want && msLeader && msLeader !== msDeviceId()
      && msLastRemoteAt > 0 && now - msLastRemoteAt > 20000)
    msPublish(false);
}
function msStart() {
  if (msTimer) return;
  msTimer = setInterval(msTick, 1000);
  msPoll();
}

/* Modos da fila (igual Spotify): 'radio'/'artist' = so a
   musica clicada entra, o resto e autoplay parecido com ela;
   'context'/'ordered' = a lista inteira e o contexto
   (album/playlist/busca/top do artista), marcada com
   contextQueue pra sobreviver a restauracao e virar a
   semente do autoplay quando o contexto acabar. */
function playQueue(songs, at, mode) {
  const list = (songs || []).filter(s => s && s.id);
  if (!list.length) return;
  queueMode = mode || 'radio';
  if (queueMode === 'context' || queueMode === 'ordered') {
    queue = list.map(s => Object.assign({}, s,
      { contextQueue: true, manualQueue: !!s.manualQueue,
        queueReason: '' }));
    queueAt = Math.max(0, Math.min(Number(at) || 0,
      queue.length - 1));
  } else {
    const clicked = list[Math.max(0, Math.min(Number(at) || 0,
      list.length - 1))];
    queue = [Object.assign({}, clicked,
      { contextQueue: false, manualQueue: !!clicked.manualQueue,
        queueReason: '' })];
    queueAt = 0;
  }
  if (queueMode !== 'artist') artistRadio = null;
  npSideWanted = true;
  // Clicou numa musica: do comeco, sem minuto guardado.
  playSong({ fresh: true });
}
const proxyUrl = cand => 'lhmedia://s/?u='
  + encodeURIComponent(cand.url)
  + (cand.ua ? '&ua=' + encodeURIComponent(cand.ua) : '');
let resolveCache = {};
const resolveJobs = new Map(), resolveTimers = new Map();
function resolveSong(s, fresh) {
  if (!s || !s.id)
    return Promise.resolve({ audio: [], video: [] });
  if (!fresh && resolveCache[s.id])
    return Promise.resolve(resolveCache[s.id]);
  const running = resolveJobs.get(s.id);
  if (running) {
    // fresh espera o atual terminar e resolve de novo do zero
    return fresh ? running.then(() => resolveSong(s, true))
      : running;
  }
  const job = (async () => {
    const dl = downloadedEntry('music', s.id);
    let res = await window.lilhub.ytmResolve(s.id)
      .catch(() => null);
    if (!res || !Array.isArray(res.audio))
      res = { audio: [], video: [] };
    if (!Array.isArray(res.video)) res.video = [];
    if (dl) res.audio.unshift({ url: dl.url, label: 'offline',
      direct: true });
    if (res.audio.length) {
      resolveCache[s.id] = res;
      clearTimeout(resolveTimers.get(s.id));
      resolveTimers.set(s.id, setTimeout(() => {
        delete resolveCache[s.id];
        resolveTimers.delete(s.id);
      }, 30 * 60 * 1000));
    }
    return res;
  })().finally(() => {
    if (resolveJobs.get(s.id) === job) resolveJobs.delete(s.id);
  });
  resolveJobs.set(s.id, job);
  return job;
}
/* Pre-carregamento das proximas (igual Android): enquanto
   uma toca, as 3 seguintes ja resolvem a fonte em segundo
   plano, uma de cada vez pra nao comer rede, e a proxima
   imediata ja carrega o comeco do audio no elemento ocioso.
   Mexeu na fila, reajusta sozinho e cancela quem saiu:
   assinatura das proximas muda, o trabalho velho para e o
   audio pre-carregado errado e descartado. */
let shuffleNextAt = -1;
function upcomingIndexes() {
  if (!queue.length || queueAt < 0 || repeatMode === 2)
    return [];
  if (shuffleOn && queue.length > 2) {
    if (shuffleNextAt < 0 || shuffleNextAt >= queue.length
        || shuffleNextAt === queueAt) {
      do {
        shuffleNextAt = Math.floor(Math.random() * queue.length);
      } while (shuffleNextAt === queueAt);
    }
    return [shuffleNextAt];
  }
  shuffleNextAt = -1;
  const out = [];
  for (let i = 1; i <= 3; i++) {
    let at = queueAt + i;
    if (at >= queue.length) {
      if (repeatMode !== 1) break;
      at = at % queue.length;
      if (at === queueAt) break;
    }
    out.push(at);
  }
  return out;
}
const preloadSig = () => {
  const cur = currentSong();
  return (cur ? cur.id : '') + '|' + shuffleOn + '|'
    + repeatMode + '|' + upcomingIndexes()
      .map(i => queue[i] && queue[i].id).join('|');
};
let preloadTimer = 0, preloadDoneSig = '', preloadRunSig = '';
function schedulePreload() {
  cancelStalePreload();
  clearTimeout(preloadTimer);
  preloadTimer = setTimeout(runPreload, 400);
}
async function runPreload() {
  const sig = preloadSig();
  if (!sig || sig === preloadDoneSig || sig === preloadRunSig)
    return;
  const idxs = upcomingIndexes();
  if (!idxs.length) { preloadDoneSig = sig; return; }
  preloadRunSig = sig;
  try {
    for (let n = 0; n < idxs.length; n++) {
      if (preloadSig() !== sig) return; // fila mudou: cancela
      const song = queue[idxs[n]];
      if (!song) continue;
      const res = await resolveSong(song).catch(() => null);
      if (preloadSig() !== sig) return;
      if (n === 0 && res && res.audio && res.audio[0]
          && !crossfading && musicWantPlay)
        preloadAudioStart(song, res.audio[0]);
    }
    if (preloadSig() === sig) preloadDoneSig = sig;
  } finally {
    if (preloadRunSig === sig) preloadRunSig = '';
    /* Se a fila mudou no meio, agenda pras novas proximas. */
    if (preloadSig() !== preloadDoneSig) schedulePreload();
  }
}
function preloadAudioStart(song, cand) {
  const b = otherAudio();
  if (!b.paused || crossfading) return;
  if (b.dataset.preloadedFor === song.id && b.src) return;
  b.onerror = null;
  b.preload = 'auto';
  b.dataset.preloadedFor = song.id;
  b.src = cand.direct ? cand.url : proxyUrl(cand);
  b.load();
}
function cancelStalePreload() {
  if (crossfading) return;
  const b = otherAudio();
  const idxs = upcomingIndexes();
  const next = idxs.length ? queue[idxs[0]] : null;
  if (b.dataset.preloadedFor
      && (!next || b.dataset.preloadedFor !== next.id)
      && b.paused) {
    delete b.dataset.preloadedFor;
    b.removeAttribute('src');
    b.load();
  }
}
function prefetchNextSong() { schedulePreload(); }
function maybePrepareNext() {
  const a = audio(), s = currentSong();
  if (!s || a.paused || crossfading) return;
  cancelStalePreload();
  schedulePreload();
}
let playGen = 0;
async function playSong(opts) {
  opts = opts || {};
  const s = currentSong();
  if (!s) return;
  if (opts.fresh) clearMusicResume();
  else if (queueResumeSongId !== s.id) clearMusicResume();
  musicWantPlay = true;
  const gen = ++playGen;
  crossfadeGen++;
  crossfading = false;
  setGain(0, 1); setGain(1, 1);
  clipMode = false; clipUrl = '';
  if (clipPref) detectClip(s).then(had => {
    if (had && clipPref && currentSong() === s) setClipMode(true);
    else if (!$('#nowplaying').classList.contains('hidden'))
      drawNowPlaying();
  });
  showMusicBar(s);
  addHistory(s);
  recordSongTaste(s, 0.5, 'play');
  if (!sessionPlayed.includes(s.id)) sessionPlayed.unshift(s.id);
  sessionPlayed.length = Math.min(sessionPlayed.length, 60);
  fetchLyrics(s);
  detectClip(s);
  /* Se a proxima ja estava pre-carregada no elemento ocioso,
     toca nele (sem baixar o comeco de novo). */
  const preloaded = !opts.intoOther
    && otherAudio().dataset.preloadedFor === s.id
    && otherAudio().src && otherAudio().paused;
  const a = (opts.intoOther || preloaded) ? otherAudio() : audio();
  if (opts.intoOther || preloaded) activeAudio = 1 - activeAudio;
  delete a.dataset.preloadedFor;
  let res = await resolveSong(s);
  if (gen !== playGen) return;
  let tried = 0, freshTried = false, candSeq = 0;
  const tryCand = async () => {
    if (gen !== playGen) return;
    const cand = res.audio[tried++];
    if (!cand) {
      // Todas falharam: re-resolve do zero uma vez (URL vencida/
      // fonte intermitente) antes de pular a musica.
      if (!freshTried) {
        freshTried = true;
        delete resolveCache[s.id];
        res = await resolveSong(s, true).catch(() => res);
        if (gen !== playGen) return;
        tried = 0;
        if (res.audio.length) { tryCand(); return; }
      }
      toast('Não tocou agora, pulando…');
      setTimeout(() => { if (gen === playGen) nextSong(true); },
        500);
      return;
    }
    const mySeq = ++candSeq;
    let advanced = false;
    const fail = () => {
      // onerror + play() rejeitado disparam juntos: avancar uma
      // vez so (antes pulava o candidato bom seguinte).
      if (advanced || gen !== playGen || mySeq !== candSeq) return;
      advanced = true;
      dropMeta();
      tryCand();
    };
    loadedSongId = s.id;
    const candUrl = cand.direct ? cand.url : proxyUrl(cand);
    if (a.src !== candUrl) a.src = candUrl;
    a.volume = volumeLevel;
    const onMeta = () => {
      a.removeEventListener('loadedmetadata', onMeta);
      if (queueResumeSongId === s.id && queueResumeSec > 0.7
          && a.duration > queueResumeSec + 2)
        a.currentTime = queueResumeSec;
      clearMusicResume();
    };
    a.addEventListener('loadedmetadata', onMeta);
    const dropMeta = () => a.removeEventListener(
      'loadedmetadata', onMeta);
    // Watchdog: fonte que nao comeca em 12s cai pra proxima.
    setTimeout(() => {
      if (gen === playGen && mySeq === candSeq && !advanced
          && a.paused && a.currentTime < 0.5
          && a.readyState < 3) fail();
    }, 12000);
    a.onerror = fail;
    a.play().then(() => {
      dropMeta();
      if (gen === playGen && mySeq === candSeq) {
        advanced = true; // tocando: erro tardio nao troca a fonte
        a.onerror = () => {
          // Cortou no meio (fonte morreu): tenta a proxima
          // retomando na posicao, sem recomecar a musica.
          if (gen !== playGen || a.currentTime < 3) return;
          setMusicResume(a.currentTime, s.id);
          advanced = false;
          fail();
        };
        prefetchNextSong();
      }
    }).catch(fail);
  };
  tryCand();
  saveQueueState();
  fillQueue();
  updateMusicUi();
  drawSidePanel();
  if (!$('#nowplaying').classList.contains('hidden'))
    drawNowPlaying();
}
function showMusicBar(s) {
  $('#musicbar').classList.remove('hidden');
  $('#mb-cover').src = songImage(s);
  $('#mb-title').textContent = s.title;
  $('#mb-artist').textContent = s.artist;
  $('#mb-dur').textContent = fmtT(s.duration || s.dur);
}
let volumeLevel = 0.9;
function pauseMusic() {
  musicWantPlay = false;
  audios().forEach(a => a.pause());
  updateMusicUi();
}
function toggleMusicPlay() {
  const a = audio();
  if (!currentSong()) return;
  ensureEq();
  if (a.paused) {
    musicWantPlay = true;
    if (!a.src) playSong();
    else a.play().catch(() => {});
  } else { musicWantPlay = false; a.pause(); }
  updateMusicUi();
}
async function nextSong(auto) {
  if (sleepEndOfTrack && auto) { sleepFire(); return; }
  const cur = currentSong();
  if (!auto && cur && audio().currentTime > 3
      && audio().currentTime < 30)
    recordSongTaste(cur, -0.5, 'skip');
  if (auto && cur) recordSongTaste(cur, 1, 'complete');
  if (repeatMode === 2 && auto) {
    audio().currentTime = 0;
    audio().play().catch(() => {});
    return;
  }
  let at = queueAt + 1;
  if (shuffleOn && queue.length > 2) {
    const up = upcomingIndexes();
    at = up.length ? up[0] : at;
    shuffleNextAt = -1;
  }
  if (onlyClips) {
    for (let i = at; i < Math.min(queue.length, at + 12); i++) {
      if (await hasClip(queue[i])) { at = i; break; }
    }
  }
  if (at >= queue.length) {
    await fillQueue();
    if (queueAt + 1 >= queue.length) {
      if (repeatMode === 1) at = 0;
      else { pauseMusic(); return; }
    } else at = queueAt + 1;
  }
  queueAt = at;
  playSong({ fresh: true });
  if (onlyClips) setTimeout(() => setClipMode(true), 600);
}
function prevSong() {
  const a = audio();
  if (a.currentTime > 4) { a.currentTime = 0; return; }
  if (queueAt > 0) { queueAt--; playSong({ fresh: true }); }
}
function updateMusicUi() {
  const s = currentSong();
  const a = audio();
  $('#mb-play').innerHTML = icon(a.paused ? 'play' : 'pause');
  $('#mb-like').innerHTML = icon(s && isLiked(s)
    ? 'heartFill' : 'heart');
  $('#mb-like').classList.toggle('on', !!(s && isLiked(s)));
  const sideBtn = $('#mb-side');
  if (sideBtn) sideBtn.classList.toggle('on', npSideWanted && !!s);
  document.querySelectorAll('.song[data-song-id], '
    + '.mcard[data-song-id]').forEach(row => {
    const isCur = !!(s && row.dataset.songId === s.id);
    row.classList.toggle('playing', isCur);
    row.classList.toggle('paused', isCur && a.paused);
    const pb = row.querySelector('.mplay');
    if (pb) pb.innerHTML = icon(isCur && !a.paused
      ? 'pause' : 'play');
  });
  const npPlay = $('#np-play');
  if (npPlay) npPlay.innerHTML = icon(a.paused ? 'play' : 'pause');
  if (npSideWanted) {
    const like = $('#side-like');
    if (s && like) {
      like.classList.toggle('on', isLiked(s));
      like.innerHTML = icon(isLiked(s) ? 'heartFill' : 'heart')
        + (isLiked(s) ? 'Curtida' : 'Curtir');
    }
  }
}

/* ---------- letra karaoke (LRCLIB, igual Android) ---------- */
let lyricLines = [], lyricTimes = [], plainLines = [], lyricFor = '';
function cleanTrackTitle(t) {
  return String(t || '')
    .replace(/\([^)]*(official|video|audio|lyrics|visualizer)[^)]*\)/gi, '')
    .replace(/\[[^\]]*\]/g, '').trim();
}
async function fetchLyrics(s) {
  lyricLines = []; lyricTimes = []; plainLines = [];
  lyricFor = s.id;
  const artist = String(s.artist || '').split(',')[0].trim();
  const title = cleanTrackTitle(s.title);
  const parse = synced => {
    (synced || '').split('\n').forEach(line => {
      const m = line.match(/\[(\d+):(\d+)(?:\.(\d+))?\]\s*(.*)/);
      if (!m) return;
      const t = Number(m[1]) * 60 + Number(m[2])
        + (m[3] ? Number((m[3] + '00').slice(0, 3)) / 1000 : 0);
      lyricTimes.push(t);
      lyricLines.push(m[4].trim());
    });
  };
  let o = await getJson('https://lrclib.net/api/get?artist_name='
    + encodeURIComponent(artist) + '&track_name='
    + encodeURIComponent(title)
    + (s.album ? '&album_name=' + encodeURIComponent(s.album) : ''),
    10000);
  if (lyricFor !== s.id) return;
  if (o && o.syncedLyrics) parse(o.syncedLyrics);
  if (!lyricLines.length) {
    const arr = await getJson('https://lrclib.net/api/search'
      + '?artist_name=' + encodeURIComponent(artist)
      + '&track_name=' + encodeURIComponent(title), 10000);
    if (lyricFor !== s.id) return;
    let best = null, bestDiff = Infinity;
    (Array.isArray(arr) ? arr : []).forEach(x => {
      if (!x.syncedLyrics) return;
      const d = Math.abs((x.duration || 0) - (s.duration || 0));
      if (d < bestDiff) { bestDiff = d; best = x; }
    });
    if (best) parse(best.syncedLyrics);
    else if (o && o.plainLyrics)
      plainLines = o.plainLyrics.split('\n')
        .map(x => x.trim()).filter(Boolean);
  }
  drawSidePanel();
  if (!$('#nowplaying').classList.contains('hidden'))
    drawNowPlaying();
}
function karaokeHtml(pos) {
  if (!P.get('set_karaoke', true)) return '';
  if (!lyricLines.length) {
    if (plainLines.length)
      return '<div id="lyr-prev"></div><div id="lyr-now">'
        + esc(plainLines[0]) + '</div><div id="lyr-next">'
        + esc(plainLines[1] || '') + '</div>';
    return '<div id="lyr-prev"></div><div id="lyr-now" '
      + 'style="font-size:22px;color:var(--mut)">Letra não encontrada'
      + '</div><div id="lyr-next">para esta música</div>';
  }
  let i = -1;
  for (let k = 0; k < lyricTimes.length; k++)
    if (pos >= lyricTimes[k]) i = k;
  const cur = i >= 0 ? lyricLines[i] : '';
  const start = i >= 0 ? lyricTimes[i] : 0;
  const end = i + 1 < lyricTimes.length ? lyricTimes[i + 1]
    : start + 4;
  const frac = Math.max(0, Math.min(1,
    (pos - start) / Math.max(0.5, end - start)));
  const cut = Math.floor(cur.length * frac);
  return '<div id="lyr-prev">' + esc(i > 0 ? lyricLines[i - 1] : '')
    + '</div><div id="lyr-now">'
    + (cur ? '<span class="sung">' + esc(cur.slice(0, cut))
      + '</span>' + esc(cur.slice(cut)) : icon('note'))
    + '</div><div id="lyr-next">'
    + esc(lyricLines[i + 1] || '')
    + (lyricLines[i + 2] ? '<br>' + esc(lyricLines[i + 2]) : '')
    + '</div>';
}

/* ---------- videoclipe / So Clipe ---------- */
const clipCache = {};
const clipCands = {};
/* Qualidade do videoclipe (mesma preferencia do Android,
   sincronizada): 0 automatica, 1=720p, 2=480p, 3=360p,
   4=1080p, 5=maxima. No PC a fonte entrega o clipe com
   som junto (ate 720p); escolhe a maior ate o alvo, ou a
   mais perto, e o selo mostra a real. */
const CLIP_Q_NAMES = ['Automática', '720p', '480p', '360p',
  '1080p', 'Máxima'];
function clipQualityPrefPc() {
  return Math.max(0, Math.min(5,
    Number(P.get('set_clip_quality', 0)) || 0));
}
function clipCandHeight(c) {
  if (!c) return 0;
  if (c.height) return c.height;
  if (/\/22$/.test(c.label || '')) return 720;
  if (/\/18$/.test(c.label || '')) return 360;
  return 0;
}
function pickClipCand(cands) {
  const list = (cands || []).filter(c => c && c.url);
  if (!list.length) return '';
  const qp = clipQualityPrefPc();
  const target = qp === 5 ? Infinity : qp === 4 ? 1080
    : qp === 1 ? 720 : qp === 2 ? 480 : qp === 3 ? 360 : 720;
  const sorted = list.slice().sort((a, b) =>
    (clipCandHeight(b) - clipCandHeight(a))
    || ((a.label || '').startsWith('invidious') ? 1 : 0)
    - ((b.label || '').startsWith('invidious') ? 1 : 0));
  return sorted.find(c => clipCandHeight(c) <= target)
    || sorted[sorted.length - 1];
}
function looksAudioOnly(s) {
  const t = norm(s.title + ' ' + s.artist);
  return /(official audio|audio oficial|lyric|letra|topic|visualizer)/
    .test(t);
}
const clipJobs = new Map();
function hasClip(s) {
  if (!s) return Promise.resolve(false);
  if (s.id in clipCache) return Promise.resolve(!!clipCache[s.id]);
  if (clipJobs.has(s.id)) return clipJobs.get(s.id);
  const job = (async () => {
    if (looksAudioOnly(s)) { clipCache[s.id] = ''; return false; }
    const res = await resolveSong(s);
    clipCands[s.id] = res.video || [];
    const v = pickClipCand(res.video);
    clipCache[s.id] = v ? v : '';
    return !!v;
  })().finally(() => {
    if (clipJobs.get(s.id) === job) clipJobs.delete(s.id);
  });
  clipJobs.set(s.id, job);
  return job;
}
async function detectClip(s) {
  const had = await hasClip(s);
  if (currentSong() === s
      && !$('#nowplaying').classList.contains('hidden'))
    drawNowPlaying();
  return had;
}
async function setClipMode(on) {
  const s = currentSong();
  if (!s) return;
  if (!on) {
    clipPref = false;
    clipMode = false;
    const clip = $('#np-clip');
    if (clip) { clip.pause(); clip.remove(); }
    drawNowPlaying();
    return;
  }
  clipPref = true;
  if (!(await hasClip(s))) {
    toast('Sem videoclipe nesta. A próxima que tiver volta '
      + 'pro clipe sozinha.');
    drawNowPlaying();
    return;
  }
  clipMode = true;
  drawNowPlaying();
  const cand = clipCache[s.id];
  const np = $('#nowplaying');
  let clip = $('#np-clip');
  if (!clip) {
    clip = document.createElement('video');
    clip.id = 'np-clip';
    np.insertBefore(clip, np.firstChild.nextSibling);
  }
  const a = audio();
  clip.src = cand.direct ? cand.url : proxyUrl(cand);
  clip.muted = true;
  clip.currentTime = a.currentTime || 0;
  clip.play().catch(() => {});
  clip.onended = () => nextSong(true);
}

/* ---------- equalizador + crossfade (WebAudio) ---------- */
let actx = null, eqFilters = [], gainNodes = [];
const EQ_PRESETS = ['Normal', 'Grave forte', 'Voz', 'Agudo',
  'Rock', 'Pop', 'Eletrônica', 'Personalizado'];
const EQ_CURVES = [
  [0, 0, 0, 0, 0], [1, 0.75, 0.1, 0, 0.15],
  [-0.35, -0.1, 0.7, 0.85, 0.25], [-0.2, -0.25, 0, 0.65, 1],
  [0.75, 0.35, -0.25, 0.45, 0.85], [0.45, 0.65, 0.15, 0.55, 0.65],
  [0.9, 0.45, -0.35, 0.35, 0.9], [0, 0, 0, 0, 0]];
const EQ_FREQS = [60, 230, 910, 3600, 14000];
function ensureEq() {
  if (actx) { if (actx.state === 'suspended') actx.resume(); return; }
  try {
    actx = new (window.AudioContext || window.webkitAudioContext)();
    eqFilters = EQ_FREQS.map((f, i) => {
      const b = actx.createBiquadFilter();
      b.type = i === 0 ? 'lowshelf'
        : i === EQ_FREQS.length - 1 ? 'highshelf' : 'peaking';
      b.frequency.value = f;
      b.Q.value = 1;
      return b;
    });
    let head = eqFilters[0];
    for (let i = 1; i < eqFilters.length; i++) {
      eqFilters[i - 1].connect(eqFilters[i]);
    }
    eqFilters[eqFilters.length - 1].connect(actx.destination);
    gainNodes = audios().map(a => {
      const src = actx.createMediaElementSource(a);
      const g = actx.createGain();
      src.connect(g);
      g.connect(head);
      return g;
    });
    applyEq();
  } catch (e) { actx = null; }
}
function applyEq() {
  if (!actx) return;
  const preset = Math.min(EQ_PRESETS.length - 1,
    Math.max(0, P.get('set_eq_preset', 0)));
  eqFilters.forEach((f, i) => {
    const level = preset === EQ_PRESETS.length - 1
      ? (P.get('eq_custom_' + i, 0) / 100)
      : EQ_CURVES[preset][i];
    f.gain.value = level * 12;
  });
}
function setGain(which, value) {
  if (gainNodes[which]) gainNodes[which].gain.value = value;
  else audios()[which].volume = volumeLevel * value;
}
async function maybeCrossfade() {
  const secs = P.get('set_crossfade_sec', 5);
  const a = audio(), s = currentSong();
  if (!secs || crossfading || !s || a.paused || !a.duration
      || clipMode || onlyClips || repeatMode === 2
      || sleepEndOfTrack) return;
  const left = a.duration - a.currentTime;
  if (left > secs || left <= 0.4) return;
  let up = upcomingIndexes();
  if (!up.length) {
    await fillQueue();
    up = upcomingIndexes();
    if (!up.length) return;
  }
  const at = up[0];
  shuffleNextAt = -1;
  crossfading = true;
  const cfGen = ++crossfadeGen;
  clearMusicResume();
  fadeNextAt = at;
  ensureEq();
  const from = activeAudio;
  queueAt = at;
  const next = currentSong();
  showMusicBar(next);
  addHistory(next);
  fetchLyrics(next);
  detectClip(next);
  const res = await resolveSong(next);
  if (cfGen !== crossfadeGen || !crossfading) return;
  const b = otherAudio();
  let tried = 0, candSeq = 0;
  const startNext = () => {
    const cand = res.audio[tried++];
    if (!cand) { crossfading = false; return; }
    const mySeq = ++candSeq;
    let advanced = false;
    const failNext = () => {
      if (advanced || mySeq !== candSeq) return;
      advanced = true;
      startNext();
    };
    b.onerror = failNext;
    loadedSongId = next.id;
    const candUrl = cand.direct ? cand.url : proxyUrl(cand);
    if (b.src !== candUrl) b.src = candUrl;
    delete b.dataset.preloadedFor;
    b.volume = volumeLevel;
    setGain(1 - from, 0);
    b.play().then(() => {
      if (cfGen !== crossfadeGen) return;
      const t0 = performance.now();
      const step = () => {
        const f = Math.min(1, (performance.now() - t0)
          / (secs * 1000));
        setGain(from, 1 - f);
        setGain(1 - from, f);
        if (f < 1 && crossfading) requestAnimationFrame(step);
        else {
          audios()[from].pause();
          setGain(from, 1);
          activeAudio = 1 - from;
          crossfading = false;
          saveQueueState();
          fillQueue();
          updateMusicUi();
          if (!$('#nowplaying').classList.contains('hidden'))
            drawNowPlaying();
        }
      };
      step();
    }).catch(failNext);
  };
  startNext();
}

/* ---------- sleep timer ---------- */
function sleepLabel() {
  if (sleepEndOfTrack) return 'Dormir: fim da música';
  if (!sleepAtMs) return 'Dormir';
  const left = Math.max(0, sleepAtMs - Date.now());
  return 'Dormir: ' + fmtT(left / 1000);
}
function setSleep(minutes) {
  if (minutes === -1) {
    sleepEndOfTrack = true; sleepAtMs = 0;
    toast('Sleep timer: para no fim desta música.');
  } else if (!minutes) {
    sleepEndOfTrack = false; sleepAtMs = 0;
    toast('Sleep timer desligado.');
  } else {
    sleepEndOfTrack = false;
    sleepAtMs = Date.now() + minutes * 60000;
    toast('Sleep timer: para em ' + minutes + ' min.');
  }
  if (!$('#nowplaying').classList.contains('hidden'))
    drawNowPlaying();
}
function sleepFire() {
  sleepAtMs = 0; sleepEndOfTrack = false;
  pauseMusic();
  const v = $('#video');
  if (!v.paused) v.pause();
  toast('Sleep timer: reprodução pausada. Boa noite');
}
function sleepTick() {
  if (!sleepAtMs) return;
  const left = sleepAtMs - Date.now();
  if (left <= 0) { sleepFire(); return; }
  if (left < 30000) {
    const f = Math.max(0, left / 30000);
    setGain(activeAudio, f);
  }
  const btn = $('#np-sleep');
  if (btn) btn.innerHTML = icon('moon') + esc(sleepLabel());
}

/* ---------- modais ---------- */
function openModal(html, wide) {
  const m = $('#modal');
  m.innerHTML = '<div class="modal-card' + (wide ? ' wide' : '')
    + '">' + html + '</div>';
  m.classList.remove('hidden');
  m.querySelectorAll('.js-close-modal').forEach(b =>
    b.addEventListener('click', closeModal));
}
function closeModal() {
  // Portao de login nao fecha sem sessao (conta ou convidado):
  // clicar fora, Esc ou qualquer codigo nao derruba a tela.
  if (typeof loginGateActive !== 'undefined' && loginGateActive
      && loginRequired()) return;
  const m = $('#modal');
  m.classList.add('hidden');
  m.innerHTML = '';
}
function promptModal(title, placeholder, cb) {
  openModal('<h1 style="text-align:left;font-size:22px">' + esc(title)
    + '</h1><label>' + esc(placeholder) + '</label>'
    + '<input type="text" id="pm-input" placeholder="'
    + esc(placeholder) + '">'
    + '<button class="btn green" id="pm-ok">Salvar</button>'
    + '<button class="link" id="pm-cancel">Cancelar</button>');
  const input = $('#pm-input');
  input.focus();
  const done = () => {
    const v = input.value.trim();
    if (!v) { input.focus(); return; }
    closeModal(); cb(v);
  };
  $('#pm-ok').onclick = done;
  $('#pm-cancel').onclick = closeModal;
  input.onkeydown = e => { if (e.key === 'Enter') done(); };
}
function confirmModal(title, text, label, cb) {
  openModal('<h1 style="text-align:left;font-size:22px">' + esc(title)
    + '</h1><p class="sub" style="text-align:left">' + esc(text)
    + '</p><button class="btn green" id="cf-ok">' + esc(label)
    + '</button><button class="link" id="cf-cancel">Voltar</button>');
  $('#cf-ok').onclick = () => { closeModal(); cb(); };
  $('#cf-cancel').onclick = closeModal;
}

/* ---------- perfil + conta (sidebar) ---------- */
/* Foto do perfil sincronizada: "preset:goat" (foto pronta do
   app, pasta avatars/) ou data URI jpeg (foto da pessoa).
   Sem foto, inicial colorida como antes. */
const AVATAR_PRESETS = ['goat', 'astro', 'robot', 'cat',
  'samurai', 'lion'];
function avatarSrc(p) {
  const a = String((p && p.avatar) || '');
  if (a.startsWith('preset:')) {
    const n = a.slice(7);
    return AVATAR_PRESETS.includes(n)
      ? 'avatars/preset-' + n + '.jpg' : '';
  }
  return a.startsWith('data:image/') ? a : '';
}
const avatarHtml = p => {
  const src = avatarSrc(p);
  return '<span class="avatar" style="background:'
    + window.Profiles.COLORS[p.color % window.Profiles.COLORS.length]
    + '">' + (src ? '<img src="' + esc(src) + '" alt="">'
      : esc((p.name || '?').trim().charAt(0).toUpperCase()))
    + '</span>';
};
function drawProfileChip() {
  const p = window.Profiles.active();
  $('#profile-chip').innerHTML = avatarHtml(p)
    + '<span><span class="pn">' + esc(p.name) + '</span><br>'
    + '<span class="ps">Trocar de perfil</span></span>';
}
function drawAccountChip(account, phase) {
  const chip = $('#account-chip'), st = $('#sync-state');
  if (!account || !account.configured) {
    chip.innerHTML = '<span class="dot"></span>Conta indisponível '
      + 'nesta cópia';
    st.textContent = '';
    return;
  }
  if (!account.logged && typeof guestActive === 'function'
      && guestActive()) {
    chip.innerHTML = '<span class="dot on"></span>'
      + 'Convidado neste PC';
    st.textContent = 'Entre pra sincronizar';
    return;
  }
  if (account.logged) {
    chip.innerHTML = '<span class="dot on"></span>' + esc(account.email);
    st.className = phase === 'ok' ? 'ok' : '';
    st.textContent = phase === 'syncing' ? 'Atualizando…'
      : phase === 'error' ? 'Não atualizou agora' : '';
  } else {
    chip.innerHTML = '<span class="dot"></span>Entrar na sua conta';
    st.className = '';
    st.textContent = 'Entre pra sincronizar com celular e projetor';
  }
}
function onSyncUi(account, phase) {
  const st = account || window.Account.state();
  drawAccountChip(st, phase);
  /* Sessao revogada no meio do uso: volta pra tela de entrar
     com aviso claro. Offline a sessao fica e nada disso roda. */
  if (appStarted && phase === 'error' && st.configured
      && !st.logged && !loginGateActive) {
    toast('Sua sessão venceu. Precisa de internet pra entrar '
      + 'de novo.');
    showLoginGate();
  }
}
function startAppServices() {
  if (appStarted) return;
  appStarted = true;
  msStart();
  setTimeout(() => loadTvChannels().catch(() => {}), 1500);
  setTimeout(() => { preloadCategories().catch(() => {}); }, 1200);
}
function profilesModal() {
  const list = window.Profiles.list();
  const active = window.Profiles.active();
  openModal('<h1>Quem está usando?</h1>'
    + '<p class="sub">Cada perfil tem seu gosto e seu continuar '
    + 'assistindo. Os perfis sincronizam com celular e projetor; '
    + 'o perfil escolhido fica só neste PC.</p>'
    + '<div class="profile-grid">'
    + list.map(p => '<div class="profile-pick'
      + (p.id === active.id ? ' on' : '') + '" data-id="' + esc(p.id)
      + '">' + avatarHtml(p) + '<div>' + esc(p.name) + '</div>'
      + '<button class="link" data-edit="' + esc(p.id)
        + '" style="margin-top:4px">Editar</button>' 
      + '</div>').join('')
    + '<button class="profile-pick" id="pf-new">'
    + '<span class="avatar" style="background:var(--card2)">+</span>'
    + '<div>Novo perfil</div></button></div>', true);
  document.querySelectorAll('#modal .profile-pick[data-id]')
    .forEach(el => {
      el.onclick = e => {
        if (e.target.closest('[data-edit]')) return;
        window.Profiles.setActive(el.dataset.id);
        drawProfileChip();
        closeModal();
        setView(view);
        toast('Perfil: ' + window.Profiles.active().name);
      };
    });
  document.querySelectorAll('#modal [data-edit]').forEach(b => {
    b.onclick = () => editProfileModal(b.dataset.edit);
  });
  $('#pf-new').onclick = () => promptModal('Novo perfil',
    'Nome do perfil', name => {
      window.Profiles.create(name);
      drawProfileChip();
      setView(view);
      toast('Perfil criado: ' + name);
    });
}
function editProfileModal(id) {
  const p = window.Profiles.list().find(x => x.id === id);
  if (!p) return;
  let color = p.color;
  let avatar = String(p.avatar || '');
  openModal('<h1 style="text-align:left;font-size:22px">Editar perfil'
    + '</h1><label>Nome</label>'
    + '<input type="text" id="pf-name" value="' + esc(p.name) + '">'
    + '<label>Foto</label>'
    + '<div class="avatar-row"><span id="pf-avatar-preview">'
    + avatarHtml(Object.assign({}, p, { avatar })) + '</span>'
    + '<div class="avatar-acts">'
    + '<button class="avatar-act" id="pf-upload">'
    + icon('share') + ' Enviar foto do PC</button>'
    + '<button class="avatar-act" id="pf-no-photo"'
    + (avatar ? '' : ' style="display:none"')
    + '>Remover foto</button>'
    + '<p class="muted avatar-hint">A foto aparece em todos os '
    + 'aparelhos da sua conta.</p></div></div>'
    + '<div class="avatar-grid">'
    + AVATAR_PRESETS.map(n =>
      '<button class="avatar-preset'
      + (avatar === 'preset:' + n ? ' on' : '')
      + '" data-preset="' + n + '" title="Foto pronta">'
      + '<img src="avatars/preset-' + n + '.jpg" alt="">'
      + '</button>').join('') + '</div>'
    + '<input type="file" id="pf-file" accept="image/*" '
    + 'style="display:none">'
    + '<label>Cor</label><div class="color-row">'
    + window.Profiles.COLORS.map((c, i) =>
      '<button class="color-dot' + (i === color ? ' on' : '')
      + '" data-c="' + i + '" style="background:' + c
      + '"></button>').join('') + '</div>'
    + '<button class="btn green" id="pf-save">Salvar</button>'
    + '<button class="link" id="pf-del">Apagar este perfil</button>'
    + '<button class="link" id="pf-back">Voltar</button>');
  document.querySelectorAll('#modal .color-dot').forEach(b => {
    b.onclick = () => {
      color = Number(b.dataset.c);
      document.querySelectorAll('#modal .color-dot').forEach(x =>
        x.classList.toggle('on', Number(x.dataset.c) === color));
    };
  });
  /* Foto aplica na hora (e ja sincroniza); nome/cor no Salvar. */
  const applyAvatar = value => {
    avatar = value;
    window.Profiles.avatar(id, value);
    drawProfileChip();
    const cur = window.Profiles.list().find(x => x.id === id) || p;
    $('#pf-avatar-preview').innerHTML = avatarHtml(cur);
    document.querySelectorAll('#modal .avatar-preset').forEach(b =>
      b.classList.toggle('on',
        avatar === 'preset:' + b.dataset.preset));
    $('#pf-no-photo').style.display = avatar ? '' : 'none';
    toast(value ? 'Foto do perfil atualizada.'
      : 'Foto removida.');
  };
  document.querySelectorAll('#modal .avatar-preset').forEach(b => {
    b.onclick = () => applyAvatar('preset:' + b.dataset.preset);
  });
  $('#pf-no-photo').onclick = () => applyAvatar('');
  const fileInput = $('#pf-file');
  $('#pf-upload').onclick = () => fileInput.click();
  fileInput.onchange = () => {
    const file = fileInput.files && fileInput.files[0];
    fileInput.value = '';
    if (!file) return;
    /* Foto de camera guarda pixels deitados + orientacao no
       EXIF: pedir from-image pra nao salvar de lado. */
    const draw = (src, w, h) => {
      try {
        const side = Math.min(w, h);
        const canvas = document.createElement('canvas');
        canvas.width = 256; canvas.height = 256;
        canvas.getContext('2d').drawImage(src,
          (w - side) / 2, (h - side) / 2, side, side,
          0, 0, 256, 256);
        applyAvatar(canvas.toDataURL('image/jpeg', 0.82));
      } catch (e) {
        toast('Não consegui usar essa foto. Tente outra imagem.');
      }
    };
    if (window.createImageBitmap) {
      createImageBitmap(file, { imageOrientation: 'from-image' })
        .then(bmp => draw(bmp, bmp.width, bmp.height))
        .catch(() => toast(
          'Não consegui abrir essa foto. Tente outra imagem.'));
      return;
    }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      draw(img, img.naturalWidth, img.naturalHeight);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      toast('Não consegui abrir essa foto. Tente outra imagem.');
    };
    img.src = url;
  };
  $('#pf-save').onclick = () => {
    const name = $('#pf-name').value.trim();
    if (name) window.Profiles.rename(id, name);
    window.Profiles.color(id, color);
    drawProfileChip();
    profilesModal();
  };
  $('#pf-del').onclick = () => confirmModal('Apagar perfil?',
    'O perfil "' + p.name + '" some de todos os aparelhos. '
    + 'Curtidas e playlists da conta continuam.',
    'Apagar perfil', () => {
      if (window.Profiles.remove(id)) {
        drawProfileChip();
        setView(view);
        toast('Perfil apagado.');
      } else toast('Precisa ficar pelo menos um perfil.');
    });
  $('#pf-back').onclick = profilesModal;
}

/* ---------- login / conta ---------- */
/* Login obrigatorio (19/12): sem sessao guardada, tela de
   entrar antes da home, sem pular. Com sessao entra direto,
   inclusive offline. Build sem configuracao do login libera
   (trava de seguranca: nao tranca ninguem fora). */
let googleCode = '', googleWaiting = false;
let loginGateActive = false, appStarted = false;
/* Convidado (19/12): ID gerado neste PC, guardado nas
   preferencias. Usa na hora; dados ficam neste PC e mesclam
   na conta ao fazer login depois. */
function guestActive() {
  return !!P.get('guest_active', false) && !!P.get('guest_id', '');
}
function ensureGuestId() {
  let id = P.get('guest_id', '');
  if (!id) {
    id = 'convidado-' + (crypto.randomUUID
      ? crypto.randomUUID()
      : Date.now().toString(36) + Math.random().toString(36).slice(2));
    P.set('guest_id', id);
  }
  return id;
}
function loginRequired() {
  const account = window.Account.state();
  return account.configured && !account.logged && !guestActive();
}
function showLoginGate() {
  if (!loginRequired()) { loginGateActive = false; return false; }
  loginGateActive = true;
  accountModal();
  return true;
}
function accountModal() {
  const account = window.Account.state();
  if (!account.configured) {
    openModal('<h1>Sua conta</h1><p class="sub">O login não veio '
      + 'configurado nesta cópia do app. Suas coisas ficam salvas '
      + 'só neste PC.</p>'
      + '<button class="btn green js-close-modal">'
      + 'Entendi</button>');
    return;
  }
  if (account.logged) {
    const auto = P.get('fb_sync_auto', true);
    openModal('<h1>Sua conta</h1>'
      + '<p class="sub">' + esc(account.email) + '<br>'
      + 'Perfis, curtidas, playlists, continuar assistindo e fila '
      + 'iguais no PC, celular e projetor.</p>'
      + '<button class="btn green" id="ac-sync">Atualizar agora'
      + '</button>'
      + '<div class="set-line" style="margin-top:14px">'
      + '<div class="grow"><b>Atualizar sozinho</b>'
      + '<p>Guarda e busca suas coisas automaticamente.</p></div>'
      + '<button class="switch' + (auto ? ' on' : '')
      + '" id="ac-auto"></button></div>'
      + '<div class="set-line">'
      + '<div class="grow"><b>Música sincronizada entre aparelhos</b>'
      + '<p>Mesma música e mesmo minuto no PC, celular e '
      + 'projetor, em tempo real.</p></div>'
      + '<button class="switch'
      + (P.get('sync_music_live', true) ? ' on' : '')
      + '" id="ac-music-live"></button></div>'
      + '<button class="link" id="ac-logout">Sair da conta</button>'
      + '<button class="link js-close-modal">Fechar</button>');
    $('#ac-sync').onclick = async () => {
      closeModal();
      await window.Account.syncNow(true);
    };
    $('#ac-auto').onclick = e => {
      const on = !P.get('fb_sync_auto', true);
      P.set('fb_sync_auto', on);
      e.currentTarget.classList.toggle('on', on);
      if (on) window.Account.syncNow(false);
    };
    $('#ac-music-live').onclick = e => {
      const on = !P.get('sync_music_live', true);
      P.setQuiet('sync_music_live', on);
      e.currentTarget.classList.toggle('on', on);
      if (on) { msLastPollAt = 0; msPoll(); }
    };
    $('#ac-logout').onclick = () => confirmModal('Sair da conta?',
      'Antes de sair, o app guarda tudo na sua conta. Depois, '
      + 'limpa este PC (downloads inclusive). Ao entrar de novo, '
      + 'suas coisas voltam.', 'Guardar e sair', async () => {
        pauseMusic();
        closePlayer();
        if (await window.Account.logout()) {
          drawProfileChip();
          drawAccountChip(window.Account.state());
          if (!showLoginGate()) setView('cine');
        }
      });
    return;
  }
  let register = false;
  const draw = () => {
    if (!loginGateActive && guestActive() && !register
        && !draw._guestShown) {
      draw._guestShown = true;
      openModal('<h1>Sua conta</h1>'
        + '<p class="sub">Você está como convidado neste PC. '
        + 'Suas coisas ficam só aqui: faça login pra sincronizar '
        + 'e não perder ao trocar de aparelho. Ao entrar, tudo '
        + 'se junta à conta.</p>'
        + '<button class="btn green" id="ac-guest-login">'
        + 'Entrar ou criar conta</button>'
        + '<button class="link" id="ac-guest-exit">'
        + 'Sair do convidado</button>'
        + '<button class="link js-close-modal">'
        + 'Fechar</button>');
      $('#ac-guest-login').onclick = () => draw();
      $('#ac-guest-exit').onclick = () => {
        P.set('guest_active', false);
        draw._guestShown = false;
        if (!showLoginGate()) closeModal();
      };
      return;
    }
    openModal('<h1>' + (register ? 'Criar sua conta'
      : 'Entrar na sua conta') + '</h1>'
      + '<p class="sub">' + (loginGateActive
        ? 'Entre pra guardar seus favoritos e continuar de onde '
          + 'parou em qualquer aparelho.'
        : 'Mesma conta do celular e do projetor: perfis, '
          + 'curtidas, playlists e continuar assistindo em '
          + 'todos os aparelhos.') + '</p>'
      + '<label>E-mail</label>'
      + '<input type="email" id="ac-email" autocomplete="username" '
      + 'placeholder="seu@email.com">'
      + '<label>Senha'
      + (register ? '' : '<button class="forgot" id="ac-forgot">'
        + 'Esqueci a senha</button>') + '</label>'
      + '<input type="password" id="ac-pass" '
      + 'autocomplete="' + (register ? 'new-password'
        : 'current-password') + '" placeholder="Sua senha">'
      + '<button class="btn green" id="ac-go">'
      + (register ? 'Criar conta' : 'Entrar') + '</button>'
      + '<button class="link" id="ac-toggle">'
      + (register ? 'Já tenho conta, quero entrar'
        : 'Ainda não tenho conta, quero criar') + '</button>'
      + (account.google
        ? '<div class="divider">ou</div>'
          + '<button class="google-btn" id="ac-google">'
          + '<span class="g">G</span>Entrar com Google</button>'
          + '<div id="ac-google-box"></div>' : '')
      + (loginGateActive
        ? '<div class="divider">ou</div>'
          + '<button class="btn" id="ac-guest">'
          + 'Entrar como convidado</button>'
          + '<p class="sub" style="margin-top:10px">Convidado '
          + 'usa na hora, sem conta. Suas coisas ficam só neste '
          + 'PC: pra sincronizar e não perder ao trocar de '
          + 'aparelho, faça login depois.</p>' : ''));
    $('#ac-toggle').onclick = () => { register = !register; draw(); };
    const guestBtn = $('#ac-guest');
    if (guestBtn) guestBtn.onclick = () => {
      ensureGuestId();
      P.set('guest_active', true);
      loginGateActive = false;
      closeModal();
      toast('Você entrou como convidado.');
      drawProfileChip();
      drawAccountChip(window.Account.state());
      startAppServices();
      setView('cine');
    };
    const forgot = $('#ac-forgot');
    if (forgot) forgot.onclick = async () => {
      const email = $('#ac-email').value.trim();
      if (!email) { toast('Escreva seu e-mail primeiro.'); return; }
      const r = await window.lilhub.resetPassword(email);
      toast(r.ok ? 'Enviamos um e-mail pra você trocar a senha.'
        : (r.error || 'Não consegui enviar agora.'));
    };
    const go = async () => {
      const email = $('#ac-email').value.trim();
      const pass = $('#ac-pass').value;
      if (!email || !pass) {
        toast('Preencha e-mail e senha.'); return;
      }
      $('#ac-go').textContent = 'Um instante…';
      const r = await window.lilhub.login(email, pass, register);
      if (!r.ok) {
        toast(r.error || 'Não consegui entrar agora.');
        draw();
        $('#ac-email').value = email;
        return;
      }
      P.set('guest_active', false);
      loginGateActive = false;
      closeModal();
      toast(register ? 'Conta criada. Bem-vindo ao Lil Hub!'
        : 'Você entrou. Buscando suas coisas…');
      await window.Account.afterLogin();
      loginGateActive = false;
      drawProfileChip();
      drawAccountChip(window.Account.state());
      startAppServices();
      setView('cine');
    };
    $('#ac-go').onclick = go;
    $('#ac-pass').onkeydown = e => { if (e.key === 'Enter') go(); };
    const gbtn = $('#ac-google');
    if (gbtn) gbtn.onclick = async () => {
      googleWaiting = true; googleCode = '';
      const box = $('#ac-google-box');
      box.innerHTML = '<p class="sub" style="margin-top:16px">'
        + 'Abrimos o navegador. Digite este código lá:</p>'
        + '<div class="code-box" id="google-code">…</div>'
        + '<button class="link" id="ac-google-cancel">Cancelar'
        + '</button>';
      $('#ac-google-cancel').onclick = () => {
        window.lilhub.googleCancel();
      };
      const r = await window.lilhub.googleLogin();
      googleWaiting = false;
      if (!r.ok) {
        toast(r.error || 'Login com Google não concluído.');
        if (!$('#modal').classList.contains('hidden')) draw();
        return;
      }
      P.set('guest_active', false);
      loginGateActive = false;
      closeModal();
      toast('Você entrou. Buscando suas coisas…');
      await window.Account.afterLogin();
      drawProfileChip();
      drawAccountChip(window.Account.state());
      startAppServices();
      setView('cine');
    };
  };
  draw();
}

/* ---------- player de musica em tela cheia ---------- */
let queueDrawerOpen = false;
function openNowPlaying() {
  if (!currentSong()) return;
  $('#nowplaying').classList.remove('hidden');
  drawNowPlaying();
}
function closeNowPlaying() {
  const clip = $('#np-clip');
  if (clip) { clip.pause(); clip.remove(); }
  clipMode = false; /* preferencia fica pra proxima abertura */
  queueDrawerOpen = false;
  $('#nowplaying').classList.add('hidden');
  $('#nowplaying').innerHTML = '';
}
function mountClip() {
  const s = currentSong();
  if (!s || !clipCache[s.id]) return;
  const np = $('#nowplaying');
  let clip = $('#np-clip');
  if (!clip) {
    clip = document.createElement('video');
    clip.id = 'np-clip';
    np.insertBefore(clip, $('#np-shade'));
  }
  const cand = clipCache[s.id];
  const url = cand.direct ? cand.url : proxyUrl(cand);
  if (clip.dataset.url !== url) {
    clip.dataset.url = url;
    clip.src = url;
  }
  clip.muted = true;
  const a = audio();
  if (Math.abs((clip.currentTime || 0) - (a.currentTime || 0)) > 1.5)
    clip.currentTime = a.currentTime || 0;
  if (a.paused) clip.pause(); else clip.play().catch(() => {});
  clip.onended = () => nextSong(true);
}
function drawNowPlaying() {
  const s = currentSong();
  const np = $('#nowplaying');
  if (!s || np.classList.contains('hidden')) return;
  const a = audio();
  const hasClipNow = !!clipCache[s.id];
  const clipQH = clipMode && hasClipNow
    ? clipCandHeight(clipCache[s.id]) : 0;
  const next = queue[queueAt + 1];
  const dl = downloadedEntry('music', s.id);
  np.innerHTML =
    '<div id="np-bg"></div><div id="np-shade"></div>'
    + (clipQH ? '<div id="np-clip-q">' + clipQH + 'p</div>' : '')
    + '<div id="np-ui"><div id="np-head">'
    + '<button class="ctl" id="np-close" title="Voltar">'
    + icon('shrink') + '</button>'
    + '<span class="brand">LIL <i>HUB</i></span>'
    + ((hasClipNow || clipPref)
      ? '<div id="np-mode"><button id="np-mode-music" class="'
        + (clipMode ? '' : 'on') + '">Música</button>'
        + '<button id="np-mode-clip" class="' + (clipMode ? 'on' : '')
        + '">Videoclipe</button></div>' : '')
    + '</div><div id="np-main">'
    + (clipMode ? '' : '<img id="np-cover" src="'
      + esc(songImage(s)) + '" alt="">')
    + '<div id="np-info"><div id="np-title">' + esc(s.title)
    + '</div><div id="np-artist">' + esc(s.artist)
    + (s.album ? ' · ' + esc(s.album) : '') + '</div>'
    + '<div id="np-tools">'
    + '<button class="tool' + (isLiked(s) ? ' on' : '')
    + '" id="np-like">' + icon(isLiked(s) ? 'heartFill' : 'heart')
    + (isLiked(s) ? 'Curtida' : 'Curtir') + '</button>'
    + '<button class="tool" id="np-queue">' + icon('queue')
    + 'Fila</button>'
    + '<button class="tool" id="np-playlist">' + icon('plus')
    + 'Playlist</button>'
    + '<button class="tool' + (onlyClips ? ' on' : '')
    + '" id="np-onlyclips">' + icon('film') + 'Só clipes</button>'
    + '<button class="tool' + (dl ? ' on' : '') + '" id="np-dl">'
    + icon(dl ? 'check' : 'download')
    + (dl ? 'Baixada' : 'Baixar') + '</button>'
    + '<button class="tool' + (P.get('set_karaoke', true) ? ' on' : '')
    + '" id="np-lyric">' + icon('mic') + 'Letra</button>'
    + '<button class="tool" id="np-sound">' + icon('sliders')
    + 'Som</button>'
    + '<button class="tool" id="np-sleep">' + icon('moon')
    + esc(sleepLabel()) + '</button>'
    + '</div></div>'
    + (P.get('set_karaoke', true)
      ? '<div id="np-lyrics">' + karaokeHtml(a.currentTime || 0)
        + '</div>' : '')
    + '</div>'
    + (next ? '<div id="np-nextline">A seguir: <b>'
      + esc(next.title) + '</b> · ' + esc(next.artist) + '</div>' : '')
    + '<div id="np-seekwrap"><span id="np-cur">'
    + fmtT(a.currentTime) + '</span>'
    + '<input id="np-seek" type="range" min="0" max="1000" value="'
    + (a.duration ? Math.floor(a.currentTime / a.duration * 1000) : 0)
    + '"><span id="np-dur">' + fmtT(a.duration || s.duration)
    + '</span></div>'
    + '<div id="np-controls">'
    + '<button class="ctl' + (shuffleOn ? ' on' : '')
    + '" id="np-shuffle" title="Aleatório">' + icon('shuffle')
    + '</button>'
    + '<button class="ctl" id="np-prev" title="Anterior">'
    + icon('prev') + '</button>'
    + '<button class="ctl main" id="np-play" title="Tocar/pausar">'
    + icon(a.paused ? 'play' : 'pause') + '</button>'
    + '<button class="ctl" id="np-next" title="Próxima">'
    + icon('next') + '</button>'
    + '<button class="ctl' + (repeatMode ? ' on' : '')
    + '" id="np-repeat" title="Repetir">' + icon('repeat')
    + (repeatMode === 2 ? '<small>1</small>' : '') + '</button>'
    + '</div></div>'
    + (queueDrawerOpen ? queueDrawerHtml() : '');
  setCssBg($('#np-bg'), songImage(s));
  if (clipMode) mountClip();
  $('#np-close').onclick = closeNowPlaying;
  const npArtist = $('#np-artist');
  if (npArtist) npArtist.onclick = () => {
    closeNowPlaying();
    openArtist({ name: R.cleanArtist(s.artist),
      id: s.artistId || '', image: songImage(s) });
  };
  const mm = $('#np-mode-music'), mc = $('#np-mode-clip');
  if (mm) mm.onclick = () => setClipMode(false);
  if (mc) mc.onclick = () => setClipMode(true);
  $('#np-like').onclick = () => { toggleLike(s); drawNowPlaying(); updateMusicUi(); };
  $('#np-queue').onclick = () => {
    queueDrawerOpen = !queueDrawerOpen; drawNowPlaying();
  };
  $('#np-playlist').onclick = () => addToPlaylistDialog(s);
  $('#np-onlyclips').onclick = async () => {
    onlyClips = !onlyClips;
    toast(onlyClips
      ? 'Modo Só Clipe: a fila procura músicas com videoclipe.'
      : 'Modo Só Clipe desligado.');
    if (onlyClips && !(await hasClip(s))) nextSong(false);
    else if (onlyClips) setClipMode(true);
    drawNowPlaying();
  };
  $('#np-dl').onclick = () => downloadSong(s);
  $('#np-lyric').onclick = () => {
    P.set('set_karaoke', !P.get('set_karaoke', true));
    drawNowPlaying();
  };
  $('#np-sound').onclick = soundModal;
  $('#np-sleep').onclick = sleepModal;
  $('#np-shuffle').onclick = () => {
    shuffleOn = !shuffleOn; saveQueueState(); drawNowPlaying();
  };
  $('#np-repeat').onclick = () => {
    repeatMode = (repeatMode + 1) % 3;
    saveQueueState(); drawNowPlaying();
    toast(repeatMode === 1 ? 'Repetir a fila.'
      : repeatMode === 2 ? 'Repetir esta música.' : 'Repetir desligado.');
  };
  $('#np-prev').onclick = prevSong;
  $('#np-next').onclick = () => nextSong(false);
  $('#np-play').onclick = () => { toggleMusicPlay(); };
  $('#np-seek').oninput = e => {
    const au = audio();
    if (au.duration)
      au.currentTime = Number(e.target.value) / 1000 * au.duration;
    const clip = $('#np-clip');
    if (clip) clip.currentTime = au.currentTime;
  };
  bindQueueDrawer();
}
function queueDrawerHtml() {
  const items = queue.slice(Math.max(0, queueAt - 2), queueAt + 30);
  const base = Math.max(0, queueAt - 2);
  return '<div id="queue-drawer"><h2>Fila</h2>'
    + '<button class="btn" id="qd-clear" style="margin-bottom:14px">'
    + 'Limpar próximas</button>'
    + items.map((s, i) => {
      const at = base + i;
      return '<div class="song' + (at === queueAt ? ' playing' : '')
        + '" data-at="' + at + '"><img src="' + esc(songImage(s))
        + '" alt=""><div><div class="st">' + esc(s.title)
        + '</div><div class="sa">' + esc(s.artist) + '</div></div>'
        + (at > queueAt
          ? '<div class="acts" style="display:flex">'
            + '<button data-rm="' + at + '" title="Tirar da fila">'
            + icon('x') + '</button></div>' : '')
        + '</div>';
    }).join('') + '</div>';
}
function bindQueueDrawer() {
  const clear = $('#qd-clear');
  if (!clear) return;
  clear.onclick = () => {
    queue = queue.slice(0, queueAt + 1);
    saveQueueState(); drawNowPlaying();
  };
  document.querySelectorAll('#queue-drawer .song').forEach(row => {
    row.onclick = e => {
      const rm = e.target.closest('[data-rm]');
      if (rm) {
        queue.splice(Number(rm.dataset.rm), 1);
        saveQueueState(); drawNowPlaying();
        return;
      }
      queueAt = Number(row.dataset.at);
      playSong({ fresh: true });
    };
  });
}

/* ---------- painel Tocando agora (lado direito) ---------- */
let npSideWanted = false;
function sideLyricHtml() {
  const a = audio();
  const pos = a.currentTime || 0;
  if (lyricLines.length) {
    let i = -1;
    for (let k = 0; k < lyricTimes.length; k++)
      if (pos >= lyricTimes[k]) i = k;
    const lines = [i > 0 ? lyricLines[i - 1] : '',
      i >= 0 ? lyricLines[i] : '',
      lyricLines[i + 1] || '', lyricLines[i + 2] || ''];
    return lines.map((l, idx) => '<div class="side-lyr'
      + (idx === 1 ? ' now' : '') + '">'
      + (l ? esc(l) : (idx === 1 ? icon('note') : ''))
      + '</div>').join('');
  }
  if (plainLines.length)
    return plainLines.slice(0, 6).map(l =>
      '<div class="side-lyr">' + esc(l) + '</div>').join('');
  return '<div class="side-lyr mut">Letra não encontrada '
    + 'para esta música.</div>';
}
function drawSidePanel() {
  const panel = $('#np-side');
  if (!panel) return;
  const s = currentSong();
  if (!s || !npSideWanted) {
    panel.classList.add('hidden');
    return;
  }
  const wasHidden = panel.classList.contains('hidden');
  const body = panel.querySelector('.side-body');
  const scroll = body ? body.scrollTop : 0;
  panel.classList.remove('hidden');
  const next = queue.slice(queueAt + 1, queueAt + 13);
  panel.innerHTML =
    '<div class="side-head"><b>Tocando agora</b>'
    + '<button class="side-x" id="side-close" title="Fechar painel" '
    + 'aria-label="Fechar painel">' + icon('x') + '</button></div>'
    + '<div class="side-body">'
    + '<img class="side-cover" src="' + esc(songImage(s)) + '" alt="">'
    + '<div class="side-meta"><div class="side-title">'
    + esc(s.title) + '</div><div class="side-artist">'
    + esc(s.artist) + (s.album ? ' · ' + esc(s.album) : '')
    + '</div></div>'
    + '<div class="side-actions">'
    + '<button class="tool' + (isLiked(s) ? ' on' : '')
    + '" id="side-like">' + icon(isLiked(s) ? 'heartFill' : 'heart')
    + (isLiked(s) ? 'Curtida' : 'Curtir') + '</button>'
    + '<button class="tool" id="side-menu">' + icon('queue')
    + 'Mais opções</button>'
    + '<button class="tool" id="side-expand">' + icon('expand')
    + 'Tela cheia</button></div>'
    + '<div class="side-box"><h3>Letra</h3>'
    + '<div id="side-lyric">' + sideLyricHtml() + '</div></div>'
    + '<div class="side-box"><h3>A seguir</h3>'
    + (next.length
      ? next.map((n, i) => '<div class="side-next" data-at="'
        + (queueAt + 1 + i) + '"><img loading="lazy" src="'
        + esc(songImage(n)) + '" alt=""><div><div class="st">'
        + esc(n.title) + '</div><div class="sa">' + esc(n.artist)
        + '</div></div><span class="dur">'
        + fmtT(n.duration || n.dur) + '</span></div>').join('')
      : '<p class="muted side-empty">A fila continua com o rádio '
        + 'do seu gosto.</p>')
    + '</div></div>';
  const newBody = panel.querySelector('.side-body');
  if (newBody && !wasHidden) newBody.scrollTop = scroll;
  $('#side-close').onclick = () => {
    npSideWanted = false;
    drawSidePanel();
    updateMusicUi();
  };
  const sideArtist = panel.querySelector('.side-artist');
  if (sideArtist) sideArtist.onclick = () => openArtist(
    { name: R.cleanArtist(s.artist), id: s.artistId || '',
      image: songImage(s) });
  $('#side-like').onclick = () => { toggleLike(s); };
  $('#side-menu').onclick = () => songMenu(s);
  $('#side-expand').onclick = openNowPlaying;
  panel.querySelectorAll('.side-next').forEach(row => {
    row.onclick = () => {
      queueAt = Number(row.dataset.at);
      playSong({ fresh: true });
    };
  });
}

function soundModal() {
  ensureEq();
  const preset = P.get('set_eq_preset', 0);
  const fade = P.get('set_crossfade_sec', 5);
  const bandVal = i => preset === EQ_PRESETS.length - 1
    ? P.get('eq_custom_' + i, 0) : Math.round(EQ_CURVES[preset][i] * 100);
  openModal('<h1 style="text-align:left;font-size:22px">Som</h1>'
    + '<label>Crossfade (misturar o fim de uma música com o '
    + 'começo da próxima)</label>'
    + '<div class="chips" id="sm-fade">'
    + [0, 3, 5, 8, 12].map(v => '<button class="chip'
      + (v === fade ? ' on' : '') + '" data-v="' + v + '"'
      + (v === fade ? ' style="border-color:var(--green);color:var(--green)"' : '')
      + '>' + (v ? v + 's' : 'Desligado') + '</button>').join('')
    + '</div><label>Equalizador</label>'
    + '<div class="chips" id="sm-eq">'
    + EQ_PRESETS.map((n, i) => '<button class="chip" data-v="' + i
      + '"' + (i === preset
        ? ' style="border-color:var(--green);color:var(--green)"' : '')
      + '>' + n + '</button>').join('') + '</div>'
    + '<div class="eq-bands">'
    + EQ_FREQS.map((f, i) => '<div class="eq-band">'
      + '<input type="range" min="-100" max="100" value="'
      + bandVal(i) + '" data-band="' + i + '"><span>'
      + (f >= 1000 ? (f / 1000) + 'k' : f) + ' Hz</span></div>').join('')
    + '</div><button class="btn green js-close-modal">'
    + 'Pronto</button>', true);
  document.querySelectorAll('#sm-fade .chip').forEach(b => {
    b.onclick = () => {
      P.set('set_crossfade_sec', Number(b.dataset.v));
      soundModal();
    };
  });
  document.querySelectorAll('#sm-eq .chip').forEach(b => {
    b.onclick = () => {
      P.set('set_eq_preset', Number(b.dataset.v));
      applyEq(); soundModal();
    };
  });
  document.querySelectorAll('#modal [data-band]').forEach(r => {
    r.oninput = () => {
      P.set('set_eq_preset', EQ_PRESETS.length - 1);
      P.set('eq_custom_' + r.dataset.band, Number(r.value));
      applyEq();
    };
  });
}
function sleepModal() {
  const opts = [[0, 'Desligado'], [-1, 'No fim desta música'],
    [5, '5 minutos'], [10, '10 minutos'], [15, '15 minutos'],
    [30, '30 minutos'], [45, '45 minutos'], [60, '1 hora'],
    [90, '1 hora e meia']];
  openModal('<h1 style="text-align:left;font-size:22px">'
    + 'Sleep timer</h1><p class="sub" style="text-align:left">'
    + 'Pausa a música (e o vídeo) sozinho, com o som abaixando '
    + 'no fim. Agora: ' + esc(sleepLabel()) + '.</p>'
    + '<div class="choice-list">'
    + opts.map(o => '<button class="choice" data-v="' + o[0] + '">'
      + icon('moon') + '<span>' + o[1] + '</span></button>').join('')
    + '</div>');
  document.querySelectorAll('#modal .choice').forEach(b => {
    b.onclick = () => { closeModal(); setSleep(Number(b.dataset.v)); };
  });
}


/* ---------- personalizacao (item 7): mesma skin/cor do
   Android, sincronizada pela conta (set_skin/set_accent) --- */
const SKIN_NAMES_PC = ['Aurora', 'Preto AMOLED', 'Grafite',
  'Noite violeta'];
const ACCENT_NAMES_PC = ['Verde', 'Azul', 'Roxo', 'Rosa',
  'Laranja', 'Turquesa'];
const ACCENT_COLORS_PC = ['#1db954', '#2f7cf6', '#8b5cf6',
  '#ec4899', '#f97316', '#14b8a6'];
function applySkinPc() {
  const skin = Math.max(0, Math.min(3,
    Number(P.get('set_skin', 0)) || 0));
  const accent = Math.max(0, Math.min(5,
    Number(P.get('set_accent', 0)) || 0));
  document.documentElement.dataset.skin = String(skin);
  document.documentElement.style.setProperty('--green',
    ACCENT_COLORS_PC[accent]);
}
/* ---------- ajustes ---------- */
function switchRow(key, def, title, desc) {
  const on = P.get(key, def);
  return '<div class="set-line"><div class="grow"><b>' + esc(title)
    + '</b><p>' + esc(desc) + '</p></div>'
    + '<button class="switch' + (on ? ' on' : '')
    + '" data-switch="' + esc(key) + '" data-def="'
    + (def ? '1' : '0') + '"></button></div>';
}
function bindSwitches(root, after) {
  root.querySelectorAll('[data-switch]').forEach(b => {
    b.onclick = () => {
      const key = b.dataset.switch;
      const on = !P.get(key, b.dataset.def === '1');
      P.set(key, on);
      b.classList.toggle('on', on);
      if (after) after(key, on);
    };
  });
}
function renderSettings(el) {
  const account = window.Account.state();
  const accountRaw = P.getJson('addons_v2', null);
  const accountAddons = (Array.isArray(accountRaw)
    ? accountRaw : []).map((a, i) => ({ a, i }))
    .filter(x => x.a && !x.a.builtin);
  const dlSongs = downloadIndex('music').length;
  const dlMovies = downloadIndex('movie').length;
  const setHead = (ic, title, sub) =>
    '<div class="set-head"><span class="set-ico">' + icon(ic)
    + '</span><span><h3>' + esc(title) + '</h3>'
    + (sub ? '<small>' + esc(sub) + '</small>' : '')
    + '</span></div>';
  el.innerHTML = '<div class="settings-wrap">'
    + '<div class="view-head settings-title"><div>'
    + '<h2 class="sec">Ajustes</h2>'
    + '<p class="muted">Conta, aparência, música, vídeo e fontes '
    + 'num lugar só.</p></div>'
    + searchBtn('settings', 'Buscar') + '</div>'
    + '<div class="settings-grid">'
    + '<section class="set-row set-wide">'
    + setHead('heart', 'Sua conta',
      'Sincroniza celular, projetor e PC') + '<p>'
    + (account.logged
      ? 'Você está dentro como ' + esc(account.email)
        + '. Perfis, curtidas, playlists, continuar assistindo e '
        + 'fila sincronizam com celular e projetor.'
      : guestActive()
        ? 'Você está como convidado neste PC. Suas coisas ficam '
          + 'só aqui: entre com sua conta pra sincronizar e não '
          + 'perder ao trocar de aparelho. Ao entrar, tudo se '
          + 'junta à conta.'
        : 'Entre com a mesma conta do celular e do projetor pra '
          + 'ter perfis, curtidas, playlists e continuar assistindo '
          + 'iguais em tudo.')
    + '</p><button class="btn green" id="set-account">'
    + (account.logged ? 'Ver conta'
      : guestActive() ? 'Entrar com minha conta' : 'Entrar')
    + '</button></section>'
    + '<section class="set-row set-wide set-update">'
    + setHead('download', 'Atualização',
      'Versão nova sem sair do app')
    + '<p id="set-update-status">Lil Hub PC v'
    + '<span id="set-update-ver">…</span>. '
    + 'Verifique se tem versão nova e baixe o instalador '
    + 'certo deste sistema sem sair do app.</p>'
    + '<button class="btn green" id="set-update">'
    + 'Verificar atualização</button>'
    + '<div class="update-bar" id="set-update-bar"><i></i></div>'
    + '</section>'
    + '<section class="set-row">'
    + setHead('note', 'Música', 'Letra, som e sleep timer')
    + switchRow('set_karaoke', true, 'Letra karaokê',
      'Mostra a letra acompanhando a música no player em tela cheia.')
    + '<div class="set-line"><div class="grow"><b>Som</b>'
    + '<p>Crossfade de ' + P.get('set_crossfade_sec', 5)
    + 's · equalizador ' + EQ_PRESETS[P.get('set_eq_preset', 0)]
    + '.</p></div><button class="btn" id="set-sound">Abrir</button>'
    + '</div>'
    + '<div class="set-line"><div class="grow"><b>Qualidade do videoclipe</b>'
    + '<p>' + CLIP_Q_NAMES[clipQualityPrefPc()]
    + '. Máxima pega a maior que o clipe tiver; vale no '
    + 'celular, projetor e PC pela sua conta.</p></div>'
    + '<button class="btn" id="set-clip-q">Trocar</button></div>'
    + '<div class="set-line"><div class="grow"><b>Sleep timer</b>'
    + '<p>' + esc(sleepLabel()) + '.</p></div>'
    + '<button class="btn" id="set-sleep">Abrir</button></div></section>'
    + '<section class="set-row">'
    + setHead('sliders', 'Personalização',
      'Skin e cor de destaque em todos os aparelhos')
    + '<div class="set-line"><div class="grow"><b>Skin</b>'
    + '<p>' + SKIN_NAMES_PC[Math.max(0, Math.min(3, Number(P.get('set_skin', 0)) || 0))]
    + '. Vale no celular, projetor e PC pela sua conta.</p></div>'
    + '<button class="btn" id="set-skin">Trocar</button></div>'
    + '<div class="set-line"><div class="grow"><b>Cor de destaque</b>'
    + '<p>' + ACCENT_NAMES_PC[Math.max(0, Math.min(5, Number(P.get('set_accent', 0)) || 0))]
    + ' em botões, foco e progresso.</p></div>'
    + '<button class="btn" id="set-accent">Trocar</button></div></section>'
    + '<section class="set-row">'
    + setHead('film', 'Player de vídeo',
      'Abertura e próximo episódio')
    + switchRow('set_skip_intro', true, 'Pular abertura/resumo',
      'Mostra o botão pra pular a abertura das séries.')
    + switchRow('set_auto_episode', true,
      'Próximo episódio automático',
      'Perto do fim, mostra o cartão do próximo episódio com '
      + 'contagem e emenda sozinho.')
    + '</section>'
    + '<section class="set-row set-wide">'
    + setHead('layers', 'Addons e fontes',
      'Dublado PT-BR primeiro, espanhol recusado') + '<p>As fontes '
    + 'que já vêm no app entram sozinhas, com dublado PT-BR '
    + 'primeiro, e não aparecem aqui. Espanhol é recusado sempre. '
    + 'Seu link pessoal, quando você está logado, fica guardado '
    + 'só na sua conta, igual no Android.</p>'
    + '<button class="btn" id="set-addon-add">+ Instalar addon'
    + '</button>'
    + '<h4 class="set-sub">Addons de link pessoal</h4><p>'
    + 'Esses precisam do seu link pessoal: pegue no site, cole '
    + 'aqui e pronto.</p>'
    + PERSONAL_ADDONS.map((pa, i) => {
        const installed = accountAddons.some(x => x.a.name === pa.name);
        return '<div class="set-line"><div class="grow"><b>'
          + esc(pa.name) + (installed ? ' · instalado' : '')
          + '</b><p>' + esc(pa.desc) + '</p></div>'
          + (pa.get ? '<button class="btn" data-pa-get="' + i
            + '">Pegar meu link</button> ' : '')
          + '<button class="btn" data-pa-add="' + i + '">'
          + (installed ? 'Trocar meu link' : 'Colar meu link')
          + '</button></div>';
      }).join('')
    + '<h4 class="set-sub">Seus addons · '
    + accountAddons.length + '</h4><p>Só os que você adicionou.</p>'
    + (accountAddons.length
      ? accountAddons.map(({ a, i }) =>
        '<div class="set-line"><div class="grow"><b>'
        + esc(a.name || 'Addon') + '</b><p>'
        + esc(addonHostLabel(a.base))
        + '</p></div><button class="switch'
        + (a.enabled !== false ? ' on' : '')
        + '" data-addon="' + i + '"></button> '
        + '<button class="btn" data-addon-rm="' + i
        + '">Remover</button></div>').join('')
      : '<p>Nenhum addon seu ainda. Cole um link pessoal acima '
        + 'ou instale um addon pelo link.</p>')
    + '<label style="display:block;font-weight:700;margin:14px 0 6px">'
    + 'Real-Debrid (token)</label>'
    + '<input type="password" id="set-rd" '
    + 'autocomplete="off" placeholder="Cole seu token" '
    + 'value="' + esc(P.get('rd_token', '')) + '">'
    + '<button class="btn" id="set-rd-show">Mostrar</button> '
    + '<button class="btn green" id="set-sources">Salvar fontes'
    + '</button></section>'
    + '<section class="set-row">'
    + setHead('download', 'Backup e downloads',
      'O que fica só neste PC') + '<p>'
    + dlSongs + ' música(s) e ' + dlMovies
    + ' filme(s)/episódio(s) baixados neste PC. Downloads ficam '
    + 'só neste aparelho e não vão pra conta. O backup não leva '
    + 'senhas nem tokens.</p>'
    + '<button class="btn" id="set-export">Exportar backup</button> '
    + '<button class="btn" id="set-import">Importar backup</button>'
    + '<input type="file" id="set-file" accept=".json,application/json" '
    + 'style="display:none">'
    + '<div style="height:12px"></div>'
    + '<button class="btn" id="set-clear">Limpar dados deste PC'
    + '</button></section>'
    + '<section class="set-row">'
    + setHead('panel', 'Sobre', 'Versão e limites honestos')
    + '<p>Lil Hub PC v'
    + '<span id="set-ver">…</span> · Windows e Linux.<br>'
    + 'Mesma conta do Android. Limitação honesta: fonte só em '
    + 'HEVC/MKV pode não tocar no navegador do app; nesse caso '
    + 'troque a fonte na lista do player ou baixe o título.</p>'
    + '</section></div></div>';
  bindSwitches(el);
  window.lilhub.version().then(v => {
    if (!v) return;
    const a = $('#set-update-ver'), b = $('#set-ver');
    if (a) a.textContent = v;
    if (b) b.textContent = v;
  }).catch(() => {});
  $('#set-skin').onclick = () => {
    P.set('set_skin', ((Number(P.get('set_skin', 0)) || 0) + 1) % 4);
    applySkinPc(); renderSettings(el);
  };
  const clipQBtn = $('#set-clip-q');
  if (clipQBtn) clipQBtn.onclick = () => {
    const order = [0, 5, 4, 1, 2, 3];
    const cur = clipQualityPrefPc();
    P.set('set_clip_quality',
      order[(order.indexOf(cur) + 1) % order.length]);
    Object.keys(clipCands).forEach(id => {
      if (clipCache[id])
        clipCache[id] = pickClipCand(clipCands[id]) || '';
    });
    renderSettings(el);
  };
  $('#set-accent').onclick = () => {
    P.set('set_accent', ((Number(P.get('set_accent', 0)) || 0) + 1) % 6);
    applySkinPc(); renderSettings(el);
  };

  /* Atualizacao visivel: verificar, baixar com progresso e
     abrir o instalador certo (Arch no CachyOS). */
  const updBtn = $('#set-update');
  if (updBtn) {
    let updReady = false;
    if (window.lilhub.onUpdateProgress)
      window.lilhub.onUpdateProgress(p => {
        const bar = $('#set-update-bar');
        if (!bar) return;
        bar.classList.add('on');
        bar.querySelector('i').style.width = (p.pct || 0) + '%';
        const st = $('#set-update-status');
        if (st) st.textContent = 'Baixando atualização… '
          + (p.pct || 0) + '%';
      });
    updBtn.onclick = async () => {
      const st = $('#set-update-status');
      if (updReady) {
        updBtn.disabled = true;
        updBtn.textContent = 'Baixando…';
        const r = await window.lilhub.updateDownload();
        updBtn.disabled = false;
        if (r && r.ok && r.cancelled) {
          updBtn.textContent = 'Baixar e instalar de novo';
          updReady = true;
          if (st) st.textContent = 'Instalador baixado e '
            + 'conferido, mas não aberto. Ele ficou em '
            + r.file + '.';
        } else if (r && r.ok) {
          updBtn.textContent = 'Instalador aberto';
          if (st) st.textContent = r.arch
            ? 'Instalador baixado e aberto. Se abrir só o '
              + 'gerenciador de arquivos, instale com: '
              + 'sudo pacman -U ' + r.file
            : 'Instalador baixado e aberto. É só seguir '
              + 'a instalação.';
        } else {
          updBtn.textContent = 'Tentar de novo';
          if (st) st.textContent = (r && r.error)
            || 'Não consegui baixar agora.';
        }
        return;
      }
      updBtn.disabled = true;
      updBtn.textContent = 'Verificando…';
      const c = await window.lilhub.updateCheck();
      updBtn.disabled = false;
      if (!c || !c.ok) {
        updBtn.textContent = 'Verificar atualização';
        if (st) st.textContent = (c && c.error)
          || 'Não consegui verificar agora.';
        return;
      }
      const ver = $('#set-update-ver');
      if (ver && c.current) ver.textContent = c.current;
      if (c.newer) {
        updReady = true;
        updBtn.textContent = 'Baixar e instalar '
          + (c.pcVersion ? 'v' + c.pcVersion : 'versão nova');
        if (st) st.textContent = 'Tem versão nova'
          + (c.pcVersion ? ' (PC v' + c.pcVersion + ')' : '')
          + '. Instalador: ' + c.installer + '.';
      } else {
        updBtn.textContent = 'Verificar atualização';
        if (st) st.textContent = c.unknown
          ? 'Não consegui confirmar a versão do PC nesta '
            + 'release, então não vou baixar nada por cima '
            + 'da sua (PC v' + c.current + ').'
          : 'Você já está na versão mais nova (PC v'
            + c.current + ').';
      }
    };
  }
  $('#set-account').onclick = accountModal;
  $('#set-sound').onclick = soundModal;
  $('#set-sleep').onclick = sleepModal;
  el.querySelectorAll('[data-addon]').forEach(b => {
    b.onclick = () => {
      const list = P.getJson('addons_v2', []);
      const a = list[Number(b.dataset.addon)];
      if (!a) return;
      a.enabled = a.enabled === false;
      a.updatedAt = Date.now();
      P.set('addons_v2', list);
      b.classList.toggle('on', a.enabled);
    };
  });
  $('#set-sources').onclick = () => {
    P.set('rd_token', $('#set-rd').value.trim());
    toast('Fontes salvas.');
  };
  const rdShow = $('#set-rd-show');
  if (rdShow) rdShow.onclick = () => {
    const input = $('#set-rd');
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    rdShow.textContent = show ? 'Ocultar' : 'Mostrar';
  };
  $('#set-addon-add').onclick = () => promptModal(
    'Link do addon', 'Cole o link do addon', async v => {
      if (await installAddonLink(v, null)) renderSettings(el);
    });
  el.querySelectorAll('[data-pa-get]').forEach(b => {
    b.onclick = () => {
      const pa = PERSONAL_ADDONS[Number(b.dataset.paGet)];
      if (pa && pa.get && window.lilhub && window.lilhub.openExternal)
        window.lilhub.openExternal(pa.get);
    };
  });
  el.querySelectorAll('[data-pa-add]').forEach(b => {
    b.onclick = () => {
      const pa = PERSONAL_ADDONS[Number(b.dataset.paAdd)];
      promptModal('Seu link do ' + pa.name,
        'Cole seu link pessoal do ' + pa.name, async v => {
          if (await installAddonLink(v, pa)) renderSettings(el);
        });
    };
  });
  el.querySelectorAll('[data-addon-rm]').forEach(b => {
    b.onclick = () => {
      const list = P.getJson('addons_v2', []);
      const a = list[Number(b.dataset.addonRm)];
      confirmModal('Remover ' + ((a && a.name) || 'addon') + '?',
        'Ele sai da lista. Dá pra instalar de novo pelo link.',
        'Remover', () => {
          const removed = list[Number(b.dataset.addonRm)];
          list.splice(Number(b.dataset.addonRm), 1);
          if (removed) {
            const tomb = P.getJson('addons_deleted', {});
            tomb[window.LilMerge.addonKey(removed)] = Date.now();
            P.set('addons_deleted', tomb);
          }
          P.set('addons_v2', list);
          renderSettings(el);
        });
    };
  });
  $('#set-export').onclick = () => {
    const data = window.LilMerge.exportData(P.all(), false, false);
    const blob = new Blob([JSON.stringify(
      { app: 'lilhub', version: 2, data }, null, 2)],
      { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'lilhub-backup.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    toast('Backup exportado (sem senhas e sem tokens).');
  };
  $('#set-import').onclick = () => $('#set-file').click();
  $('#set-file').onchange = async e => {
    const f = e.target.files[0];
    if (!f) return;
    try {
      /* Backup e arquivo de fora: teto de tamanho, app certo,
         entradas bem formadas e nenhum segredo (token/addon)
         entra por importacao. */
      if (f.size > 10 * 1024 * 1024) throw new Error('grande');
      const parsed = JSON.parse(await f.text());
      if (!parsed || parsed.app !== 'lilhub' || !parsed.data)
        throw new Error('formato');
      const incoming = window.LilMerge.sanitizeEntries(
        parsed.data, { dropSecrets: true });
      const local = window.LilMerge.exportData(P.all(), true, false);
      const merged = window.LilMerge.sanitizeEntries(
        window.LilMerge.mergeData(local, incoming, true));
      Object.keys(merged).forEach(k => {
        if (!window.LilMerge.deviceKey(k))
          P.set(k, merged[k].v, merged[k].t);
      });
      drawProfileChip();
      toast('Backup importado e mesclado.');
      renderSettings(el);
    } catch (err) { toast('Esse arquivo não é um backup do Lil Hub.'); }
  };
  $('#set-clear').onclick = () => {
    if (window.Account.state().logged) {
      toast('Pra limpar logado, saia pela conta: guarda tudo '
        + 'antes e limpa este PC.');
      accountModal();
      return;
    }
    confirmModal('Limpar dados deste PC?',
      'Apaga perfis, curtidas, playlists, continuar assistindo e '
      + 'downloads deste PC. Não tem volta sem backup ou conta.',
      'Limpar tudo', async () => {
        pauseMusic(); closePlayer(); closeNowPlaying();
        try { await window.lilhub.downloadClear(); } catch (e) {}
        Object.keys(P.all()).forEach(k => { delete P.all()[k]; });
        P.set('fb_sync_auto', true);
        location.reload();
      });
  };
  window.lilhub.version().then(v => {
    const s = $('#set-ver');
    if (s && v) s.textContent = v;
  }).catch(() => {});
}

/* ---------- busca global + sugestoes (max 4) ---------- */
let suggestTimer = 0, suggestSeq = 0;
function recentSearches() {
  return P.getJson('pc_recent_searches', []);
}
function saveRecentSearch(q) {
  const list = [q].concat(recentSearches()
    .filter(x => norm(x) !== norm(q))).slice(0, 8);
  P.set('pc_recent_searches', list);
}
function hideSuggest() {
  $('#suggest').innerHTML = '';
  $('#suggest').style.display = 'none';
}
function submitSearch(q) {
  q = String(q || '').trim();
  if (!q) return;
  closeSearch();
  saveRecentSearch(q);
  if (view === 'music') musicInto(q);
  else if (view === 'tv' && window.__tvDraw) window.__tvDraw(q);
  else runSearch(q);
}
async function showSuggest(q) {
  const box = $('#suggest');
  const seq = ++suggestSeq;
  if (!q || q.length < 2) { hideSuggest(); return; }
  const local = ['Dorama', 'C-drama', 'Anime', 'Comédia romântica',
    'Terror', 'Filme de ação', 'Romance', 'Suspense']
    .concat(recentSearches())
    .filter(x => norm(x).startsWith(norm(q)) && norm(x) !== norm(q));
  let remote = [];
  try { remote = await window.lilhub.ytmSuggest(q); } catch (e) {}
  if (seq !== suggestSeq) return;
  const seen = new Set();
  const all = local.concat(remote || []).filter(x => {
    const k = norm(x);
    if (!k || seen.has(k) || k === norm(q)) return false;
    seen.add(k); return true;
  }).slice(0, 4);
  if (!all.length) { hideSuggest(); return; }
  /* Pre-busca da sugestao principal: tocar nela abre na hora. */
  setTimeout(() => {
    if (seq === suggestSeq) musicSearch(all[0]).catch(() => {});
  }, 150);
  box.innerHTML = all.map(x => {
    const starts = norm(x).startsWith(norm(q));
    const label = starts
      ? esc(x.slice(0, q.length)) + '<b>' + esc(x.slice(q.length))
        + '</b>'
      : esc(x);
    return '<div data-q="' + esc(x) + '">' + label + '</div>';
  }).join('');
  box.style.display = 'block';
  box.querySelectorAll('div').forEach(d => {
    d.onclick = () => {
      $('#search').value = d.dataset.q;
      submitSearch(d.dataset.q);
    };
  });
}

/* ---------- eventos + inicio ---------- */
let lastQueueSave = 0, lastLyricTick = -1;
function onAudioTick(e) {
  if (e.target !== audio()) return;
  const a = audio(), s = currentSong();
  if (!s) return;
  $('#mb-cur').textContent = fmtT(a.currentTime);
  if (a.duration) {
    $('#mb-dur').textContent = fmtT(a.duration);
    if (document.activeElement !== $('#mb-seek'))
      $('#mb-seek').value = Math.floor(a.currentTime / a.duration * 1000);
  }
  const npSeek = $('#np-seek');
  if (npSeek && a.duration
      && document.activeElement !== npSeek) {
    npSeek.value = Math.floor(a.currentTime / a.duration * 1000);
    $('#np-cur').textContent = fmtT(a.currentTime);
    $('#np-dur').textContent = fmtT(a.duration);
  }
  const lyr = $('#np-lyrics');
  const tick = Math.floor((a.currentTime || 0) * 2);
  const sideLyr = $('#side-lyric');
  if (sideLyr && tick !== lastLyricTick)
    sideLyr.innerHTML = sideLyricHtml();
  if (lyr && tick !== lastLyricTick) {
    lastLyricTick = tick;
    lyr.innerHTML = karaokeHtml(a.currentTime || 0);
  }
  const clip = $('#np-clip');
  if (clip && !a.paused && clip.paused) clip.play().catch(() => {});
  if (clip && Math.abs((clip.currentTime || 0)
      - (a.currentTime || 0)) > 2)
    clip.currentTime = a.currentTime || 0;
  maybePrepareNext();
  maybeCrossfade();
  sleepTick();
  if (Date.now() - lastQueueSave > 10000 && !a.paused) {
    lastQueueSave = Date.now();
    saveQueueState();
  }
}
function bindEvents() {
  document.querySelectorAll('.nav').forEach(b => {
    b.onclick = () => setView(b.dataset.view);
  });
  $('#profile-chip').onclick = profilesModal;
  $('#account-chip').onclick = accountModal;
  $('#sync-state').onclick = accountModal;
  $('#sync-state').style.cursor = 'pointer';
  $('#detail').onclick = e => {
    if (e.target === $('#detail')) closeDetail();
  };
  $('#modal').onclick = e => {
    if (e.target !== $('#modal')) return;
    if (googleWaiting) window.lilhub.googleCancel();
    closeModal();
  };
  document.addEventListener('click', e => {
    const btn = e.target.closest('.search-open');
    if (btn) {
      if (btn.dataset.searchPos === 'tv' && $('#tv-q')) {
        $('#tv-q').focus(); $('#tv-q').select();
      } else openSearch(btn.dataset.searchPos);
      return;
    }
    const pop = $('#search-pop');
    if (pop && !pop.classList.contains('hidden')
        && !e.target.closest('#search-pop')) closeSearch();
  });
  const search = $('#search');
  search.oninput = () => {
    clearTimeout(suggestTimer);
    suggestTimer = setTimeout(() => showSuggest(search.value.trim()),
      80);
  };
  search.onkeydown = e => {
    if (e.key === 'Enter') submitSearch(search.value);
    else if (e.key === 'Escape') { closeSearch(); search.blur(); }
  };
  search.onblur = () => setTimeout(hideSuggest, 180);
  /* player de video */
  $('#player-close').innerHTML = icon('back');
  $('#player-close').onclick = closePlayer;
  $('#player-src').onchange = e => playSourceAt(Number(e.target.value));
  const v = $('#video');
  v.onclick = toggleVideoPlay;
  v.ondblclick = () => {
    const p = $('#player');
    if (document.fullscreenElement) document.exitFullscreen();
    else if (p.requestFullscreen) p.requestFullscreen();
  };
  $('#player').onmousemove = pokePlayerUi;
  v.onplay = () => { drawPlayerControls(); pokePlayerUi(); };
  v.onpause = () => { drawPlayerControls(); pokePlayerUi(); };
  let lastVideoSec = -1;
  v.ontimeupdate = () => {
    const sec = Math.floor(v.currentTime);
    if (sec !== lastVideoSec) { lastVideoSec = sec; videoTick(); }
  };
  v.onended = () => {
    if (!playCtx || !playCtx.it || playCtx.it.type !== 'series') {
      closePlayer(); return;
    }
    const key = playCtx.it.id + ':' + playCtx.season + ':'
      + playCtx.episode;
    if (P.get('set_auto_episode', true)
        && nextEpCancelled !== key) playNextEpisode();
    else closePlayer();
  };
  $('#v-seek').oninput = e => {
    if (v.duration)
      videoSeekTo(Number(e.target.value) / 1000 * v.duration);
  };
  /* barra de musica */
  $('#mb-prev').innerHTML = icon('prev');
  $('#mb-next').innerHTML = icon('next');
  $('#mb-play').innerHTML = icon('play');
  $('#mb-like').innerHTML = icon('heart');
  $('#mb-queue').innerHTML = icon('queue');
  $('#mb-expand').innerHTML = icon('expand');
  $('#mb-side').innerHTML = icon('panel');
  $('#mb-play').onclick = toggleMusicPlay;
  $('#mb-prev').onclick = prevSong;
  $('#mb-next').onclick = () => nextSong(false);
  $('#mb-like').onclick = () => {
    const s = currentSong();
    if (s) { toggleLike(s); updateMusicUi(); }
  };
  $('#mb-queue').onclick = () => {
    queueDrawerOpen = true; openNowPlaying();
  };
  $('#mb-expand').onclick = openNowPlaying;
  $('#mb-side').onclick = () => {
    if (!currentSong()) return;
    npSideWanted = !npSideWanted;
    drawSidePanel();
    updateMusicUi();
  };
  $('#mb-cover').onclick = openNowPlaying;
  $('#mb-meta').onclick = openNowPlaying;
  $('#mb-seek').oninput = e => {
    const a = audio();
    if (a.duration)
      a.currentTime = Number(e.target.value) / 1000 * a.duration;
  };
  $('#mb-vol').oninput = e => {
    volumeLevel = Number(e.target.value) / 100;
    if (!crossfading) audios().forEach(a => { a.volume = volumeLevel; });
  };
  audios().forEach(a => {
    a.ontimeupdate = onAudioTick;
    a.onplay = updateMusicUi;
    a.onpause = updateMusicUi;
    a.onended = () => {
      if (a === audio() && !crossfading) nextSong(true);
    };
  });
  /* downloads: pill com progresso */
  let pillTimer = 0;
  window.lilhub.onDownloadProgress(p => {
    const pill = $('#dl-pill');
    pill.classList.remove('hidden');
    pill.innerHTML = '<span class="arrow">' + icon('download')
      + '</span><span>' + esc(p.title) + '</span>'
      + '<span class="bar"><i style="width:' + (p.pct || 0)
      + '%"></i></span><span>' + (p.pct || 0) + '%</span>';
    clearTimeout(pillTimer);
  });
  window.lilhub.onDownloadDone(p => {
    const pill = $('#dl-pill');
    pill.classList.remove('hidden');
    pill.innerHTML = '<span class="arrow">'
      + icon(p.ok ? 'check' : 'x') + '</span><span>'
      + esc(p.ok ? 'Baixado: ' + p.title
        : 'Download não concluído: ' + p.title) + '</span>';
    clearTimeout(pillTimer);
    pillTimer = setTimeout(() => pill.classList.add('hidden'), 4200);
    if (view === 'downloads') renderDownloads($('#view'));
    if (!$('#nowplaying').classList.contains('hidden'))
      drawNowPlaying();
  });
  window.lilhub.onGoogleCode(code => {
    googleCode = String((code && code.userCode) || code || '');
    const el = $('#google-code');
    if (el) el.textContent = googleCode;
  });
  document.addEventListener('keydown', e => {
    const tag = (e.target.tagName || '').toLowerCase();
    const typing = tag === 'input' || tag === 'textarea'
      || tag === 'select';
    if (e.key === 'Escape') {
      if (loginGateActive && loginRequired()) {
        if (googleWaiting) window.lilhub.googleCancel();
        return;
      }
      if (!$('#search-pop').classList.contains('hidden'))
        closeSearch();
      else if (!$('#modal').classList.contains('hidden')) {
        if (googleWaiting) window.lilhub.googleCancel();
        closeModal();
      } else if (!$('#detail').classList.contains('hidden'))
        closeDetail();
      else if (!$('#nowplaying').classList.contains('hidden'))
        closeNowPlaying();
      else if (!$('#player').classList.contains('hidden'))
        closePlayer();
      return;
    }
    if (loginGateActive && loginRequired()) return;
    if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K')) {
      e.preventDefault(); openSearch(view); return;
    }
    if (typing) return;
    const playerOpen = !$('#player').classList.contains('hidden');
    if (e.key === ' ') {
      e.preventDefault();
      if (playerOpen) toggleVideoPlay();
      else toggleMusicPlay();
    } else if (e.key === 'ArrowRight') {
      if (playerOpen) videoSeekTo(v.currentTime + 10);
      else if (currentSong()) audio().currentTime += 10;
    } else if (e.key === 'ArrowLeft') {
      if (playerOpen) videoSeekTo(v.currentTime - 10);
      else if (currentSong()) audio().currentTime -= 10;
    } else if ((e.key === 'f' || e.key === 'F') && playerOpen) {
      const p = $('#player');
      if (document.fullscreenElement) document.exitFullscreen();
      else if (p.requestFullscreen) p.requestFullscreen();
    } else if ((e.key === 'm' || e.key === 'M') && playerOpen) {
      v.muted = !v.muted;
    }
  });
  window.addEventListener('beforeunload', () => {
    saveVideoProgress();
    if (queue.length) saveQueueState();
    if (msLeader === msDeviceId() && currentSong())
      msPublish(true);
  });
}
function onRemoteApplied() {
  applySkinPc();
  msLastPollAt = 0;
  drawProfileChip();
  drawAccountChip(window.Account.state());
  if (!currentSong()) restoreQueueState();
  updateMusicUi();
  /* Nao re-renderiza a tela atual: o sync roda a cada 2 min e
     setView jogava a rolagem pro topo e fechava a categoria
     aberta. Dados novos aparecem na proxima navegacao; skin,
     perfil, conta e musica ja atualizam acima. */
  if (!$('#nowplaying').classList.contains('hidden'))
    drawNowPlaying();
}
async function init() {
  DATA = window.LILHUB_DATA || DATA;
  applySkinPc();
  bindEvents();
  drawProfileChip();
  await window.Account.init({ onSyncUi, onRemoteApplied });
  drawProfileChip();
  drawAccountChip(window.Account.state());
  restoreQueueState();
  updateMusicUi();
  if (showLoginGate()) {
    window.lilhub.version().then(v => {
      if (v) $('#ver').textContent = 'v' + v;
    }).catch(() => {});
    return;
  }
  startAppServices();
  setView('cine');
  window.lilhub.version().then(v => {
    if (v) $('#ver').textContent = 'v' + v;
  }).catch(() => {});
}
init();
