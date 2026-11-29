// CONTRACT(skkuverse-crawler): a document of the `link_previews` collection in the notices database, per
// skkuverse-crawler/docs/link-previews/link-preview.schema.json: keyed by the link URL exactly as a notice stores it.
export interface LinkPreviewDoc {
  _id: string;
  status: string;
  title?: string | null;
  siteName?: string | null;
}
