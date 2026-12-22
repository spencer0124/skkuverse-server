import "./config";
import { validateEnv } from "./required-env";

validateEnv();
process.stdout.write("config ok\n");
