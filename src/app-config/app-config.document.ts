import type { AppClientConfig } from "./app-config.wire";

export type AppPlatformGates = Pick<AppClientConfig, "ios" | "android">;

export interface AppPlatformGatesDatasetDoc {
  _id: string;
  revision: number;
  data: AppPlatformGates;
  updatedAt: Date;
  updatedBy: string;
}

export type StoredAppPlatformGates = Pick<AppPlatformGatesDatasetDoc, "revision" | "data">;
