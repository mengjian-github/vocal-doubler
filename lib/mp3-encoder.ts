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

// The locked package ships a classic script, not an ES module. Let Next
// fingerprint the local asset and load it only after an MP3 request.
let pending: Promise<{ Mp3Encoder: Mp3EncoderCtor }> | undefined;
function loadLame(): Promise<{ Mp3Encoder: Mp3EncoderCtor }> {
  if (pending) return pending;
  pending = new Promise<{ Mp3Encoder: Mp3EncoderCtor }>((resolve, reject) => {
    const script = document.createElement("script");
    const asset = new URL("../node_modules/lamejs/lame.min.js", import.meta.url);
    const url = new URL(asset.href, location.origin);
    if (url.origin !== location.origin || !url.pathname.startsWith("/_next/static/media/")) { reject(new Error("encoder_unavailable")); return; }
    script.src = url.href;
    script.onload = () => {
      const encoder = (window as Window & { lamejs?: { Mp3Encoder: Mp3EncoderCtor } }).lamejs;
      if (typeof encoder?.Mp3Encoder !== "function") reject(new Error("encoder_unavailable"));
      else resolve(encoder);
    };
    script.onerror = () => reject(new Error("encoder_unavailable"));
    document.head.appendChild(script);
  }).catch(error => { pending = undefined; throw error; });
  return pending;
}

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
