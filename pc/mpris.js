'use strict';
/* MPRIS (org.mpris.MediaPlayer2.Player) no Linux, sem
   dependencia: cliente D-Bus minimo sobre o socket da sessao
   (auth EXTERNAL + Hello + RequestName), so o subconjunto que
   o MPRIS precisa (Properties, Introspectable, Peer, Player).
   Por que nao so navigator.mediaSession: o Chromium publica
   o player dele (org.mpris.MediaPlayer2.chromium.*) so com
   audio local tocando; seguidor do Connect (audio local
   pausado, tocando em outro aparelho) ficava sem metadados
   nem controles no widget. Aqui o processo principal publica
   org.mpris.MediaPlayer2.lil_hub com o estado efetivo (local
   ou seguidor) e os comandos voltam pro renderer, que decide
   local x remoto. No Linux o main desliga o MediaSession do
   Chromium pra nao duplicar player no widget; fora do Linux
   este modulo nem abre socket.
   Nada de URL assinada/token em log: este modulo nao loga
   metadados; artUrl https vai so na propriedade Metadata. */
const net = require('net');
const os = require('os');
const crypto = require('crypto');

const BUS_NAME = 'org.mpris.MediaPlayer2.lil_hub';
const OBJECT_PATH = '/org/mpris/MediaPlayer2';
const NO_TRACK = '/org/mpris/MediaPlayer2/TrackList/NoTrack';

/* ---------- estado -> propriedades MPRIS (puro) ---------- */
function cleanArtUrl(raw) {
  try {
    const u = new URL(String(raw || ''));
    if (u.protocol !== 'https:' && u.protocol !== 'file:')
      return '';
    if (u.username || u.password) return '';
    return u.href;
  } catch (e) { return ''; }
}
function trackPath(songId) {
  if (!songId) return NO_TRACK;
  const h = crypto.createHash('sha256')
    .update(String(songId)).digest('hex').slice(0, 24);
  return '/org/mpris/MediaPlayer2/Track/' + h;
}
/* state: {songId,title,artist,album,artUrl,durationMs,
   positionMs,playing,canNext,canPrevious,volume(0..1),
   loopStatus,shuffle} ou null (parado, sem faixa). */
