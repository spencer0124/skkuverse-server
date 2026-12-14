import { AccessPolicy, type AccessDecision, type PerimeterDeps } from "../perimeter.ports";
import { announceLocalDev } from "./local-dev-banner";

export class LocalDevAccessPolicy extends AccessPolicy {
  constructor(deps: PerimeterDeps) {
    super();
    announceLocalDev(deps, "accessPolicy");
  }

  decide(): AccessDecision {
    return { allowed: true };
  }
}
