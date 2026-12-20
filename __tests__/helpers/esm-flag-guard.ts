import vm from "node:vm";

if (typeof vm.SourceTextModule !== "function") {
  throw new Error(
    "Jest needs Node's --experimental-vm-modules flag to load ESM-only packages. " +
      "Run `npm test` (its script sets the flag), or for one file: " +
      "NODE_OPTIONS=--experimental-vm-modules npx jest <file>",
  );
}
