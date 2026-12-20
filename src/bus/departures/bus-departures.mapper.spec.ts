// docs/decisions/0022-journey-and-call-spec.md
import { toStopPlace } from "./bus-departures.mapper";

const COORDS = { lat: 37.4486082327, lng: 126.994122992 };

describe("toStopPlace", () => {
  it("is a bus stop tapped open on the map at it when it has a page", () => {
    // Act & Assert
    expect(toStopPlace({ id: "yangjae-exit2", name: "양재역 2번 출구", coords: COORDS }, true)).toEqual({
      kind: "bus_stop",
      id: "yangjae-exit2",
      name: "양재역 2번 출구",
      coords: COORDS,
      platformId: null,
      action: { actionType: "route", actionValue: "/map?place=bus_stop:yangjae-exit2" },
    });
  });

  it("is not tappable when it has no page", () => {
    // Act & Assert
    expect(toStopPlace({ id: "220000009", name: "과천동행정복지센터", coords: COORDS }, false)).toMatchObject({ kind: "bus_stop", id: "220000009", action: null });
  });
});
