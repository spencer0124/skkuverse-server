// Runs a program that cannot notice its starter's death (mongod) and kills it when that happens:
// node leash.js <program> <args...>, with an IPC channel to the starter.
const { spawn } = require("node:child_process");

const [program, ...args] = process.argv.slice(2);
const child = spawn(program, args, { stdio: "inherit" });
const kill = () => child.kill("SIGKILL");

child.on("spawn", () => process.send?.({ pid: child.pid }));
child.on("exit", (code) => process.exit(code ?? 1));
for (const event of ["disconnect", "SIGINT", "SIGTERM"]) process.on(event, kill);
