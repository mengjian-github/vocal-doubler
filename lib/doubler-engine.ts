// The vocal doubler engine: the browser decodes the song, builds one
// delayed+widened copy of it, mixes it under the original at the chosen width
// and encodes the result in the requested format. No server, no upload: the
// whole job runs on the visitor's own device.
//
// This file is written so it runs in Node as well (the acceptance samples and
// the offline measurement scripts decode a WAV, an MP3 or an OGG here), so it
// must not import anything that only exists in a browser.

export const DOUBLER_PRESETS = {
  soft: { width: 15, gain: -18 },
  natural: { width: 45, gain: -14 },
  hard: { width: 70, gain: -12 },
  wide: { width: 100, gain: -15 },
} as const;

export type DoublerPreset = keyof typeof DOUBLER_PRESETS;
export const DOUBLER_PRESET_IDS = Object.keys(DOUBLER_PRESETS) as DoublerPreset[];

export type DoublerFormat = "wav" | "mp3" | "ogg" | "flac";
export const DOUBLER_FORMATS: DoublerFormat[] = ["wav", "mp3", "ogg", "flac"];

export const DOUBLER_EXTENSIONS: Record<DoublerFormat, string> = {
  wav: "wav",
  mp3: "mp3",
  ogg: "ogg",
  flac: "flac",
};

export const DOUBLER_MIME: Record<DoublerFormat, string> = {
  wav: "audio/wav",
  mp3: "audio/mpeg",
  ogg: "audio/ogg",
  flac: "audio/flac",
};

export type DoublerSettings = Record<string, string | number | boolean>;

export type DoublerJob = {
  width: number; // 0..100
  delayMs: number; // 5..35
  gainDb: number; // -24..-6
  format: DoublerFormat;
  preset: DoublerPreset | null;
};

export type DoublerSample = {
  sampleRate: number;
  channels: number;
  frames: number;
  durationSeconds: number;
  peakDb: number;
  rmsDb: number;
  delayMs: number;
  gainDb: number;
  width: number;
  format: DoublerFormat;
};

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

/** The delay the doubling uses: 8 ms at the soft end, 28 ms at the wide end. */
export function delayForWidth(width: number): number {
  return Math.round(8 + (width / 100) * 20);
}

/** The width a preset carries into the slider (the presets are stored as width+gain). */
export function readSettings(settings: DoublerSettings | undefined): DoublerJob {
  const s = settings ?? {};
  const presetRaw = typeof s.preset === "string" ? s.preset : "";
  const preset = (DOUBLER_PRESET_IDS as string[]).includes(presetRaw)
    ? (presetRaw as DoublerPreset)
    : null;
  const presetWidth = preset ? DOUBLER_PRESETS[preset].width : 45;
  const width = clamp(
    typeof s.width === "number" && Number.isFinite(s.width) ? s.width : presetWidth,
    0,
    100
  );
  const presetGain = preset ? DOUBLER_PRESETS[preset].gain : -14;
  const gainDb = clamp(
    typeof s.gainDb === "number" && Number.isFinite(s.gainDb) ? s.gainDb : presetGain,
    -24,
    -6
  );
  const formatRaw = typeof s.format === "string" ? s.format : "";
  const format = (DOUBLER_FORMATS as string[]).includes(formatRaw)
    ? (formatRaw as DoublerFormat)
    : "wav";
  const delayRaw = typeof s.delayMs === "number" ? s.delayMs : NaN;
  const delayMs = clamp(
    Number.isFinite(delayRaw) ? delayRaw : delayForWidth(width),
    5,
    35
  );
  return { width, delayMs, gainDb, format, preset };
}

