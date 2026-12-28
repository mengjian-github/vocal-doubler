// The vocal doubler engine: the browser decodes the song, builds one
// delayed+widened copy of it, mixes it under the original at the chosen width
// and encodes the result in the requested format. No server, no upload: the
// whole job runs on the visitor's own device.
//
// This file is written so it runs in Node as well (the acceptance samples and
// the offline measurement scripts decode a WAV, an MP3 or an OGG here), so it
// must not import anything that only exists in a browser.

export type DecodedAudio = { sampleRate: number; channels: Float32Array[]; frames: number };

export type DoublerSample = {
  sampleRate: number;
  channels: number;
  frames: number;
  durationSeconds: number;
  peakDb: number;
  rmsDb: number;
  delayMs: number;
  gainDb: number;
  dryRms: number;
  wetRms: number;
  width: number;
  format: DoublerFormat;
};

export type DoublerSettings = { preset?: DoublerPreset; width?: number; format?: DoublerFormat; mix?: number; delayMs?: number; detune?: number };
export const DOUBLER_DEFAULTS: DoublerSettings = { preset: "natural", width: 45, format: "wav" };

const MPEG_BITRATES = [
  [0, 32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352, 384, 416, 448, 0],
  [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0],
  [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0],
] as const;

function clamp(value: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, value));
}

export function outputName(source: string, format: DoublerFormat): string {
  const base = source.replace(/\.[^./\\]+$/, "").replace(/[^\w\-. ]+/g, "_").trim() || "vocal";
  return `${base}-doubled.${format}`;
}

function readSettings(settings: DoublerSettings | undefined): {
  width: number;
  gainDb: number;
  delayMs: number;
  format: DoublerFormat;
} {
  const presetId: DoublerPreset =
    settings?.preset && settings.preset in DOUBLER_PRESETS ? settings.preset : "natural";
  const preset = DOUBLER_PRESETS[presetId];
  const width = clamp(Math.round(settings?.width ?? preset.width), 0, 100);
  const format: DoublerFormat =
    settings?.format && DOUBLER_FORMATS.includes(settings.format) ? settings.format : "wav";
  // A doubling delay of 15-25 ms keeps the two copies as one voice; short
  // presets lean on it, wide presets lean on the spread instead.
  const delayMs = clamp(18 + (width - 45) * 0.1, 8, 30);
  return { width, gainDb: preset.gain, delayMs, format };
}

/** The browser's own decoder, when one exists (it does not under Node). */
async function tryDecodeAll(bytes: Uint8Array, _mime: string): Promise<AudioBuffer | null> {
  const g = globalThis as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
  const Ctor = g.AudioContext ?? g.webkitAudioContext;
  if (typeof Ctor !== "function") return null;
  let ctx: AudioContext | null = null;
  try {
    ctx = new Ctor();
    const copy = new ArrayBuffer(bytes.byteLength);
    new Uint8Array(copy).set(bytes);
    return await ctx.decodeAudioData(copy);
  } catch {
    return null;
  } finally {
    try {
      void ctx?.close();
    } catch {
      /* already closed */
    }
  }
}

export const DOUBLER_PRESETS = {
  neutral: { width: 8, gain: -22 },
  tight: { width: 25, gain: -16 },
  natural: { width: 45, gain: -14 },
  wide: { width: 100, gain: -15 },
} as const;

export type DoublerPreset = keyof typeof DOUBLER_PRESETS;
export const DOUBLER_PRESET_IDS = Object.keys(DOUBLER_PRESETS) as DoublerPreset[];

export type DoublerFormat = "wav" | "mp3";
export const DOUBLER_FORMATS = ["wav", "mp3"] as const;
const MPEG_SAMPLING = [
  [44100, 48000, 32000],
  [22050, 24000, 16000],
  [11025, 12000, 8000],
] as const;

function skipId3(bytes: Uint8Array): number {
  if (bytes.length > 10 && bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) {
    const size =
      ((bytes[6] & 0x7f) << 21) | ((bytes[7] & 0x7f) << 14) | ((bytes[8] & 0x7f) << 7) | (bytes[9] & 0x7f);
    return Math.min(bytes.length, 10 + size);
  }
  return 0;
}

type Mp3Info = { sampleRate: number; channels: number; frames: number };

/** Walk the frame headers only: this says how long the file is and how many
 *  channels it carries, which is all the offline checks need. */