function buildMetadata(state) {
  if (!state || !state.songId)
    return { 'mpris:trackid': { sig: 'o', value: NO_TRACK } };
  const md = {
    'mpris:trackid': { sig: 'o', value: trackPath(state.songId) },
    'xesam:title': { sig: 's', value: String(state.title || '') },
    'xesam:artist': { sig: 'as',
      value: [String(state.artist || '')].filter(Boolean) },
    'xesam:album': { sig: 's', value: String(state.album || '') },
  };
  const art = cleanArtUrl(state.artUrl);
  if (art) md['mpris:artUrl'] = { sig: 's', value: art };
  const durMs = Math.max(0, Number(state.durationMs) || 0);
  if (durMs > 0)
    md['mpris:length'] = { sig: 'x', value: Math.round(durMs * 1000) };
  return md;
}
function playbackStatus(state) {
  if (!state || !state.songId) return 'Stopped';
  return state.playing ? 'Playing' : 'Paused';
}
function playerProperties(state, positionUs) {
  const has = !!(state && state.songId);
  return {
    PlaybackStatus: { sig: 's', value: playbackStatus(state) },
    LoopStatus: { sig: 's',
      value: ['None', 'Track', 'Playlist'].includes(
        state && state.loopStatus) ? state.loopStatus : 'None' },
    Rate: { sig: 'd', value: 1 },
    Shuffle: { sig: 'b', value: !!(state && state.shuffle) },
    Metadata: { sig: 'a{sv}', value: buildMetadata(state) },
    Volume: { sig: 'd',
      value: Math.max(0, Math.min(1,
        Number(state && state.volume) || 0)) },
    Position: { sig: 'x', value: Math.max(0,
      Math.round(positionUs || 0)) },
    MinimumRate: { sig: 'd', value: 1 },
    MaximumRate: { sig: 'd', value: 1 },
    CanGoNext: { sig: 'b', value: has && state.canNext !== false },
    CanGoPrevious: { sig: 'b',
      value: has && state.canPrevious !== false },
    CanPlay: { sig: 'b', value: has },
    CanPause: { sig: 'b', value: has },
    CanSeek: { sig: 'b', value: has },
    CanControl: { sig: 'b', value: true },
  };
}
function rootProperties() {
  return {
    CanQuit: { sig: 'b', value: true },
    Fullscreen: { sig: 'b', value: false },
    CanSetFullscreen: { sig: 'b', value: false },
    CanRaise: { sig: 'b', value: true },
    HasTrackList: { sig: 'b', value: false },
    Identity: { sig: 's', value: 'Lil Hub' },
    DesktopEntry: { sig: 's', value: 'lil-hub' },
    SupportedUriSchemes: { sig: 'as', value: [] },
    SupportedMimeTypes: { sig: 'as', value: [] },
  };
}
const INTROSPECTION = '<!DOCTYPE node PUBLIC '
  + '"-//freedesktop//DTD D-BUS Object Introspection 1.0//EN" '
  + '"http://www.freedesktop.org/standards/dbus/1.0/introspect.dtd">'
  + '<node>'
  + '<interface name="org.freedesktop.DBus.Introspectable">'
  + '<method name="Introspect"><arg name="xml" type="s" '
  + 'direction="out"/></method></interface>'
  + '<interface name="org.freedesktop.DBus.Peer">'
  + '<method name="Ping"/><method name="GetMachineId">'
  + '<arg name="machine_uuid" type="s" direction="out"/>'
  + '</method></interface>'
  + '<interface name="org.freedesktop.DBus.Properties">'
  + '<method name="Get"><arg name="interface_name" type="s" '
  + 'direction="in"/><arg name="property_name" type="s" '
  + 'direction="in"/><arg name="value" type="v" direction="out"/>'
  + '</method>'
  + '<method name="GetAll"><arg name="interface_name" type="s" '
  + 'direction="in"/><arg name="props" type="a{sv}" '
  + 'direction="out"/></method>'
  + '<method name="Set"><arg name="interface_name" type="s" '
  + 'direction="in"/><arg name="property_name" type="s" '
  + 'direction="in"/><arg name="value" type="v" direction="in"/>'
  + '</method>'
  + '<signal name="PropertiesChanged">'
  + '<arg name="interface_name" type="s"/>'
  + '<arg name="changed_properties" type="a{sv}"/>'
  + '<arg name="invalidated_properties" type="as"/></signal>'
  + '</interface>'
  + '<interface name="org.mpris.MediaPlayer2">'
  + '<method name="Raise"/><method name="Quit"/>'
  + '<property name="CanQuit" type="b" access="read"/>'
  + '<property name="Fullscreen" type="b" access="readwrite"/>'
  + '<property name="CanSetFullscreen" type="b" access="read"/>'
  + '<property name="CanRaise" type="b" access="read"/>'
  + '<property name="HasTrackList" type="b" access="read"/>'
  + '<property name="Identity" type="s" access="read"/>'
  + '<property name="DesktopEntry" type="s" access="read"/>'
  + '<property name="SupportedUriSchemes" type="as" access="read"/>'
  + '<property name="SupportedMimeTypes" type="as" access="read"/>'
  + '</interface>'
  + '<interface name="org.mpris.MediaPlayer2.Player">'
  + '<method name="Next"/><method name="Previous"/>'
  + '<method name="Pause"/><method name="PlayPause"/>'
  + '<method name="Stop"/><method name="Play"/>'
  + '<method name="Seek"><arg name="Offset" type="x" '
  + 'direction="in"/></method>'
  + '<method name="SetPosition"><arg name="TrackId" type="o" '
  + 'direction="in"/><arg name="Position" type="x" '
  + 'direction="in"/></method>'
  + '<method name="OpenUri"><arg name="Uri" type="s" '
  + 'direction="in"/></method>'
  + '<signal name="Seeked"><arg name="Position" type="x"/></signal>'
  + '<property name="PlaybackStatus" type="s" access="read"/>'
  + '<property name="LoopStatus" type="s" access="readwrite"/>'
  + '<property name="Rate" type="d" access="readwrite"/>'
  + '<property name="Shuffle" type="b" access="readwrite"/>'
  + '<property name="Metadata" type="a{sv}" access="read"/>'
  + '<property name="Volume" type="d" access="readwrite"/>'
  + '<property name="Position" type="x" access="read"/>'
  + '<property name="MinimumRate" type="d" access="read"/>'
  + '<property name="MaximumRate" type="d" access="read"/>'
  + '<property name="CanGoNext" type="b" access="read"/>'
  + '<property name="CanGoPrevious" type="b" access="read"/>'
  + '<property name="CanPlay" type="b" access="read"/>'
  + '<property name="CanPause" type="b" access="read"/>'
  + '<property name="CanSeek" type="b" access="read"/>'
  + '<property name="CanControl" type="b" access="read"/>'
  + '</interface></node>';

