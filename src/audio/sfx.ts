import type { GameEvent } from '../game';

/**
 * Sound effects. Recorded CC0 samples from Kenney's audio packs (see public/sfx/LICENSE.txt) do the
 * heavy lifting: the die, impacts, cloth, metal, slime, jingles. They load lazily on the first click or
 * key press and play with a little random pitch and level, so repeats never sound identical. Sounds no
 * pack covers (the accordion's reeds, the rubber chicken, slide whistles, the spring) are synthesised
 * with Web Audio, and every sample falls back to a synthesised stand-in if its file fails to load.
 *
 * Levels: each sample is normalised on load, then scaled by a per-use gain. The die landing is the
 * loudest sound in the game; steps sit well below it.
 */

const BANK = {
  die: ['die-1', 'die-2', 'die-3', 'die-4'],
  shake: ['die-shake'],
  slide: ['slide-1', 'slide-2', 'slide-3'],
  shove: ['shove-1', 'shove-2'],
  chip: ['chip-1', 'chip-2', 'chip-3'],
  clack: ['clack-1', 'clack-2'],
  stack: ['stack-1'],
  slap: ['slap-1', 'slap-2', 'slap-3'],
  soft: ['soft-1', 'soft-2', 'soft-3'],
  thud: ['thud-1', 'thud-2', 'thud-3'],
  pinHit: ['pinhit-1', 'pinhit-2'],
  pin: ['pin-1', 'pin-2', 'pin-3', 'pin-4'],
  metal: ['metal-1', 'metal-2', 'metal-3'],
  paw: ['paw-1', 'paw-2', 'paw-3', 'paw-4'],
  cloth: ['cloth-1', 'cloth-2', 'cloth-3', 'cloth-4'],
  creak: ['creak-1', 'creak-2'],
  pot: ['pot-1', 'pot-2'],
  rattle: ['rattle-1', 'rattle-2'],
  power: ['power'],
  channel: ['channel'],
  back: ['back'],
  restart: ['restart'],
  drop: ['drop'],
  button: ['button'],
  battery: ['battery'],
  boost: ['boost'],
  slime: ['slime-1'],
  goo: ['slime-2'],
  explosion: ['explosion'],
  hiss: ['hiss'],
  win: ['win'],
  sad: ['sad'],
  skip: ['skip'],
  again: ['again'],
} as const;

type Key = keyof typeof BANK;

interface Sample {
  buffer: AudioBuffer;
  /** Seconds of leading silence to skip, so the hit lands exactly when scheduled. */
  onset: number;
  /** Gain that brings the sample to a common loudness without letting its peak pass 0.95. */
  norm: number;
}

interface PlayOpts {
  at?: number;
  gain?: number;
  rate?: number;
  /** Play at most this long, fading out over `fade`. */
  dur?: number;
  fade?: number;
  /** Seconds into the sample (after its onset) to start from. */
  offset?: number;
  pan?: number;
  wet?: number;
  /** No random pitch: for music. */
  exact?: boolean;
}

interface ToneOpts {
  type?: OscillatorType;
  to?: number;
  /** Frequency breakpoints as [seconds from start, Hz], ramped exponentially. */
  path?: [number, number][];
  gain?: number;
  at?: number;
  attack?: number;
  hold?: number;
  vibrato?: number;
  vibratoRate?: number;
  tremolo?: number;
  tremoloRate?: number;
  filter?: BiquadFilterType;
  cutoff?: number;
  cutoffTo?: number;
  q?: number;
  detune?: number;
  pan?: number;
  wet?: number;
}

interface NoiseOpts {
  filter?: BiquadFilterType;
  freq?: number;
  to?: number;
  q?: number;
  gain?: number;
  at?: number;
  attack?: number;
  hold?: number;
  tremolo?: number;
  tremoloRate?: number;
  pan?: number;
  wet?: number;
}

const STORAGE_KEY = 'pe-de-chinelo:som';
const MASTER = 0.5;
/** When the die first hits the table, in seconds after the throw starts (see scene/die.ts). */
const DIE_LANDS = 0.46;
const NOTE = (midi: number) => 440 * Math.pow(2, (midi - 69) / 12);
const rnd = (a: number, b: number) => a + Math.random() * (b - a);

export class Sfx {
  private ctx: BaseAudioContext | null = null;
  private master: GainNode | null = null;
  private reverb: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private samples = new Map<string, Sample>();
  private lastPick = new Map<Key, number>();
  private loading: Promise<void> | null = null;
  /** Pitch multiplier for synthesised parts of the current sound, re-rolled per sound. */
  private pitch = 1;
  /** Steps alternate between two bellows chords. */
  private squeezeCount = 0;
  muted = localStorage.getItem(STORAGE_KEY) === 'off';

  constructor() {
    const unlock = () => {
      try {
        if (!this.ctx) this.build(new AudioContext());
        const ctx = this.ctx;
        if (ctx instanceof AudioContext) void ctx.resume();
        void this.load();
      } catch {
        /* no audio on this machine: stay silent */
      }
    };
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
  }

  toggle() {
    this.muted = !this.muted;
    localStorage.setItem(STORAGE_KEY, this.muted ? 'off' : 'on');
    if (this.master) this.master.gain.value = this.muted ? 0 : MASTER;
    return !this.muted;
  }