export function readMp3Info(bytes: Uint8Array): Mp3Info {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = skipId3(bytes);
  let sampleRate = 0;
  let channels = 1;
  let frames = 0;
  let sampleCount = 0;
  while (offset + 4 <= bytes.length) {
    const b1 = view.getUint8(offset);
    if (b1 !== 0xff || (view.getUint8(offset + 1) & 0xe0) !== 0xe0) {
      offset += 1;
      continue;
    }
    const b2 = view.getUint8(offset + 1);
    const versionBits = (b2 >> 3) & 0x03; // 3 = MPEG1, 2 = MPEG2, 0 = MPEG2.5
    const layerBits = (b2 >> 1) & 0x03; // 1 = Layer III
    const b3 = view.getUint8(offset + 2);
    const bitrateIndex = (b3 >> 4) & 0x0f;
    const samplingIndex = (b3 >> 2) & 0x03;
    const channelMode = (view.getUint8(offset + 3) >> 6) & 0x03; // 3 = mono
    if (versionBits === 1 || layerBits !== 1 || bitrateIndex === 0 || bitrateIndex === 15 || samplingIndex === 3) {
      offset += 1;
      continue;
    }
    const tableIndex = versionBits === 3 ? 0 : versionBits === 2 ? 1 : 2;
    const bitrate = MPEG_BITRATES[tableIndex][bitrateIndex] * 1000;
    const rate = MPEG_SAMPLING[tableIndex][samplingIndex];
    if (!bitrate || !rate) {
      offset += 1;
      continue;
    }
    const padding = (b3 >> 1) & 0x01;
    const samplesPerFrame = versionBits === 3 ? 1152 : 576;
    const frameBytes = Math.floor((samplesPerFrame / 8) * (bitrate / rate)) + padding;
    if (frameBytes < 4 || offset + frameBytes > bytes.length) {
      offset += 1;
      continue;
    }
    if (!sampleRate) {
      sampleRate = rate;
      channels = channelMode === 3 ? 1 : 2;
    }
    frames += 1;
    sampleCount += samplesPerFrame;
    offset += frameBytes;
    if (frames > 400000) break;
  }
  return { sampleRate: sampleRate || 44100, channels, frames: sampleCount };
}

function decodeOggInfo(bytes: Uint8Array): Mp3Info | null {
  if (bytes.length < 4 || String.fromCharCode(...bytes.subarray(0, 4)) !== "OggS") return null;
  // The identification header (page 0) carries the sample rate and channels.
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const headerOffset = 28 + view.getUint8(26); // segment table length
  if (headerOffset + 16 > bytes.length || String.fromCharCode(...bytes.subarray(headerOffset, headerOffset + 4)) !== "\x01vorbis") {
    return { sampleRate: 44100, channels: 2, frames: 0 };
  }
  const channels = view.getUint8(headerOffset + 11);
  const rate = view.getUint32(headerOffset + 12, true);
  return { sampleRate: rate || 44100, channels: channels || 2, frames: 0 };
}

function decodeFlacInfo(bytes: Uint8Array): Mp3Info | null {
  if (bytes.length < 42 || String.fromCharCode(...bytes.subarray(0, 4)) !== "fLaC") return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // STREAMINFO: 4-byte metadata block header, then 8-byte min/max frame size,
  // 20-bit sample rate, 3-bit (channels-1), 5-bit (bits-1), 36-bit total samples.
  const base = 8;
  const packed0 = view.getUint8(base + 10);
  const packed1 = view.getUint8(base + 11);
  const packed2 = view.getUint8(base + 12);
  const packed3 = view.getUint8(base + 13);
  const rate = (packed0 << 12) | (packed1 << 4) | (packed2 >> 4);
  const channels = ((packed2 >> 1) & 0x07) + 1;
  const total =
    ((packed2 & 0x01) << 32) |
    (packed3 << 24) |
    (view.getUint8(base + 14) << 16) |
    (view.getUint8(base + 15) << 8) |
    view.getUint8(base + 16);
  return { sampleRate: rate || 44100, channels: channels || 2, frames: total > 0 ? total : 0 };
}

