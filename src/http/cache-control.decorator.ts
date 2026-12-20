import { SetMetadata } from "@nestjs/common";

export const CACHE_CONTROL_METADATA = "skkuverse:cache-control";

export const CacheControl = (value: string): MethodDecorator => SetMetadata(CACHE_CONTROL_METADATA, value);
