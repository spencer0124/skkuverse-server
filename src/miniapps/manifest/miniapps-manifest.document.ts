import type { ShellConfig } from "../miniapps.wire";

export interface MiniAppManifestDoc {
  _id: string;
  shell: Partial<ShellConfig>;
  fetchedAt: Date;
}

export type StoredManifestShell = Pick<MiniAppManifestDoc, "_id" | "shell">;