  // ------------------------------------------------------------------ graph

  private build(ctx: BaseAudioContext) {
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -12;
    comp.knee.value = 6;
    comp.ratio.value = 4;
    comp.attack.value = 0.003;
    comp.release.value = 0.2;
    const master = ctx.createGain();
    master.gain.value = this.muted ? 0 : MASTER;
    master.connect(comp).connect(ctx.destination);

    // A small, dark room: stereo noise decaying to -60 dB in about 0.7 s.
    const len = Math.floor(ctx.sampleRate * 0.7);
    const impulse = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = impulse.getChannelData(c);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        lp += 0.35 * (Math.random() * 2 - 1 - lp);
        d[i] = lp * Math.exp((-9.8 * i) / ctx.sampleRate);
      }
    }
    const conv = ctx.createConvolver();
    conv.buffer = impulse;
    const send = ctx.createGain();
    const ret = ctx.createGain();
    ret.gain.value = 0.5;
    send.connect(conv).connect(ret).connect(master);

    const noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const nd = noise.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;

    this.ctx = ctx;
    this.master = master;
    this.reverb = send;
    this.noiseBuffer = noise;
  }

  /** Fetches and decodes every sample once. Missing files are skipped: their sounds use the synth. */
  private load() {
    if (this.loading || !this.ctx) return this.loading;
    const ctx = this.ctx;
    const base = `${import.meta.env.BASE_URL}sfx/`;
    const names = [...new Set(Object.values(BANK).flat())];
    this.loading = Promise.allSettled(
      names.map(async (name) => {
        const res = await fetch(`${base}${name}.ogg`);
        if (!res.ok) throw new Error(name);
        const buffer = await ctx.decodeAudioData(await res.arrayBuffer());
        this.samples.set(name, analyse(buffer));
      }),
    ).then(() => undefined);
    return this.loading;
  }

  private get ready() {
    if (!this.ctx || this.muted) return false;
    return !(this.ctx instanceof AudioContext) || this.ctx.state === 'running';
  }

  /** Pan and send a voice to the master bus and the room. */
  private route(node: AudioNode, pan = 0, wet = 0.1) {
    const ctx = this.ctx!;
    const p = ctx.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, pan));
    node.connect(p);
    p.connect(this.master!);
    if (wet > 0) {
      const s = ctx.createGain();
      s.gain.value = wet;
      p.connect(s).connect(this.reverb!);
    }
  }

  // ------------------------------------------------------------------ samples

  /** Plays one variant of a sample, never the same one twice in a row. */
  private play(key: Key, o: PlayOpts = {}) {
    const list = BANK[key];
    let i = Math.floor(Math.random() * list.length);
    if (list.length > 1 && i === this.lastPick.get(key)) i = (i + 1) % list.length;
    this.lastPick.set(key, i);
    const s = this.samples.get(list[i]);
    if (!s) return this.fallback(key, o);

    const ctx = this.ctx!;
    const t0 = ctx.currentTime + Math.max(0, o.at ?? 0);
    const rate = (o.rate ?? 1) * (o.exact ? 1 : rnd(0.92, 1.08));
    const src = ctx.createBufferSource();
    src.buffer = s.buffer;
    src.playbackRate.value = rate;
    const offset = Math.min(s.buffer.duration - 0.01, s.onset + (o.offset ?? 0));
    const length = (s.buffer.duration - offset) / rate;
    const dur = Math.min(o.dur ?? length, length);
    const level = s.norm * (o.gain ?? 0.5) * (o.exact ? 1 : rnd(0.85, 1));
    const g = ctx.createGain();
    g.gain.setValueAtTime(level, t0);
    if (dur < length) {
      const fade = Math.min(o.fade ?? 0.08, dur * 0.6);
      g.gain.setValueAtTime(level, t0 + dur - fade);
      g.gain.linearRampToValueAtTime(0, t0 + dur);
    }
    src.connect(g);
    this.route(g, o.pan ?? rnd(-0.12, 0.12), o.wet ?? 0.05);
    src.start(t0, offset);
    src.stop(t0 + dur + 0.02);
  }

  /** A synthesised stand-in for a sample that did not load. */
  private fallback(key: Key, o: PlayOpts) {
    const at = o.at ?? 0;
    const g = (o.gain ?? 0.5) * 0.6;
    switch (key) {
      case 'die':
        return this.dieClatter(at);
      case 'slap':
        return this.slapSynth(at, g);
      case 'thud':
      case 'pinHit':
      case 'soft':
        return this.thump(at, g);
      case 'cloth':
      case 'shove':
      case 'slide':
        return this.noise(o.dur ?? 0.2, { freq: 900, to: 1800, q: 0.8, gain: g * 0.4, at });
      case 'slime':
      case 'goo':
        return this.squelch(at, g);
      case 'hiss':
        return this.noise(o.dur ?? 0.4, { filter: 'highpass', freq: 3000, gain: g * 0.4, at });
      case 'explosion':
        this.noise(0.8, { filter: 'lowpass', freq: 1800, to: 120, gain: g, at });
        return this.thump(at, g);
      case 'win':
        return this.fanfare(at);
      case 'sad':
        return this.sadSlide(at);
      case 'again':
      case 'power':
      case 'boost':
      case 'restart':
        return this.chime(at, [76, 83], g * 0.5);
      case 'skip':
      case 'back':
      case 'battery':
        return this.chime(at, [72, 67], g * 0.4);
      default:
        return this.knock(at, key === 'metal' || key === 'pot' ? 1800 : 900, g);
    }
  }

  // ------------------------------------------------------------------ synth primitives

  private tone(freq: number, dur: number, o: ToneOpts = {}) {
    const ctx = this.ctx!;
    const t0 = ctx.currentTime + (o.at ?? 0);
    const end = t0 + dur;
    const k = this.pitch;
    const osc = ctx.createOscillator();
    osc.type = o.type ?? 'sine';
    osc.frequency.setValueAtTime(freq * k, t0);
    if (o.path) for (const [t, f] of o.path) osc.frequency.exponentialRampToValueAtTime(f * k, t0 + t);
    else if (o.to) osc.frequency.exponentialRampToValueAtTime(o.to * k, end);
    if (o.detune) osc.detune.value = o.detune;
    if (o.vibrato) this.lfo(o.vibratoRate ?? 6, o.vibrato * k, osc.frequency, t0, end);
    let head: AudioNode = osc;
    if (o.filter) {
      const f = ctx.createBiquadFilter();
      f.type = o.filter;
      f.frequency.setValueAtTime(o.cutoff ?? 2000, t0);
      if (o.cutoffTo) f.frequency.exponentialRampToValueAtTime(o.cutoffTo, end);
      f.Q.value = o.q ?? 0.7;
      head = head.connect(f);
    }
    const env = ctx.createGain();
    this.envelope(env.gain, t0, o.gain ?? 0.1, o.attack ?? 0.006, o.hold ?? 0, end);
    head = head.connect(env);
    if (o.tremolo) head = this.tremolo(head, o.tremolo, o.tremoloRate ?? 6, t0, end);
    this.route(head, o.pan ?? 0, o.wet ?? 0.12);
    osc.start(t0);
    osc.stop(end + 0.03);
  }

  private noise(dur: number, o: NoiseOpts = {}) {
    const ctx = this.ctx!;
    const t0 = ctx.currentTime + (o.at ?? 0);
    const end = t0 + dur;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = o.filter ?? 'bandpass';
    filter.frequency.setValueAtTime((o.freq ?? 1200) * this.pitch, t0);
    if (o.to) filter.frequency.exponentialRampToValueAtTime(o.to * this.pitch, end);
    filter.Q.value = o.q ?? 1;
    const env = ctx.createGain();
    this.envelope(env.gain, t0, o.gain ?? 0.1, o.attack ?? 0.004, o.hold ?? 0, end);
    let head: AudioNode = src.connect(filter).connect(env);
    if (o.tremolo) head = this.tremolo(head, o.tremolo, o.tremoloRate ?? 12, t0, end);
    this.route(head, o.pan ?? 0, o.wet ?? 0.1);
    src.start(t0, Math.random() * 1.5);
    src.stop(end + 0.03);
  }

  private envelope(g: AudioParam, t0: number, peak: number, attack: number, hold: number, end: number) {
    const a = Math.min(attack, (end - t0) * 0.5);
    g.setValueAtTime(0.0001, t0);
    g.exponentialRampToValueAtTime(peak, t0 + a);
    if (hold > 0) g.setValueAtTime(peak, Math.min(end - 0.01, t0 + a + hold));
    g.exponentialRampToValueAtTime(0.0001, end);
  }

  private lfo(rate: number, depth: number, param: AudioParam, t0: number, end: number) {
    const ctx = this.ctx!;
    const lfo = ctx.createOscillator();
    const amount = ctx.createGain();
    lfo.frequency.value = rate;
    amount.gain.value = depth;
    lfo.connect(amount).connect(param);
    lfo.start(t0);
    lfo.stop(end + 0.03);
  }

  private tremolo(input: AudioNode, depth: number, rate: number, t0: number, end: number) {
    const g = this.ctx!.createGain();
    g.gain.value = 1 - depth / 2;
    this.lfo(rate, depth / 2, g.gain, t0, end);
    return input.connect(g);
  }

  // ------------------------------------------------------------------ synthesised sounds

  private knock(at: number, freq: number, gain: number) {
    this.tone(freq, 0.07, { type: 'triangle', to: freq * 0.6, gain: gain * 0.4, at, wet: 0.05 });
    this.noise(0.025, { freq: freq * 2, q: 3, gain: gain * 0.3, at });
  }

  private thump(at: number, gain: number) {
    this.tone(130, 0.12, { to: 55, gain: gain * 0.6, at, wet: 0.04 });
  }

  /** A flat rubber slap: a bright noise crack and a small low thump. No pitch, no rhythm. */
  private slapSynth(at: number, gain: number) {
    this.noise(0.04, { filter: 'highpass', freq: 1400, q: 0.5, gain: gain * 0.9, attack: 0.001, at, wet: 0.08 });
    this.noise(0.03, { freq: 3200, q: 1.5, gain: gain * 0.35, attack: 0.001, at });
    this.tone(120, 0.08, { to: 60, gain: gain * 0.5, attack: 0.002, at, wet: 0 });
  }

  private dieClatter(at: number) {
    // `at` is the first impact; the rest follow the animation's two smaller bounces and settle.
    const hits: [number, number][] = [
      [0, 0.5],
      [0.02, 0.2],
      [0.22, 0.32],
      [0.34, 0.2],
      [0.42, 0.1],
      [0.47, 0.06],
    ];
    for (const [t, g] of hits) this.knock(at + t, rnd(1600, 2600), g);
  }

  private squelch(at: number, gain: number) {
    this.noise(0.22, { filter: 'lowpass', freq: 900, to: 220, q: 6, gain: gain * 0.5, at });
  }

  /** A slide whistle gliding down: someone slipping. */
  private whistleDown(at: number, from = 1500, to = 380, dur = 0.42, gain = 0.035) {
    this.tone(from, dur, { to, gain, attack: 0.02, hold: dur * 0.5, vibrato: from * 0.012, vibratoRate: 7, at, wet: 0.15 });
    this.noise(dur, { freq: from * 1.2, to: to * 1.2, q: 8, gain: gain * 0.25, at });
  }

  private whistleUp(at: number, from = 600, to = 1500, dur = 0.3, gain = 0.03) {
    this.tone(from, dur, { to, gain, attack: 0.02, hold: dur * 0.5, vibrato: from * 0.012, vibratoRate: 7, at, wet: 0.15 });
  }

  /** A soft spring: a sine bending up with a fading wobble, plus a short metallic twang. */
  private boing(at: number, gain = 0.16) {
    this.tone(170, 0.42, { type: 'triangle', path: [[0.12, 380], [0.42, 300]], vibrato: 35, vibratoRate: 15, gain, at, wet: 0.12 });
    this.tone(1250, 0.12, { to: 1150, gain: gain * 0.25, at, wet: 0.1 });
  }

  /**
   * Accordion reeds: three sawtooth reeds per note, a few cents apart (the musette beat), through a
   * warm low-pass, with a slow bellows swell and a 5.5 Hz tremolo.
   */
  private reed(midi: number, at: number, dur: number, gain: number) {
    const f = NOTE(midi);
    for (const cents of [0, 6, -5]) {
      this.tone(f, dur, {
        type: 'sawtooth',
        detune: cents,
        gain,
        attack: 0.05,
        hold: dur * 0.55,
        filter: 'lowpass',
        cutoff: 1700,
        q: 0.9,
        tremolo: 0.25,
        tremoloRate: 5.5,
        at,
        wet: 0.14,
      });
    }
  }

  /** A quick forró-style arpeggio, up when squeezing in, down when opening out. */
  private accordion(mode: 'in' | 'out') {
    const notes = mode === 'in' ? [67, 71, 74, 79] : [79, 74, 71, 67];
    notes.forEach((n, i) => this.reed(n, i * 0.085, 0.5 - i * 0.07, 0.03));
    this.reed(mode === 'in' ? 43 : 50, 0, 0.5, 0.035);
    this.noise(0.35, { filter: 'lowpass', freq: 700, gain: 0.04, attack: 0.08 });
  }

  /** One bellows breath while walking: a short, quiet chord, alternating between two. */
  private bellows() {
    const chord = this.squeezeCount++ % 2 === 0 ? [55, 59, 62] : [57, 60, 64];
    for (const n of chord) this.reed(n, 0.02, 0.32, 0.018);
  }

  /**
   * Rubber chicken: a nasal, buzzy squeal that jumps up, wavers, and droops, then the wheezy
   * inhale as the toy refills.
   */
  private chicken(at = 0) {
    const shape: [number, number][] = [
      [0.04, 1150],
      [0.3, 1080],
      [0.42, 760],
    ];
    const common = { gain: 0.09, attack: 0.015, hold: 0.3, vibrato: 30, vibratoRate: 8, at, wet: 0.08 } as const;
    this.tone(720, 0.45, { ...common, type: 'sawtooth', path: shape, filter: 'bandpass', cutoff: 1500, q: 1.3 });
    this.tone(724, 0.45, { ...common, type: 'square', path: shape, filter: 'lowpass', cutoff: 3000, gain: 0.036 });
    this.noise(0.45, { freq: 2600, q: 2, gain: 0.036, hold: 0.3, at });
    this.noise(0.2, { freq: 1900, to: 1500, q: 4, gain: 0.03, attack: 0.08, at: at + 0.5 });
  }

  /** Parrot's two-part wolf whistle. */
  private wolfWhistle(at = 0) {
    this.tone(1500, 0.14, { to: 2500, gain: 0.065, attack: 0.02, at, wet: 0.2 });
    this.tone(1400, 0.3, { path: [[0.12, 2700], [0.3, 1800]], gain: 0.065, attack: 0.02, hold: 0.08, at: at + 0.2, wet: 0.2 });
  }

  /** A short traffic whistle: two close tones beating, with a trill. */
  private trafficWhistle(at = 0) {
    for (const f of [2550, 2640]) this.tone(f, 0.28, { gain: 0.012, attack: 0.01, hold: 0.18, vibrato: 90, vibratoRate: 26, at, wet: 0.1 });
    this.noise(0.28, { freq: 2600, q: 6, gain: 0.008, hold: 0.18, at });
  }

  private popSynth(at: number, gain = 0.25) {
    this.noise(0.022, { filter: 'highpass', freq: 900, gain, attack: 0.001, at, wet: 0.05 });
    this.tone(900, 0.04, { to: 260, gain: gain * 0.25, attack: 0.001, at });
  }

  /** Cassette spooling backwards: a fluttering band of noise rising in pitch and a motor whine. */
  private whir(at: number, dur: number) {
    this.noise(dur, { freq: 900, to: 3200, q: 3, gain: 0.05, attack: 0.05, hold: dur * 0.6, tremolo: 0.6, tremoloRate: 22, at });
    this.tone(500, dur, { type: 'triangle', to: 1700, gain: 0.012, attack: 0.05, hold: dur * 0.6, vibrato: 25, vibratoRate: 19, at });
  }

  private tvStatic(at: number, dur = 0.12) {
    this.noise(dur, { filter: 'highpass', freq: 2500, gain: 0.05, hold: dur * 0.6, at, wet: 0.02 });
  }

  private squeak(at: number, gain = 0.025) {
    this.tone(1500, 0.09, { to: 2300, gain, attack: 0.01, at, wet: 0.08 });
  }

  private chime(at: number, notes: number[], gain = 0.06) {
    notes.forEach((n, i) => {
      this.tone(NOTE(n), 0.5, { type: 'sine', gain, attack: 0.004, at: at + i * 0.09, wet: 0.3 });
      this.tone(NOTE(n) * 2.01, 0.25, { gain: gain * 0.25, attack: 0.004, at: at + i * 0.09, wet: 0.3 });
    });
  }

  private sadSlide(at: number) {
    [63, 62, 61].forEach((n, i) => this.tone(NOTE(n), 0.2, { type: 'triangle', gain: 0.05, hold: 0.1, at: at + i * 0.22 }));
    this.tone(NOTE(60), 0.5, { type: 'triangle', gain: 0.05, hold: 0.25, vibrato: 6, at: at + 0.66 });
  }

  private fanfare(at: number) {
    [60, 64, 67].forEach((n, i) => this.tone(NOTE(n), 0.22, { type: 'triangle', gain: 0.07, hold: 0.08, at: at + i * 0.12 }));
    for (const n of [72, 76, 79]) this.tone(NOTE(n), 0.9, { type: 'triangle', gain: 0.045, hold: 0.4, vibrato: 4, at: at + 0.38 });
  }

  /** Confetti: a few soft bells sparkling upward. */
  private sparkle(at: number) {
    [84, 88, 91, 96].forEach((n, i) =>
      this.tone(NOTE(n), 0.35, { gain: 0.025, attack: 0.003, at: at + i * 0.07, pan: (i - 1.5) * 0.3, wet: 0.35 }),
    );
  }

  private rumble(at: number, dur: number, gain: number) {
    this.noise(dur, { filter: 'lowpass', freq: 220, q: 1.5, gain, attack: 0.05, hold: dur * 0.5, tremolo: 0.4, tremoloRate: 11, at, wet: 0.02 });
    this.tone(58, dur, { gain: gain * 0.5, attack: 0.05, hold: dur * 0.5, at, wet: 0 });
  }

  // ------------------------------------------------------------------ composite sounds

  /** The die: a short shake as it leaves the hand, then a real die bouncing on the table on cue. */
  private dieRoll() {
    this.play('shake', { gain: 0.3, dur: 0.24, fade: 0.14, offset: rnd(0.15, 0.6) });
    // die-throw samples start on the first impact (their silence is trimmed), so this lines up
    // with the 3D die touching down; their own later bounces fall near the animation's.
    this.play('die', { at: DIE_LANDS - 0.004, gain: 1 });
  }

  /** The chinelada: a flat slap with a recorded hit underneath. */
  private slap(at = 0) {
    this.slapSynth(at, 0.22);
    this.play('slap', { at, gain: 0.45, dur: 0.16, fade: 0.1, rate: 1.15 });
  }

  /** Bowling strike: the ball hits, then pins clatter, spread across the stereo field. */
  private strike(resisted: boolean) {
    this.play('pinHit', { gain: 0.5, dur: 0.5, fade: 0.3 });
    for (let i = 0; i < 7; i++) {
      const t = 0.04 + i * 0.05 + rnd(0, 0.04) + i * i * 0.004;
      this.play('pin', { at: t, gain: 0.38 - i * 0.035, rate: rnd(0.85, 1.25), pan: rnd(-0.6, 0.6), dur: 0.22 });
    }
    if (resisted) {
      this.boing(0.22, 0.12);
      this.play('thud', { at: 0.2, gain: 0.3, rate: 1.3, dur: 0.3 });
    }
  }

  private paws(at: number, count: number, gap: number, gain = 0.28, circle = false) {
    for (let i = 0; i < count; i++) {
      const pan = circle ? Math.sin((i / count) * Math.PI * 2) * 0.6 : rnd(-0.15, 0.15);
      this.play('paw', { at: at + i * gap, gain, rate: rnd(1.45, 1.7), dur: 0.12, pan });
    }
  }

  private whoosh(at = 0, gain = 0.25, rate = 1) {
    this.play('cloth', { at, gain, rate, dur: 0.3, fade: 0.15 });
  }

  // ------------------------------------------------------------------ public

  /** The die tumbling and landing. */
  roll() {
    if (!this.ready) return;
    this.safely(() => this.dieRoll());
  }

  /** One space walked, in the piece's own way. Timed to the walking animations in BoardScene. */
  step(style: string) {
    if (!this.ready) return;
    this.safely(() => this.stepSound(style), 0.06);
  }

  /** The sound of an event, given the walking style of each piece. */
  event(ev: GameEvent, styleOf: (playerId: string) => string) {
    if (!this.ready) return;
    this.safely(() => this.eventSound(ev, styleOf), ev.type === 'won' ? 0 : 0.03);
  }

  private safely(run: () => void, jitter = 0.03) {
    try {
      this.pitch = 1 + rnd(-jitter, jitter);
      run();
    } catch {
      /* a sound must never break the game */
    } finally {
      this.pitch = 1;
    }
  }

  private stepSound(style: string) {
    switch (style) {
      case 'roll': // bowling ball rumbling over the plastic
        this.rumble(0, 0.38, 0.12);
        break;
      case 'fly': // slipper: a light flap through the air and a soft flat landing
        this.play('cloth', { gain: 0.12, dur: 0.28, fade: 0.15, rate: 1.1 });
        this.play('soft', { at: 0.44, gain: 0.14, rate: 1.1 });
        break;
      case 'slide': // soap gliding
        this.play('slide', { gain: 0.5, dur: 0.38 });
        break;
      case 'hop': // magnet: a small metal clink on landing
        this.play('metal', { at: 0.4, gain: 0.2, rate: 1.25, dur: 0.25, fade: 0.15 });
        break;
      case 'waddle': // tub bumping along, two plastic plods
        this.play('chip', { gain: 0.26, rate: 0.85 });
        this.play('chip', { at: 0.21, gain: 0.22, rate: 0.8 });
        break;
      case 'zap': // remote: a button click and a blink
        this.play('button', { gain: 0.35 });
        this.play('channel', { at: 0.14, gain: 0.2, rate: 1.2 });
        break;
      case 'run': // dog: quick soft paws
        this.paws(0.12, 2, 0.14, 0.22);
        break;
      case 'scoot': // cone: rubber base scraping
        this.play('shove', { gain: 0.6, dur: 0.38, fade: 0.12 });
        break;
      case 'pop': // popcorn kernel: three tiny hard ticks
        for (let i = 0; i < 3; i++) this.play('clack', { at: 0.12 * (i + 1), gain: 0.3, rate: 1.6 + i * 0.1, dur: 0.1 });
        break;
      case 'rattle': // shopping cart: wire basket jingling
        this.play('rattle', { gain: 0.2, dur: 0.36, fade: 0.12 });
        break;
      case 'squeeze': // accordion: one bellows breath
        this.bellows();
        break;
      case 'stomp': // pressure cooker: a heavy pot landing
        this.play('pot', { at: 0.4, gain: 0.12, dur: 0.3, fade: 0.2 });
        this.play('thud', { at: 0.4, gain: 0.12, dur: 0.25 });
        break;
      case 'tumble': // cassette: plastic case flipping onto its face, "k-tak"
        this.play('clack', { at: 0.4, gain: 0.26, dur: 0.15 });
        this.play('clack', { at: 0.445, gain: 0.16, rate: 1.2, dur: 0.12 });
        break;
      case 'boing': // spring: a soft sproing up, a soft landing
        this.boing(0, 0.1);
        this.play('soft', { at: 0.54, gain: 0.12, rate: 1.2 });
        break;
      case 'rock': // roly-poly: two hollow bonks as it rocks
        this.play('thud', { gain: 0.14, rate: 1.45, dur: 0.25 });
        this.play('thud', { at: 0.23, gain: 0.11, rate: 1.55, dur: 0.25 });
        break;
      case 'flutter': // parrot: two wingbeats and a light perch
        this.play('cloth', { gain: 0.16, rate: 1.5, dur: 0.12, fade: 0.06 });
        this.play('cloth', { at: 0.13, gain: 0.14, rate: 1.6, dur: 0.12, fade: 0.06 });
        this.play('soft', { at: 0.4, gain: 0.14, rate: 1.6 });
        break;
      case 'crawl': // snail: a slow wet slurp
        this.play('slime', { gain: 0.45, rate: 0.85, dur: 0.55, fade: 0.25 });
        break;
      default:
        this.play('pin', { at: 0.35, gain: 0.2, dur: 0.2 });
    }
  }

  private eventSound(ev: GameEvent, styleOf: (playerId: string) => string) {
    switch (ev.type) {
      case 'rolled':
        this.dieRoll();
        break;
      case 'moved':
        this.stepSound(styleOf(ev.playerId));
        break;
      case 'powerOffered':
        this.play('power', { gain: 0.32, exact: true, wet: 0.12 });
        break;
      case 'powerSkipped':
        this.play('back', { gain: 0.5 });
        break;
      case 'routeChoiceRequired':
        this.play('power', { gain: 0.25, rate: 0.9 });
        break;
      case 'struck':
        this.strike(ev.resisted);
        break;
      case 'toppled':
        this.play('thud', { gain: 0.3, dur: 0.35 });
        this.play('sad', { at: 0.12, gain: 0.26, dur: 1.05, fade: 0.35, exact: true });
        break;
      case 'puddlePlaced':
        this.play('slime', { gain: 0.32, rate: 0.75, dur: 0.4, fade: 0.2 });
        this.play('drop', { at: 0.05, gain: 0.2, rate: 0.8 });
        break;
      case 'puddleTriggered':
        this.play('goo', { gain: 0.32, dur: 0.35, fade: 0.2 });
        this.whistleDown(0.05);
        break;
      case 'forcedMove':
        this.forced(ev.cause, ev.direction);
        break;
      case 'redirected':
        this.play('slide', { gain: 0.55, rate: 1.1 });
        this.squeak(0.04);
        break;
      case 'swapped':
        this.play('button', { gain: 0.25 });
        this.play('channel', { at: 0.05, gain: 0.25 });
        this.tvStatic(0.06);
        this.play('channel', { at: 0.2, gain: 0.2, rate: 0.85 });
        break;
      case 'chasedTail':
        this.paws(0, 8, 0.075, 0.2, true);
        break;
      case 'fetched':
        this.paws(0, 5, 0.06, 0.24);
        this.play('soft', { at: 0.34, gain: 0.2, rate: 1.4 });
        break;
      case 'blocked':
        this.play('thud', { gain: 0.35, rate: 1.2, dur: 0.3 });
        this.trafficWhistle(0.05);
        break;
      case 'popped':
        this.popSynth(0, 0.45);
        this.play('soft', { gain: 0.3, rate: 1.8 });
        this.popSynth(0.09, 0.25);
        break;
      case 'collected':
        this.play('metal', { gain: 0.3, rate: 0.8, dur: 0.35, fade: 0.2 });
        this.play('rattle', { at: 0.05, gain: 0.18, dur: 0.3, fade: 0.15 });
        break;
      case 'jammed':
        this.play('metal', { gain: 0.22, rate: 0.9, dur: 0.25 });
        this.play('creak', { at: 0.03, gain: 0.2, dur: 0.6, fade: 0.25 });
        break;
      case 'squeezed':
        this.accordion(ev.mode);
        break;
      case 'screamed':
        this.chicken();
        break;
      case 'pressureRose': {
        const c = Math.max(1, Math.min(4, ev.charges));
        this.play('hiss', { gain: 0.1 + 0.04 * c, rate: 1.2 + 0.08 * c, dur: 0.22 + 0.06 * c, fade: 0.15 });
        for (let i = 0; i < c; i++) this.play('metal', { at: 0.04 + i * 0.07, gain: 0.1, rate: 1.7, dur: 0.1 });
        break;
      }
      case 'exploded':
        this.play('explosion', { gain: 0.38, dur: 1.0, fade: 0.45 });
        this.play('pot', { at: 0.04, gain: 0.24, dur: 0.7, fade: 0.4 });
        this.play('hiss', { at: 0.1, gain: 0.16, dur: 0.75, fade: 0.5 });
        break;
      case 'rewound':
        this.play('button', { gain: 0.25, rate: 0.85 });
        this.whir(0.04, 0.6);
        this.play('button', { at: 0.66, gain: 0.25, rate: 0.7 });
        break;
      case 'boinged':
        this.boing(0, 0.16);
        this.play('soft', { gain: 0.2, rate: 1.3 });
        break;
      case 'wobbled':
        [0, 0.2, 0.36].forEach((t, i) => this.play('thud', { at: t, gain: 0.26 - i * 0.06, rate: 1.35 + i * 0.1, dur: 0.22 }));
        break;
      case 'quirk':
        this.quirk(ev.quirk);
        break;
      case 'copied':
        this.wolfWhistle();
        this.play('cloth', { gain: 0.12, rate: 1.5, dur: 0.14, fade: 0.08 });
        break;
      case 'slimeLaid':
        this.play('slime', { gain: 0.5, rate: 1.1, dur: 0.35, fade: 0.2 });
        break;
      case 'slimed':
        this.play('goo', { gain: 0.32, rate: 0.85, dur: 0.5, fade: 0.25 });
        this.tone(300, 0.07, { to: 900, gain: 0.03, at: 0.48 });
        break;
      case 'special':
        if (ev.special === 'boost') this.play('boost', { gain: 0.28, exact: true });
        else if (ev.special === 'banana') {
          this.squeak(0, 0.03);
          this.whistleDown(0.06, 1600, 330, 0.4);
          this.play('thud', { at: 0.48, gain: 0.2, dur: 0.3 });
        } else this.play('again', { gain: 0.3, exact: true });
        break;
      case 'turnSkipped':
        this.play('skip', { gain: 0.24, exact: true });
        break;
      case 'won':
        this.play('win', { gain: 0.4, exact: true, wet: 0.12 });
        this.sparkle(0.75);
        this.play('stack', { at: 0.85, gain: 0.18 });
        break;
      case 'restarted':
        this.play('restart', { gain: 0.25 });
        this.play('stack', { at: 0.1, gain: 0.25 });
        break;
      default:
        break;
    }
  }

  private forced(cause: string, direction: 'back' | 'forward' | 'pull') {
    switch (cause) {
      case 'slipper':
        this.slap();
        this.whoosh(0.06, 0.16);
        break;
      case 'puddle':
        break; // puddleTriggered already slipped
      case 'magnet':
        this.tone(90, 0.4, { type: 'sawtooth', gain: 0.03, attack: 0.08, hold: 0.2, filter: 'lowpass', cutoff: 380, tremolo: 0.6, tremoloRate: 14 });
        this.play('metal', { at: 0.38, gain: 0.25, dur: 0.25 });
        break;
      case 'slippery':
        this.play('slide', { gain: 0.5, rate: 1.15 });
        this.squeak(0.03);
        break;
      case 'fetch':
        this.paws(0, 6, 0.06, 0.24);
        break;
      case 'scare':
        this.tone(1200, 0.07, { to: 1900, gain: 0.025, at: 0 });
        this.paws(0.05, 4, 0.055, 0.2);
        break;
      case 'ride':
        this.play('rattle', { gain: 0.24, dur: 0.6, fade: 0.2 });
        break;
      case 'jam':
        this.play('shove', { gain: 0.7, dur: 0.3 });
        break;
      case 'pressure':
        this.play('hiss', { gain: 0.32, rate: 1.1, dur: 0.7, fade: 0.3 });
        break;
      case 'spring':
        this.boing(0, 0.16);
        break;
      case 'wobble':
        this.play('thud', { gain: 0.22, rate: 1.4, dur: 0.22 });
        this.play('thud', { at: 0.22, gain: 0.18, rate: 1.5, dur: 0.22 });
        break;
      case 'slip':
      case 'banana':
        this.whistleDown(0);
        this.play('thud', { at: 0.42, gain: 0.18, dur: 0.3 });
        break;
      case 'popcorn':
        this.popSynth(0, 0.4);
        this.play('soft', { gain: 0.25, rate: 1.9 });
        this.whistleUp(0.02, 700, 1400, 0.22, 0.03);
        break;
      case 'boost':
        this.whoosh(0, 0.2, 1.3);
        break;
      case 'cone':
      case 'cart':
        this.whoosh(0, 0.2);
        this.play('soft', { at: 0.5, gain: 0.15 });
        break;
      default:
        this.whoosh(0, 0.18, direction === 'back' ? 0.85 : 1.15);
    }
  }

  private quirk(kind: string) {
    switch (kind) {
      case 'battery': // remote: click, and the power dies
        this.play('button', { gain: 0.25 });
        this.play('battery', { at: 0.06, gain: 0.25, exact: true, dur: 0.7, fade: 0.3 });
        break;
      case 'scared': // popcorn: a little "eep!" and scurry back
        this.tone(1200, 0.08, { to: 2000, gain: 0.03 });
        this.paws(0.06, 3, 0.05, 0.18);
        break;
      case 'deflated': // pressure cooker spent: air leaking out
        this.play('hiss', { gain: 0.24, rate: 0.75, dur: 0.6, fade: 0.45 });
        break;
      case 'fell':
      case 'knockedOver':
        this.play('thud', { gain: 0.38, dur: 0.4 });
        this.play('clack', { at: 0.12, gain: 0.15, dur: 0.12 });
        break;
      case 'slipped':
        this.play('goo', { gain: 0.25, dur: 0.3 });
        this.whistleDown(0.04);
        break;
      case 'attracted':
        this.play('metal', { gain: 0.25 });
        this.play('metal', { at: 0.12, gain: 0.18, rate: 1.2 });
        break;
      default:
        this.play('skip', { gain: 0.25, exact: true });
    }
  }

  // ------------------------------------------------------------------ level checks

  /**
   * Renders sounds offline, for level checks from a test page:
   * `await new Sfx().renderOffline((s) => s.event(ev, () => 'run'), 2)`.
   */
  async renderOffline(run: (sfx: Sfx) => void, seconds = 2) {
    const ctx = new OfflineAudioContext(2, Math.ceil(44100 * seconds), 44100);
    const samples = this.samples;
    this.build(ctx);
    this.muted = false;
    if (!samples.size) {
      this.loading = null;
      await this.load();
    }
    run(this);
    return ctx.startRendering();
  }
}

/** Finds a sample's first sound and a gain that brings it to a common loudness. */
function analyse(buffer: AudioBuffer): Sample {
  const data = buffer.getChannelData(0);
  let peak = 0;
  for (let i = 0; i < data.length; i++) peak = Math.max(peak, Math.abs(data[i]));
  const threshold = peak * 0.1;
  let first = 0;
  while (first < data.length && Math.abs(data[first]) < threshold) first++;
  const start = Math.max(0, first - Math.floor(buffer.sampleRate * 0.004));
  const end = Math.min(data.length, first + Math.floor(buffer.sampleRate * 0.25));
  let sum = 0;
  for (let i = first; i < end; i++) sum += data[i] * data[i];
  const rms = Math.sqrt(sum / Math.max(1, end - first)) || 1e-4;
  const norm = Math.min(0.18 / rms, 0.95 / (peak || 1));
  return { buffer, onset: start / buffer.sampleRate, norm };
}