/* ---------- marshalling D-Bus (little endian) ---------- */
const ALIGN = { y: 1, b: 4, n: 2, q: 2, i: 4, u: 4, x: 8, t: 8,
  d: 8, s: 4, o: 4, g: 1, v: 1, h: 4 };
function sigTypes(sig) {
  const out = [];
  let i = 0;
  const one = () => {
    const c = sig[i];
    if (c === 'a') { i++; return 'a' + one(); }
    if (c === '(' || c === '{') {
      const close = c === '(' ? ')' : '}';
      let depth = 0, j = i;
      for (; j < sig.length; j++) {
        if (sig[j] === c) depth++;
        else if (sig[j] === close && --depth === 0) break;
      }
      const t = sig.slice(i, j + 1);
      i = j + 1;
      return t;
    }
    i++;
    return c;
  };
  while (i < sig.length) out.push(one());
  return out;
}
function alignOf(type) {
  if (type[0] === 'a') return 4;
  if (type[0] === '(' || type[0] === '{') return 8;
  return ALIGN[type] || 1;
}
class Writer {
  constructor() { this.chunks = []; this.len = 0; }
  pad(align) {
    const rem = this.len % align;
    if (rem) {
      const p = Buffer.alloc(align - rem);
      this.chunks.push(p); this.len += p.length;
    }
  }
  raw(buf) { this.chunks.push(buf); this.len += buf.length; }
  write(type, value) {
    this.pad(alignOf(type));
    if (type[0] === 'a') {
      const elem = type.slice(1);
      const items = Array.isArray(value) ? value
        : Object.entries(value || {}).map(([k, v]) => [k, v]);
      /* Comprimento do array nao conta o padding inicial do
         primeiro elemento; reserva 4 bytes e corrige depois. */
      const lenPos = this.len;
      this.raw(Buffer.alloc(4));
      this.pad(alignOf(elem));
      const start = this.len;
      items.forEach(item => this.write(elem, item));
      const lenBuf = Buffer.alloc(4);
      lenBuf.writeUInt32LE(this.len - start);
      this.chunks.splice(this.chunks.length, 0);
      this._patch = this._patch || [];
      this._patch.push({ pos: lenPos, buf: lenBuf });
      return;
    }
    if (type[0] === '(' || type[0] === '{') {
      const inner = sigTypes(type.slice(1, -1));
      inner.forEach((t, idx) => this.write(t, value[idx]));
      return;
    }
    switch (type) {
      case 'y': { const b = Buffer.alloc(1);
        b[0] = value & 0xff; this.raw(b); break; }
      case 'b': case 'i': case 'u': case 'h': {
        const b = Buffer.alloc(4);
        if (type === 'i') b.writeInt32LE(value | 0);
        else b.writeUInt32LE(type === 'b' ? (value ? 1 : 0)
          : value >>> 0);
        this.raw(b); break; }
      case 'n': case 'q': { const b = Buffer.alloc(2);
        if (type === 'n') b.writeInt16LE(value | 0);
        else b.writeUInt16LE(value & 0xffff);
        this.raw(b); break; }
      case 'x': case 't': { const b = Buffer.alloc(8);
        if (type === 'x') b.writeBigInt64LE(BigInt(Math.round(value)));
        else b.writeBigUInt64LE(BigInt(Math.round(value)));
        this.raw(b); break; }
      case 'd': { const b = Buffer.alloc(8);
        b.writeDoubleLE(Number(value) || 0); this.raw(b); break; }
      case 's': case 'o': {
        const s = Buffer.from(String(value == null ? '' : value),
          'utf8');
        const b = Buffer.alloc(4);
        b.writeUInt32LE(s.length);
        this.raw(b); this.raw(s); this.raw(Buffer.alloc(1));
        break; }
      case 'g': {
        const s = Buffer.from(String(value || ''), 'ascii');
        this.raw(Buffer.from([s.length]));
        this.raw(s); this.raw(Buffer.alloc(1));
        break; }
      case 'v': {
        /* value: {sig, value} */
        this.write('g', value.sig);
        this.write(value.sig, value.value);
        break; }
      default: throw new Error('dbus sig ' + type);
    }
  }
  buffer() {
    const out = Buffer.concat(this.chunks, this.len);
    (this._patch || []).forEach(p => p.buf.copy(out, p.pos));
    return out;
  }
}
function marshal(sig, values) {
  const w = new Writer();
  sigTypes(sig).forEach((t, i) => w.write(t, values[i]));
  return w.buffer();
}
class Reader {
  constructor(buf, offset) { this.buf = buf; this.pos = offset || 0; }
  pad(align) {
    const rem = this.pos % align;
    if (rem) this.pos += align - rem;
  }
  read(type) {
    this.pad(alignOf(type));
    if (type[0] === 'a') {
      const elem = type.slice(1);
      const len = this.buf.readUInt32LE(this.pos);
      this.pos += 4;
      this.pad(alignOf(elem));
      const end = this.pos + len;
      const out = [];
      while (this.pos < end) out.push(this.read(elem));
      this.pos = end;
      if (elem[0] === '{') {
        const obj = {};
        out.forEach(([k, v]) => { obj[k] = v; });
        return obj;
      }
      return out;
    }
    if (type[0] === '(' || type[0] === '{') {
      return sigTypes(type.slice(1, -1)).map(t => this.read(t));
    }
    let v;
    switch (type) {
      case 'y': v = this.buf[this.pos]; this.pos += 1; break;
      case 'b': v = this.buf.readUInt32LE(this.pos) !== 0;
        this.pos += 4; break;
      case 'i': case 'h': v = this.buf.readInt32LE(this.pos);
        this.pos += 4; break;
      case 'u': v = this.buf.readUInt32LE(this.pos);
        this.pos += 4; break;
      case 'n': v = this.buf.readInt16LE(this.pos);
        this.pos += 2; break;
      case 'q': v = this.buf.readUInt16LE(this.pos);
        this.pos += 2; break;
      case 'x': v = Number(this.buf.readBigInt64LE(this.pos));
        this.pos += 8; break;
      case 't': v = Number(this.buf.readBigUInt64LE(this.pos));
        this.pos += 8; break;
      case 'd': v = this.buf.readDoubleLE(this.pos);
        this.pos += 8; break;
      case 's': case 'o': {
        const len = this.buf.readUInt32LE(this.pos);
        this.pos += 4;
        v = this.buf.toString('utf8', this.pos, this.pos + len);
        this.pos += len + 1;
        break; }
      case 'g': {
        const len = this.buf[this.pos];
        v = this.buf.toString('ascii', this.pos + 1,
          this.pos + 1 + len);
        this.pos += 1 + len + 1;
        break; }
      case 'v': {
        const sig = this.read('g');
        v = { sig, value: this.read(sig) };
        break; }
      default: throw new Error('dbus sig ' + type);
    }
    return v;
  }
}
function unmarshal(sig, buf, offset) {
  const r = new Reader(buf, offset || 0);
  return sigTypes(sig).map(t => r.read(t));
}

