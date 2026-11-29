/**
 * In-memory NoticesLinkPreviewsRepository over `docs`, with the real read's filter (pinned in
 * notices-link-previews.repository.spec.ts): the `ok` previews whose `_id` is one of the asked URLs, with only the fields
 * of LINK_PREVIEW_PROJECTION. It keeps each ask in `reads`, and rejects with `failure` once a test sets one.
 */
import type { LinkPreviewDoc } from "../../../../src/notices/link-previews/notices-link-previews.document";
import { LINK_PREVIEW_PROJECTION } from "../../../../src/notices/link-previews/notices-link-previews.query";
import type { NoticesLinkPreviewsRepository } from "../../../../src/notices/link-previews/notices-link-previews.repository";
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
    return this.docs.filter((doc) => doc.status === "ok" && urls.includes(doc._id)).map(project);
  }
}
