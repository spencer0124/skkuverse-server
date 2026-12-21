const ACTION_TYPES = ["content", "route", "webview", "external", "miniapp"];
const STYLES = ["primary", "secondary"];

const { asAuthoredGeometry } = require("./geojson-geometry");

const RETIRED_PLACE_KEYS = {
  days: "a place is one document now — write one entry in `hours` per day",
  slot: "no longer read; the windows in `hours` say when a place is open",
  placeId:
    "coordinates live on the place itself — use `lat`/`lng`, or `geometry` for a ring or a line",
  startOffsetMin: "windows are absolute instants — use `hours[].startAt`",
  endOffsetMin: "windows are absolute instants — use `hours[].endAt`",
  hoursLabel: "derived from `hours` by the client",
  lifecycle: "a cancelled place is deleted from this file, not flagged",
  tenantId: "use `subtitle` if the occupant should be visible",
  tenantName: "use `subtitle` if the occupant should be visible",
  tenantKind: "use `subtitle` if the occupant should be visible",
};

const RETIRED_ROOT_KEYS = {
  timeBase: "windows are always absolute now — write ISO instants in `hours`",
  sessions: "rename to `places`; one entry per place, not per day",
};

function asI18n(value, where, errors) {
  if (typeof value === "string") {
    if (value.trim() === "") {
      errors.push(`${where} must not be blank`);
      return null;
    }
    return { ko: value };
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    errors.push(`${where} must be a string or an {ko, en?, zh?} object`);
    return null;
  }
  if (typeof value.ko !== "string" || value.ko.trim() === "") {
    errors.push(`${where}.ko must be a non-empty string`);
    return null;
  }
  const out = { ko: value.ko };
  for (const lang of ["en", "zh"]) {
    if (value[lang] === undefined || value[lang] === null) continue;
    if (typeof value[lang] !== "string") {
      errors.push(`${where}.${lang} must be a string`);
      return null;
    }
    if (value[lang].trim() !== "") out[lang] = value[lang];
  }
  return out;
}

function asInstant(value, where, errors) {
  if (typeof value !== "string") {
    errors.push(`${where} must be an ISO instant string`);
    return null;
  }
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) {
    errors.push(`${where} "${value}" is not a parseable instant`);
    return null;
  }
  return date;
}

function asHours(value, where, errors) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) {
    errors.push(`${where} must be an array of {startAt, endAt?, label?}`);
    return [];
  }
  const out = [];
  value.forEach((raw, i) => {
    const at = `${where}[${i}]`;
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
      errors.push(`${at} must be an object`);
      return;
    }
    if (raw.startAt === undefined) {
      errors.push(`${at} needs a startAt — a window without a start is not expressible; write none for always open`);
      return;
    }
    const startAt = asInstant(raw.startAt, `${at}.startAt`, errors);
    const openEnded = raw.endAt === undefined || raw.endAt === null;
    const endAt = openEnded ? null : asInstant(raw.endAt, `${at}.endAt`, errors);
    const label = asOptionalI18n(raw.label, `${at}.label`, errors);
    if (!startAt || (!openEnded && !endAt)) return;
    if (endAt && endAt <= startAt) {
      errors.push(`${at}.endAt is at or before its startAt`);
      return;
    }
    out.push({ startAt, endAt, label });
  });
  return out;
}

function asFields(value, where, errors) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) {
    errors.push(`${where} must be an array of {label, value}`);
    return [];
  }
  const out = [];
  value.forEach((raw, i) => {
    const at = `${where}[${i}]`;
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
      errors.push(`${at} must be an object`);
      return;
    }
    const label = asI18n(raw.label, `${at}.label`, errors);
    const fieldValue = asI18n(raw.value, `${at}.value`, errors);
    if (label && fieldValue) out.push({ label, value: fieldValue });
  });
  return out;
}

