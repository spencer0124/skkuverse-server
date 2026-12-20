import fs from "node:fs";
import path from "node:path";
import { OVERLAY_ENTRY } from "../../../src/perimeter/perimeter-overlay.rules";
import { ROOT } from "./ratchet";
import { readSource } from "./tree";

const LOCAL_DEV = "src/perimeter/local-dev";

export function implementationFolders(): string[] {
  const overlayFolder = path.relative(ROOT, path.dirname(OVERLAY_ENTRY)).split(path.sep).join("/");
  return fs.existsSync(`${OVERLAY_ENTRY}.ts`) ? [LOCAL_DEV, overlayFolder] : [LOCAL_DEV];
}

export function contractRunnersIn(folder: string, suite: string): string[] {
  return fs
    .readdirSync(path.join(ROOT, folder))
    .filter((name) => name.endsWith(".spec.ts"))
    .map((name) => `${folder}/${name}`)
    .filter((file) => readSource(file).includes(`${suite}((deps) =>`));
}
