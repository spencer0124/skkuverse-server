import {
  BRIDGE_ORIGINS,
  FIRST_PARTY_MINIAPP_ORIGINS,
  GAME_ID_BY_FIRST_PARTY_ORIGIN,
  MINIAPP_ID_BY_FIRST_PARTY_ORIGIN,
} from "./origins";

describe("MINIAPP_ID_BY_FIRST_PARTY_ORIGIN (ADR 0013, D2; ADR 0023, D5)", () => {
  it("maps each first-party origin to the mini app that owns it", () => {
    // Act & Assert
    expect(MINIAPP_ID_BY_FIRST_PARTY_ORIGIN).toEqual({
      "https://eskara.miniapp.skkuverse.com": "eskara-2026",
      "https://mukja.mini.skkuverse.com": "mukja",
      "https://playlist.mini.skkuverse.com": "playlist",
      "https://booth-box.mini.skkuverse.com": "booth-box",
      "https://inja.mini.skkuverse.com": "inja",
      "https://timetable.mini.skkuverse.com": "timetable",
    });
  });

  it("cannot be changed at runtime", () => {
    // Act & Assert
    expect(Object.isFrozen(MINIAPP_ID_BY_FIRST_PARTY_ORIGIN)).toBe(true);
  });
});

describe("FIRST_PARTY_MINIAPP_ORIGINS", () => {
  it("is the owner record's keys, in today's order", () => {
    // Act & Assert
    expect(FIRST_PARTY_MINIAPP_ORIGINS).toEqual(Object.keys(MINIAPP_ID_BY_FIRST_PARTY_ORIGIN));
    expect(FIRST_PARTY_MINIAPP_ORIGINS).toEqual([
      "https://eskara.miniapp.skkuverse.com",
      "https://mukja.mini.skkuverse.com",
      "https://playlist.mini.skkuverse.com",
      "https://booth-box.mini.skkuverse.com",
      "https://inja.mini.skkuverse.com",
      "https://timetable.mini.skkuverse.com",
    ]);
  });
});

describe("BRIDGE_ORIGINS", () => {
  it("bridges the web view and every first-party mini app but the closed ESKARA 2026 site", () => {
    // Act & Assert
    expect(BRIDGE_ORIGINS).toEqual([
      "https://webview.skkuverse.com",
      "https://mukja.mini.skkuverse.com",
      "https://playlist.mini.skkuverse.com",
      "https://booth-box.mini.skkuverse.com",
      "https://inja.mini.skkuverse.com",
      "https://timetable.mini.skkuverse.com",
    ]);
    expect(MINIAPP_ID_BY_FIRST_PARTY_ORIGIN["https://eskara.miniapp.skkuverse.com"]).toBe("eskara-2026");
  });
});

describe("GAME_ID_BY_FIRST_PARTY_ORIGIN", () => {
  const gameOrigins = Object.keys(GAME_ID_BY_FIRST_PARTY_ORIGIN);

  it("maps each first-party game origin to the game that owns it", () => {
    // Act & Assert
    expect(GAME_ID_BY_FIRST_PARTY_ORIGIN).toEqual({
      "https://apple-game.game.skkuverse.com": "apple-game",
      "https://suika-game.game.skkuverse.com": "suika-game",
      "https://wave-run.game.skkuverse.com": "wave-run",
      "https://subway-typing.game.skkuverse.com": "subway-typing",
      "https://building-stack.game.skkuverse.com": "building-stack",
      "https://bigger-building.game.skkuverse.com": "bigger-building",
    });
  });

  it("cannot be changed at runtime", () => {
    // Act & Assert
    expect(Object.isFrozen(GAME_ID_BY_FIRST_PARTY_ORIGIN)).toBe(true);
  });

  it("names each game's origin after its id, on the game host", () => {
    // Act & Assert
    for (const [origin, id] of Object.entries(GAME_ID_BY_FIRST_PARTY_ORIGIN)) {
      expect(origin).toBe(`https://${id}.game.skkuverse.com`);
      expect(new URL(origin).origin).toBe(origin);
    }
  });

  it("grants no game origin the bridge", () => {
    // Act & Assert
    expect(BRIDGE_ORIGINS.filter((origin) => gameOrigins.includes(origin))).toEqual([]);
  });

  it("shares no origin with the mini-app owners, so none is polled for a manifest", () => {
    // Act & Assert
    expect(FIRST_PARTY_MINIAPP_ORIGINS.filter((origin) => gameOrigins.includes(origin))).toEqual([]);
    expect(Object.keys(MINIAPP_ID_BY_FIRST_PARTY_ORIGIN).filter((origin) => gameOrigins.includes(origin))).toEqual([]);
  });
});
