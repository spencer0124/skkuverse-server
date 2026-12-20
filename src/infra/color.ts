import { hexColor } from "../shared/color.wire";

export function isHex6(value: unknown): boolean {
  return hexColor.safeParse(value).success;
}