function asActions(value, where, errors, miniAppIds) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) {
    errors.push(`${where} must be an array of actions`);
    return [];
  }
  const out = [];
  value.forEach((raw, i) => {
    const at = `${where}[${i}]`;
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
      errors.push(`${at} must be an object`);
      return;
    }
    if (typeof raw.id !== "string" || raw.id.trim() === "") {
      errors.push(`${at}.id must be a non-empty string`);
      return;
    }
    if (!ACTION_TYPES.includes(raw.actionType)) {
      errors.push(`${at}.actionType must be one of [${ACTION_TYPES.join(", ")}]`);
      return;
    }
    if (typeof raw.actionValue !== "string" || raw.actionValue.trim() === "") {
      errors.push(`${at}.actionValue must be a non-empty string`);
      return;
    }
    if (raw.style !== undefined && !STYLES.includes(raw.style)) {
      errors.push(`${at}.style must be one of [${STYLES.join(", ")}]`);
      return;
    }
    if (raw.actionType === "miniapp") {
      const target = parseMiniAppTarget(raw.actionValue);
      if (!target) {
        errors.push(`${at}.actionValue must be a mini-app target: <miniAppId>[/path]`);
        return;
      }
      if (!miniAppIds.includes(target.id)) {
        errors.push(`${at}.actionValue names an unregistered mini app "${target.id}"`);
        return;
      }
    }
    const label = asI18n(raw.label, `${at}.label`, errors);
    if (!label) return;

    const action = {
      id: raw.id,
      label,
      actionType: raw.actionType,
      actionValue: raw.actionValue,
    };
    if (raw.style) action.style = raw.style;
    out.push(action);
  });
  return out;
}

const PLACE_KINDS = ["pub", "booth", "promo", "foodTruck", "goods", "facility", "stage", "etc"];
const BLOCK_TYPES = ["text", "list", "table", "image", "notice"];
const DETAIL_ACTION_TYPES = ["instagram", "link"];
const MEDIA_ORIGIN = "https://media.skkuverse.com";

const WHITESPACE_RE = /\s/;
const ABSOLUTE_HTTPS_RE = /^https:\/\/[^\s/\\\p{Cc}\p{Cf}][^\s\\\p{Cc}\p{Cf}]*$/u;
const INSTAGRAM_HOSTS = ["instagram.com", "www.instagram.com"];
const INSTAGRAM_RESERVED_PATHS = ["accounts", "direct", "explore", "p", "reel", "reels", "stories"];
const INSTAGRAM_MEDIA_KINDS = ["p", "reel", "reels"];

function isMediaUrl(value) {
  if (typeof value !== "string" || value === "" || WHITESPACE_RE.test(value)) return false;
  let url;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.origin !== MEDIA_ORIGIN) return false;
  if (url.username !== "" || url.password !== "") return false;
  if (url.pathname === "/" || url.hash !== "") return false;
  return true;
}

function isAbsoluteHttpsUrl(value) {
  if (typeof value !== "string" || !ABSOLUTE_HTTPS_RE.test(value) || !URL.canParse(value)) return false;
  const url = new URL(value);
  return url.hostname !== "" && url.username === "" && url.password === "";
}

const ROOT_RELATIVE_PATH_RE = /^\/(?!\/)[^\s\\\p{Cc}\p{Cf}]*$/u;
const MINIAPP_TARGET_RE = /^([a-z0-9-]+)(\/.*)?$/;

function parseMiniAppTarget(value) {
  if (typeof value !== "string" || value === "" || WHITESPACE_RE.test(value)) return null;
  const match = MINIAPP_TARGET_RE.exec(value);
  if (!match) return null;
  const [, id, path] = match;
  if (!id) return null;
  if (path === undefined) return { id };
  if (!ROOT_RELATIVE_PATH_RE.test(path)) return null;
  return { id, path };
}

function instagramSegments(value) {
  if (!isAbsoluteHttpsUrl(value)) return null;
  let url;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (!INSTAGRAM_HOSTS.includes(url.hostname.toLowerCase())) return null;
  return url.pathname.split("/").filter(Boolean);
}

function isInstagramProfileUrl(value) {
  const segments = instagramSegments(value);
  return (
    segments !== null &&
    segments.length === 1 &&
    !INSTAGRAM_RESERVED_PATHS.includes(segments[0].toLowerCase())
  );
}

function isInstagramPostUrl(value) {
  const segments = instagramSegments(value);
  return (
    segments !== null &&
    segments.length === 2 &&
    INSTAGRAM_MEDIA_KINDS.includes(segments[0].toLowerCase())
  );
}

function isPlainObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function rejectUnknownKeys(raw, allowed, at, errors) {
  for (const key of Object.keys(raw)) {
    if (!allowed.includes(key)) {
      errors.push(`${at}.${key} is not a known key — expected one of [${allowed.join(", ")}]`);
    }
  }
}

function asOptionalI18n(value, where, errors) {
  if (value === undefined || value === null) return null;
  return asI18n(value, where, errors);
}

