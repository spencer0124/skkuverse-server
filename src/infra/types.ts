const LANGS = ["ko", "en", "zh"] as const;

export type SupportedLang = (typeof LANGS)[number];

export const SUPPORTED_LANGS: readonly SupportedLang[] = LANGS;

export interface I18n {
  ko: string;
  en?: string;
  zh?: string;
}

export type UpstreamFailure =
  | { kind: "outage"; status: number }
  | { kind: "outage"; reason: string }
  | { kind: "auth"; status: number; message: string }
  | { kind: "quota"; message: string }
  | { kind: "timeout" }
  | { kind: "shape"; detail: string };
