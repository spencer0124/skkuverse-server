const { nodeEnvOf, resolveDbName } = require("../../scripts/lib/db-name");

const ENV = { MONGO_CONTENT_DB_NAME: "skku_content" };

describe("resolveDbName", () => {
  it.each([
    ["production", "skku_content"],
    ["test", "skku_content_test"],
    ["development", "skku_content_dev"],
    [undefined, "skku_content_dev"],
    ["staging", "skku_content_dev"],
  ])("under NODE_ENV=%s takes %s", (nodeEnv, expected) => {
    expect(resolveDbName("MONGO_CONTENT_DB_NAME", nodeEnv, ENV)).toBe(expected);
  });

  it("names the variable that is not set", () => {
    expect(() => resolveDbName("MONGO_NOTICES_DB_NAME", "production", ENV)).toThrow("MONGO_NOTICES_DB_NAME not set in .env");
  });

  it("reads process.env when no environment is passed", () => {
    const saved = process.env.MONGO_DB_NAME_BUS_CAMPUS;
    try {
      process.env.MONGO_DB_NAME_BUS_CAMPUS = "bus_campus";

      expect(resolveDbName("MONGO_DB_NAME_BUS_CAMPUS", "development")).toBe("bus_campus_dev");
    } finally {
      if (saved === undefined) delete process.env.MONGO_DB_NAME_BUS_CAMPUS;
      else process.env.MONGO_DB_NAME_BUS_CAMPUS = saved;
    }
  });
});

describe("nodeEnvOf", () => {
  it("maps a --prod flag to the production database and its absence to the _dev one", () => {
    expect(resolveDbName("MONGO_CONTENT_DB_NAME", nodeEnvOf(true), ENV)).toBe("skku_content");
    expect(resolveDbName("MONGO_CONTENT_DB_NAME", nodeEnvOf(false), ENV)).toBe("skku_content_dev");
  });
});
