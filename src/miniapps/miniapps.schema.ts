import { z } from "zod";
import { isMediaUrl } from "../infra/media-url";
import { REGISTRY_ID_RE } from "../shared/registry-id.constants";
import { SHELL_BACKGROUND_RE, SIGNING_KEY_MESSAGE } from "./miniapps.constants";
import type { StoredMiniApps } from "./miniapps.document";
import { PUSH_SCOPES, SENDER_STATUSES } from "../perimeter/perimeter.ports";
import { isIssuedSigningKey, isServableStartUrl, isSingleEmoji, toDuplicateKeyIdIssues, toRegistryCrossReferenceIssues } from "./miniapps.rules";
import { miniAppDetail } from "./miniapps.wire";

const LOGO_PATH_RE = /^\/[\w\-./]+$/;
const HTTP_URL_RE = /^https?:\/\//;

const miniAppLogoRaw = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("remote"), path: z.string().regex(LOGO_PATH_RE).describe("For kind remote: a picture's path on skkuverse.com") }),
  z.object({ kind: z.literal("media"), url: z.string().refine(isMediaUrl).describe("For kind media: a picture on media.skkuverse.com") }),
  z.object({ kind: z.literal("emoji"), emoji: z.string().refine(isSingleEmoji).describe("For kind emoji: exactly one emoji") }),
]);

const indexEntryRaw = z.strictObject({
  id: z.string().regex(REGISTRY_ID_RE).describe("Never changes: tiles, banners and saved links name it"),
  name: z.string().describe("Its name on the tile and in the title bar"),
  shortName: z.string().optional().describe("A shorter name for the tile"),
  order: z.number().describe("Its place among all mini apps, lowest first"),
  homeLogo: miniAppLogoRaw.optional().describe("The tile's icon; the shell's when left out"),
  shellLogo: miniAppLogoRaw.optional().describe("The icon in the title bar; the tile's when left out"),
  hidden: z.boolean().optional().describe("true, as nearly all are: only app versions older than the home tiles list the others by themselves. The home screen shows what `home-sections` places, hidden or not"),
});

const withBothLogos = indexEntryRaw.transform((entry, ctx) => {
  const homeLogo = entry.homeLogo ?? entry.shellLogo;
  const shellLogo = entry.shellLogo ?? entry.homeLogo;
  if (homeLogo && shellLogo) return { ...entry, homeLogo, shellLogo };
  ctx.addIssue({ code: "custom", path: [], message: `"${entry.id}" needs at least one of homeLogo or shellLogo` });
  return z.NEVER;
});

const signingKey = z.strictObject({ keyId: z.string().describe("The first 16 hex characters of the public key's SHA-256"), publicKey: z.string().describe("The Ed25519 public key; never the private one") }).refine(isIssuedSigningKey, { path: [], error: SIGNING_KEY_MESSAGE });
const signingKeys = z.array(signingKey).superRefine((keys, ctx) => {
  for (const { path, message } of toDuplicateKeyIdIssues(keys)) ctx.addIssue({ code: "custom", path, message });
}).describe("To replace a key, add the new one beside it, switch the mini app's server, then take the old one out");

const shellRaw = miniAppDetail.shape.shell.extend({ bar: miniAppDetail.shape.shell.shape.bar.describe("Where the app puts its buttons over the page: top, bottom or none"), header: miniAppDetail.shape.shell.shape.header.describe("opaque keeps a strip above the page; overlay draws the page under it"), statusBar: miniAppDetail.shape.shell.shape.statusBar.describe("Color of the phone's clock and battery: dark on a light page, light on a dark one"), background: z.string().regex(SHELL_BACKGROUND_RE).describe("The color behind the page while it loads, as #FFFFFF") }).partial().strict();

const detailRaw = miniAppDetail
  .extend({
    version: miniAppDetail.shape.version.describe("The format of this record, 1; not the mini app's own version"),
    id: miniAppDetail.shape.id.describe("The same id as the entry's"),
    startUrl: z.string().regex(HTTP_URL_RE).refine(isServableStartUrl).describe("The page it opens; an address of ours, <id>.mini.skkuverse.com, has to be in the server's code and deployed first"),
    verified: miniAppDetail.shape.verified.describe("Whether we have checked who runs it; false for someone else's site until somebody has"),
    description: miniAppDetail.shape.description.describe("A sentence or two about it"),
    relatedLinks: z.array(z.strictObject({ label: z.string().optional().describe("Its text; the address when left out"), url: z.string().regex(HTTP_URL_RE).describe("The address") })).describe("Its other pages, such as an Instagram account"),
    noticeBanner: z.strictObject({ title: z.string().describe("Its first line"), subtitle: z.string().describe("The smaller line below") }).optional().describe("A notice over its page when it opens"),
    shell: shellRaw.optional().describe("How the app frames a third party's page; each has a default. Leave it out for a page we host: that page declares its own"),
    sender: z.strictObject({ status: z.enum(SENDER_STATUSES).describe("Only active may send; suspended stops its notifications within a minute"), scopes: z.array(z.enum(PUSH_SCOPES)).describe("push.send sends notifications, push.history reads back what it sent"), signingKeys }).optional().describe("Lets the mini app's own server send notifications"),
  })
  .strict();

export const registryFile = z.object({
  index: z.object({ version: z.number(), miniApps: z.array(withBothLogos) }),
  details: z.record(z.string(), detailRaw),
});

export const checkedRegistry = registryFile.superRefine((file, ctx) => {
  for (const { path, message } of toRegistryCrossReferenceIssues(file)) ctx.addIssue({ code: "custom", path, message });
});

export type MiniAppLogoRaw = z.output<typeof miniAppLogoRaw>;

export type MiniAppIndexEntryRaw = z.output<typeof withBothLogos>;

export type MiniAppDetailRaw = z.output<typeof detailRaw>;

export type RegistryFile = z.output<typeof checkedRegistry>;

export const storedRegistry = z.object({ revision: z.int().positive(), data: checkedRegistry }) satisfies z.ZodType<StoredMiniApps>;
