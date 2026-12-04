import recording from "../../assets/audio/coin-foley.wav";
import clips from "../../assets/audio/coin-foley.json";

type Clip = keyof typeof clips;
interface Cue { takes: Clip[]; gain: number; gap: number }
const cues = {
  insert: { takes: ["insert1", "insert2"], gain: .65, gap: .12 },
  pin: { takes: ["pin1", "pin2"], gain: .25, gap: .065 },
  rim: { takes: ["touch1", "touch2"], gain: .16, gap: .085 },
  shelf: { takes: ["touch2", "touch1"], gain: .13, gap: .14 },
  land: { takes: ["touch2", "insert1"], gain: .33, gap: .085 },
  slot: { takes: ["touch1", "pin2"], gain: .4, gap: .10 },
  chute: { takes: ["insert2", "touch1"], gain: .32, gap: .135 },
  spill: { takes: ["catch1", "catch2"], gain: .75, gap: .105 },
  scatter: { takes: ["scatter"], gain: .68, gap: .32 },
  tower: { takes: ["cascade"], gain: .73, gap: .65 },
} satisfies Record<string, Cue>;
type Kind = keyof typeof cues;

export function createCoinAudio() {
  let context: AudioContext, buffer: AudioBuffer, bus: GainNode;
  let loading: Promise<void>, generation = 0;
  const last = new Map<Kind, number>(), variation = new Map<Kind, number>();
  const voices = new Set<AudioBufferSourceNode>();

  function stop() {
    generation++;
    if (bus) bus.gain.value = 0;
    for (const voice of voices) voice.stop();
    voices.clear();
    last.clear();
  }
  function prepare(ctx: AudioContext) {
    if (ctx === context) return;
    stop();
    bus?.disconnect();
    context = ctx;
    buffer = undefined;
    bus = ctx.createGain();
    bus.gain.value = .78;
    bus.connect(ctx.destination);
    loading = ctx.decodeAudioData(recording.slice().buffer).then(decoded => {
      if (context === ctx) buffer = decoded;
    }).catch(() => {});
  }
  function play(ctx: AudioContext, kind: Kind, strength = 1, pan = 0) {
    if (!ctx || ctx.state === "closed" || strength < .055) return;
    prepare(ctx);
    const ticket = generation, requested = performance.now();
    function start() {
      if (!buffer || context !== ctx || generation !== ticket || ctx.state !== "running") return;
      const now = ctx.currentTime, cue = cues[kind];
      const priority = kind === "insert" || kind === "spill" || kind === "scatter" || kind === "tower";
      if (now - (last.get(kind) ?? -Infinity) < cue.gap || voices.size >= (priority ? 9 : 5)) return;
      last.set(kind, now);
      const n = variation.get(kind) ?? 0;
      variation.set(kind, n+1);
      const clip = clips[cue.takes[n % cue.takes.length]];
      const voice = ctx.createBufferSource(), gain = ctx.createGain(), stereo = ctx.createStereoPanner?.();
      voice.buffer = buffer;
      voice.playbackRate.value = 1 + .036 * Math.sin(n * 2.4);
      gain.gain.value = cue.gain * Math.min(1, strength) ** .8;
      voice.connect(gain);
      if (stereo) {
        stereo.pan.value = Math.max(-1, Math.min(1, pan)) * .55;
        gain.connect(stereo);
        stereo.connect(bus);
      } else gain.connect(bus);
      bus.gain.value = .78;
      voices.add(voice);
      voice.onended = () => { voices.delete(voice); voice.disconnect(); gain.disconnect(); stereo?.disconnect(); };
      voice.start(now, clip.offset, clip.duration);
    }
    if (buffer && ctx.state === "running") start();
    // Keep the user's first gesture audible while Web Audio unlocks. Old collisions are stale.
    else if (kind === "insert") {
      const ready = ctx.state === "suspended" ? ctx.resume() : Promise.resolve();
      void Promise.all([loading, ready]).then(() => { if (performance.now() - requested < 400) start(); }).catch(() => {});
    }
  }
  return { prepare, play, stop };
}
export type CoinAudio = ReturnType<typeof createCoinAudio>;