/** Decode actual samples. Header-only estimates cannot be mixed or exported. */
export async function decodeAudioBytes(bytes: Uint8Array, mime: string): Promise<DecodedAudio> {
  if (bytesToHead(bytes).startsWith("RIFF") && String.fromCharCode(...bytes.subarray(8, 12)) === "WAVE") {
    try { return decodeWav(bytes); } catch { /* Leave valid compressed WAVE to the browser. */ }
  }
  const audio = await tryDecodeAll(bytes, mime);
  if (!audio?.length || !audio.numberOfChannels || audio.numberOfChannels > 2) throw new Error("decode_failed");
  return {
    channels: Array.from({ length: audio.numberOfChannels }, (_, c) => audio.getChannelData(c)),
    sampleRate: audio.sampleRate, frames: audio.length,
  };
}

function bytesToHead(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < Math.min(bytes.length, 8); i += 1) out += String.fromCharCode(bytes[i]);
  return out;
}

// ---------------------------------------------------------------------------
// WAV reading (offline measurement scripts)
// ---------------------------------------------------------------------------

export function decodeWav(bytes: Uint8Array): DecodedAudio {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.byteLength < 44 || String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]) !== "RIFF") {
    throw new Error("not_wav");
  }
  let offset = 12;
  let format = 0;
  let channels = 1;
  let sampleRate = 44100;
  let bits = 16;
  let dataOffset = -1;
  let dataLength = 0;
  while (offset + 8 <= view.byteLength) {
    const id = String.fromCharCode(
      view.getUint8(offset),
      view.getUint8(offset + 1),
      view.getUint8(offset + 2),
      view.getUint8(offset + 3)
    );
    const size = view.getUint32(offset + 4, true);
    if (id === "fmt ") {
      format = view.getUint16(offset + 8, true);
      channels = view.getUint16(offset + 10, true);
      sampleRate = view.getUint32(offset + 12, true);
      bits = view.getUint16(offset + 22, true);
    } else if (id === "data") {
      dataOffset = offset + 8;
      dataLength = size;
      break;
    }
    offset += 8 + size + (size % 2);
  }
  if (dataOffset < 0) throw new Error("no_data_chunk");
  const bytesPerSample = Math.max(1, bits / 8);
  if (channels < 1 || channels > 2 || sampleRate < 8000 || sampleRate > 192000 ||
      !((format === 3 && bits === 32) || (format === 1 && [8, 16, 24, 32].includes(bits))) ||
      dataLength > view.byteLength - dataOffset || dataLength % (bytesPerSample * channels)) throw new Error("invalid_wave");
  const frameCount = dataLength / (bytesPerSample * channels);
  const out: Float32Array[] = [];
  for (let c = 0; c < channels; c += 1) out.push(new Float32Array(frameCount));
  for (let f = 0; f < frameCount; f += 1) {
    for (let c = 0; c < channels; c += 1) {
      const at = dataOffset + (f * channels + c) * bytesPerSample;
      let value = 0;
      if (format === 3 && bits === 32) value = view.getFloat32(at, true);
      else if (bits === 8) value = (view.getUint8(at) - 128) / 128;
      else if (bits === 16) value = view.getInt16(at, true) / 32768;
      else if (bits === 24) {
        const b0 = view.getUint8(at);
        const b1 = view.getUint8(at + 1);
        const b2 = view.getUint8(at + 2);
        let int = (b2 << 16) | (b1 << 8) | b0;
        if (int & 0x800000) int |= ~0xffffff;
        value = int / 8388608;
      } else if (bits === 32) value = view.getInt32(at, true) / 2147483648;
      if (!Number.isFinite(value)) throw new Error("invalid_wave");
      out[c][f] = value;
    }
  }
  return { sampleRate, channels: out, frames: frameCount };
}

// ---------------------------------------------------------------------------
// The job
// ---------------------------------------------------------------------------

function toAudioBufferish(audio: DecodedAudio): AudioBuffer {
  const Ctor = (globalThis as { AudioBuffer?: typeof AudioBuffer }).AudioBuffer;
  if (typeof Ctor !== "undefined" && typeof Ctor === "function") {
    try {
      const buffer = Ctor.prototype.constructor === Ctor
        ? new (Ctor as unknown as new (o: { numberOfChannels: number; length: number; sampleRate: number }) => AudioBuffer)({
            numberOfChannels: audio.channels.length,
            length: audio.frames,
            sampleRate: audio.sampleRate,
          })
        : (null as unknown as AudioBuffer);
      if (buffer) {
        for (let c = 0; c < audio.channels.length; c += 1) buffer.copyToChannel(audio.channels[c] as Float32Array<ArrayBuffer>, c);
        return buffer;
      }
    } catch {
      /* fall through to the OfflineAudioContext constructor */
    }
  }
  const ctx = new OfflineAudioContext({
    numberOfChannels: audio.channels.length,
    length: Math.max(1, audio.frames),
    sampleRate: audio.sampleRate,
  });
  const buffer = ctx.createBuffer(audio.channels.length, Math.max(1, audio.frames), audio.sampleRate);
  for (let c = 0; c < audio.channels.length; c += 1) buffer.copyToChannel(audio.channels[c] as Float32Array<ArrayBuffer>, c);
  return buffer;
}

