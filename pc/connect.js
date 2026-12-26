'use strict';
/* Connect v2 (PC): logica pura do protocolo de sessao unica
   por perfil + maquina de playback de fonte unica.
   Documento existente users/{uid}/state/music_now, campos
   string now/queue. now v2: {v:2, updatedAt, sessions,
   devices}; queue v2: {v:2, byProfile}. Leitura legada v1
   (plana) vira sessao/fila do perfil dela; escrita sempre v2
   preservando outros perfis. Sem DOM, sem rede: o renderer
   (app.js) e o harness Node usam as mesmas regras daqui.

   SCHEMA CANONICO UNICO (PC e Android, escrita):
     now = {v:2, updatedAt,
       sessions:{profileId:{
         profileId, activeDeviceId, deviceName, platform,
         song, posMs, durMs, playing, released, updatedAt,
         sessionUpdatedAt, seq, commandId,
         volume:0..100|null, volumeScale:100 (se conhecido),
         lastCommandId, commandAckAt,
         command: null | {
           commandId, targetDeviceId, originDeviceId,
           profileId, type, payload, createdAt, expiresAt}}},
       devices:{deviceId:{deviceId, deviceName, platform,
         profileId, lastSeen, isPlaying}}}
     queue = {v:2, byProfile:{profileId:{songs, index,
       shuffle, repeat, at, device, profileId}}}
   Android escreve volume desconhecido como -1 (PC: null);
   nos dois, volume conhecido e 0..100 com volumeScale:100.
   O ack do ativo e lastCommandId=commandId +
   commandAckAt + command=null na sessao publicada.
   Tipos canonicos: play|pause|toggle|next|prev|seek|
   shuffle|repeat|infinity|select|playSong|queue|queueAdd|
   queueRemove|queueMove|queueClearUpcoming|queueShuffle|
   volume|castVideo. Payloads canonicos:
     play/pause/toggle/queueClearUpcoming/queueShuffle: {}
     next/prev: {count:1..20}
     seek: {posMs}  shuffle: {shuffle}  repeat: {repeat:0|1|2}
     infinity: {enabled}
     select: {index, songId, songs?, song?, shuffle?, repeat?}
     playSong: {song, queue:[song], index, shuffle, repeat}
     queue: {queue:{songs, index, shuffle, repeat}}
     queueAdd: {song, position:'next'|'end'|'auto',
       dedupeUpcoming?}
     queueRemove: {index, songId}
     queueMove: {fromIndex, toIndex, songId}
     volume: {level:0..100, levelScale:100} e/ou
       {delta:-100..100, deltaScale:100}
     castVideo: {item:{id,kind2,title,origTitle,image,
       backdrop,extra,extra2,ageRating,imdbId,sub},
       season, episode, posMs, playing} -- Cast pra
       TV/projetor do mesmo perfil, mesmo documento/campos.
       Payload NUNCA leva URL/token/cabecalho: quem recebe
       resolve a fonte dele. Alvo nao precisa ser o ativo
       da musica e a sessao pode estar released; ack e o
       lastCommandId da sessao, igual aos outros comandos.
   LEITURA TOLERANTE LEGADA (nunca escrita): comando tambem
   em now.commands[profileId] (Android antigo), dobrado pra
   sessions[profileId].command (mesmo commandId nos dois
   lugares = um so; diferente = o mais novo; ackado some);
   aliases previous, jumpQueue/playQueue->select,
   queuePlayNext->queueAdd next, queueClear->
   queueClearUpcoming, queueReorder->queueMove; payloads
   seek positionMs/pos, select songs+index ou index+songId
   ou queue{...}, queueMove index/to, volume level/delta
   legado 0..1 detectavel (sem *Scale: 0<level<=1 e fracao,
   level>1 e percentual; 0<|delta|<1 e fracao, senao pontos)
   e volume de sessao legado 0..1 (sem volumeScale:
   0<volume<=1 e fracao). O *Scale:100 canonico resolve o
   1% x 100% legado, que sem marcador e ambiguo. */
