const mockLogger = { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn(), fatal: jest.fn() };
jest.mock("./logger", () => mockLogger);

const TOUCHED = ["NODE_ENV", "ROLE", "SEOUL_BUS_SERVICE_KEY"] as const;

function runCheckWith(env: Partial<Record<(typeof TOUCHED)[number], string>>): { output: string; error: unknown } {
  const saved = new Map<string, string | undefined>(TOUCHED.map((key) => [key, process.env[key]]));
  const written: string[] = [];
  const stdout = jest.spyOn(process.stdout, "write").mockImplementation((chunk) => {
    written.push(String(chunk));
    return true;
  });
  try {
    Object.assign(process.env, env);
    let error: unknown;
    try {
      jest.isolateModules(() => {
        require("./config-check");
      });
    } catch (err) {
      error = err;
    }
    return { output: written.join(""), error };
  } finally {
    stdout.mockRestore();
    for (const [key, value] of saved) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

describe("the config check entry", () => {
  it("prints config ok when the config loads and validates", () => {
    expect(runCheckWith({ NODE_ENV: "test", ROLE: "api" })).toEqual({ output: "config ok\n", error: undefined });
  });

  it("throws, so the process exits 1, and does not print config ok when a value is malformed", () => {
    const { output, error } = runCheckWith({ NODE_ENV: "test", ROLE: "poller", SEOUL_BUS_SERVICE_KEY: "ABC+DEF=" });

    expect(String(error)).toMatch(/Malformed required config[\s\S]*SEOUL_BUS_SERVICE_KEY/);
    expect(output).toBe("");
  });
});

describe("the config check entry's validation", () => {
  it("runs validateEnv, and a refusal from it stops the entry before config ok", () => {
    const written: string[] = [];
    const stdout = jest.spyOn(process.stdout, "write").mockImplementation((chunk) => {
      written.push(String(chunk));
      return true;
    });
    try {
      jest.isolateModules(() => {
        const requiredEnv = require("./required-env") as typeof import("./required-env");
        jest.spyOn(requiredEnv, "validateEnv").mockImplementation(() => {
          throw new Error("refused by validateEnv");
        });
        expect(() => require("./config-check")).toThrow("refused by validateEnv");
      });
    } finally {
      stdout.mockRestore();
    }

    expect(written.join("")).toBe("");
  });
});