export type DoublerOutput = {
  bytes: Uint8Array;
  mimeType: string;
  sample: DoublerSample;
};

/**
 * Run the whole job: decode, double, mix, encode. `onProgress` reports the
 * stage the visitor is waiting on; it never reports a fake number.
 */
export async function runDoubler(
  input: File | Blob | { bytes: Uint8Array; mime: string; name?: string },
  settings: DoublerSettings | undefined,
  onProgress?: (stage: DoublerStage, fraction: number) => void,
  longerTakeAllowed?: (seconds: number) => Promise<boolean>
): Promise<DoublerOutput> {
  const job = readSettings(settings);
  const report = onProgress ?? (() => {});

  let bytes: Uint8Array;
  let mime: string;
  let name = "vocal";
  if (input instanceof File || input instanceof Blob) {
    bytes = new Uint8Array(await input.arrayBuffer());
    mime = input.type || "audio/mpeg";
    name = input instanceof File ? input.name : "vocal";
  } else {
    bytes = input.bytes;
    mime = input.mime;
    name = input.name ?? "vocal";
  }
  if (!bytes.length) throw new Error("empty_file");

  report("decode", 0.05);
  const source = await decodeAudioBytes(bytes, mime);
  if (!source.frames) throw new Error("no_audio");
  const seconds = source.frames / source.sampleRate;
  if (seconds > 300 && (!longerTakeAllowed || !(await longerTakeAllowed(seconds)))) throw new Error("length_limit");
  report("decode", 0.3);

  const ratio = clamp(settings?.mix ?? 50, 0, 100) / 50;
  const gain = Math.pow(10, job.gainDb / 20) * ratio;
  const delayMs = clamp(settings?.delayMs ?? job.delayMs, 8, 35);
  const detune = clamp(settings?.detune ?? 5, 0, 12);
  const delaySamples = Math.max(1, Math.round((delayMs / 1000) * source.sampleRate));
  const mix = await mixDoubled(source, delaySamples, gain, job.width, detune);
  report("mix", 0.7);

  report("encode", 0.85);
  const encoded = await encodeAudio(mix, job.format, name);
  report("encode", 1);

  const sample: DoublerSample = {
    sampleRate: mix.sampleRate,
    channels: mix.channels.length,
    frames: mix.frames,
    durationSeconds: mix.frames / mix.sampleRate,
    peakDb: 20 * Math.log10(Math.max(peak(mix), 1e-9)),
    rmsDb: 20 * Math.log10(Math.max(rms(mix), 1e-9)),
    delayMs,
    dryRms: rms(source),
    wetRms: rms(mix),
    gainDb: job.gainDb,
    width: job.width,
    format: encoded.format,
  };
  return { bytes: encoded.bytes, mimeType: encoded.mimeType, sample };
}

export type DoublerStage = "decode" | "mix" | "encode";

/** Peak in linear terms, over every channel. */
export function peak(audio: DecodedAudio): number {
  let max = 0;
  for (const channel of audio.channels) {
    for (let i = 0; i < channel.length; i += 1) {
      const v = Math.abs(channel[i]);
      if (v > max) max = v;
    }
  }
  return max;
}

/** Root mean square in linear terms, over every channel. */
export function rms(audio: DecodedAudio): number {
  let sum = 0;
  let count = 0;
  for (const channel of audio.channels) {
    for (let i = 0; i < channel.length; i += 1) {
      sum += channel[i] * channel[i];
      count += 1;
    }
  }
  return count ? Math.sqrt(sum / count) : 0;
}

/**
 * Two independently delayed voices. Opposite read speeds detune the copies.
 * Overlapping delay taps crossfade through the wrap instead of dropping frames.
 */
