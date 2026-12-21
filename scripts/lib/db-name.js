"use strict";

function nodeEnvOf(isProd) {
  return isProd ? "production" : "development";
}

function resolveDbName(variable, nodeEnv, env = process.env) {
  const base = env[variable];
  if (!base) throw new Error(`${variable} not set in .env`);
  if (nodeEnv === "production") return base;
  if (nodeEnv === "test") return `${base}_test`;
  return `${base}_dev`;
}

module.exports = { nodeEnvOf, resolveDbName };