/* Mensagem: cabecalho fixo 16 bytes (endian, tipo, flags,
   versao, tamanho do corpo, serial) + a(yv) de campos com
   alinhamento 8 pro corpo. Tipos: 1 call, 2 return, 3 error,
   4 signal. Campos: 1 path(o) 2 interface(s) 3 member(s)
   4 error-name(s) 5 reply-serial(u) 6 destination(s)
   7 sender(s) 8 signature(g). */
function encodeMessage(type, serial, fields, sig, values) {
  const body = sig ? marshal(sig, values) : Buffer.alloc(0);
  const fieldList = [];
  const add = (code, fsig, val) => {
    if (val != null && val !== '')
      fieldList.push([code, { sig: fsig, value: val }]);
  };
  add(1, 'o', fields.path);
  add(2, 's', fields.interface);
  add(3, 's', fields.member);
  add(4, 's', fields.errorName);
  if (fields.replySerial != null)
    fieldList.push([5, { sig: 'u', value: fields.replySerial }]);
  add(6, 's', fields.destination);
  if (sig) fieldList.push([8, { sig: 'g', value: sig }]);
  const head = new Writer();
  head.raw(Buffer.from([0x6c, type, 0, 1])); /* 'l', flags 0 */
  const nums = Buffer.alloc(8);
  nums.writeUInt32LE(body.length, 0);
  nums.writeUInt32LE(serial >>> 0, 4);
  head.raw(nums);
  head.write('a(yv)', fieldList);
  head.pad(8);
  return Buffer.concat([head.buffer(), body]);
}
function decodeMessage(buf) {
  if (buf.length < 16) return null;
  const type = buf[1];
  const bodyLen = buf.readUInt32LE(4);
  const serial = buf.readUInt32LE(8);
  const r = new Reader(buf, 12);
  const fieldsArr = r.read('a(yv)');
  r.pad(8);
  if (buf.length < r.pos + bodyLen) return null;
  const fields = {};
  const names = { 1: 'path', 2: 'interface', 3: 'member',
    4: 'errorName', 5: 'replySerial', 6: 'destination',
    7: 'sender', 8: 'signature' };
  fieldsArr.forEach(([code, variant]) => {
    if (names[code]) fields[names[code]] = variant.value;
  });
  const body = buf.subarray(r.pos, r.pos + bodyLen);
  let values = [];
  if (fields.signature) {
    try { values = unmarshal(fields.signature, body, 0); }
    catch (e) { values = []; }
  }
  return { type, serial, fields, values,
    total: r.pos + bodyLen };
}

