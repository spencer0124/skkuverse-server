import type { Command } from "@oclif/core";
import Apply from "./apply";
import Check from "./check";
import Edit from "./edit";
import History from "./history";
import List from "./list";
import Remove from "./remove";
import Undo from "./undo";

/** The seven, for every kind there will ever be: a new kind of data adds a kind, never a command. */
export const COMMANDS: Record<string, Command.Class> = {
  list: List,
  edit: Edit,
  apply: Apply,
  remove: Remove,
  history: History,
  undo: Undo,
  check: Check,
};
