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
  order: z.number().describe("Its place in the list, lowest first"),
  homeLogo: miniAppLogoRaw.optional().describe("The tile's icon; the shell's when left out"),
  shellLogo: miniAppLogoRaw.optional().describe("The icon in the title bar; the tile's when left out"),
  hidden: z.boolean().optional().describe("true takes it off the home list; links to it still open"),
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
});

const detailRaw = miniAppDetail
  .extend({
    version: miniAppDetail.shape.version.describe("The format of this record, 1; not the mini app's own version"),
    id: miniAppDetail.shape.id.describe("The same id as the entry's"),
    startUrl: z.string().regex(HTTP_URL_RE).refine(isServableStartUrl).describe("The page it opens"),
    verified: miniAppDetail.shape.verified.describe("Whether we have checked who runs it"),
    description: miniAppDetail.shape.description.describe("A sentence or two about it"),
    relatedLinks: z.array(z.strictObject({ label: z.string().optional(), url: z.string().regex(HTTP_URL_RE) })).describe("Its other pages, such as an Instagram account"),
    noticeBanner: miniAppDetail.shape.noticeBanner.unwrap().strict().optional().describe("A notice over its page when it opens"),
    shell: miniAppDetail.shape.shell.extend({ background: z.string().regex(SHELL_BACKGROUND_RE) }).partial().strict().optional().describe("How the app frames the page; each has a default"),
    sender: z.strictObject({ status: z.enum(SENDER_STATUSES), scopes: z.array(z.enum(PUSH_SCOPES)), signingKeys }).optional().describe("Lets the mini app's own server send notifications"),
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
