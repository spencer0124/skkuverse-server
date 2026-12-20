import { Global, Module } from "@nestjs/common";
import { PollerRegistryService } from "./poller-registry.service";

@Global()
@Module({
  providers: [PollerRegistryService],
  exports: [PollerRegistryService],
})
export class SchedulingModule {}
