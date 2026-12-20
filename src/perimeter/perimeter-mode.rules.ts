import net from "node:net";
import { isLoopbackAddress } from "../shared/ip-address.util";
import { overlayResolveErrors } from "./perimeter-overlay.rules";
import { PERIMETER_MODES, type PerimeterMode } from "./perimeter.ports";

function isPerimeterMode(value: string): value is PerimeterMode {
  return (PERIMETER_MODES as readonly string[]).includes(value);
}

function modeErrors(env: NodeJS.ProcessEnv): string[] {
  const mode = env.PERIMETER_MODE;
  if (!mode) return ["PERIMETER_MODE is required: overlay, local-dev or test, set per execution context"];
  if (!isPerimeterMode(mode)) return [`PERIMETER_MODE must be one of ${PERIMETER_MODES.join(" | ")} (got "${mode}")`];
  if (mode === "local-dev" && env.NODE_ENV !== "development") {
    return [`PERIMETER_MODE=local-dev needs NODE_ENV=development set explicitly (got "${env.NODE_ENV ?? ""}")`];
  }
  if (mode === "test" && env.NODE_ENV !== "test") return [`PERIMETER_MODE=test needs NODE_ENV=test (got "${env.NODE_ENV ?? ""}")`];
  return [];
}

function hostErrors(env: NodeJS.ProcessEnv): string[] {
  const host = env.HOST;
  if (!host) return env.ROLE === "poller" ? [] : ["HOST is required where the server listens: 127.0.0.1 locally, 0.0.0.0 in a container"];
  if (net.isIP(host) === 0) return [`HOST must be an IP address (got "${host}")`];
  if (env.PERIMETER_MODE === "local-dev" && !isLoopbackAddress(host)) return [`PERIMETER_MODE=local-dev needs a loopback HOST (got "${host}")`];
  return [];
}

export function perimeterModeErrors(env: NodeJS.ProcessEnv): string[] {
  const errors = [...modeErrors(env), ...hostErrors(env)];
  if (errors.length > 0 || env.PERIMETER_MODE !== "overlay") return errors;
  return overlayResolveErrors();
}
