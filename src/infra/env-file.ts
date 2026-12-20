import dotenv from "dotenv";
import { envMode } from "./required-env";

if (!envMode(process.env).isTest) dotenv.config();
