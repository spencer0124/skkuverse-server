import type { Command } from "@oclif/core";
import List from "./list";

export const COMMANDS: Record<string, Command.Class> = {
  list: List,
};