function asUniqueId(value, at, seen, errors) {
  if (typeof value !== "string" || value.trim() === "") {
    errors.push(`${at}.id must be a non-empty string`);
    return null;
  }
  if (seen.has(value)) {
    errors.push(`${at}.id "${value}" is used twice in this place`);
    return null;
  }
  seen.add(value);
  return value;
}

function asNonEmptyList(value, where, errors, read) {
  if (!Array.isArray(value) || value.length === 0) {
    errors.push(`${where} must be a non-empty array`);
    return [];
  }
  return value.map((raw, i) => read(raw, `${where}[${i}]`));
}

const BLOCK_KEYS = {
  text: ["type", "id", "title", "body"],
  list: ["type", "id", "title", "items"],
  table: ["type", "id", "title", "rows"],
  image: ["type", "id", "title", "url", "caption"],
  notice: ["type", "id", "title", "items"],
};

function asListItem(raw, at, errors) {
  if (!isPlainObject(raw)) {
    errors.push(`${at} must be an object`);
    return null;
  }
  rejectUnknownKeys(raw, ["emoji", "title", "description"], at, errors);
  let emoji = null;
  if (raw.emoji !== undefined && raw.emoji !== null) {
    if (typeof raw.emoji !== "string" || raw.emoji.trim() === "") {
      errors.push(`${at}.emoji must be a non-empty string or null`);
    } else {
      emoji = raw.emoji;
    }
  }
  return {
    emoji,
    title: asI18n(raw.title, `${at}.title`, errors),
    description: asOptionalI18n(raw.description, `${at}.description`, errors),
  };
}

function asTableRow(raw, at, errors) {
  if (!isPlainObject(raw)) {
    errors.push(`${at} must be an object`);
    return null;
  }
  rejectUnknownKeys(raw, ["label", "value"], at, errors);
  return {
    label: asI18n(raw.label, `${at}.label`, errors),
    value: asI18n(raw.value, `${at}.value`, errors),
  };
}

function asBlock(raw, at, seenIds, errors) {
  if (!isPlainObject(raw)) {
    errors.push(`${at} must be an object`);
    return null;
  }
  if (!BLOCK_TYPES.includes(raw.type)) {
    errors.push(`${at}.type must be one of [${BLOCK_TYPES.join(", ")}]`);
    return null;
  }
  rejectUnknownKeys(raw, BLOCK_KEYS[raw.type], at, errors);
  const id = asUniqueId(raw.id, at, seenIds, errors);
  const title = asOptionalI18n(raw.title, `${at}.title`, errors);
  const head = { type: raw.type, id, title };

  switch (raw.type) {
    case "text":
      return { ...head, body: asI18n(raw.body, `${at}.body`, errors) };
    case "list":
      return {
        ...head,
        items: asNonEmptyList(raw.items, `${at}.items`, errors, (item, where) =>
          asListItem(item, where, errors),
        ),
      };
    case "table":
      return {
        ...head,
        rows: asNonEmptyList(raw.rows, `${at}.rows`, errors, (row, where) =>
          asTableRow(row, where, errors),
        ),
      };
    case "image":
      if (!isMediaUrl(raw.url)) {
        errors.push(
          `${at}.url must be an object on ${MEDIA_ORIGIN}/… — upload it to the media bucket first`,
        );
      }
      return {
        ...head,
        url: raw.url,
        caption: asOptionalI18n(raw.caption, `${at}.caption`, errors),
      };
    case "notice":
      return {
        ...head,
        items: asNonEmptyList(raw.items, `${at}.items`, errors, (item, where) =>
          asI18n(item, where, errors),
        ),
      };
  }
}

function asDetailAction(raw, at, seenIds, errors) {
  if (!isPlainObject(raw)) {
    errors.push(`${at} must be an object`);
    return null;
  }
  if (!DETAIL_ACTION_TYPES.includes(raw.type)) {
    errors.push(`${at}.type must be one of [${DETAIL_ACTION_TYPES.join(", ")}]`);
    return null;
  }
  const id = asUniqueId(raw.id, at, seenIds, errors);
  const label = asI18n(raw.label, `${at}.label`, errors);

  if (raw.type === "instagram") {
    rejectUnknownKeys(raw, ["type", "id", "label", "profileUrl", "postUrl"], at, errors);
    if (!isInstagramProfileUrl(raw.profileUrl)) {
      errors.push(`${at}.profileUrl must be https://www.instagram.com/<username>`);
    }
    const postUrl = raw.postUrl === undefined || raw.postUrl === null ? null : raw.postUrl;
    if (postUrl !== null && !isInstagramPostUrl(postUrl)) {
      errors.push(`${at}.postUrl must be https://www.instagram.com/p/<code> (or /reel/), or null`);
    }
    return { type: "instagram", id, label, profileUrl: raw.profileUrl, postUrl };
  }

  rejectUnknownKeys(raw, ["type", "id", "label", "url"], at, errors);
  if (!isAbsoluteHttpsUrl(raw.url)) {
    errors.push(`${at}.url must be an absolute https:// URL`);
  }
  return { type: "link", id, label, url: raw.url };
}

