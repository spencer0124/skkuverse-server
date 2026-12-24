import { placeLexicon } from "./building-place.config";

const SLUGS_IN_STORED_PLACE_IDS = [
  "back-gate",
  "baseball-field",
  "basketball-court",
  "confucius-road",
  "football-field",
  "geumjandi-square",
  "global-square",
  "kingo-square",
  "large-playground",
  "main-gate",
  "modular-building",
  "north-gate",
  "northwest-gate",
  "okryujeong",
  "sun-mount-path",
  "tennis-court",
  "yurim-hall",
];

const EXTRA_PLACES_IN_STORED_PLACE_IDS = ["hssc:myeongnyun-dormitory", "nsc:engineering-2-courtyard", "nsc:ui-ye-kwan-yard"];

describe("placeLexicon", () => {
  it("keeps every slug a stored notice may name, so none is renamed or removed", () => {
    const slugs = Object.values(placeLexicon.facilitySlugs);
    const extraPlaces = placeLexicon.extraFacilities.map(({ campus, slug }) => `${campus}:${slug}`);

    expect(slugs).toEqual(expect.arrayContaining(SLUGS_IN_STORED_PLACE_IDS));
    expect(extraPlaces).toEqual(expect.arrayContaining(EXTRA_PLACES_IN_STORED_PLACE_IDS));
  });
});
