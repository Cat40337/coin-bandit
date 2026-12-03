interface SoundState {
  samples: Map<string, AudioBuffer>;
  voices: Set<AudioBufferSourceNode>;
  last: Map<string, number>;
  count: number;
}

// Short, damped modes imitate the different contact surfaces. Each mode is
// [frequency in Hz, amplitude decay in seconds, relative excitation].
export default (() => {
  const surfaces: Record<
    string,
    { modes: number[][]; grit: number; gritDecay: number; gain: number; gap: number }
  > = {
    pin: {
      modes: [
        [2280, 0.024, 0.72],
        [4340, 0.013, 0.44],
        [5940, 0.008, 0.16],
      ],
      grit: 0.27,
      gritDecay: 0.0035,
      gain: 0.087,
      gap: 0.024,
    },
    rim: {
      modes: [
        [1610, 0.029, 0.68],
        [3435, 0.017, 0.48],
        [5190, 0.011, 0.25],
      ],
      grit: 0.38,
      gritDecay: 0.004,
      gain: 0.105,
      gap: 0.019,
    },
    land: {
      modes: [
        [395, 0.02, 0.32],
        [1480, 0.039, 0.79],
        [2930, 0.021, 0.41],
        [4700, 0.011, 0.22],
      ],
      grit: 0.52,
      gritDecay: 0.006,
      gain: 0.14,
      gap: 0.02,
    },
    shelf: {
      modes: [
        [220, 0.028, 0.77],
        [506, 0.02, 0.5],
        [1110, 0.015, 0.29],
        [2870, 0.009, 0.19],
      ],
      grit: 0.47,
      gritDecay: 0.009,
      gain: 0.11,
      gap: 0.049,
    },
    spill: {
      modes: [
        [540, 0.025, 0.4],
        [1760, 0.04, 0.76],
        [2450, 0.022, 0.41],
        [3990, 0.014, 0.28],
      ],
      grit: 0.52,
      gritDecay: 0.007,
      gain: 0.13,
      gap: 0.026,
    },
    tower: {
      modes: [
        [178, 0.042, 0.77],
        [361, 0.036, 0.42],
        [921, 0.022, 0.31],
        [2380, 0.026, 0.33],
      ],
      grit: 0.65,
      gritDecay: 0.013,
      gain: 0.2,
      gap: 0.078,
    },
  };
  const states = new WeakMap<AudioContext, SoundState>();
  const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));

  function stateFor(ctx: AudioContext) {
    let state = states.get(ctx);
    if (!state) {
      state = {
        samples: new Map(),
        voices: new Set(),
        last: new Map(),
        count: 0,
      };
      states.set(ctx, state);
    }
    return state;
  }

  function sampleFor(ctx: AudioContext, state: SoundState, kind: string) {
    if (state.samples.has(kind)) return state.samples.get(kind);
    const surface = surfaces[kind],
      brush = kind === "scrape";
    const rate = ctx.sampleRate;
    const length = brush ? 0.125 : Math.max(...surface.modes.map((mode) => mode[1])) * 5;
    const buffer = ctx.createBuffer(1, Math.ceil(length * rate), rate);
    const data = buffer.getChannelData(0);
    let peak = 0.01;
    if (!brush) {
      for (const [hz, decay, weight] of surface.modes) {
        const omega = (2 * Math.PI * Math.min(hz, rate * 0.45)) / rate;
        const damp = Math.exp(-1 / (decay * rate)),
          a = 2 * damp * Math.cos(omega),
          b = damp * damp;
        let previous = 0,
          current = weight * Math.sin(omega);
        for (let i = 0; i < data.length; i++) {
          data[i] += current;
          const next = a * current - b * previous;
          previous = current;
          current = next;
        }
      }
    }
    let seed = 973861 + kind.charCodeAt(0),
      fast = 0,
      slow = 0,
      grit = brush ? 1 : surface.grit;
    const gritDrag = brush ? 1 : Math.exp(-1 / (rate * surface.gritDecay));
    const fastPole = 1 - Math.exp((-2 * Math.PI * (brush ? 2080 : 6200)) / rate);
    const slowPole = 1 - Math.exp((-2 * Math.PI * (brush ? 540 : 1600)) / rate);
    for (let i = 0; i < data.length; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const noise = seed / 2147483648 - 1;
      fast += (noise - fast) * fastPole;
      slow += (noise - slow) * slowPole;
      let signal = data[i] + (fast - slow) * grit;
      if (brush) {
        const fraction = i / data.length;
        signal *= Math.sin(Math.PI * fraction) ** 2;
      } else {
        grit *= gritDrag;
        signal *= Math.min(1, i / (rate * 0.0007), (data.length - i) / (rate * 0.004));
      }
      data[i] = signal;
      peak = Math.max(peak, Math.abs(signal));
    }
    const scale = 0.84 / peak;
    for (let i = 0; i < data.length; i++) data[i] *= scale;
    state.samples.set(kind, buffer);
    return buffer;
  }

  function sound(ctx: AudioContext, kind: string, level: number, pan: number, at?: number) {
    if (!ctx || ctx.state !== "running" || !Number.isFinite(level) || level < 0.025) return;
    const state = stateFor(ctx),
      brush = kind === "scrape";
    const now = ctx.currentTime;
    const start = Number.isFinite(at) ? clamp(at, now, now + 0.12) : now;
    const gap = brush ? 0.088 : surfaces[kind].gap;
    if (start - (state.last.get(kind) ?? -1) < gap) return;
    // Keep two slots for the chute or a toppling tower during a dense rim-contact burst.
    const cap = kind === "tower" || kind === "spill" ? 10 : 8;
    if (state.voices.size >= cap) return;
    state.last.set(kind, start);
    const voice = ctx.createBufferSource(),
      gain = ctx.createGain();
    voice.buffer = sampleFor(ctx, state, kind);
    const jitter = Math.sin(++state.count * 2.39996);
    voice.playbackRate.value = (brush ? 0.9 : 1) + jitter * (brush ? 0.09 : 0.045);
    gain.gain.value = (brush ? 0.028 : surfaces[kind].gain) * clamp(level, 0, 1) ** 0.82;
    voice.connect(gain);
    const stereo = ctx.createStereoPanner?.();
    if (stereo) {
      stereo.pan.value = clamp(pan, -1, 1) * 0.63;
      gain.connect(stereo);
      stereo.connect(ctx.destination);
    } else gain.connect(ctx.destination);
    state.voices.add(voice);
    voice.onended = () => {
      state.voices.delete(voice);
      voice.disconnect();
      gain.disconnect();
      stereo?.disconnect();
    };
    voice.start(start);
  }

  function play(ctx: AudioContext, event: { kind: string; strength: number; pan?: number }, at?: number) {
    if (event && Object.hasOwn(surfaces, event.kind))
      sound(ctx, event.kind, event.strength, Number.isFinite(event.pan) ? event.pan : 0, at);
  }
  function scrape(ctx: AudioContext, load: number) {
    sound(ctx, "scrape", load, 0);
  }
  return { play, scrape };
})();