function asDetail(raw, where, errors) {
  if (!isPlainObject(raw)) {
    errors.push(`${where} must be an object`);
    return null;
  }
  rejectUnknownKeys(
    raw,
    ["kind", "org", "isUnion", "locationLabel", "actions", "blocks"],
    where,
    errors,
  );

  if (!PLACE_KINDS.includes(raw.kind)) {
    errors.push(`${where}.kind must be one of [${PLACE_KINDS.join(", ")}]`);
  }
  let isUnion = false;
  if (raw.isUnion !== undefined) {
    if (typeof raw.isUnion !== "boolean") {
      errors.push(`${where}.isUnion must be true or false`);
    } else {
      isUnion = raw.isUnion;
    }
  }

  let actions = [];
  if (raw.actions !== undefined && raw.actions !== null) {
    if (!Array.isArray(raw.actions)) {
      errors.push(`${where}.actions must be an array`);
    } else {
      const seen = new Set();
      actions = raw.actions.map((a, i) => asDetailAction(a, `${where}.actions[${i}]`, seen, errors));
      if (actions.filter((a) => a && a.type === "instagram").length > 1) {
        errors.push(`${where}.actions has more than one instagram action — the sheet shows one`);
      }
    }
  }

  let blocks = [];
  if (raw.blocks !== undefined && raw.blocks !== null) {
    if (!Array.isArray(raw.blocks)) {
      errors.push(`${where}.blocks must be an array`);
    } else {
      const seen = new Set();
      blocks = raw.blocks.map((b, i) => asBlock(b, `${where}.blocks[${i}]`, seen, errors));
    }
  }

  return {
    kind: raw.kind,
    org: asOptionalI18n(raw.org, `${where}.org`, errors),
    isUnion,
    locationLabel: asOptionalI18n(raw.locationLabel, `${where}.locationLabel`, errors),
    actions,
    blocks,
  };
}

function asFacets(value, where, errors) {
  if (value === undefined || value === null) return {};
  if (typeof value !== "object" || Array.isArray(value)) {
    errors.push(`${where} must be an object of facet id → option ids`);
    return {};
  }
  const out = {};
  for (const [key, list] of Object.entries(value)) {
    if (!Array.isArray(list) || list.length === 0) {
      errors.push(`${where}.${key} must be a non-empty array of option ids`);
      continue;
    }
    if (list.some((v) => typeof v !== "string" || v.trim() === "")) {
      errors.push(`${where}.${key} must hold only non-empty strings`);
      continue;
    }
    if (new Set(list).size !== list.length) {
      errors.push(`${where}.${key} repeats an option id`);
      continue;
    }
    out[key] = [...list];
  }
  return out;
}

function asOrderByOption(value, where, errors) {
  if (value === undefined || value === null) return {};
  if (typeof value !== "object" || Array.isArray(value)) {
    errors.push(`${where} must be an object of option id → number`);
    return {};
  }
  const out = {};
  for (const [key, n] of Object.entries(value)) {
    if (typeof n !== "number" || !Number.isFinite(n)) {
      errors.push(`${where}.${key} must be a finite number`);
      continue;
    }
    out[key] = n;
  }
  return out;
}

