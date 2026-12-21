// Background music, ambience and sound effects.
// Which sound plays where comes from a sound config (see config.ts); how loud is each
// player's own choice, kept in this browser.

export type Scene = 'title' | 'town' | 'room';
export type Sfx = 'pick' | 'place' | 'bad' | 'good' | 'clean' | 'clear' | 'box' | 'buy' | 'door' | 'pop' | 'click' | 'turn';

export interface Track {
  id: string;
  name: string;
  /** url of the audio file (relative for built-in sounds, absolute for uploads) */
  src: string;
  kind: 'bgm' | 'amb' | 'sfx';
  seconds?: number;
}

export interface SoundConfig {
  version: 1;
  scenes: Record<Scene, { bgm: string[]; amb: string | null }>;
  sfx: Partial<Record<Sfx, string | null>>;
  /** tracks the admin uploaded (built-in ones come with the game) */
  uploads: Track[];
}

export interface SoundPrefs {
  bgm: { on: boolean; vol: number };
  amb: { on: boolean; vol: number };
  sfx: { on: boolean; vol: number };
}

const PREFS_KEY = 'chagok.sound';

export function loadPrefs(): SoundPrefs {
  const base: SoundPrefs = { bgm: { on: true, vol: 0.55 }, amb: { on: true, vol: 0.45 }, sfx: { on: true, vol: 0.8 } };
  try {
    const s = JSON.parse(localStorage.getItem(PREFS_KEY) || 'null');
    if (s) return { bgm: { ...base.bgm, ...s.bgm }, amb: { ...base.amb, ...s.amb }, sfx: { ...base.sfx, ...s.sfx } };
  } catch { /* fall back to defaults */ }
  return base;
}

export class Sound {
  prefs = loadPrefs();
  config!: SoundConfig;
  tracks = new Map<string, Track>();
  private ctx: AudioContext | null = null;
  private buffers = new Map<string, Promise<AudioBuffer | null>>();
  private music = new Audio();
  private ambience = new Audio();
  private scene: Scene | null = null;
  private playlist: string[] = [];
  private listIndex = 0;
  private unlocked = false;
  private urls = new Map<string, Promise<string>>();

  constructor() {
    this.music.preload = 'auto';
    this.ambience.loop = true;
    this.music.addEventListener('ended', () => this.nextInPlaylist());
  }

  setCatalog(builtIn: Track[], config: SoundConfig) {
    this.config = config;
    this.tracks.clear();
    for (const t of [...builtIn, ...config.uploads]) this.tracks.set(t.id, t);
    if (this.scene) { const s = this.scene; this.scene = null; this.play(s); }
  }

  /**
   * Start sound. Browsers may refuse until the player has touched the page, so this is
   * called once at start-up (works where autoplay is allowed) and again on every touch.
   */
  unlock() {
    if (!this.ctx) this.ctx = new AudioContext();
    if (this.ctx.state !== 'running') void this.ctx.resume().catch(() => {});
    if (!this.unlocked) {
      this.unlocked = true;
      if (this.scene) { const s = this.scene; this.scene = null; this.play(s); }
    } else {
      this.applyVolumes();
    }
  }

  /** Music should be playing but the browser has not allowed it yet. */
  get musicBlocked(): boolean {
    const wants = this.prefs.bgm.on && !!this.music.getAttribute('src');
    return wants && this.music.paused;
  }

  savePrefs() {
    localStorage.setItem(PREFS_KEY, JSON.stringify(this.prefs));
    this.applyVolumes();
  }

  private applyVolumes() {
    this.music.volume = this.prefs.bgm.on ? this.prefs.bgm.vol : 0;
    this.ambience.volume = this.prefs.amb.on ? this.prefs.amb.vol : 0;
    if (this.prefs.bgm.on && this.music.paused && this.music.src && this.unlocked) void this.music.play().catch(() => {});
    if (this.prefs.amb.on && this.ambience.paused && this.ambience.src && this.unlocked) void this.ambience.play().catch(() => {});
  }

  /** Switch to a scene's music and ambience (kept playing if they are the same). */
  play(scene: Scene) {
    if (this.scene === scene) return;
    this.scene = scene;
    if (!this.config || !this.unlocked) return;
    const s = this.config.scenes[scene];
    const list = (s?.bgm ?? []).filter((id) => this.tracks.has(id));
    const same = list.join('|') === this.playlist.join('|');
    if (!same) {
      this.playlist = list;
      this.listIndex = 0;
      void this.start(this.music, list[0] ?? null, list.length <= 1);
    }
    const amb = s?.amb && this.tracks.has(s.amb) ? s.amb : null;
    if ((this.ambience.dataset.id ?? null) !== amb) void this.start(this.ambience, amb, true);
  }

  private nextInPlaylist() {
    if (this.playlist.length < 2) return;
    this.listIndex = (this.listIndex + 1) % this.playlist.length;
    void this.start(this.music, this.playlist[this.listIndex], false);
  }

