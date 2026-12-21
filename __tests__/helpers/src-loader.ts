import path from "node:path";

const SRC = path.join(__dirname, "../../src");

export const srcLoader = (relativePath: string): unknown => require(path.join(SRC, relativePath));
