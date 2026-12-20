import { serviceNoticesReferences } from "./bus-schedule-content.rules";

describe("serviceNoticesReferences", () => {
  it("names each stored service as a busServices reference at its path, in stored order", () => {
    const data = {
      services: {
        "campus-inja": { notices: [], suspend: null },
        "campus-jaja": { notices: [{ style: "info" as const, text: "공지" }], suspend: null },
      },
    };

    const references = serviceNoticesReferences(data);

    expect(references).toEqual([
      { dataset: "busServices", id: "campus-inja", path: ["services", "campus-inja"] },
      { dataset: "busServices", id: "campus-jaja", path: ["services", "campus-jaja"] },
    ]);
  });

  it("names nothing for no stored service", () => {
    expect(serviceNoticesReferences({ services: {} })).toEqual([]);
  });
});