function asPlace(raw, i, ctx, errors) {
  const own = [];
  const where = `places[${i}]`;
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    errors.push(`${where} must be an object`);
    return null;
  }

  for (const [key, hint] of Object.entries(RETIRED_PLACE_KEYS)) {
    if (raw[key] !== undefined) {
      own.push(`${where}.${key} is no longer read — ${hint}`);
    }
  }

  if (typeof raw.id !== "string" || raw.id.trim() === "") {
    errors.push(`${where}.id must be a non-empty string`);
    return null;
  }
  errors.push(...own);
  own.length = 0;
  const where2 = `places[${i}] ("${raw.id}")`;

  if (typeof raw.category !== "string" || raw.category.trim() === "") {
    own.push(`${where2}.category must be a non-empty string`);
  }
  if (typeof raw.order !== "number" || !Number.isFinite(raw.order)) {
    own.push(`${where2}.order must be a finite number`);
  }

  const hasPoint = raw.lat !== undefined || raw.lng !== undefined;
  const hasGeometry = raw.geometry !== undefined && raw.geometry !== null;

  let location = null;
  if (hasPoint && hasGeometry) {
    own.push(
      `${where2} has both lat/lng and geometry — a place has one position`,
    );
  } else if (hasGeometry) {
    location = asAuthoredGeometry(raw.geometry, `${where2}.geometry`, own);
  } else {
    const lat = raw.lat;
    const lng = raw.lng;
    const latOk =
      typeof lat === "number" && Number.isFinite(lat) && Math.abs(lat) <= 90;
    const lngOk =
      typeof lng === "number" && Number.isFinite(lng) && Math.abs(lng) <= 180;
    if (!latOk) {
      own.push(`${where2}.lat ${lat} is not a latitude — lat and lng may be swapped`);
    }
    if (!lngOk) {
      own.push(`${where2}.lng ${lng} is not a longitude`);
    }
    if (latOk && lngOk) {
      location = { type: "Point", coordinates: [lng, lat] };
    }
  }

  const title = asI18n(raw.title, `${where2}.title`, own);
  const subtitle =
    raw.subtitle === undefined || raw.subtitle === null
      ? null
      : asI18n(raw.subtitle, `${where2}.subtitle`, own);
  const hours = asHours(raw.hours, `${where2}.hours`, own);
  const fields = asFields(raw.fields, `${where2}.fields`, own);
  const actions = asActions(raw.actions, `${where2}.actions`, own, ctx.miniAppIds);
  const detail =
    raw.detail === undefined || raw.detail === null
      ? null
      : asDetail(raw.detail, `${where2}.detail`, own);
  const facets = asFacets(raw.facets, `${where2}.facets`, own);
  const orderByOption = asOrderByOption(raw.orderByOption, `${where2}.orderByOption`, own);

  errors.push(...own);
  if (own.length > 0 || !title || !location) return null;

  return {
    _id: `${ctx.layerSetId}-${raw.id}`,
    layerSetId: ctx.layerSetId,
    campus: ctx.campus,
    category: raw.category,
    location,
    title,
    subtitle,
    hours,
    fields,
    actions,
    order: raw.order,
    facets,
    orderByOption,
    detail,
    updatedAt: new Date(),
  };
}

function parsePlacesFile(text, { layerSetId, miniAppIds }) {
  if (!Array.isArray(miniAppIds)) throw new Error("parsePlacesFile needs miniAppIds, the ids of the stored mini app registry");
  const errors = [];
  let root;
  try {
    root = JSON.parse(text);
  } catch (err) {
    return { docs: [], errors: [`file is not valid JSON: ${err.message}`] };
  }
  if (typeof root !== "object" || root === null || Array.isArray(root)) {
    return { docs: [], errors: ["file must be a JSON object"] };
  }

  for (const [key, hint] of Object.entries(RETIRED_ROOT_KEYS)) {
    if (root[key] !== undefined) errors.push(`${key} is no longer read — ${hint}`);
  }

  if (root.layerSetId !== layerSetId) {
    errors.push(
      `file layerSetId "${root.layerSetId}" does not match the "${layerSetId}" being imported`,
    );
  }
  if (root.campus !== "hssc" && root.campus !== "nsc") {
    errors.push(`campus must be "hssc" or "nsc"`);
  }
  if (!Array.isArray(root.places) || root.places.length === 0) {
    errors.push("places must be a non-empty array");
    return { docs: [], errors };
  }

  const ctx = { layerSetId, campus: root.campus, miniAppIds };
  const docs = [];
  const seen = new Set();
  root.places.forEach((raw, i) => {
    const doc = asPlace(raw, i, ctx, errors);
    if (!doc) return;
    if (seen.has(doc._id)) {
      errors.push(`places[${i}] has a duplicate id "${raw.id}"`);
      return;
    }
    seen.add(doc._id);
    docs.push(doc);
  });

  return { docs, errors };
}

module.exports = {
  parsePlacesFile,
  PLACE_KINDS,
  BLOCK_TYPES,
  DETAIL_ACTION_TYPES,
  MEDIA_ORIGIN,
  isMediaUrl,
  isAbsoluteHttpsUrl,
  isInstagramProfileUrl,
  isInstagramPostUrl,
  parseMiniAppTarget,
};
