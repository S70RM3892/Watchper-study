// Carries voice through the server when two browsers cannot reach each other directly.
// 16 kHz mono, 8-bit mu-law, 40 ms per frame, and nothing at all while the speaker is silent.

export const FRAME_SAMPLES = 640;

const WORKLET = `
const RATE = 16000;
const FRAME = ${FRAME_SAMPLES};
const GATE = 0.003;      // quieter than this counts as silence
const HOLD_FRAMES = 15;  // keep sending 600 ms after the last sound
const LEAD = 1600;       // samples to collect before playing: 100 ms
const LIMIT = 6400;      // more than this waiting: jump ahead instead of lagging

registerProcessor('voice-capture', class extends AudioWorkletProcessor {
  constructor() {
    super();
    this.sum = 0; this.n = 0; this.pos = 0; this.hold = 0; this.last = null;
    this.frame = new Float32Array(FRAME); this.at = 0;
  }
  process([input]) {
    for (const s of input[0] || []) {
      this.sum += s; this.n += 1; this.pos += RATE / sampleRate;
      if (this.pos < 1) continue;
      this.pos -= 1;
      this.frame[this.at++] = this.sum / this.n;
      this.sum = 0; this.n = 0;
      if (this.at === FRAME) this.flush();
    }
    return true;
  }
  flush() {
    const frame = this.frame;
    this.frame = new Float32Array(FRAME); this.at = 0;
    const loud = Math.sqrt(frame.reduce((a, v) => a + v * v, 0) / FRAME) > GATE;
    // The frame before the first loud one holds the start of the word
    if (loud && this.hold === 0 && this.last) this.port.postMessage(this.last);
    if (loud) this.hold = HOLD_FRAMES;
    if (this.hold > 0) { this.hold -= 1; this.port.postMessage(frame); this.last = null; }
    else this.last = frame;
  }
});

registerProcessor('voice-player', class extends AudioWorkletProcessor {
  constructor() {
    super();
    this.queue = new Float32Array(0); this.pos = 0; this.playing = false;
    this.port.onmessage = ({ data }) => {
      const rest = this.queue.subarray(Math.floor(this.pos));
      this.pos -= Math.floor(this.pos);
      this.queue = new Float32Array(rest.length + data.length);
      this.queue.set(rest); this.queue.set(data, rest.length);
      if (this.queue.length > LIMIT) { this.queue = this.queue.slice(-LEAD); this.pos = 0; }
    };
  }
  process(_, [output]) {
    const out = output[0];
    if (!this.playing && this.queue.length - this.pos >= LEAD) this.playing = true;
    for (let i = 0; this.playing && i < out.length; i++) {
      const at = Math.floor(this.pos);
      if (at + 1 >= this.queue.length) { this.playing = false; break; }
      out[i] = this.queue[at] + (this.queue[at + 1] - this.queue[at]) * (this.pos - at);
      this.pos += RATE / sampleRate;
    }
    return true;
  }
});
`;

const loaded = new WeakMap(); // AudioContext -> promise
function loadWorklet(ctx) {
  if (!loaded.has(ctx)) {
    const url = URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' }));
    loaded.set(ctx, ctx.audioWorklet.addModule(url).finally(() => URL.revokeObjectURL(url)));
  }
  return loaded.get(ctx);
}

// Mu-law (ITU-T G.711) on -1..1 samples
export function encodeMuLaw(samples) {
  return Uint8Array.from(samples, (v) => {
    const s = Math.min(32635, Math.round(Math.abs(v) * 32767)) + 132;
    const exponent = 31 - Math.clz32(s) - 7;
    return ~((v < 0 ? 128 : 0) | (exponent << 4) | ((s >> (exponent + 3)) & 15));
  });
}

export function decodeMuLaw(bytes) {
  return Float32Array.from(bytes, (b) => {
    const u = ~b & 255;
    const s = ((((u & 15) << 3) + 132) << ((u >> 4) & 7)) - 132;
    return (u & 128 ? -s : s) / 32768;
  });
}

// Calls onFrame with encoded voice until the returned function is called
export async function captureVoice(ctx, stream, onFrame) {
  await loadWorklet(ctx);
  const source = ctx.createMediaStreamSource(stream);
  const node = new AudioWorkletNode(ctx, 'voice-capture');
  node.port.onmessage = ({ data }) => onFrame(encodeMuLaw(data));
  // The node stays silent, but some browsers only run what is connected to an output
  source.connect(node).connect(ctx.destination);
  return () => {
    node.port.onmessage = null;
    source.disconnect();
    node.disconnect();
  };
}

// A stream for an <audio> element, fed by push()
export async function createVoicePlayer(ctx) {
  await loadWorklet(ctx);
  const node = new AudioWorkletNode(ctx, 'voice-player');
  const output = ctx.createMediaStreamDestination();
  node.connect(output);
  return {
    stream: output.stream,
    push: (bytes) => node.port.postMessage(decodeMuLaw(bytes)),
    close: () => node.disconnect(),
  };
}