  private async start(el: HTMLAudioElement, id: string | null, loop: boolean) {
    el.dataset.id = id ?? '';
    if (!id) { el.pause(); el.removeAttribute('src'); return; }
    const url = await this.urlOf(this.tracks.get(id)!);
    if (el.dataset.id !== id) return;
    el.src = url;
    el.loop = loop;
    this.applyVolumes();
    const want = el === this.music ? this.prefs.bgm.on : this.prefs.amb.on;
    if (want) await el.play().catch(() => {});
  }

  /**
   * Uploaded files are served without an audio content type, so they are fetched
   * and played from a blob; built-in files play straight from their url.
   */
  private urlOf(t: Track): Promise<string> {
    if (!/^https?:/.test(t.src)) return Promise.resolve(t.src);
    let p = this.urls.get(t.src);
    if (!p) {
      p = fetch(t.src).then((r) => r.blob()).then((b) => URL.createObjectURL(b)).catch(() => t.src);
      this.urls.set(t.src, p);
    }
    return p;
  }

  /** Listen to one track (admin page). Returns a stop function. */
  preview(id: string): () => void {
    const t = this.tracks.get(id);
    const a = new Audio();
    if (t) void this.urlOf(t).then((u) => { a.src = u; void a.play().catch(() => {}); });
    const wasMusic = !this.music.paused;
    this.music.pause();
    this.ambience.pause();
    return () => {
      a.pause();
      if (wasMusic) this.applyVolumes();
      if (wasMusic) void this.music.play().catch(() => {});
      if (this.ambience.src && this.prefs.amb.on) void this.ambience.play().catch(() => {});
    };
  }

  // ---------- effects ----------

  /**
   * Play an effect. preview (admin page) plays it even when the player has turned
   * effects off, so the teacher can always hear what they are choosing.
   */
  sfx(name: Sfx, preview = false) {
    if ((!this.prefs.sfx.on && !preview) || !this.ctx) return;
    const vol = this.prefs.sfx.on ? this.prefs.sfx.vol : 0.8;
    const id = this.config?.sfx[name];
    const t = id ? this.tracks.get(id) : undefined;
    if (t) void this.playBuffer(t, vol);
    else this.synth(name, vol);
  }

  private async playBuffer(t: Track, vol: number) {
    const ctx = this.ctx!;
    let p = this.buffers.get(t.id);
    if (!p) {
      p = this.urlOf(t).then((u) => fetch(u)).then((r) => r.arrayBuffer()).then((b) => ctx.decodeAudioData(b)).catch(() => null);
      this.buffers.set(t.id, p);
    }
    const buf = await p;
    if (!buf) return;
    const src = ctx.createBufferSource();
    const gain = ctx.createGain();
    gain.gain.value = vol;
    src.buffer = buf;
    src.connect(gain).connect(ctx.destination);
    src.start();
  }

  /** Small built-in sounds made on the fly, used until the admin picks recorded ones. */
  private synth(name: Sfx, vol: number) {
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const out = ctx.createGain();
    out.gain.value = vol * 0.35;
    out.connect(ctx.destination);
    const tone = (freq: number, at: number, len: number, type: OscillatorType = 'triangle', slide = 0) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = type;
      o.frequency.setValueAtTime(freq, now + at);
      if (slide) o.frequency.exponentialRampToValueAtTime(freq * slide, now + at + len);
      g.gain.setValueAtTime(0.0001, now + at);
      g.gain.exponentialRampToValueAtTime(1, now + at + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, now + at + len);
      o.connect(g).connect(out);
      o.start(now + at);
      o.stop(now + at + len + 0.02);
    };
    const noise = (at: number, len: number, freq: number) => {
      const b = ctx.createBuffer(1, Math.floor(ctx.sampleRate * len), ctx.sampleRate);
      const d = b.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
      const s = ctx.createBufferSource();
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = freq;
      s.buffer = b;
      s.connect(f).connect(out);
      s.start(now + at);
    };
    switch (name) {
      case 'pick': tone(520, 0, 0.09, 'triangle', 1.5); break;
      case 'place': tone(330, 0, 0.12, 'triangle', 0.7); noise(0, 0.06, 900); break;
      case 'bad': tone(180, 0, 0.18, 'square', 0.8); break;
      case 'good': tone(660, 0, 0.1); tone(880, 0.08, 0.14); break;
      case 'clean': noise(0, 0.35, 2500); tone(990, 0.25, 0.12, 'sine', 1.4); break;
      case 'clear': [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.12, 0.3)); break;
      case 'box': noise(0, 0.15, 600); tone(400, 0.05, 0.1, 'triangle', 1.3); break;
      case 'buy': tone(988, 0, 0.08, 'square'); tone(1319, 0.07, 0.18, 'square'); break;
      case 'door': noise(0, 0.25, 300); tone(220, 0, 0.2, 'sine', 0.8); break;
      case 'pop': tone(700, 0, 0.08, 'sine', 1.6); break;
      case 'click': tone(1200, 0, 0.03, 'square'); break;
      case 'turn': tone(600, 0, 0.06, 'triangle', 1.2); break;
    }
  }
}
