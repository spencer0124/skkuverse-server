import { Module } from "@nestjs/common";
import { NoticesLinkPreviewsRepository } from "./notices-link-previews.repository";
import { NoticesLinkPreviewsService } from "./notices-link-previews.service";

@Module({
  providers: [NoticesLinkPreviewsService, NoticesLinkPreviewsRepository],
  exports: [NoticesLinkPreviewsService],
})
export class NoticesLinkPreviewsModule {}
