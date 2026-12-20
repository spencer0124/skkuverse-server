import { WEBVIEW_ORIGIN } from "../shared/webview-origin.constants";

export const ESKARA_MINIAPP_ORIGIN = "https://eskara.miniapp.skkuverse.com";

export const MUKJA_MINIAPP_ORIGIN = "https://mukja.mini.skkuverse.com";

export const PLAYLIST_MINIAPP_ORIGIN = "https://playlist.mini.skkuverse.com";

export const BOOTH_BOX_MINIAPP_ORIGIN = "https://booth-box.mini.skkuverse.com";

export const INJA_MINIAPP_ORIGIN = "https://inja.mini.skkuverse.com";

export const TIMETABLE_MINIAPP_ORIGIN = "https://timetable.mini.skkuverse.com";

export const WEB_ORIGIN = "https://skkuverse.com";

export const MEDIA_ORIGIN = "https://media.skkuverse.com";

export const MINIAPP_ID_BY_FIRST_PARTY_ORIGIN: Readonly<Record<string, string>> = Object.freeze({
  [ESKARA_MINIAPP_ORIGIN]: "eskara-2026",
  [MUKJA_MINIAPP_ORIGIN]: "mukja",
  [PLAYLIST_MINIAPP_ORIGIN]: "playlist",
  [BOOTH_BOX_MINIAPP_ORIGIN]: "booth-box",
  [INJA_MINIAPP_ORIGIN]: "inja",
  [TIMETABLE_MINIAPP_ORIGIN]: "timetable",
});

export const FIRST_PARTY_MINIAPP_ORIGINS: readonly string[] = Object.freeze(Object.keys(MINIAPP_ID_BY_FIRST_PARTY_ORIGIN));

export const GAME_ID_BY_FIRST_PARTY_ORIGIN: Readonly<Record<string, string>> = Object.freeze({
  "https://apple-game.game.skkuverse.com": "apple-game",
  "https://suika-game.game.skkuverse.com": "suika-game",
  "https://wave-run.game.skkuverse.com": "wave-run",
  "https://subway-typing.game.skkuverse.com": "subway-typing",
  "https://building-stack.game.skkuverse.com": "building-stack",
  "https://bigger-building.game.skkuverse.com": "bigger-building",
});

export const BRIDGE_ORIGINS = [WEBVIEW_ORIGIN, ...FIRST_PARTY_MINIAPP_ORIGINS.filter((origin) => origin !== ESKARA_MINIAPP_ORIGIN)] as const;
