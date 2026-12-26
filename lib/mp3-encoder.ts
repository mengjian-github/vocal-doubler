/**
 * MP3 output through lamejs, loaded only when a visitor picks MP3, so the
 * first paint carries no encoder weight (tool spec, bundle rule).
 *
 * lamejs is CommonJS with no types; it is imported here so the rest of the
 * tool never mentions it.
 */
type Mp3EncoderCtor = new (channels: number, sampleRate: number, kbps: number) => {
  encodeBuffer(left: Int16Array, right?: Int16Array): Int8Array;
  flush(): Int8Array;
};

let lame: { Mp3Encoder: Mp3EncoderCtor } | null = null;

async function loadLame(): Promise<{ Mp3Encoder: Mp3EncoderCtor }> {
  if (!lame) {
    const mod = (await import("lamejs/lame.min.js")) as unknown as { Mp3Encoder: Mp3EncoderCtor };
    lame = { Mp3Encoder: mod.Mp3Encoder };
  }
  return lame;
}

/** Float32 samples (-1..1) to 16-bit PCM, the format lamejs takes. */
function toInt16(samples: Float32Array): Int16Array {
  const out = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i += 1) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  return out;
}

/** Encode the whole buffer as 192 kbps MP3. */
export async function encodeMp3(channels: Float32Array[], sampleRate: number): Promise<Uint8Array> {
  const { Mp3Encoder } = await loadLame();
  const mono = channels.length === 1;
  const encoder = new Mp3Encoder(mono ? 1 : 2, sampleRate, 192);
  const left = toInt16(channels[0]);
  const right = mono ? undefined : toInt16(channels[1]);
  const blockSize = 1152;
  const parts: Uint8Array[] = [];
  for (let i = 0; i < left.length; i += blockSize) {
    const chunk = encoder.encodeBuffer(left.subarray(i, i + blockSize), right?.subarray(i, i + blockSize));
    if (chunk.length) parts.push(new Uint8Array(chunk));
  }
  const tail = encoder.flush();
  if (tail.length) parts.push(new Uint8Array(tail));
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}
