import { parseShellFields } from "@skkuverse/miniapp/protocol";
import { isRecord } from "../../shared/object.util";
import type { MiniAppDetailRaw } from "../miniapps.schema";
import type { MiniAppDetail, ShellConfig } from "../miniapps.wire";
import { DEFAULT_SHELL } from "./miniapps-catalog.constants";
import type { Manifest } from "./miniapps-catalog.types";

export function mergeShell(base: ShellConfig, over: Partial<ShellConfig>): ShellConfig {
  return { ...base, ...over };
}

export function parseManifest(value: unknown): Manifest {
  const shell = isRecord(value) ? parseShellFields(value.shell) : {};
  return { shell: mergeShell(DEFAULT_SHELL, shell) };
}

export function toDetailResponse({ sender: _sender, ...served }: Readonly<MiniAppDetailRaw>, manifestFields: Partial<ShellConfig>): MiniAppDetail {
  const shell = mergeShell(mergeShell(DEFAULT_SHELL, parseShellFields(served.shell)), manifestFields);
  return { ...served, shell };
}