export async function mixDoubled(
  source: DecodedAudio,
  delaySamples: number,
  gain: number,
  width: number,
  detune = 5
): Promise<DecodedAudio> {
  const { frames, channels, sampleRate } = source;
  if (!frames || !channels.length || channels.length > 2) throw new Error("decode_failed");
  const left = channels[0], right = channels[1] ?? left;
  if (!gain) return { sampleRate, frames, channels: [left, right] };

  const out = [new Float32Array(frames), new Float32Array(frames)];
  const spread = clamp(width, 0, 100) / 100;
  const lane = (input: Float32Array, side: number) => {
    const span = Math.max(2, sampleRate * 0.004);
    const base = delaySamples + side * sampleRate * 0.0027;
    const step = (Math.pow(2, side * detune / 1200) - 1) / span;
    const read = (at: number) => {
      if (at < 0 || at >= frames) return 0;
      const i = Math.floor(at), frac = at - i;
      return input[i] + ((input[i + 1] ?? input[i]) - input[i]) * frac;
    };
    let phase = 0.5;
    return (frame: number) => {
      if (!step) return read(frame - base);
      const other = phase < 0.5 ? phase + 0.5 : phase - 0.5;
      const weight = 1 - Math.abs(phase * 2 - 1);
      const at = frame - base - span / 2;
      const value = weight * read(at + phase * span) + (1 - weight) * read(at + other * span);
      phase += step;
      phase -= Math.floor(phase);
      return value;
    };
  };
  const early = lane(left, -1), late = lane(right, 1);
  for (let i = 0; i < frames; i++) {
    const a = early(i), b = late(i);
    const mid = (a + b) / 2, side = (a - b) * spread / 2;
    out[0][i] = left[i] + gain * (mid + side);
    out[1][i] = right[i] + gain * (mid - side);
  }
  const current = peak({ sampleRate: source.sampleRate, channels: out, frames });
  if (current > 0.97) {
    const scale = 0.97 / current;
    for (const channel of out) {
      for (let i = 0; i < channel.length; i += 1) channel[i] *= scale;
    }
  }
  return { sampleRate: source.sampleRate, channels: out, frames };
}

// ---------------------------------------------------------------------------
// Encoding
// ---------------------------------------------------------------------------

export function encodeWav(audio: DecodedAudio): Uint8Array {
  const channels = audio.channels.length;
  const frames = audio.frames;
  const bytesPerSample = 2;
  const dataSize = frames * channels * bytesPerSample;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);
  const write = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i += 1) view.setUint8(offset + i, text.charCodeAt(i));
  };
  write(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  write(8, "WAVE");
  write(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, audio.sampleRate, true);
  view.setUint32(28, audio.sampleRate * channels * bytesPerSample, true);
  view.setUint16(32, channels * bytesPerSample, true);
  view.setUint16(34, 8 * bytesPerSample, true);
  write(36, "data");
  view.setUint32(40, dataSize, true);
  let offset = 44;
  for (let f = 0; f < frames; f += 1) {
    for (let c = 0; c < channels; c += 1) {
      const value = Math.max(-1, Math.min(1, audio.channels[c][f]));
      view.setInt16(offset, Math.min(32767, Math.round(value * 32768)), true);
      offset += 2;
    }
  }
  return new Uint8Array(buffer);
}

export type EncoderRegistry = Record<
  DoublerFormat,
  ((audio: DecodedAudio, name: string) => Uint8Array | null | Promise<Uint8Array | null>) | null
>;

export const DOUBLER_MIME: Record<DoublerFormat, string> = {
  wav: "audio/wav",
  mp3: "audio/mpeg",
};

let customEncoders: EncoderRegistry = {
  wav: null,
  mp3: null,
};

export function registerDoublerEncoders(next: Partial<EncoderRegistry>): void {
  customEncoders = { ...customEncoders, ...next };
}

export async function encodeAudio(
  audio: DecodedAudio,
  format: DoublerFormat,
  name: string
): Promise<{ bytes: Uint8Array; mimeType: string; format: DoublerFormat }> {
  const custom = customEncoders[format];
  if (custom) {
    const bytes = await custom(audio, name);
    if (bytes && bytes.length) return { bytes, mimeType: DOUBLER_MIME[format], format };
  }
  if (format === "mp3") {
    const { encodeMp3 } = await import("./mp3-encoder");
    const bytes = await encodeMp3(audio.channels, audio.sampleRate);
    if (!bytes.length) throw new Error("encoder_unavailable");
    return { bytes, mimeType: DOUBLER_MIME.mp3, format };
  }
  return { bytes: encodeWav(audio), mimeType: DOUBLER_MIME.wav, format: "wav" };
}