function sessionBusAddress(env) {
  const raw = String((env || process.env)
    .DBUS_SESSION_BUS_ADDRESS || '');
  const first = raw.split(';')[0] || '';
  const m = /^unix:(.+)$/.exec(first);
  if (!m) return null;
  const params = {};
  m[1].split(',').forEach(p => {
    const eq = p.indexOf('=');
    if (eq > 0) params[p.slice(0, eq)] = p.slice(eq + 1);
  });
  if (params.path) return { path: params.path };
  if (params.abstract) return { path: '\0' + params.abstract };
  if (params.runtime) {
    const dir = (env || process.env).XDG_RUNTIME_DIR;
    if (dir) return { path: dir + '/bus' };
  }
  return null;
}

/* ---------- servico ---------- */
class MprisService {
  /* onCommand(cmd): {type:'play'|'pause'|'toggle'|'next'|
     'prev'|'stop'|'seek'|'setPosition'|'volume'|'loop'|
     'shuffle'|'raise'|'quit', ...} */
  constructor(onCommand) {
    this.onCommand = onCommand || (() => {});
    this.state = null;
    this.stateAt = 0;
    this.socket = null;
    this.buffer = Buffer.alloc(0);
    this.serial = 0;
    this.authed = false;
    this.helloDone = false;
    this.nameOwned = '';
    this.pending = new Map();
    this.lastSentProps = '';
    this.stopped = false;
    this.retryTimer = 0;
  }
  /* Estado pro diagnostico (Ajustes): so booleanos, sem
     nome de faixa, caminho do bus ou qualquer dado pessoal. */
  status() {
    return { platform: process.platform,
      supported: process.platform === 'linux',
      connected: !!(this.socket && this.helloDone),
      nameOwned: !!this.nameOwned,
      hasState: !!(this.state && this.state.songId),
      stopped: !!this.stopped };
  }
  positionUs() {
    const s = this.state;
    if (!s || !s.songId) return 0;
    let posMs = Math.max(0, Number(s.positionMs) || 0);
    if (s.playing) posMs += Math.max(0, Date.now() - this.stateAt);
    const dur = Math.max(0, Number(s.durationMs) || 0);
    if (dur > 0) posMs = Math.min(posMs, dur);
    return Math.round(posMs * 1000);
  }
  start() {
    if (process.platform !== 'linux' || this.stopped) return;
    const addr = sessionBusAddress();
    if (!addr) return;
    let sock;
    try { sock = net.createConnection(addr.path); }
    catch (e) { return; }
    this.socket = sock;
    this.buffer = Buffer.alloc(0);
    this.authed = false;
    this.helloDone = false;
    sock.on('error', () => this._drop());
    sock.on('close', () => this._drop());
    sock.on('connect', () => {
      const uid = typeof process.getuid === 'function'
        ? process.getuid() : 1000;
      const hex = Buffer.from(String(uid), 'ascii')
        .toString('hex');
      sock.write('\0AUTH EXTERNAL ' + hex + '\r\n');
    });
    sock.on('data', chunk => this._onData(chunk));
  }
  _drop() {
    if (this.socket) {
      try { this.socket.destroy(); } catch (e) {}
      this.socket = null;
    }
    this.nameOwned = '';
    this.pending.clear();
    if (!this.stopped && !this.retryTimer) {
      this.retryTimer = setTimeout(() => {
        this.retryTimer = 0;
        this.start();
      }, 5000);
      if (this.retryTimer.unref) this.retryTimer.unref();
    }
  }
  stop() {
    this.stopped = true;
    clearTimeout(this.retryTimer);
    this.retryTimer = 0;
    if (this.socket) {
      try { this.socket.destroy(); } catch (e) {}
      this.socket = null;
    }
  }
  _onData(chunk) {
    if (!this.authed) {
      const text = chunk.toString('ascii');
      if (text.startsWith('OK ')) {
        this.authed = true;
        this.socket.write('BEGIN\r\n');
        this._call('org.freedesktop.DBus',
          '/org/freedesktop/DBus', 'org.freedesktop.DBus',
          'Hello', '', []).then(() => {
          this.helloDone = true;
          return this._requestName(BUS_NAME);
        }).then(reply => {
          if (reply !== 1)
            return this._requestName(
              BUS_NAME + '.instance' + process.pid);
          return reply;
        }).then(reply => {
          if (reply === 1) {
            this.nameOwned = this._wantName;
            this.lastSentProps = '';
            this._emitProps(true);
          }
        }).catch(() => {});
        const idx = chunk.indexOf('\n');
        const rest = idx >= 0 ? chunk.subarray(idx + 1)
          : Buffer.alloc(0);
        if (rest.length) this._onData(rest);
        return;
      }
      if (text.startsWith('REJECTED')) { this._drop(); return; }
      return;
    }
    this.buffer = Buffer.concat([this.buffer, chunk]);
    for (;;) {
      if (this.buffer.length < 16) return;
      let msg = null;
      try { msg = decodeMessage(this.buffer); }
      catch (e) { this._drop(); return; }
      if (!msg) return;
      this.buffer = this.buffer.subarray(msg.total);
      this._handle(msg);
    }
  }
  _send(type, fields, sig, values) {
    if (!this.socket) return 0;
    const serial = ++this.serial;
    try {
      this.socket.write(
        encodeMessage(type, serial, fields, sig, values));
    } catch (e) { this._drop(); return 0; }
    return serial;
  }
  _call(dest, path, iface, member, sig, values) {
    return new Promise((resolve, reject) => {
      const serial = this._send(1, { destination: dest, path,
        interface: iface, member }, sig, values);
      if (!serial) { reject(new Error('sem bus')); return; }
      const timer = setTimeout(() => {
        this.pending.delete(serial);
        reject(new Error('timeout'));
      }, 5000);
      if (timer.unref) timer.unref();
      this.pending.set(serial, { resolve, reject, timer });
    });
  }
  _requestName(name) {
    this._wantName = name;
    return this._call('org.freedesktop.DBus',
      '/org/freedesktop/DBus', 'org.freedesktop.DBus',
      'RequestName', 'su', [name, 0])
      .then(values => values[0]);
  }
  _reply(msg, sig, values) {
    this._send(2, { destination: msg.fields.sender,
      replySerial: msg.serial }, sig, values);
  }
  _error(msg, name, text) {
    this._send(3, { destination: msg.fields.sender,
      replySerial: msg.serial, errorName: name }, 's', [text]);
  }
  _signal(iface, member, sig, values) {
    if (!this.nameOwned || !this.socket) return;
    this._send(4, { path: OBJECT_PATH, interface: iface,
      member }, sig, values);
  }
  _emitProps(force) {
    if (!this.nameOwned) return;
    const props = playerProperties(this.state, this.positionUs());
    /* Position nao entra em PropertiesChanged (spec MPRIS):
       widget le Get(Position) e extrapola por Rate/status. */
    const changed = Object.assign({}, props);
    delete changed.Position;
    const key = JSON.stringify(changed);
    if (!force && key === this.lastSentProps) return;
    this.lastSentProps = key;
    this._signal('org.freedesktop.DBus.Properties',
      'PropertiesChanged', 'sa{sv}as',
      ['org.mpris.MediaPlayer2.Player', changed, []]);
  }
  /* Novo estado efetivo vindo do renderer. seeked=true emite
     Seeked (seek manual, troca de faixa, play/pause com salto). */
  setState(state, opts) {
    const prevId = this.state && this.state.songId;
    this.state = state && state.songId ? state : null;
    this.stateAt = Date.now();
    const trackChanged = prevId !== (this.state
      && this.state.songId);
    this._emitProps(trackChanged);
    if ((opts && opts.seeked) || trackChanged)
      this._signal('org.mpris.MediaPlayer2.Player', 'Seeked',
        'x', [this.positionUs()]);
  }
  _handle(msg) {
    if (msg.type === 2 || msg.type === 3) {
      const p = this.pending.get(msg.fields.replySerial);
      if (p) {
        this.pending.delete(msg.fields.replySerial);
        clearTimeout(p.timer);
        if (msg.type === 2) p.resolve(msg.values);
        else p.reject(new Error(msg.fields.errorName || 'erro'));
      }
      return;
    }
    if (msg.type !== 1) return; /* sinais do daemon: ignora */
    const iface = msg.fields.interface || '';
    const member = msg.fields.member || '';
    const path = msg.fields.path || '';
    if (path !== OBJECT_PATH && path !== '/') {
      this._error(msg, 'org.freedesktop.DBus.Error.UnknownObject',
        'objeto desconhecido');
      return;
    }
    try {
      if (iface === 'org.freedesktop.DBus.Introspectable'
          && member === 'Introspect') {
        this._reply(msg, 's', [INTROSPECTION]);
      } else if (iface === 'org.freedesktop.DBus.Peer'
          && member === 'Ping') {
        this._reply(msg, '', []);
      } else if (iface === 'org.freedesktop.DBus.Peer'
          && member === 'GetMachineId') {
        this._reply(msg, 's', [
          crypto.createHash('md5')
            .update(os.hostname()).digest('hex')]);
      } else if (iface === 'org.freedesktop.DBus.Properties') {
        this._properties(msg, member);
      } else if (iface === 'org.mpris.MediaPlayer2') {
        if (member === 'Raise') this.onCommand({ type: 'raise' });
        else if (member === 'Quit') this.onCommand({ type: 'quit' });
        else throw new Error('metodo');
        this._reply(msg, '', []);
      } else if (iface === 'org.mpris.MediaPlayer2.Player') {
        this._player(msg, member);
      } else {
        this._error(msg,
          'org.freedesktop.DBus.Error.UnknownInterface',
          'interface desconhecida');
      }
    } catch (e) {
      this._error(msg, 'org.freedesktop.DBus.Error.Failed',
        'falhou');
    }
  }
  _propsFor(iface) {
    if (iface === 'org.mpris.MediaPlayer2') return rootProperties();
    if (iface === 'org.mpris.MediaPlayer2.Player')
      return playerProperties(this.state, this.positionUs());
    return null;
  }
  _properties(msg, member) {
    const [iface, name, variant] = msg.values;
    const props = this._propsFor(iface);
    if (!props) {
      this._error(msg,
        'org.freedesktop.DBus.Error.UnknownInterface',
        'interface desconhecida');
      return;
    }
    if (member === 'GetAll') {
      this._reply(msg, 'a{sv}', [props]);
      return;
    }
    if (member === 'Get') {
      if (!props[name]) {
        this._error(msg,
          'org.freedesktop.DBus.Error.InvalidArgs',
          'propriedade desconhecida');
        return;
      }
      this._reply(msg, 'v', [props[name]]);
      return;
    }
    if (member === 'Set') {
      const value = variant && variant.value;
      if (iface === 'org.mpris.MediaPlayer2.Player'
          && name === 'Volume'
          && typeof value === 'number') {
        this.onCommand({ type: 'volume',
          volume: Math.max(0, Math.min(1, value)) });
      } else if (iface === 'org.mpris.MediaPlayer2.Player'
          && name === 'LoopStatus'
          && ['None', 'Track', 'Playlist'].includes(value)) {
        this.onCommand({ type: 'loop', loopStatus: value });
      } else if (iface === 'org.mpris.MediaPlayer2.Player'
          && name === 'Shuffle' && typeof value === 'boolean') {
        this.onCommand({ type: 'shuffle', shuffle: value });
      } else if (name === 'Rate' || name === 'Fullscreen') {
        /* Aceita e ignora: Rate fixo 1, sem fullscreen MPRIS. */
      } else {
        this._error(msg,
          'org.freedesktop.DBus.Error.PropertyReadOnly',
          'somente leitura');
        return;
      }
      this._reply(msg, '', []);
      return;
    }
    this._error(msg, 'org.freedesktop.DBus.Error.UnknownMethod',
      'metodo desconhecido');
  }
  _player(msg, member) {
    const simple = { Play: 'play', Pause: 'pause',
      PlayPause: 'toggle', Stop: 'stop', Next: 'next',
      Previous: 'prev' };
    if (simple[member]) {
      this.onCommand({ type: simple[member] });
      this._reply(msg, '', []);
      return;
    }
    if (member === 'Seek') {
      const offsetUs = Number(msg.values[0]) || 0;
      this.onCommand({ type: 'seek',
        positionMs: Math.max(0,
          this.positionUs() / 1000 + offsetUs / 1000) });
      this._reply(msg, '', []);
      return;
    }
    if (member === 'SetPosition') {
      const [trackId, positionUs] = msg.values;
      /* Spec: TrackId diferente do atual = ignora. */
      if (this.state && trackId === trackPath(this.state.songId))
        this.onCommand({ type: 'setPosition',
          positionMs: Math.max(0, (Number(positionUs) || 0) / 1000) });
      this._reply(msg, '', []);
      return;
    }
    if (member === 'OpenUri') {
      this._error(msg, 'org.freedesktop.DBus.Error.NotSupported',
        'OpenUri nao suportado');
      return;
    }
    this._error(msg, 'org.freedesktop.DBus.Error.UnknownMethod',
      'metodo desconhecido');
  }
}

module.exports = { MprisService, buildMetadata, playbackStatus,
  playerProperties, rootProperties, cleanArtUrl, trackPath,
  marshal, unmarshal, encodeMessage, decodeMessage,
  sessionBusAddress, BUS_NAME, OBJECT_PATH, NO_TRACK,
  INTROSPECTION };