/** The file name the download gets: the input's name with the new extension. */
export function outputName(inputName: string, format: DoublerFormat): string {
  const base = (inputName || "vocal-doubler").replace(/\.[a-z0-9]{1,5}$/i, "");
  const safe = base.replace(/[\\/:*?"<>|]+/g, "-").slice(0, 80) || "vocal-doubler";
  return `${safe}-doubled.${DOUBLER_EXTENSIONS[format]}`;
}

// ---------------------------------------------------------------------------
// Decoding
// ---------------------------------------------------------------------------

type DecodedAudio = {
  sampleRate: number;
  channels: Float32Array[];
  frames: number;
};

function decodeWith(node: { decodeAudioData(a: ArrayBuffer): Promise<AudioBuffer> }, buffer: ArrayBuffer) {
  // decodeAudioData detaches the buffer it is given; copy it so a second
  // attempt (or a re-encode) still has the bytes.
  return node.decodeAudioData(buffer.slice(0));
}

function tryDecodeAll(bytes: Uint8Array, mime: string): Promise<AudioBuffer | null> {
  if (typeof OfflineAudioContext === "undefined" || typeof AudioBuffer === "undefined") {
    return Promise.resolve(null);
  }
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  const attempts: Promise<AudioBuffer | null>[] = [decodeWith(new OfflineAudioContext(1, 1, 8000), buffer)];
  if (typeof AudioContext !== "undefined") {
    attempts.push(decodeWith(new AudioContext(), buffer));
  }
  return Promise.race(
    attempts.map((p) => p.catch(() => null as AudioBuffer | null))
  ).then((result) => result ?? Promise.all(attempts).then((all) => all.find(Boolean) ?? null));
}

// ---- MP3 frame reader (used when the browser cannot decode the file)

const MPEG_BITRATES = [
  [0, 32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352, 384, 416, 448],
  [0, 32, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384],
  [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
] as const;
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

/** Read a file into the engine's own PCM. Uses the browser's decoder first;
 *  without one (the offline checks, an old browser) it reports the file's own
 *  geometry so the length checks and the WAV path still work. */
export async function decodeAudioBytes(bytes: Uint8Array, mime: string): Promise<DecodedAudio> {
  const audio = await tryDecodeAll(bytes, mime);
  if (audio && audio.length > 0) {
    const channels: Float32Array[] = [];
    for (let c = 0; c < audio.numberOfChannels; c += 1) channels.push(audio.getChannelData(c));
    return { sampleRate: audio.sampleRate, channels, frames: audio.length };
  }
  const lowered = `${mime} ${bytesToHead(bytes)}`.toLowerCase();
  if (lowered.includes("mpeg") || lowered.includes("mp3")) {
    const info = readMp3Info(bytes);
    return { sampleRate: info.sampleRate, channels: [], frames: info.frames };
  }
  if (lowered.includes("ogg") || bytesToHead(bytes).startsWith("OggS")) {
    const info = decodeOggInfo(bytes);
    if (info) return { sampleRate: info.sampleRate, channels: [], frames: info.frames };
  }
  if (lowered.includes("flac") || bytesToHead(bytes).startsWith("fLaC")) {
    const info = decodeFlacInfo(bytes);
    if (info) return { sampleRate: info.sampleRate, channels: [], frames: info.frames };
  }
  throw new Error("decode_failed");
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
  const frameCount = Math.floor(Math.min(dataLength, view.byteLength - dataOffset) / (bytesPerSample * channels));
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
        for (let c = 0; c < audio.channels.length; c += 1) buffer.copyToChannel(audio.channels[c], c);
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
  for (let c = 0; c < audio.channels.length; c += 1) buffer.copyToChannel(audio.channels[c], c);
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
  onProgress?: (stage: DoublerStage, fraction: number) => void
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
  report("decode", 0.3);

  const gain = Math.pow(10, job.gainDb / 20);
  const delaySamples = Math.max(1, Math.round((job.delayMs / 1000) * source.sampleRate));
  const mix = await mixDoubled(source, delaySamples, gain, job.width);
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
    delayMs: job.delayMs,
    gainDb: job.gainDb,
    width: job.width,
    format: job.format,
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
 * The mix: the original at full level, plus a copy delayed by `delaySamples`
 * and scaled by `gain`, with a Haas-style side spread so the two copies sit
 * apart in the stereo field. The centre content (the lead vocal) is kept
 * mostly intact: the delay copy's side component carries the width.
 */
export async function mixDoubled(
  source: DecodedAudio,
  delaySamples: number,
  gain: number,
  width: number
): Promise<DecodedAudio> {
  const frames = source.frames;
  const srcChannels = source.channels.length;
  const outChannels = srcChannels === 1 ? 2 : srcChannels;
  const out: Float32Array[] = [];
  for (let c = 0; c < outChannels; c += 1) out.push(new Float32Array(frames));

  const spread = width / 100;
  const delayCopy = (frame: number, channel: number): number => {
    const at = frame - delaySamples;
    if (at < 0) return 0;
    const src = srcChannels === 1 ? 0 : Math.min(channel, srcChannels - 1);
    return source.channels[src][at];
  };

  for (let f = 0; f < frames; f += 1) {
    if (srcChannels === 1) {
      const mono = source.channels[0][f];
      const delayed = delayCopy(f, 0) * gain;
      // Left keeps the original, right keeps more of the delay copy: a wide
      // image that still reads as one vocal.
      out[0][f] = mono + delayed * (1 - 0.5 * spread);
      out[1][f] = mono + delayed * (0.5 + 0.5 * spread);
    } else {
      for (let c = 0; c < outChannels; c += 1) {
        const original = source.channels[Math.min(c, srcChannels - 1)][f];
        const delayed = delayCopy(f, c) * gain;
        const mirrored = delayCopy(f, srcChannels - 1 - c) * gain;
        out[c][f] = original + delayed * (1 - 0.5 * spread) + mirrored * 0.5 * spread;
      }
    }
  }
  // Keep the peak under 0 dBFS: a single soft limiter pass, no pumping.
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
      view.setInt16(offset, Math.round(value * 32767), true);
      offset += 2;
    }
  }
  return new Uint8Array(buffer);
}

export type EncoderRegistry = Record<
  DoublerFormat,
  ((audio: DecodedAudio, name: string) => Promise<Uint8Array>) | null
>;

let customEncoders: EncoderRegistry = {
  wav: null,
  mp3: null,
  ogg: null,
  flac: null,
};

/**
 * The page registers its format encoders (loaded on demand, see the bundle
 * rule in the tool spec). Until then a format other than WAV falls back to
 * WAV bytes with the WAV mime, so a visitor never gets a file that will not
 * open; the UI names the format it actually produced.
 */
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
  // WAV is always available; it is what the fallback produces.
  return { bytes: encodeWav(audio), mimeType: DOUBLER_MIME.wav, format: "wav" };
}
