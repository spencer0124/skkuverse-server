import { spawnSync } from "child_process";
import path from "path";

const root = path.join(__dirname, "../../..");

describe("ADR 0013 D3, ADR 0013 D4: scripts/subway-timetable/convert.py", () => {
  it("passes its unittest suite", () => {
    const res = spawnSync("python3", ["-I", "scripts/subway-timetable/test_convert.py"], { cwd: root, encoding: "utf8" });

    expect(res.stderr).toMatch(/\nOK\n?$/);
    expect(res.status).toBe(0);
  });
});