(function (root) {
  const ONLINE_MS = 35000;      // presenca: online ate 35s
  const GATE_FRESH_MS = 20000;  // sessao tocando fresca p/ gate
  const DEVICE_PRUNE_MS = 10 * 60 * 1000;
  const RACE_MS = 3000;         // claims simultaneos
  const SNAPSHOT_STALE_MS = 6000;
  const HEARTBEAT_MS = 12000;
  const SESSION_PUBLISH_MS = 8000;
  const ADVANCE_LOCK_MS = 1200; // ended x next manual
  const COMMAND_TTL_MS = 30000; // comando remoto expira
  const COMMAND_TYPES = new Set(['play', 'pause', 'toggle',
    'next', 'prev', 'seek', 'shuffle', 'repeat', 'infinity',
    'select', 'playSong', 'queue', 'queueAdd', 'queueRemove',
    'queueMove', 'queueClearUpcoming', 'queueShuffle',
    'volume', 'castVideo']);
  const TYPE_ALIASES = {
    previous: 'prev', jumpqueue: 'select',
    playqueue: 'select', queueplaynext: 'queueAdd',
    queueclear: 'queueClearUpcoming',
    queuereorder: 'queueMove',
  };
  const BAD_KEYS = new Set(['__proto__', 'constructor',
    'prototype']);

  const num = (v, d) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : (d || 0);
  };
  const str = v => (v == null ? '' : String(v));
  function clone(v) {
    if (v == null || typeof v !== 'object') return v;
    try { return JSON.parse(JSON.stringify(v)); }
    catch (e) { return null; }
  }
  function cleanMap(obj) {
    const out = {};
    if (!obj || typeof obj !== 'object') return out;
    Object.keys(obj).forEach(k => {
      if (!BAD_KEYS.has(k)) out[k] = obj[k];
    });
    return out;
  }
  function normSong(s) {
    if (!s || typeof s !== 'object' || !s.id) return null;
    return clone(s);
  }
  const clampVolume = v => Math.max(0, Math.min(100,
    Math.round(num(v, 90))));
  /* Volume pra percentual 0..100 (null = desconhecido).
     Canonico traz scale:100; legado sem marcador: fracao
     0..1 detectavel (0<valor<=1), acima disso percentual. */
  function volumeToPercent(raw, scale) {
    if (raw == null || raw === '') return null;
    const v = Number(raw);
    if (!Number.isFinite(v) || v < 0) return null;
    if (num(scale) === 100) return clampVolume(v);
    if (v > 0 && v <= 1) return clampVolume(v * 100);
    return clampVolume(v);
  }
  function deltaToPercent(raw, scale) {
    const v = Number(raw);
    if (!Number.isFinite(v)) return 0;
    let d = v;
    if (num(scale) !== 100 && v !== 0 && Math.abs(v) < 1)
      d = v * 100; // delta legado em fracao 0..1
    return Math.max(-100, Math.min(100, Math.round(d * 10) / 10));
  }
  function canonicalType(rawType) {
    const t = str(rawType).trim();
    if (COMMAND_TYPES.has(t)) return t;
    const alias = TYPE_ALIASES[t.toLowerCase()];
    if (alias) return alias;
    const lower = t.toLowerCase();
    for (const known of COMMAND_TYPES)
      if (known.toLowerCase() === lower) return known;
    return t; // desconhecido: le e confirma, nao aplica
  }
  /* Payload de qualquer frente -> payload canonico. Campos
     extras sao preservados (compatibilidade futura); as
     chaves legadas conhecidas somem. */
  function canonicalPayload(type, rawType, rawPayload) {
    const p = (rawPayload && typeof rawPayload === 'object'
      && !Array.isArray(rawPayload)) ? clone(rawPayload) : {};
    if (!p) return {};
    const rawLower = str(rawType).trim().toLowerCase();
    if (type === 'seek') {
      const pos = p.posMs != null ? p.posMs
        : p.positionMs != null ? p.positionMs : p.pos;
      p.posMs = Math.max(0, Math.round(num(pos)));
      delete p.positionMs; delete p.pos;
    } else if (type === 'next' || type === 'prev') {
      p.count = Math.max(1, Math.min(20,
        Math.round(num(p.count, 1)) || 1));
    } else if (type === 'shuffle') {
      if (p.shuffle == null && p.enabled != null)
        p.shuffle = !!p.enabled;
      if (p.shuffle != null) p.shuffle = !!p.shuffle;
      delete p.enabled;
    } else if (type === 'repeat') {
      if (p.repeat != null)
        p.repeat = Math.max(0, Math.min(2,
          Math.round(num(p.repeat))));
    } else if (type === 'infinity') {
      if (p.enabled == null && p.infinity != null)
        p.enabled = !!p.infinity;
      if (p.enabled != null) p.enabled = !!p.enabled;
      delete p.infinity;
    } else if (type === 'volume') {
      if (p.level == null && p.volume != null) p.level = p.volume;
      delete p.volume;
      if (p.level != null) {
        p.level = volumeToPercent(p.level, p.levelScale);
        p.levelScale = 100;
      }
      if (p.delta != null) {
        p.delta = deltaToPercent(p.delta, p.deltaScale);
        p.deltaScale = 100;
      }
    } else if (type === 'queueAdd') {
      if (rawLower === 'queueplaynext') {
        p.position = 'next';
        if (p.dedupeUpcoming == null) p.dedupeUpcoming = true;
      }
      if (p.position !== 'next' && p.position !== 'end'
          && p.position !== 'auto')
        p.position = p.next ? 'next' : 'auto';
      delete p.next;
      if (p.song && p.song.id && !p.songId) p.songId = p.song.id;
    } else if (type === 'queueRemove') {
      if (p.index == null)
        p.index = p.at != null ? p.at : p.fromIndex;
      if (p.index != null) p.index = Math.round(num(p.index));
      delete p.at; delete p.fromIndex;
    } else if (type === 'queueMove') {
      if (p.fromIndex == null)
        p.fromIndex = p.index != null ? p.index
          : p.from != null ? p.from : p.at;
      if (p.toIndex == null)
        p.toIndex = p.to != null ? p.to
          : p.destinationIndex != null ? p.destinationIndex
          : (p.fromIndex != null && p.dir != null
            ? num(p.fromIndex) + num(p.dir) : null);
      if (p.fromIndex != null)
        p.fromIndex = Math.round(num(p.fromIndex));
      if (p.toIndex != null)
        p.toIndex = Math.round(num(p.toIndex));
      delete p.index; delete p.from; delete p.at;
      delete p.to; delete p.destinationIndex; delete p.dir;
    } else if (type === 'select') {
      if (Array.isArray(p.queue) && !Array.isArray(p.songs))
        p.songs = p.queue;
      if (p.queue && typeof p.queue === 'object'
          && !Array.isArray(p.queue)) {
        const q = p.queue;
        if (!Array.isArray(p.songs) && Array.isArray(q.songs))
          p.songs = q.songs;
        if (p.index == null && q.index != null) p.index = q.index;
        if (p.shuffle == null && q.shuffle != null)
          p.shuffle = !!q.shuffle;
        if (p.repeat == null && q.repeat != null)
          p.repeat = Math.max(0, Math.min(2,
            Math.round(num(q.repeat))));
      }
      delete p.queue;
      if (Array.isArray(p.songs))
        p.songs = p.songs.filter(x => x && x.id);
      if (p.index != null) p.index = Math.round(num(p.index));
      if (!p.songId && p.song && p.song.id) p.songId = p.song.id;
      if (!p.songId && Array.isArray(p.songs)
          && p.index != null && p.songs[p.index])
        p.songId = p.songs[p.index].id;
    } else if (type === 'playSong') {
      if (!Array.isArray(p.queue) && Array.isArray(p.songs))
        p.queue = p.songs;
      delete p.songs;
      if (Array.isArray(p.queue))
        p.queue = p.queue.filter(x => x && x.id);
      if ((!Array.isArray(p.queue) || !p.queue.length)
          && p.song && p.song.id) {
        p.queue = [p.song];
        if (p.index == null) p.index = 0;
      }
      if (p.index != null) p.index = Math.round(num(p.index));
      if (!p.song && Array.isArray(p.queue)
          && p.queue[p.index || 0])
        p.song = p.queue[p.index || 0];
      if (!p.songId && p.song && p.song.id) p.songId = p.song.id;
      if (p.shuffle != null) p.shuffle = !!p.shuffle;
      if (p.repeat != null)
        p.repeat = Math.max(0, Math.min(2,
          Math.round(num(p.repeat))));
    } else if (type === 'queue') {
      if (Array.isArray(p.queue))
        p.queue = { songs: p.queue, index: num(p.index),
          shuffle: !!p.shuffle, repeat: num(p.repeat) };
      if ((!p.queue || typeof p.queue !== 'object')
          && Array.isArray(p.songs))
        p.queue = { songs: p.songs, index: num(p.index),
          shuffle: !!p.shuffle, repeat: num(p.repeat) };
      if (p.queue && typeof p.queue === 'object') {
        const q = p.queue;
        q.songs = (Array.isArray(q.songs) ? q.songs : [])
          .filter(x => x && x.id);
        q.index = Math.max(0, Math.round(num(q.index)));
        q.shuffle = !!q.shuffle;
        q.repeat = Math.max(0, Math.min(2,
          Math.round(num(q.repeat))));
        p.queue = q;
      }
      delete p.songs; delete p.index;
      delete p.shuffle; delete p.repeat;
    } else if (type === 'castVideo') {
      /* Allowlist fechada igual ao Android: URL assinada,
         token, cabecalho ou qualquer extra nao atravessa,
         nem na leitura nem na escrita. */
      const out = {};
      const item = (p.item && typeof p.item === 'object'
        && !Array.isArray(p.item)) ? p.item : null;
      if (item) {
        const clean = {};
        ['id', 'kind2', 'title', 'origTitle', 'image',
          'backdrop', 'extra', 'extra2', 'ageRating',
          'imdbId', 'sub'].forEach(k => {
          const v = str(item[k]);
          if (v) clean[k] = v.slice(0, 600);
        });
        out.item = clean;
      }
      out.season = Math.max(1, Math.min(99,
        Math.round(num(p.season, 1)) || 1));
      out.episode = Math.max(1, Math.min(999,
        Math.round(num(p.episode, 1)) || 1));
      out.posMs = Math.max(0, Math.round(num(p.posMs)));
      out.playing = !!p.playing;
      return out;
    }
    return p;
  }
  /* Comando (leitura tolerante): normaliza tipo/payload e
     completa expiresAt legado. targetFallback = ativo da
     sessao onde o comando legado estava pendurado. */
  function normCommand(raw, profileId, targetFallback) {
    if (!raw || typeof raw !== 'object') return null;
    const type = canonicalType(raw.type);
    if (!type) return null;
    const commandId = str(raw.commandId);
    const targetDeviceId = str(raw.targetDeviceId
      || targetFallback || '');
    const originDeviceId = str(raw.originDeviceId);
    const pid = str(raw.profileId || profileId || '');
    const createdAt = num(raw.createdAt);
    if (!commandId || !targetDeviceId || !pid || !createdAt)
      return null;
    let expiresAt = num(raw.expiresAt);
    if (!expiresAt || expiresAt <= createdAt)
      expiresAt = createdAt + COMMAND_TTL_MS;
    return {
      commandId, targetDeviceId, originDeviceId,
      profileId: pid, type,
      payload: canonicalPayload(type, raw.type, raw.payload),
      createdAt, expiresAt,
    };
  }
  /* Escrita do seguidor: so canonico (tipo conhecido). */
  function buildCommand(fields) {
    const nowMs = num(fields.nowMs);
    const cmd = normCommand({
      commandId: fields.commandId
        || makeCommandId(fields.originDeviceId, nowMs,
          fields.rand),
      targetDeviceId: fields.targetDeviceId,
      originDeviceId: fields.originDeviceId,
      profileId: fields.profileId,
      type: fields.type,
      payload: fields.payload || {},
      createdAt: nowMs,
      expiresAt: nowMs + COMMAND_TTL_MS,
    }, fields.profileId);
    if (!cmd || !COMMAND_TYPES.has(cmd.type)
        || !cmd.originDeviceId)
      return null;
    return cmd;
  }
  const commandExpired = (cmd, nowMs) => !cmd
    || nowMs > num(cmd.expiresAt,
      num(cmd.createdAt) + COMMAND_TTL_MS)
    || num(cmd.createdAt) > nowMs + 60000;
  /* Valida comando recebido: alvo sou eu, perfil certo,
     origem e outro aparelho, nao expirado, nao repetido
     (dedupe por commandId visto + ack publicado). */
  function validateCommand(cmd, opts) {
    const c = normCommand(cmd, opts.profileId,
      opts.myDeviceId);
    if (!c) return { ok: false, reason: 'invalid' };
    if (c.profileId !== opts.profileId)
      return { ok: false, reason: 'profile', command: c };
    if (c.targetDeviceId !== opts.myDeviceId)
      return { ok: false, reason: 'target', command: c };
    if (c.originDeviceId && c.originDeviceId === opts.myDeviceId)
      return { ok: false, reason: 'self', command: c };
    if (commandExpired(c, opts.nowMs))
      return { ok: false, reason: 'expired', command: c };
    if (c.commandId === opts.lastCommandId
        || (opts.seen && opts.seen.has(c.commandId)))
      return { ok: false, reason: 'duplicate', command: c };
    return { ok: true, command: c };
  }
  function volumeAfter(current, payload) {
    const p = canonicalPayload('volume', 'volume', payload);
    if (p.level != null) return clampVolume(p.level);
    if (p.delta != null)
      return clampVolume(clampVolume(current) + p.delta);
    return clampVolume(current);
  }
  /* Operacao de fila pura (ativo e seguidor otimista usam a
     mesma): devolve {queue, index, changed, shuffle, repeat}
     (shuffle/repeat so quando o comando os define). songId
     confere a posicao; se a fila andou, procura pelo id.
     Aceita os tipos/payloads das duas frentes ja
     normalizados por normCommand (e tolera crus). */
  function applyQueueCommand(queueIn, indexIn, cmdIn) {
    const queue = (Array.isArray(queueIn) ? queueIn : [])
      .filter(s => s && s.id).map(clone);
    let index = queue.length
      ? Math.max(0, Math.min(num(indexIn), queue.length - 1))
      : 0;
    const cmd = cmdIn && cmdIn.commandId
      ? normCommand(cmdIn, cmdIn.profileId,
          cmdIn.targetDeviceId)
      : (cmdIn ? { type: canonicalType(cmdIn.type),
          payload: canonicalPayload(
            canonicalType(cmdIn.type), cmdIn.type,
            cmdIn.payload) } : null);
    if (!cmd) return { queue, index, changed: false };
    const p = cmd.payload || {};
    const curId = queue[index] && queue[index].id;
    const findAt = (at, songId) => {
      const i = num(at, -1);
      if (i >= 0 && i < queue.length
          && (!songId || queue[i].id === songId)) return i;
      return songId ? queue.findIndex(s => s.id === songId) : -1;
    };
    let changed = false;
    const out = () => ({ queue, index, changed });
    if (cmd.type === 'queueAdd' && p.song && p.song.id) {
      if (p.dedupeUpcoming)
        for (let i = queue.length - 1; i > index; i--)
          if (queue[i].id === p.song.id) queue.splice(i, 1);
      let at;
      if (p.position === 'next')
        at = Math.min(queue.length, index + 1);
      else if (p.position === 'auto') {
        at = queue.length;
        for (let i = index + 1; i < queue.length; i++)
          if (!queue[i].manualQueue) { at = i; break; }
      } else at = queue.length;
      queue.splice(at, 0, clone(p.song));
      changed = true;
    } else if (cmd.type === 'queueRemove') {
      const at = findAt(p.index, p.songId);
      if (at >= 0 && at !== index) {
        queue.splice(at, 1);
        if (at < index) index--;
        changed = true;
      }
    } else if (cmd.type === 'queueMove') {
      const from = findAt(p.fromIndex, p.songId);
      const to = Math.max(0, Math.min(num(p.toIndex),
        queue.length - 1));
      if (from >= 0 && from !== to && from !== index) {
        const moved = queue.splice(from, 1)[0];
        queue.splice(to, 0, moved);
        const ni = queue.findIndex(s => s.id === curId);
        if (ni >= 0) index = ni;
        changed = true;
      }
    } else if (cmd.type === 'queueClearUpcoming') {
      if (queue.length > index + 1) {
        queue.length = index + 1;
        changed = true;
      }
    } else if (cmd.type === 'queueShuffle') {
      /* Manuais primeiro, automaticas embaralhadas (mesma
         regra do Android); atual e historico intactos. */
      const manual = [], auto = [];
      for (let i = index + 1; i < queue.length; i++)
        (queue[i].manualQueue ? manual : auto).push(queue[i]);
      for (let i = auto.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        const tmp = auto[i]; auto[i] = auto[j]; auto[j] = tmp;
      }
      queue.length = index + 1;
      manual.concat(auto).forEach(x => queue.push(x));
      changed = true;
      return { queue, index, changed, shuffle: true,
        repeat: p.repeat };
    } else if (cmd.type === 'select'
        && Array.isArray(p.songs) && p.songs.length) {
      const list = p.songs.filter(x => x && x.id).map(clone);
      if (list.length) {
        let at = Math.max(0, Math.min(num(p.index),
          list.length - 1));
        if (p.songId && list[at].id !== p.songId) {
          const f = list.findIndex(x => x.id === p.songId);
          if (f >= 0) at = f;
        }
        return { queue: list, index: at, changed: true,
          shuffle: p.shuffle, repeat: p.repeat };
      }
    } else if (cmd.type === 'select') {
      const at = findAt(p.index, p.songId);
      if (at >= 0) { index = at; changed = true; }
      return { queue, index, changed, shuffle: p.shuffle,
        repeat: p.repeat };
    } else if (cmd.type === 'playSong'
        && Array.isArray(p.queue) && p.queue.length) {
      const list = p.queue.filter(x => x && x.id).map(clone);
      if (list.length) {
        let at = Math.max(0, Math.min(num(p.index),
          list.length - 1));
        const wantId = p.songId || (p.song && p.song.id);
        if (wantId && list[at].id !== wantId) {
          const f = list.findIndex(x => x.id === wantId);
          if (f >= 0) at = f;
        }
        return { queue: list, index: at, changed: true,
          shuffle: p.shuffle, repeat: p.repeat };
      }
    } else if (cmd.type === 'queue' && p.queue
        && Array.isArray(p.queue.songs)) {
      /* Estado inteiro da fila (seguidor Android): adota sem
         trocar a faixa que esta tocando aqui; se ela nao
         esta na fila nova, entra na posicao pedida. */
      const q = p.queue;
      const list = q.songs.filter(x => x && x.id).map(clone);
      if (list.length) {
        let at = Math.max(0, Math.min(num(q.index),
          list.length - 1));
        if (curId && list[at].id !== curId) {
          const f = list.findIndex(x => x.id === curId);
          if (f >= 0) at = f;
          else list.splice(at, 0, clone(queue[index]));
        }
        return { queue: list, index: at, changed: true,
          shuffle: q.shuffle, repeat: q.repeat };
      }
    }
    return out();
  }
  function normSession(raw, profileId) {
    if (!raw || typeof raw !== 'object') return null;
    const activeDeviceId = str(raw.activeDeviceId
      || raw.device || '');
    if (!activeDeviceId) return null;
    const updatedAt = num(raw.updatedAt);
    /* Isolamento estrito: a chave do mapa e o perfil; um
       profileId divergente dentro da sessao nao muda o dono
       (sessao do perfil B gravada sob a chave A continua
       sendo lida como A, nunca adota/comanda B). */
    const pid = str(profileId || raw.profileId || '');
    const volume = volumeToPercent(raw.volume,
      raw.volumeScale);
    const session = {
      profileId: pid,
      activeDeviceId,
      deviceName: str(raw.deviceName || ''),
      deviceModel: str(raw.deviceModel || ''),
      deviceNickname: str(raw.deviceNickname || ''),
      platform: str(raw.platform || raw.kind || ''),
      song: normSong(raw.song),
      posMs: Math.max(0, num(raw.posMs)),
      durMs: Math.max(0, num(raw.durMs)),
      playing: !!raw.playing,
      released: !!raw.released,
      updatedAt,
      sessionUpdatedAt: num(raw.sessionUpdatedAt, updatedAt),
      seq: num(raw.seq),
      commandId: str(raw.commandId || ''),
      volume,
      command: raw.command
        && raw.command.profileId
        && str(raw.command.profileId) !== pid
        ? null
        : normCommand(raw.command, pid, activeDeviceId),
      lastCommandId: str(raw.lastCommandId || ''),
      commandAckAt: num(raw.commandAckAt),
    };
    if (volume != null) session.volumeScale = 100;
    /* Ack ja publicado limpa o comando na leitura: o mesmo
       commandId nao aplica de novo nem ressuscita no merge. */
    if (session.command
        && session.command.commandId === session.lastCommandId)
      session.command = null;
    return session;
  }
  function normDevice(raw, deviceId) {
    if (!raw || typeof raw !== 'object') return null;
    const id = str(raw.deviceId || deviceId || '');
    if (!id) return null;
    return {
      deviceId: id,
      deviceName: str(raw.deviceName || ''),
      deviceModel: str(raw.deviceModel || ''),
      deviceNickname: str(raw.deviceNickname || ''),
      platform: str(raw.platform || raw.kind || ''),
      profileId: str(raw.profileId || ''),
      lastSeen: num(raw.lastSeen),
      isPlaying: !!raw.isPlaying,
    };
  }
  function emptyNow() {
    return { v: 2, updatedAt: 0, sessions: {}, devices: {} };
  }
  function emptyQueue() { return { v: 2, byProfile: {} }; }
  /* Dobra o comando legado now.commands[pid] pra dentro da
     sessao (canonico). Mesmo commandId nos dois lugares =
     um so; ids diferentes = o mais novo vence (empate: o
     canonico); ackado some. Sem sessao, sintetiza uma
     minima (sem faixa, sem tocar) pra o comando pendente
     nao sumir num heartbeat de outro perfil. */
  function foldLegacyCommands(doc, rawCommands) {
    const commands = cleanMap(rawCommands);
    Object.keys(commands).forEach(pid => {
      const session = doc.sessions[pid] || null;
      if (commands[pid] && commands[pid].profileId
          && str(commands[pid].profileId) !== pid) return;
      const legacy = normCommand(commands[pid], pid,
        session && session.activeDeviceId);
      if (!legacy) return;
      if (!session) {
        const synth = normSession({
          profileId: pid,
          activeDeviceId: legacy.targetDeviceId,
          song: null, playing: false, released: false,
          updatedAt: legacy.createdAt, sessionUpdatedAt: 0,
          volume: null, command: legacy,
        }, pid);
        if (synth) doc.sessions[pid] = synth;
        return;
      }
      const current = session.command;
      let chosen = current;
      if (!current
          || legacy.createdAt > current.createdAt)
        chosen = legacy;
      session.command = chosen
        && chosen.commandId === session.lastCommandId
        ? null : chosen;
    });
    return doc;
  }

  /* now v1 plano {device,kind,song,posMs,...,profile} vira
     sessao do perfil + device sintetizado (lastSeen =
     updatedAt, pra gate/TTL valerem igual). */
  function parseNow(raw) {
    const doc = emptyNow();
    if (!raw || typeof raw !== 'object') return doc;
    if (num(raw.v) >= 2 || raw.sessions || raw.devices
        || raw.commands) {
      doc.updatedAt = num(raw.updatedAt);
      const sessions = cleanMap(raw.sessions);
      Object.keys(sessions).forEach(pid => {
        const s = normSession(sessions[pid], pid);
        if (s) doc.sessions[pid] = s;
      });
      const devices = cleanMap(raw.devices);
      Object.keys(devices).forEach(id => {
        const d = normDevice(devices[id], id);
        if (d) doc.devices[id] = d;
      });
      return foldLegacyCommands(doc, raw.commands);
    }
    const profileId = str(raw.profile || raw.profileId
      || 'perfil1');
    const s = normSession({
      profileId,
      activeDeviceId: raw.device,
      deviceName: raw.deviceName
        || (raw.kind === 'pc' ? 'PC' : str(raw.kind || '')),
      platform: raw.kind,
      song: raw.song, posMs: raw.posMs, durMs: raw.durMs,
      playing: raw.playing, released: raw.released,
      updatedAt: raw.updatedAt,
      sessionUpdatedAt: raw.updatedAt,
      seq: raw.seq, commandId: '',
      volume: raw.volume, volumeScale: raw.volumeScale,
      lastCommandId: raw.lastCommandId,
      commandAckAt: raw.commandAckAt,
      command: raw.command,
    }, profileId);
    if (s) {
      doc.sessions[profileId] = s;
      doc.updatedAt = s.updatedAt;
      doc.devices[s.activeDeviceId] = {
        deviceId: s.activeDeviceId,
        deviceName: s.deviceName,
        deviceModel: s.deviceModel || '',
        deviceNickname: s.deviceNickname || '',
        platform: s.platform,
        profileId, lastSeen: s.updatedAt,
        isPlaying: s.playing && !s.released,
      };
    }
    return foldLegacyCommands(doc, raw.commands);
  }
  function normQueueEntry(raw, profileId) {
    if (!raw || typeof raw !== 'object') return null;
    const songs = Array.isArray(raw.songs)
      ? raw.songs.filter(x => x && x.id).map(clone) : [];
    return {
      songs,
      index: Math.max(0, Math.min(num(raw.index),
        Math.max(0, songs.length - 1))),
      shuffle: !!raw.shuffle,
      repeat: num(raw.repeat),
      at: num(raw.at),
      device: str(raw.device || ''),
      profileId: str(profileId || raw.profileId || ''),
    };
  }
  /* queue v1 plana vira byProfile[perfil]; o perfil vem da
     propria fila ou do fallback (perfil do now v1 pareado). */
  function parseQueue(raw, fallbackProfileId) {
    const doc = emptyQueue();
    if (!raw || typeof raw !== 'object') return doc;
    if (num(raw.v) >= 2 || raw.byProfile) {
      const by = cleanMap(raw.byProfile);
      Object.keys(by).forEach(pid => {
        const e = normQueueEntry(by[pid], pid);
        if (e) doc.byProfile[pid] = e;
      });
      return doc;
    }
    if (Array.isArray(raw.songs)) {
      const pid = str(raw.profile || raw.profileId
        || fallbackProfileId || 'perfil1');
      const e = normQueueEntry(raw, pid);
      if (e) doc.byProfile[pid] = e;
    }
    return doc;
  }
  function parseDoc(nowRaw, queueRaw) {
    const now = parseNow(nowRaw);
    let fallback = '';
    if (nowRaw && typeof nowRaw === 'object'
        && num(nowRaw.v) < 2)
      fallback = str(nowRaw.profile || nowRaw.profileId || '');
    return { now, queue: parseQueue(queueRaw, fallback) };
  }
  function pruneDevices(devices, nowMs) {
    const out = {};
    Object.keys(devices || {}).forEach(id => {
      const d = devices[id];
      if (d && nowMs - num(d.lastSeen) <= DEVICE_PRUNE_MS)
        out[id] = d;
    });
    return out;
  }
  const isOnline = (device, nowMs) => !!device
    && nowMs - num(device.lastSeen) <= ONLINE_MS
    && num(device.lastSeen) > 0;
  function onlineDevices(nowDoc, profileId, nowMs) {
    return Object.values((nowDoc && nowDoc.devices) || {})
      .filter(d => d && d.profileId === profileId
        && isOnline(d, nowMs))
      .sort((a, b) => num(b.lastSeen) - num(a.lastSeen));
  }
  function sessionOf(nowDoc, profileId) {
    return (nowDoc && nowDoc.sessions
      && nowDoc.sessions[profileId]) || null;
  }
  function extrapolatedPosMs(session, nowMs) {
    if (!session) return 0;
    let pos = Math.max(0, num(session.posMs));
    if (session.playing && !session.released)
      pos += Math.max(0, nowMs - num(session.updatedAt));
    const dur = num(session.durMs);
    if (dur > 0) pos = Math.min(pos, dur);
    return Math.floor(pos);
  }
  function makeCommandId(deviceId, nowMs, rand) {
    const r = rand != null ? rand
      : Math.random().toString(16).slice(2, 10);
    return str(deviceId) + ':' + num(nowMs) + ':' + r;
  }
  function buildSession(fields) {
    /* Construcao interna ja e canonica: volume em 0..100. */
    const f = Object.assign({}, fields);
    if (f.volume != null && f.volumeScale == null)
      f.volumeScale = 100;
    return normSession(f, f.profileId);
  }
  /* Claim: eu viro o ativo (mesma fila/faixa/posicao pedida
     ou a da sessao, extrapolada). */
  function claimSession(session, opts) {
    const nowMs = num(opts.nowMs);
    return buildSession({
      profileId: opts.profileId,
      activeDeviceId: opts.deviceId,
      deviceName: opts.deviceName || '',
      deviceModel: opts.deviceModel || '',
      deviceNickname: opts.deviceNickname || '',
      platform: opts.platform || '',
      song: opts.song || (session && session.song) || null,
      posMs: opts.posMs != null ? opts.posMs
        : extrapolatedPosMs(session, nowMs),
      durMs: opts.durMs != null ? opts.durMs
        : (session ? session.durMs : 0),
      playing: opts.playing != null ? !!opts.playing : true,
      released: false,
      updatedAt: nowMs,
      sessionUpdatedAt: nowMs,
      seq: num(opts.seq),
      commandId: opts.commandId
        || makeCommandId(opts.deviceId, nowMs, opts.rand),
      volume: opts.volume != null ? opts.volume
        : (session ? session.volume : null),
      command: null,
      lastCommandId: session ? session.lastCommandId : '',
      commandAckAt: session ? session.commandAckAt : 0,
    });
  }
  /* Transferencia: ativo vira o destino, playing preservado,
     posicao extrapolada, comando novo pro destino comecar. */
  function transferSession(session, target, opts) {
    const nowMs = num(opts.nowMs);
    return buildSession({
      profileId: opts.profileId
        || (session && session.profileId) || '',
      activeDeviceId: target.deviceId,
      deviceName: target.deviceName || '',
      deviceModel: target.deviceModel || '',
      deviceNickname: target.deviceNickname || '',
      platform: target.platform || '',
      song: opts.song || (session && session.song) || null,
      posMs: opts.posMs != null ? opts.posMs
        : extrapolatedPosMs(session, nowMs),
      durMs: opts.durMs != null ? opts.durMs
        : (session ? session.durMs : 0),
      playing: opts.playing != null ? !!opts.playing
        : !!(session && session.playing),
      released: false,
      updatedAt: nowMs,
      sessionUpdatedAt: nowMs,
      seq: num(opts.seq),
      commandId: opts.commandId
        || makeCommandId(opts.fromDeviceId || target.deviceId,
          nowMs, opts.rand),
      volume: opts.volume != null ? opts.volume
        : (session ? session.volume : null),
      command: null,
      lastCommandId: session ? session.lastCommandId : '',
      commandAckAt: session ? session.commandAckAt : 0,
    });
  }
  /* Pausar o remoto: playing=false, ativo preservado. */
  function pauseRemoteSession(session, opts) {
    if (!session) return null;
    const nowMs = num(opts.nowMs);
    return buildSession(Object.assign({}, session, {
      posMs: extrapolatedPosMs(session, nowMs),
      playing: false, released: false,
      updatedAt: nowMs, sessionUpdatedAt: nowMs,
      seq: num(opts.seq, session.seq),
      commandId: opts.commandId
        || makeCommandId(opts.fromDeviceId
          || session.activeDeviceId, nowMs, opts.rand),
      command: null,
    }));
  }
  /* Liberar ao fechar: released nao bloqueia gate e nao pausa
     quem assumiu (quem chama so libera se ainda for o ativo;
     sessionUpdatedAt nao muda pra nao vencer corrida). */
  function releaseSession(session, opts) {
    if (!session) return null;
    return buildSession(Object.assign({}, session, {
      posMs: extrapolatedPosMs(session, num(opts.nowMs)),
      released: true,
      updatedAt: num(opts.nowMs),
      seq: num(opts.seq, session.seq),
    }));
  }
  /* Gate de play local: dialog so se outro aparelho do mesmo
     perfil esta tocando agora (sessao fresca + online). */
  function gateDecision(opts) {
    const session = sessionOf(opts.nowDoc, opts.profileId);
    if (!session || !session.song)
      return { action: 'play', reason: 'no-session', session };
    if (session.activeDeviceId === opts.myDeviceId)
      return { action: 'play', reason: 'mine', session };
    if (session.released || !session.playing)
      return { action: 'play', reason: 'not-playing', session };
    if (opts.nowMs - num(session.updatedAt) > GATE_FRESH_MS)
      return { action: 'play', reason: 'stale', session };
    const dev = opts.nowDoc.devices[session.activeDeviceId];
    /* Aparelho que trocou de perfil nao conta como online
       neste perfil (presenca dele agora e do outro perfil). */
    if (!isOnline(dev, opts.nowMs)
        || (dev.profileId && dev.profileId !== opts.profileId))
      return { action: 'play', reason: 'offline', session };
    return { action: 'dialog', reason: 'playing-elsewhere',
      session, activeDevice: dev };
  }
  /* Corrida de claims: vence a maior tupla
     (sessionUpdatedAt, deviceId). */
  function raceDecision(opts) {
    const mine = opts.mySession, remote = opts.remoteSession;
    if (!mine || !remote || !mine.playing || !remote.playing
        || mine.released || remote.released)
      return { race: false };
    if (mine.activeDeviceId === remote.activeDeviceId)
      return { race: false };
    const diff = num(mine.sessionUpdatedAt)
      - num(remote.sessionUpdatedAt);
    if (Math.abs(diff) > RACE_MS) return { race: false };
    let iWin;
    if (diff !== 0) iWin = diff > 0;
    else iWin = str(mine.activeDeviceId)
      > str(remote.activeDeviceId);
    return { race: true, iWin,
      winnerDeviceId: iWin ? mine.activeDeviceId
        : remote.activeDeviceId };
  }
  const snapshotStale = (snapshotAt, nowMs) =>
    !snapshotAt || nowMs - snapshotAt > SNAPSHOT_STALE_MS;

  /* Poda comando que nao pode mais aplicar: expirado,
     ackado, alvo nao e mais o ativo ou sessao liberada.
     Cast pra TV e excecao (igual Android): alvo nao precisa
     ser o ativo da musica nem a sessao estar viva; perfil,
     prazo e ack mandam. */
  function pruneSessionCommand(session, nowMs) {
    if (!session || !session.command) return session;
    const cmd = session.command;
    const cast = cmd.type === 'castVideo';
    if (commandExpired(cmd, nowMs)
        || cmd.commandId === session.lastCommandId
        || cmd.profileId !== session.profileId
        || (!cast
          && cmd.targetDeviceId !== session.activeDeviceId)
        || (!cast && session.released))
      session.command = null;
    return session;
  }
  /* Read-modify-write sobre o snapshot: preserva sessoes e
     filas de outros perfis e devices recentes. Heartbeat
     nunca sobrescreve sessao mais nova que a dele (claim de
     outro aparelho no meio nao volta atras). Escrita so
     canonica: snapshot legado e relido/normalizado, o
     commands[pid] legado dobra pra sessao e nao volta pro
     documento. Merge de um lado nao apaga comando pendente
     do outro nem ack/volume ja publicados. */
  function mergeWrite(snapshot, patch, nowMs) {
    const nowDoc = parseNow(snapshot && snapshot.now);
    const queueDoc = parseQueue(snapshot && snapshot.queue,
      snapshot && snapshot.now && num(snapshot.now.v) < 2
        ? str(snapshot.now.profile
            || snapshot.now.profileId || '') : '');
    nowDoc.devices = pruneDevices(nowDoc.devices, nowMs);
    Object.values(nowDoc.sessions).forEach(sess =>
      pruneSessionCommand(sess, nowMs));
    let skippedSession = false;
    let commandSkipped = false;
    if (patch.device) {
      const d = normDevice(patch.device,
        patch.device.deviceId);
      if (d) nowDoc.devices[d.deviceId] = d;
    }
    if (patch.session) {
      /* Patch interno ja e canonico (volume 0..100). */
      const rawPatch = Object.assign({}, patch.session);
      if (rawPatch.volume != null
          && rawPatch.volumeScale == null)
        rawPatch.volumeScale = 100;
      const s = normSession(rawPatch, rawPatch.profileId);
      const existing = s
        ? nowDoc.sessions[s.profileId] : null;
      if (s && existing
          && (num(existing.sessionUpdatedAt)
              > num(s.sessionUpdatedAt)
            || (patch.heartbeat
              && existing.activeDeviceId !== s.activeDeviceId
              && num(existing.sessionUpdatedAt)
                >= num(s.sessionUpdatedAt)))) {
        skippedSession = true;
      } else if (s) {
        /* Ack publicado nao volta atras num heartbeat velho. */
        if (existing && existing.lastCommandId
            && (!s.lastCommandId
              || num(existing.commandAckAt)
                > num(s.commandAckAt))) {
          s.lastCommandId = existing.lastCommandId;
          s.commandAckAt = existing.commandAckAt;
        }
        /* Comando pendente nao some no heartbeat/publicacao
           do ativo: so sai com ack (lastCommandId igual),
           comando mais novo, troca de ativo ou expiracao. */
        const pending = existing && existing.command;
        if (pending && !commandExpired(pending, nowMs)
            && (pending.targetDeviceId === s.activeDeviceId
              || pending.type === 'castVideo')
            && s.lastCommandId !== pending.commandId
            && !(s.command
              && num(s.command.createdAt)
                >= num(pending.createdAt)))
          s.command = pending;
        if (s.command
            && (s.command.commandId === s.lastCommandId
              || commandExpired(s.command, nowMs)
              || (s.command.type !== 'castVideo'
                && s.command.targetDeviceId
                  !== s.activeDeviceId)))
          s.command = null;
        /* Volume: desconhecido no patch preserva o publicado
           do mesmo ativo; patch velho nao sobrescreve volume
           mais novo do snapshot. */
        if (existing
            && existing.activeDeviceId === s.activeDeviceId
            && existing.volume != null
            && (s.volume == null
              || num(existing.updatedAt) > num(s.updatedAt))) {
          s.volume = existing.volume;
          s.volumeScale = 100;
        }
        if (s.volume == null) delete s.volumeScale;
        else s.volumeScale = 100;
        nowDoc.sessions[s.profileId] =
          pruneSessionCommand(s, nowMs);
      }
    }
    /* Seguidor manda comando SEM reescrever a sessao: so o
       campo command muda sobre o snapshot mais novo, entao
       posicao/playing/faixa do ativo nao voltam atras. */
    if (patch.command) {
      const cmd = normCommand(patch.command,
        patch.command.profileId);
      let existing = cmd
        ? nowDoc.sessions[cmd.profileId] : null;
      const cast = !!cmd && cmd.type === 'castVideo';
      if (cast && !existing && cmd.originDeviceId) {
        /* Sem sessao de musica neste perfil ainda: casca
           released so pra carregar o comando ate a TV. */
        existing = normSession({
          profileId: cmd.profileId,
          activeDeviceId: cmd.originDeviceId,
          song: null, playing: false, released: true,
          updatedAt: cmd.createdAt,
          sessionUpdatedAt: cmd.createdAt, volume: null,
        }, cmd.profileId);
        if (existing)
          nowDoc.sessions[cmd.profileId] = existing;
      }
      if (!cmd || !existing
          || (!cast && existing.released)
          || (!cast
            && existing.activeDeviceId !== cmd.targetDeviceId)
          || commandExpired(cmd, nowMs)
          || cmd.commandId === existing.lastCommandId) {
        commandSkipped = true;
      } else if (existing.command
          && existing.command.commandId !== cmd.commandId
          && num(existing.command.createdAt)
            > num(cmd.createdAt)) {
        /* Pendente mais novo ja esta la: nao volta atras e
           quem mandou sabe que nao foi escrito (Cast nao
           espera ack de comando que nunca saiu). */
        commandSkipped = true;
      } else {
        existing.command = cmd;
        nowDoc.sessions[cmd.profileId] = existing;
      }
    }
    if (patch.queueEntry && !skippedSession) {
      const e = normQueueEntry(patch.queueEntry,
        patch.queueEntry.profileId);
      if (e && e.profileId) queueDoc.byProfile[e.profileId] = e;
    }
    Object.values(nowDoc.sessions).forEach(sess =>
      pruneSessionCommand(sess, nowMs));
    delete nowDoc.commands;
    nowDoc.updatedAt = nowMs;
    return { now: nowDoc, queue: queueDoc, skippedSession,
      commandSkipped };
  }

  /* ---------- playback de fonte unica ----------
     Dois elementos (a/b), um token playSeq. Quem nao vai
     tocar sofre teardown ANTES do play do outro (exceto a
     janela legitima do crossfade, que o chamador fecha ou
     cancela deterministicamente). Callback obsoleto (token
     velho) e descartado sem tocar em elemento nenhum. */
  function teardownElement(el, log) {
    if (!el) return;
    try { el.pause(); } catch (e) {}
    el.onerror = null;
    el.onended = null;
    el.onloadedmetadata = null;
    if (el.dataset) {
      delete el.dataset.preloadedFor;
      delete el.dataset.songId;
      delete el.dataset.playSeq;
    }
    try { el.removeAttribute('src'); } catch (e) {}
    try { el.load(); } catch (e) {}
    if (log) log('teardown');
  }
  function createPlayback(opts) {
    const elements = opts.elements;
    const log = opts.log || (() => {});
    let seq = 0, activeIndex = 0;
    let lastAdvanceAt = 0, lastAdvanceSource = '';
    let advancedSeq = -1;
    return {
      get seq() { return seq; },
      get activeIndex() { return activeIndex; },
      active() { return elements[activeIndex]; },
      other() { return elements[1 - activeIndex]; },
      isCurrent(token) { return token === seq; },
      /* Comeca uma reproducao: bump do token, teardown do
         elemento que nao vai tocar, devolve o escolhido. */
      begin(preferOther) {
        seq++;
        if (preferOther) activeIndex = 1 - activeIndex;
        teardownElement(elements[1 - activeIndex], log);
        if (elements[activeIndex].dataset)
          elements[activeIndex].dataset.playSeq = String(seq);
        log('play');
        return { seq, el: elements[activeIndex],
          index: activeIndex };
      },
      /* Crossfade: o destino entra sem teardown da origem
         (janela do fade); token novo invalida o resto. */
      beginCrossfade() {
        seq++;
        if (elements[1 - activeIndex].dataset)
          elements[1 - activeIndex].dataset.playSeq = String(seq);
        log('play');
        return { seq, from: activeIndex,
          to: 1 - activeIndex, el: elements[1 - activeIndex] };
      },
      finishCrossfade(toIndex) {
        teardownElement(elements[1 - toIndex], log);
        activeIndex = toIndex;
      },
      cancelCrossfade() {
        seq++;
        teardownElement(elements[1 - activeIndex], log);
      },
      /* Pausa os dois sem apagar a fonte do ativo (retomada
         continua de onde parou); o ocioso segue pre-carregado
         pausado, nunca tocando. */
      pauseAll() {
        elements.forEach(el => {
          try { el.pause(); } catch (e) {}
        });
      },
      /* Troca de identidade/logout: token novo invalida todo
         callback pendente e os dois elementos param sem
         fonte (nada da conta anterior retoma no convidado). */
      invalidate() {
        seq++;
        elements.forEach(el => teardownElement(el, log));
      },
      stopOther() {
        teardownElement(elements[1 - activeIndex], log);
      },
      stale(token) {
        if (token === seq) return false;
        log('stale discard');
        return true;
      },
      /* Avanco unico: ended/clip do token atual uma vez so;
         colisao ended x next manual dentro da janela avanca
         uma vez; next manual repetido (pular varias) vale. */
      tryAdvance(source, token, nowMs) {
        const auto = source === 'ended' || source === 'clip';
        if (auto && token != null && token !== seq) {
          log('stale discard');
          return false;
        }
        if (auto && advancedSeq === seq) return false;
        if (nowMs - lastAdvanceAt <= ADVANCE_LOCK_MS
            && lastAdvanceSource
            && ((auto && lastAdvanceSource === 'manual')
              || (!auto && lastAdvanceSource !== 'manual'))) {
          log('skip');
          return false;
        }
        if (auto) advancedSeq = seq;
        lastAdvanceAt = nowMs;
        lastAdvanceSource = auto ? 'auto' : 'manual';
        return true;
      },
      noteManualAdvance(nowMs) {
        lastAdvanceAt = nowMs;
        lastAdvanceSource = 'manual';
      },
    };
  }

  /* ---------- consolidação: geração, handoff, timeout ----
     Sem mudar o schema music_now: geração é só local (fila/
     próxima/crossfade), presença fixada é só na tela deste
     aparelho e nunca é republicada como se o outro tivesse
     dado sinal de vida. */
  const HANDOFF_TIMEOUT_MS = 20000;
  const PRESENCE_PIN_MS = 45000;
  const nextGeneration = prev => num(prev) + 1;
  const generationCurrent = (gen, current) =>
    num(gen) === num(current);
  /* Lista de aparelhos com presença fixada local: durante a
     transferência a TV/celular não some da lista se um
     snapshot atrasado ainda não traz o heartbeat dela. O
     pino expira, é do mesmo perfil e não entra no documento. */
  function presenceWithPin(nowDoc, profileId, pin, nowMs) {
    const online = onlineDevices(nowDoc, profileId, nowMs);
    if (!pin || !pin.device || !pin.device.deviceId
        || pin.profileId !== profileId
        || num(pin.until) <= num(nowMs)) return online;
    if (online.some(d => d.deviceId === pin.device.deviceId))
      return online;
    const pinned = normDevice(pin.device,
      pin.device.deviceId);
    if (!pinned || pinned.profileId !== profileId)
      return online;
    return online.concat([pinned])
      .sort((a, b) => num(b.lastSeen) - num(a.lastSeen));
  }
  /* Handoff: confirmado quando a sessão do perfil já está
     no destino com carimbo da transferência ou mais novo;
     timeout quando o destino não confirma na janela. */
  function handoffDecision(opts) {
    const o = opts || {};
    const pending = o.pending;
    if (!pending || !pending.targetDeviceId)
      return { state: 'none' };
    const session = o.session;
    if (session
        && session.profileId === pending.profileId
        && session.activeDeviceId === pending.targetDeviceId
        && num(session.sessionUpdatedAt)
          >= num(pending.sessionUpdatedAt)
        && num(session.updatedAt) > num(pending.at))
      return { state: 'confirmed' };
    if (num(o.nowMs) - num(pending.at)
        >= (num(o.timeoutMs) || HANDOFF_TIMEOUT_MS))
      return { state: 'timeout' };
    return { state: 'waiting' };
  }
  /* Comando de retorno (seguidor comandando o ativo, ex.:
     celular comandando o PC ou PC comandando o celular):
     ack limpa, expiração vira timeout de UI uma vez só. */
  function commandTimeoutDecision(opts) {
    const o = opts || {};
    const optimistic = o.optimistic;
    if (!optimistic || !optimistic.command)
      return { state: 'none' };
    const session = o.session;
    if (session && session.lastCommandId
        === optimistic.command.commandId)
      return { state: 'acked' };
    if (commandExpired(optimistic.command, num(o.nowMs)))
      return { state: 'timeout' };
    return { state: 'waiting' };
  }

  const api = {
    ONLINE_MS, GATE_FRESH_MS, DEVICE_PRUNE_MS, RACE_MS,
    HANDOFF_TIMEOUT_MS, PRESENCE_PIN_MS,
    nextGeneration, generationCurrent, presenceWithPin,
    handoffDecision, commandTimeoutDecision,
    SNAPSHOT_STALE_MS, HEARTBEAT_MS, SESSION_PUBLISH_MS,
    ADVANCE_LOCK_MS, COMMAND_TTL_MS, COMMAND_TYPES,
    parseNow, parseQueue, parseDoc, pruneDevices, isOnline,
    onlineDevices, sessionOf, extrapolatedPosMs,
    makeCommandId, buildSession, claimSession,
    transferSession, pauseRemoteSession, releaseSession,
    gateDecision, raceDecision, snapshotStale, mergeWrite,
    teardownElement, createPlayback,
    clampVolume, volumeToPercent, deltaToPercent,
    canonicalType, canonicalPayload, normCommand,
    buildCommand, commandExpired, validateCommand,
    volumeAfter, applyQueueCommand, foldLegacyCommands,
    pruneSessionCommand,
  };
  if (typeof module !== 'undefined' && module.exports)
    module.exports = api;
  root.LilConnect = api;
})(typeof window !== 'undefined' ? window : globalThis);
