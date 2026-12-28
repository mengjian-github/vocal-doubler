// The words the site's own code writes, in every language the site serves.
//
// Page copy lives in content/*.json. Everything else a visitor reads comes
// from here: a tool's labels, buttons, placeholders, progress and result
// states, error messages and their fixes, aria-labels, the header's and the
// footer's own words. A component never writes a sentence inline.
//
// How a page uses it: the page (a server component) knows its language
// (the resolved locale's code, or siteConfig.language) and passes
// `uiStringsFor(language)` to its "use client" tool as a prop; the tool
// renders `t.someKey`. This module imports nothing, so a client component
// that does import it ships only these strings, never lib/site-config.json.
// A new language is then a data change: add its entry below and its pages
// under /{code}/, and no component changes.

/** Every string the site's code uses, in the primary language. */
const primary = {
  // chrome
  skipToContent: "Skip to the tool",
  headerMenu: "Menu",
  headerMenuClose: "Close menu",
  headerMore: "More",
  headerAccount: "Account",
  signIn: "Sign in",
  startFree: "Start free",
  footerHome: "Vocal Doubler",
  footerNoteLabel: "About this site",

  // the tool
  toolTitle: "Vocal Doubler",
  uploadTitle: "Drop your vocal here",
  uploadHint: "WAV, MP3, OGG or FLAC, up to 100 MB. Your audio is processed in this browser and never uploaded.",
  choose: "Choose a file",
  replace: "Choose another file",
  pickLabel: "Choose the vocal take to double",
  dragOver: "Drop it here",
  sample: "Try a 4-second sample",
  sampleHint: "An acapella take you can widen right away.",
  sampleIsSample: "Sample",
  more: "More options",
  preset: "Preset",
  width: "Width",
  format: "Download format",
  startNotReady: "Add a vocal take",
  start: "Widen this take",
  working: "Widening",
  progress: "Working",
  resultTitle: "Widened take",
  again: "Start over",
  download: "Download",
  play: "Play",
  pause: "Pause",
  seek: "Seek",
  dry: "Dry",
  wide: "Wide",
  compareHint: "Switch between the original, stereo mix and mono check at the same position. The download uses your stereo mix.",
  listen: "Compare at matched levels",
  mono: "Mono",
  mix: "Mix",
  delay: "Delay",
  detune: "Detune",
  errorLength: "The free tool accepts 5 minutes per take. For longer takes, sign in to a plan that covers the full length.",
  errorRetry: "Try again",
  errorRead: "This audio file could not be read. Try a WAV, MP3, OGG or FLAC up to 100 MB.",
  errorDecode: "This browser could not decode the audio file. Try a WAV or MP3.",
  errorProcess: "The take could not be widened. Try again with the same file.",
  errorTooLarge: "That file is over 100 MB. Use a shorter take or a lower-bitrate file.",
  errorNoAudio: "That is not an audio take yet. Choose an audio file (WAV, MP3, OGG, FLAC) to widen.",
  verdictStereo: "Stereo",
  verdictMono: "Mono OK",

  emptyResult: "Your widened take appears here with a player and a WAV download.",
  errorLoadEncoder: "This browser could not load the encoder for that format. Try WAV.",

  // legal and contact pages
  docClosingTitle: "Hear it on your own take",
  docClosingLine: "Everything above is about one job: doubling a vocal take in your browser. Try it — nothing leaves your device.",
  contactFormTitle: "Send a message",
  contactFormLead: "Fill this in and it reaches the site's owner directly. A reply comes by email.",
  contactEmail: "Your email",
  contactName: "Your name (optional)",
  contactEmailHint: "The address a reply should go to.",
  contactSubject: "What is this about?",
  contactSubjectResult: "A result that looks wrong",
  contactSubjectFeature: "A missing feature",
  contactSubjectBilling: "A paid plan or billing question",
  contactSubjectPrivacy: "A privacy or deletion request",
  contactSubjectOther: "Something else",
  contactMessage: "Your message",
  contactMessageHint: "Which file, which setting, what you heard and what you expected.",
  contactSend: "Send message",
  contactSending: "Sending…",
  contactStored: "Message stored. The owner replies by email in the order messages arrive.",
  contactFailed: "The message could not be stored. Try again in a moment, or write less at once.",
  contactInvalidEmail: "Enter a valid email address so a reply can reach you.",

  // pricing page controls
  pricingMonthly: "Monthly",
  pricingYearly: "Yearly",
  pricingPerMonth: "/mo",
  pricingBilledYearly: "billed yearly",
  pricingThen: "then",
  pricingAfterFirstMonth: "after the first month",
  pricingFirstMonthNote: "First month for new customers",
  pricingSaveNote: "Save",
  pricingChoose: "Choose",
  pricingStartFree: "Start free",
  pricingMostPopular: "Most popular",

  closingTitle: "Widen a take now",
  closingLine: "Drop a vocal above and hear it doubled in seconds — nothing leaves your browser.",
  closingAction: "Widen a vocal now",

} satisfies Record<string, string>;

export type UiStringKey = keyof typeof primary;
export type UiStrings = Record<UiStringKey, string>;

/** Each secondary language, keyed by its locale code ("es", "pt"). Written
 * for that market, not translated word for word: its examples, units and
 * genres are the ones its visitors know. A key left out shows the primary
 * text, which QA reports on that locale's pages. */
const translations: Record<string, Partial<UiStrings>> = {
};

/** The strings of one language, the primary text filling any key it lacks. */
export function uiStringsFor(language: string): UiStrings {
  const code = (language || "").trim().toLowerCase();
  const own = translations[code] ?? translations[code.split("-")[0]] ?? {};
  return { ...primary, ...own } as UiStrings;
}

/** Fill "{name}" slots: formatMessage(t.toolErrorTooLarge, { limit: "100 MB" }). */
export function formatMessage(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (slot, name: string) => (name in values ? String(values[name]) : slot));
}

/** A number as this language writes it (1,234.5 or 1.234,5). */
export function formatNumber(value: number, language: string, options?: Intl.NumberFormatOptions): string {
  return new Intl.NumberFormat(language || "en", options).format(value);
}

/** A price in its own currency, as this language writes it (R$ 29,90, 9,99 €). */
export function formatPrice(amount: number, currency: string, language: string): string {
  return new Intl.NumberFormat(language || "en", { style: "currency", currency }).format(amount);
}
