// The registry of the audio capability runner. The platform reads nothing
// from this file; lib/capability-runtime.ts mounts it under the capability id
// ("audio") and calls it for every job, including the acceptance samples.
// The file is imported from a client component, so it must never read the
// environment or touch the network.
import { DoublerFormat, outputName, runDoubler } from "./doubler-engine";

export type CapabilitySettings = Record<string, string | number | boolean>;

export type CapabilityResult = {
  bytes: Uint8Array;
  mimeType: string;
  fileName: string;
  meta?: Record<string, unknown>;
};

export type CapabilityRunner = (
  input: File,
  settings?: CapabilitySettings
) => Promise<CapabilityResult>;

const runners: Record<string, CapabilityRunner> = {
  async "audio/doubler-widen"(input, settings) {
    const out = await runDoubler(input, settings ?? {});
    const format = typeof settings?.format === "string" ? settings.format : "wav";
    return {
      bytes: out.bytes,
      mimeType: out.mimeType,
      fileName: outputName(input.name, format as DoublerFormat),
      meta: { ...out.sample, format },
    };
  },
};

export function runCapability(opts: {
  id: string;
  op: string;
  input: File;
  settings?: CapabilitySettings;
}): Promise<CapabilityResult> {
  const key = `${opts.id}/${opts.op}`;
  const run = runners[key];
  if (!run) return Promise.reject(new Error(`no_capability_runner:${key}`));
  return run(opts.input, opts.settings);
}
