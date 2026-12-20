import type { LinkPreviewDoc } from "../../../../src/notices/link-previews/notices-link-previews.document";
import { LINK_PREVIEW_PROJECTION } from "../../../../src/notices/link-previews/notices-link-previews.query";
import type { NoticesLinkPreviewsRepository } from "../../../../src/notices/link-previews/notices-link-previews.repository";
import { storedLinkPreview } from "../../../../src/notices/link-previews/notices-link-previews.schema";
import { parseEach } from "../../../../src/shared/zod-list.util";
import type { PublicOf } from "../public-of";

const project = (doc: LinkPreviewDoc): LinkPreviewDoc =>
  Object.fromEntries(Object.keys(LINK_PREVIEW_PROJECTION).filter((field) => Object.hasOwn(doc, field)).map((field) => [field, doc[field as keyof LinkPreviewDoc]])) as unknown as LinkPreviewDoc;

export class FakeNoticesLinkPreviewsRepository implements PublicOf<NoticesLinkPreviewsRepository> {
  docs: LinkPreviewDoc[] = [];
  failure: Error | undefined;
  readonly reads: Array<readonly string[]> = [];

  async listLinkPreviews(urls: readonly string[]): Promise<LinkPreviewDoc[]> {
    this.reads.push(urls);
    if (this.failure) throw this.failure;
    return parseEach(this.docs.filter((doc) => doc.status === "ok" && urls.includes(doc._id)).map(project), storedLinkPreview, (_doc, index) => `#${index}`).valid;
  }
}
