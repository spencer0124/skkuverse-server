import fs from "fs";
import path from "path";
import { ROLES, requiredValues } from "../../../src/infra/required-env";

const root = path.join(__dirname, "../../..");
const read = (rel: string) => fs.readFileSync(path.join(root, rel), "utf8");

const compose = read("docker-compose.yml");
const verify = read("docker-compose.local-verify.yml");

function serviceBlocks(yaml: string): Map<string, string> {
  const services = yaml.slice(yaml.indexOf("\nservices:\n"));
  const blocks = new Map<string, string>();
  const re = /^ {2}([a-z0-9-]+):\n((?: {4}.*\n|\n)*)/gm;
  for (const m of services.matchAll(re)) blocks.set(m[1]!, m[2]!);
  return blocks;
}

const MAPPING = /"127\.0\.0\.1:(\d+):3000"/;
const ANCHORED = /^ {6}- "127\.0\.0\.1:\d+:3000"$/;

const replicaMappings = new Map(
  [...serviceBlocks(compose)]
    .filter(([name]) => /^api-\d+$/.test(name))
    .map(([name, block]) => [name, block.split("\n").filter((line) => !/^\s*#/.test(line) && MAPPING.test(line))] as const),
);
const portOf = (line: string) => Number(MAPPING.exec(line)![1]);

const DB_NAME_PROBE = "probe";
const probeEnv = new Proxy({} as NodeJS.ProcessEnv, {
  get: (_env, key) => (key === "NODE_ENV" ? "development" : typeof key === "string" ? DB_NAME_PROBE : undefined),
});
const dbNameVariables = requiredValues(probeEnv)
  .filter(({ value }) => value === `${DB_NAME_PROBE}_dev`)
  .map(({ env }) => env);

describe("api replica topology", () => {
  it("each replica maps exactly one loopback port, on its own line, on a port no other replica uses", () => {
    // Act
    const lines = [...replicaMappings];

    // Assert
    expect(lines.filter(([, mapped]) => mapped.length !== 1).map(([name]) => name)).toEqual([]);
    expect(lines.filter(([, mapped]) => !ANCHORED.test(mapped[0]!)).map(([name]) => name)).toEqual([]);
    expect(new Set(lines.map(([, mapped]) => portOf(mapped[0]!))).size).toBe(lines.length);
  });

  it("runs exactly the replicas the reverse proxy balances", () => {
    // Assert
    expect(Object.fromEntries([...replicaMappings].map(([name, mapped]) => [name, mapped.map(portOf)]))).toEqual({
      "api-1": [3001],
      "api-2": [3002],
      "api-3": [3003],
    });
  });

  it("local verify points every replica at _dev databases", () => {
    // Act
    const blocks = serviceBlocks(verify);

    // Assert
    for (const name of replicaMappings.keys()) {
      expect(blocks.has(name)).toBe(true);
      expect(blocks.get(name)).toMatch(/environment: \*api-dev-env/);
    }
  });

  it.each([
    ["the api replicas' shared list", verify.match(/x-api-dev-env: &api-dev-env\n((?: {2}- .*\n)+)/)?.[1]],
    ["the poller", serviceBlocks(verify).get("poller")],
  ])("local verify renames every database required-env.ts lists to its _dev name in %s", (_label, env) => {
    // Act
    const missing = dbNameVariables.filter((key) => !new RegExp(`^ *- ${key}=\\w+_dev$`, "m").test(env ?? ""));

    // Assert
    expect(dbNameVariables).toContain("MONGO_DB_NAME_BUS_CAMPUS");
    expect(missing).toEqual([]);
  });

  it("local verify points the api replicas and the poller at the _dev content database", () => {
    // Arrange
    const apiEnv = verify.match(/x-api-dev-env: &api-dev-env\n((?: {2}- .*\n)+)/)?.[1];
    const pollerEnv = serviceBlocks(verify).get("poller");

    // Act & Assert
    expect(apiEnv).toMatch(/- MONGO_CONTENT_DB_NAME=skku_content_dev\n/);
    expect(pollerEnv).toMatch(/- MONGO_CONTENT_DB_NAME=skku_content_dev\n/);
  });
});

describe("compose ROLE values", () => {
  it.each(["docker-compose.yml", "docker-compose.local-verify.yml"])(
    "%s sets ROLE only to a role the server boots with",
    (rel) => {
      // Act
      const roles = [...read(rel).matchAll(/\bROLE\s*[=:]\s*"?([^\s"]*)/g)].map((m) => m[1]!);

      // Assert
      expect(roles.length).toBeGreaterThan(0);
      for (const role of roles) expect(ROLES).toContain(role);
    },
  );
});
