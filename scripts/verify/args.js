const USAGE = `usage: npm run verify -- [--base <commit>] [--accept <digest> --reason "<why>"]
       npm run verify:data`;
const FLAGS = ["--base", "--accept", "--reason"];

function parseArgs(argv) {
  const [first, ...rest] = argv;
  if (first === "data" && rest.length === 0) return { command: "data" };
  const values = {};
  for (let i = 0; i < argv.length; i += 2) {
    const [flag, value] = [argv[i], argv[i + 1]];
    if (!FLAGS.includes(flag) || value === undefined || value.startsWith("--")) throw new Error(`${flag} is not understood\n${USAGE}`);
    values[flag.slice(2)] = value;
  }
  const { base, accept: digest, reason } = values;
  if ((digest === undefined) !== (reason === undefined)) throw new Error(`--accept and --reason come together\n${USAGE}`);
  if (reason !== undefined && reason.trim() === "") throw new Error(`--reason says why the differences are intended\n${USAGE}`);
  return { command: "verify", base, accept: digest === undefined ? undefined : { digest, reason } };
}

/** The command that compares the same two sides again. */
const nextCommand = ({ base }) => (base === undefined ? "npm run verify --" : `npm run verify -- --base ${base}`);

module.exports = { parseArgs, nextCommand };
