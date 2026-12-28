const js = require("@eslint/js");
const tseslint = require("@typescript-eslint/eslint-plugin");
const tsparser = require("@typescript-eslint/parser");

const sharedRules = {
  "eqeqeq": ["error", "always", { null: "ignore" }],
  "no-var": "error",
  "prefer-const": "error",
  "curly": ["error", "multi-line"],
  "no-shadow": "error",
  "no-throw-literal": "error",
  "no-useless-concat": "error",
};

const sharedGlobals = {
  require: "readonly",
  module: "readonly",
  exports: "readonly",
  __dirname: "readonly",
  __filename: "readonly",
  process: "readonly",
  console: "readonly",
  Buffer: "readonly",
  URL: "readonly",
  URLSearchParams: "readonly",
  setTimeout: "readonly",
  setInterval: "readonly",
  clearTimeout: "readonly",
  clearInterval: "readonly",
  fetch: "readonly",
  AbortController: "readonly",
  AbortSignal: "readonly",
};

const LOG_CALL =
  ":matches(CallExpression[callee.object.name='logger'], CallExpression[callee.object.property.name=/^(?:log|logger)$/])" +
  "[callee.property.name=/^(trace|debug|info|warn|error|fatal)$/]";

const LOG_SYNTAX = [
  {
    selector: `${LOG_CALL}[arguments.0.type!='ObjectExpression']`,
    message:
      "Log calls take a fields object first: logger.info({ event: \"domain.subject.verb\", ... }, \"message\").",
  },
  {
    selector: `${LOG_CALL} > ObjectExpression.arguments:first-child:not(:has(> Property[key.name='event']))`,
    message: "Log fields need an `event` key (domain.subject.verb) — it is what a query or alert matches on.",
  },
  {
    selector: `${LOG_CALL} > TemplateLiteral[expressions.length>0]`,
    message: "Keep the message static and put the values in fields, so the line can be grouped and queried.",
  },
  {
    selector: `${LOG_CALL} > ObjectExpression > Property[key.name='err'][value.type!='Identifier']`,
    message:
      "Pass the Error itself as `err` (`{ err }`), not its message — the serializer keeps the type and stack and strips request config.",
  },
];

const EVENT_NAME = "/^[a-z][a-z0-9_]*(?:[.][a-z][a-z0-9_]*){1,2}$/";
const LOG_EVENT_SYNTAX = {
  selector: `${LOG_CALL} > ObjectExpression.arguments:first-child > Property[key.name='event'] > Literal.value[value!=${EVENT_NAME}]`,
  message: "Name an event `domain.subject.verb`: two or three lower-case snake_case words joined by dots.",
};

const isText = (node) => {
  switch (node?.type) {
    case "Literal":
      return typeof node.value === "string";
    case "TemplateLiteral":
      return true;
    case "BinaryExpression":
      return node.operator === "+";
    case "ConditionalExpression":
      return isText(node.consequent) || isText(node.alternate);
    case "LogicalExpression":
      return isText(node.left) || isText(node.right);
    case "ChainExpression":
      return isText(node.expression);
    case "MemberExpression":
      return node.property.name === "message";
    case "CallExpression":
      return node.callee.name === "String" || node.callee.property?.name === "toString";
    default:
      return false;
  }
};

const isTextDefinition = ({ type, name, node }) => {
  if (name.typeAnnotation?.typeAnnotation.type === "TSStringKeyword") return true;
  if (type !== "Variable") return false;
  if (node.id.type === "ObjectPattern") return node.id.properties.some((p) => p.value === name && p.key.name === "message");
  return isText(node.init);
};

const LOG_ERROR_RULE = {
  meta: { type: "problem", schema: [], messages: { text: "Log the Error itself as `err`: `{{name}}` holds its text, which has no type, stack or cause." } },
  create: (context) => ({
    [`${LOG_CALL} > ObjectExpression.arguments:first-child > Property[key.name='err'] > Identifier.value`](node) {
      let scope = context.sourceCode.getScope(node);
      while (scope && !scope.set.has(node.name)) scope = scope.upper;
      const defs = scope?.set.get(node.name).defs ?? [];
      if (defs.some(isTextDefinition)) context.report({ node, messageId: "text", data: { name: node.name } });
    },
  }),
};

const PURE_IMPORT_PATTERNS = [
  {
    regex: "\\.(?:module|controller|service|repository|client|poller)$",
    message: "A pure file does no IO: take the data as an argument; the service calls the repository or client.",
  },
  {
    regex: "(?:^|/)infra/(?!(?:i18n|types|media-url)$)",
    message: "A pure file reaches infra/ only for i18n lookups, types and media-url; take anything else as an argument.",
  },
  {
    regex: "(?:^|/)http/(?!app\\.error$)",
    message: "A pure file reaches http/ only for AppError; the HTTP pipeline stays out of rules and mappers.",
  },
  {
    regex: "(?:^|/)scheduling/",
    message: "A pure file does not schedule work; a poller registers it.",
  },
  {
    regex: "^(?:axios|fs|node:fs)$|^firebase-admin(?:$|/)|^@(?:nestjs|sentry)/",
    message: "A pure file does no IO and knows no framework: move the call to a client, repository or service.",
  },
];

const MONGO_PATTERN = {
  regex: "^mongodb$",
  message:
    "Rules and mappers speak the domain, not Mongo: put filters, pipelines and updates in the repository or a *.query.ts.",
};

const QUERY_IMPORT_PATTERN = {
  regex: "\\.query$",
  message: "Only a repository runs a query: import the *.query.ts from the module's repository.",
};

const COPIED_IN_OVERLAY_FOLDER = "private";

const MODULE_SCOPES = require("fs")
  .readdirSync(require("path").join(__dirname, "src"), { withFileTypes: true })
  .filter((d) => !(d.isDirectory() && d.name === COPIED_IN_OVERLAY_FOLDER))
  .flatMap((d) => (d.isDirectory() ? [`src/${d.name}/`] : d.name.endsWith(".ts") ? [`src/${d.name}`] : []))
  .sort();

const CLOCK_FREE_LAYERS = ["config", "http", "infra", "perimeter", "scheduling", "shared"];
const CLOCK_INJECT_DIRS = MODULE_SCOPES.filter(
  (scope) => !CLOCK_FREE_LAYERS.some((layer) => scope.startsWith(`src/${layer}/`)),
);

// moment-timezone reads the clock too: `moment()`, `moment.utc()` and `moment.now()` without an argument,
// and `moment.tz(zone)` with only the zone. `moment(now)` and `moment.tz(value, zone)` parse a given instant.
const MOMENT_NOW = [
  "CallExpression[callee.name='moment'][arguments.length=0]",
  "CallExpression[callee.object.name='moment'][callee.property.name='tz'][arguments.length<2]",
  "CallExpression[callee.object.name='moment'][callee.property.name=/^(?:utc|now)$/][arguments.length=0]",
].join(", ");

// `Date()` answers the current time as a string whatever it is given, and every `Temporal.Now` call reads the clock.
const OTHER_NOW = "MemberExpression[object.name='Temporal'][property.name='Now'], CallExpression[callee.name='Date']";

const CLOCK_INJECT_SYNTAX = [
  {
    selector: "NewExpression[callee.name='Date'][arguments.length=0]",
    message: "Read the time from the injected `Clock` (src/infra/clock.ts), not `new Date()`.",
  },
  {
    selector: "CallExpression[callee.object.name='Date'][callee.property.name='now']",
    message: "Read the time from the injected `Clock` (src/infra/clock.ts), not `Date.now()`.",
  },
  {
    selector: MOMENT_NOW,
    message: "Read the time from the injected `Clock` (src/infra/clock.ts) and pass it in: `moment(clock.now())`.",
  },
  {
    selector: OTHER_NOW,
    message: "Read the time from the injected `Clock` (src/infra/clock.ts), not `Temporal.Now` or `Date()`.",
  },
];

const CLOCK_SYNTAX = [
  {
    selector: "NewExpression[callee.name='Date'][arguments.length=0]",
    message: "A pure file does not read the clock: take `now` as an argument.",
  },
  {
    selector: "CallExpression[callee.object.name='Date'][callee.property.name='now']",
    message: "A pure file does not read the clock: take `now` as an argument.",
  },
  {
    selector: MOMENT_NOW,
    message: "A pure file does not read the clock: take `now` as an argument and pass it to moment.",
  },
  {
    selector: OTHER_NOW,
    message: "A pure file does not read the clock: take `now` as an argument.",
  },
];

const FIREBASE_MODULE = "/^firebase-admin$/";
const FIREBASE_REEXPORT = "/^firebase-admin(?:$|\\/)/";

const literalText = (value) => `Literal[value='${value}'], TemplateLiteral[quasis.length=1] > TemplateElement[value.raw='${value}']`;

// an offset that follows a computed value: the text after it is at most a time of day.
const APPENDED_OFFSET = "/^[T0-9:. -]*\\+09:00/";
const ANY_OFFSET = "/\\+09:00/";
const APPEND = ":matches(BinaryExpression[operator='+'], AssignmentExpression[operator='+='])";
const TEXT_REWRITE = "CallExpression[callee.property.name=/^(?:concat|replace|replaceAll)$/]";

const NINE_HOUR_PRODUCTS = [
  "[left.value=9][right.value=3600]",
  "[left.value=9][right.value=3600000]",
  "[left.value=9][right.name=/HOUR/]",
  "[right.value=9][left.name=/HOUR/]",
  "[left.left.value=9][left.right.value=60][right.value=60]",
  "[left.left.value=9][left.right.value=60][right.value=60000]",
  "[left.left.value=9][left.right.value=60][right.name=/MINUTE/]",
].map((operands) => `BinaryExpression[operator='*']${operands}`);

const TIME_FORM_SYNTAX = [
  {
    selector: literalText("YYYY-MM-DD"),
    message: "Write no date format: call src/shared/calendar-date.util.ts or kst-date.util.ts, or name CALENDAR_DATE_FORMAT (src/shared/calendar-date.constants.ts).",
  },
  {
    selector: literalText("Asia/Seoul"),
    message: "Name the zone with KST_TIME_ZONE (src/shared/time-zone.constants.ts), or call a helper in src/shared/kst-date.util.ts.",
  },
  {
    selector: [
      `TemplateLiteral > TemplateElement:not(:first-child)[value.raw=${APPENDED_OFFSET}]`,
      `${APPEND} > Literal.right[value=${APPENDED_OFFSET}]`,
      `${APPEND} > TemplateLiteral.right[expressions.length=0] > TemplateElement[value.raw=${APPENDED_OFFSET}]`,
      `${TEXT_REWRITE} > Literal.arguments[value=${ANY_OFFSET}]`,
      `${TEXT_REWRITE} > TemplateLiteral.arguments[expressions.length=0] > TemplateElement[value.raw=${ANY_OFFSET}]`,
    ].join(", "),
    message: "Do not append +09:00 by hand: withKstOffset, toKstDateTime or toKstDayBounds (src/shared/kst-date.util.ts).",
  },
  {
    selector: [...NINE_HOUR_PRODUCTS, "Literal[value=32400000]", "Literal[value=32400]"].join(", "),
    message: "A nine-hour offset is hand-written KST math: toKstDate, toKstDateTime, toKstDayStart or formatKstStamp (src/shared/kst-date.util.ts).",
  },
];

const TIME_IMPORT_PATTERNS = [
  {
    regex: "^moment(?:-timezone)?(?:$|/)",
    message: "Only src/shared/ uses moment: src/shared/kst-date.util.ts reads and writes KST, src/shared/calendar-date.util.ts does calendar arithmetic.",
  },
];

// Files not yet moved to the helpers. time-forms.test.ts fails an entry that no longer offends.
const TIME_FORM_EXEMPTIONS = Object.keys(require("./__tests__/architecture/exemptions/time-forms.json"));

// no-restricted-syntax replaces rather than merges across blocks, and the role blocks above each
// set it for their files. The rules below run beside them under their own names: the same core
// rule, registered again by a local plugin, so a block that sets one leaves the others alone.
const CORE_RULES = require("eslint/use-at-your-own-risk").builtinRules;
const CORE_RESTRICTED_SYNTAX = CORE_RULES.get("no-restricted-syntax");
const SRC_SYNTAX_PLUGIN = {
  rules: {
    "zod-issues": CORE_RESTRICTED_SYNTAX,
    literals: CORE_RESTRICTED_SYNTAX,
    "spec-clock": CORE_RESTRICTED_SYNTAX,
    "schema-casts": CORE_RESTRICTED_SYNTAX,
    "schema-imports": CORE_RESTRICTED_SYNTAX,
    "module-loads": CORE_RESTRICTED_SYNTAX,
    "firebase-calls": CORE_RESTRICTED_SYNTAX,
    "import-paths": CORE_RULES.get("no-restricted-imports"),
    "test-imports": CORE_RULES.get("no-restricted-imports"),
    "cli-imports": CORE_RULES.get("no-restricted-imports"),
    "perimeter-imports": CORE_RULES.get("no-restricted-imports"),
    "perimeter-implementation-imports": CORE_RULES.get("no-restricted-imports"),
    "perimeter-calls": CORE_RESTRICTED_SYNTAX,
    "generic-names": CORE_RULES.get("id-denylist"),
    "log-events": CORE_RESTRICTED_SYNTAX,
    "log-errors": LOG_ERROR_RULE,
    "time-forms": CORE_RESTRICTED_SYNTAX,
    "time-imports": CORE_RULES.get("no-restricted-imports"),
  },
};

const CLI_SRC_IMPORT = "^(?:\\.\\./)+src/(?!(?:.+\\.(?:schema|rules|mapper|constants|util|types|document|wire)|infra/(?:origins|media-url))$)";

const CLI_PRINTER = "cli/output/print.ts";

const CLI_LOADER = "cli/launch.ts";

const PRINT_MESSAGE = `Return an Answer or throw a Stop: only ${CLI_PRINTER} prints, so every answer has one form, one redactor and one exit code.`;

const GENERIC_NAMES = ["info", "obj", "tmp", "helper", "manager"];

// zod takes an issue through `ctx.addIssue(…)` (also as `ctx["addIssue"]` or a destructured `addIssue`) and, in zod 4's
// `.check`, `ctx.issues.push(…)`; each spelling must carry its own `path`.
const ISSUE_CALL =
  "CallExpression:matches([callee.property.name='addIssue'], [callee.property.value='addIssue'], [callee.name='addIssue'], " +
  "[callee.property.name='push'][callee.object.property.name='issues'])";
const ADD_ISSUE_SYNTAX = [
  {
    selector: `${ISSUE_CALL} > ObjectExpression.arguments:first-child:not(:has(> Property[key.name='path'])):not(:has(> Property[key.value='path']))`,
    message: "Give each zod issue its `path` (`path: []` when the issue is the whole value), so the error names the field.",
  },
  {
    selector: `${ISSUE_CALL}[callee.type='MemberExpression'] > :matches(Literal, TemplateLiteral).arguments:first-child`,
    message: "Pass an issue object with its `path` (`path: []` when the issue is the whole value), not a bare message.",
  },
  {
    selector: `${ISSUE_CALL} > ObjectExpression.arguments:first-child > Property[value.type='Identifier'][value.name='undefined']:matches([key.name='path'], [key.value='path'])`,
    message: "`path: undefined` is no path: name the field, or `path: []` when the issue is the whole value.",
  },
];

const MAX_REFINES_BETWEEN_OBJECT_AND_REFINE = 2;
const OBJECT_REFINES = [...Array(MAX_REFINES_BETWEEN_OBJECT_AND_REFINE + 1).keys()].map((between) => {
  const hop = "callee.object.";
  const steps = Array.from({ length: between }, (_, i) => `[${hop.repeat(i + 1)}callee.property.name=/^(?:refine|superRefine)$/]`);
  const object = `[${hop.repeat(between + 1)}callee.property.name=/^(?:object|strictObject|looseObject|extend)$/]`;
  return `CallExpression[callee.property.name='refine']${steps.join("")}${object}`;
});
const OBJECT_REFINE_SYNTAX = [
  {
    selector: OBJECT_REFINES.flatMap((refine) => [
      `${refine}[arguments.length<2]`,
      `${refine} > :matches(Literal, TemplateLiteral).arguments:nth-child(2)`,
      `${refine} > ObjectExpression.arguments:nth-child(2):not(:has(> Property[key.name='path'])):not(:has(> Property[key.value='path']))`,
    ]).join(", "),
    message: "Give an object-level refine its `path` (`path: []` when the issue is the whole object), so the error names the field.",
  },
];

const DOUBLE_CAST_SYNTAX = [
  {
    selector: ":matches(TSAsExpression, TSTypeAssertion) > :matches(TSAsExpression, TSTypeAssertion).expression",
    message: "No cast through unknown in a .schema: check the field, or leave it out of the type the schema returns.",
  },
  {
    selector:
      ":matches(TSAsExpression, TSTypeAssertion):matches([typeAnnotation.typeName.right.name='ZodType'], [typeAnnotation.typeName.name='ZodType'])",
    message: "No cast to z.ZodType in a .schema: check the field, or leave it out of the type the schema returns.",
  },
];

const SCHEMA_IMPORT = "ImportDeclaration[importKind='value'][source.value=/\\.schema$/]";
const SCHEMA_IMPORT_MESSAGE =
  "A .rules or .mapper file imports a .schema for types only (`import type`): import the pure helper from where it lives.";
const SCHEMA_IMPORT_SYNTAX = [
  `${SCHEMA_IMPORT}:has(ImportSpecifier[importKind='value'])`,
  `${SCHEMA_IMPORT}:has(ImportDefaultSpecifier)`,
  `${SCHEMA_IMPORT}:has(ImportNamespaceSpecifier)`,
  `${SCHEMA_IMPORT}[specifiers.length=0]`,
].map((selector) => ({ selector, message: SCHEMA_IMPORT_MESSAGE }));

const HEX = "(?:[0-9A-Fa-f]{6}|[0-9A-Fa-f]{8})";
const HASH_COLOR = `/^#${HEX}$/`;
const MIXED_HEX = `/^(?=[0-9A-Fa-f]*[A-Fa-f])(?=[0-9A-Fa-f]*[0-9])${HEX}$/`;
const ANY_HEX = `/^${HEX}$/`;
const RGB = "/^rgba?\\(/";
const COLOR_NAME = "/[Cc]olou?r$/";
const hexString = (pattern) => `:matches(Literal[value=${pattern}], TemplateLiteral[quasis.length=1] > TemplateElement[value.raw=${pattern}])`;
// An absolute URL to www.skku.edu also holds `/skku/`, but it is the school's site, not a web view page, so a
// `/skku/` after literal text is not read.
const WEBVIEW_PATH = "/^\\/?skku\\//";
const LITERAL_SYNTAX = [
  {
    selector: [
      hexString(HASH_COLOR),
      hexString(MIXED_HEX),
      `VariableDeclarator[id.name=${COLOR_NAME}] > Literal.init[value=${ANY_HEX}]`,
      `Property:matches([key.name=${COLOR_NAME}], [key.value=${COLOR_NAME}]) > Literal.value[value=${ANY_HEX}]`,
      `Literal[raw=/^0[xX]${HEX}$/]`,
    ].join(", "),
    message: "A hex color lives in a *.constants.ts file: import it by name.",
  },
  {
    selector: `:matches(Literal[value=${RGB}], TemplateLiteral > TemplateElement:first-child[value.raw=${RGB}])`,
    message: "An rgb() color lives in a *.constants.ts file: import it by name.",
  },
  {
    selector: [
      `Literal[value=${WEBVIEW_PATH}]`,
      `TemplateLiteral > TemplateElement:first-child[value.raw=${WEBVIEW_PATH}]`,
      "TemplateLiteral > TemplateElement:not(:first-child)[value.raw=/^\\/skku\\//]",
    ].join(", "),
    message: "A web view path (/skku/…) lives in a *.constants.ts file: import it by name.",
  },
];

const REAL_CLOCK_NAME = "/^(?!Fixed|Fake).*Clock$/";
const SPEC_CLOCK_SYNTAX = [
  {
    selector: [
      `ImportDeclaration[importKind='value'] > ImportSpecifier[importKind='value'][imported.name='Clock'][local.name!='Clock']:not([local.name=${REAL_CLOCK_NAME}])`,
      "ClassDeclaration[superClass.name='Clock']",
    ].join(", "),
    message: "Import Clock under its own name and pass a fixed fake object (`{ now: () => NOW }`), not the real Clock renamed or extended.",
  },
  {
    selector: `NewExpression:matches([callee.name=${REAL_CLOCK_NAME}], [callee.property.name='Clock'])`,
    message: "Pass a fixed fake clock (`const clock: Clock = { now: () => NOW }`), not the real Clock.",
  },
  {
    selector: [
      `Property[key.name='providers'] > ArrayExpression > Identifier[name=${REAL_CLOCK_NAME}]`,
      `Property[key.name='useClass'] > Identifier.value[name=${REAL_CLOCK_NAME}]`,
    ].join(", "),
    message: "Provide a fixed fake clock (`{ provide: Clock, useValue: fakeClock }`), not the real Clock.",
  },
];

const SHARED_DIRS = ["config", "http", "infra", "perimeter", "scheduling", "shared"];
const FEATURES = require("fs")
  .readdirSync(require("path").join(__dirname, "src"), { withFileTypes: true })
  .filter((d) => d.isDirectory() && !SHARED_DIRS.includes(d.name) && d.name !== COPIED_IN_OVERLAY_FOLDER)
  .map((d) => d.name)
  .sort();

const TESTS_BESIDE_SRC = "\\.\\./__tests__";

const FEATURE_IMPORT = `^(?:\\.\\./)+(?:${FEATURES.join("|")})/`;

const PERIMETER_IMPLEMENTATION_PATTERNS = [
  {
    regex: "(?:^|/)perimeter/local-dev/",
    message: "Only src/perimeter/ reaches a perimeter implementation: inject its port from src/perimeter/perimeter.ports.",
  },
  {
    regex: "(?:^|/)private/",
    message: "Nothing imports the overlay's private build output: the registry loads it by path.",
  },
];

const PERIMETER_SHARED_MODULES = [
  "guarded-lookup.util",
  "ip-address.util",
  "link-action.types",
  "link-action.util",
  "link-action.wire",
  "link-target.util",
  "log-throttle.types",
  "log-throttle.util",
  "miniapp-target.types",
  "miniapp-target.util",
  "outbound-blocked.error",
  "outbound-guard.util",
  "outbound-url.util",
  "webview-origin.constants",
  "webview-url.util",
];

const PERIMETER_SHARED_ALTERNATIVES = PERIMETER_SHARED_MODULES.map((m) => m.replaceAll(".", "\\.")).join("|");
const PERIMETER_OUTSIDE_IMPORT = `^\\.\\./(?!perimeter\\.ports$)(?!\\.\\./shared/(?:${PERIMETER_SHARED_ALTERNATIVES})$)`;
const PERIMETER_OVERLAY_OUTSIDE_IMPORT = `^\\.\\./(?!perimeter/perimeter\\.ports$)(?!shared/(?:${PERIMETER_SHARED_ALTERNATIVES})$)`;

const PERIMETER_PORTS_ONLY_PATTERN = {
  regex: "^(?:\\.\\./)+perimeter/(?!perimeter\\.ports$)(?!local-dev/)",
  message: "Feature code and src/http/ import only src/perimeter/perimeter.ports: inject the port.",
};

const GET_CLIENT_PATTERN = {
  regex: "(?:^|/)infra/db$|^\\./db$",
  importNames: ["getClient"],
  message: "Only a *.repository.ts reaches Mongo: add a named query to the module's repository.",
};

const MONGO_COLLECTION_PATTERN = {
  regex: "(?:^|/)infra/mongo$",
  importNames: ["mongoCollection"],
  message: "Only a *.repository.ts reaches Mongo: add a named query to the module's repository.",
};

const LANG_SYNTAX = [
  {
    selector: "MemberExpression[object.name=/^(?:req|request)$/][property.name='lang']",
    message: "Take the language as a parameter: `@Lang() lang: SupportedLang` (src/http/lang.decorator.ts).",
  },
  {
    selector: "TSAsExpression[typeAnnotation.typeName.name='SupportedLang']",
    message: "Don't cast to SupportedLang: `@Lang()` hands a handler the request's language already typed.",
  },
];

function featureBoundaryBlocks() {
  return FEATURES.flatMap((feature) =>
    [1, 2, 3, 4, 5].map((depth) => {
      const up = "\\.\\./".repeat(depth);
      const stay = [...SHARED_DIRS, feature, TESTS_BESIDE_SRC].join("|");
      return {
        name: `boundaries/feature/${feature}/depth-${depth}`,
        files: [`src/${feature}/${"*/".repeat(depth - 1)}*.ts`],
        rules: {
          "@typescript-eslint/no-restricted-imports": [
            "error",
            {
              patterns: [
                {
                  regex: `^${up}(?!(?:${stay})/)[^/]+/(?!.*\\.(?:module|service)$)`,
                  allowTypeImports: true,
                  message:
                    "Feature modules meet through DI: import another module's *.module or *.service, use `import type` for its types, or move a pure helper to src/shared/.",
                },
                PERIMETER_PORTS_ONLY_PATTERN,
              ],
            },
          ],
        },
      };
    }),
  );
}

function scopeGlobs(tail) {
  return MODULE_SCOPES.flatMap((scope) =>
    scope.endsWith("/") ? [`${scope}**/*${tail}`] : scope.endsWith(tail) ? [scope] : [],
  );
}

// no-restricted-syntax replaces rather than merges, so each kind of source file gets
// one block with every selector it needs: log, its role's own, and the clock.
function migratedSyntaxBlocks() {
  const underClockDirs = MODULE_SCOPES.filter((scope) => CLOCK_INJECT_DIRS.some((dir) => scope.startsWith(dir)));
  const elsewhere = MODULE_SCOPES.filter((scope) => !underClockDirs.includes(scope));
  const globs = (scopes, tail) =>
    scopes.flatMap((scope) => (scope.endsWith("/") ? [`${scope}**/*${tail}`] : scope.endsWith(tail) ? [scope] : []));
  const pure = [".rules.ts", ".mapper.ts", ".query.ts"];
  const blocks = [];
  for (const [scopes, injectClock] of [
    [underClockDirs, true],
    [elsewhere, false],
  ]) {
    const clock = injectClock ? CLOCK_INJECT_SYNTAX : [];
    blocks.push(
      {
        name: `migrated/syntax${injectClock ? "-clock" : ""}`,
        files: globs(scopes, ".ts"),
        ignores: ["**/*.spec.ts", ...pure.map((t) => `**/*${t}`), "**/*.controller.ts"],
        rules: { "no-restricted-syntax": ["error", ...LOG_SYNTAX, ...clock] },
      },
      {
        name: `migrated/syntax-controller${injectClock ? "-clock" : ""}`,
        files: globs(scopes, ".controller.ts"),
        ignores: ["**/*.spec.ts"],
        rules: { "no-restricted-syntax": ["error", ...LOG_SYNTAX, ...LANG_SYNTAX, ...clock] },
      },
      {
        name: `migrated/syntax-pure${injectClock ? "-clock" : ""}`,
        files: pure.flatMap((t) => globs(scopes, t)),
        ignores: ["**/*.spec.ts"],
        rules: { "no-restricted-syntax": ["error", ...LOG_SYNTAX, ...CLOCK_SYNTAX] },
      },
    );
  }
  return blocks;
}

function scopeSpecGlobs() {
  return MODULE_SCOPES.flatMap((scope) => {
    if (!scope.endsWith("/")) return [scope.replace(/\.ts$/, ".spec.ts")];
    const topLevel = /^src\/([^/]+)\/$/.exec(scope);
    return [`${scope}**/*.spec.ts`, ...(topLevel ? [`__tests__/nest/${topLevel[1]}/**/*.ts`] : [])];
  });
}

const VENDORED_SOURCES = Object.values(require("./.contracts.lock.json").contracts)
  .map((contract) => contract.path)
  .filter((p) => p.startsWith("src/") && p.endsWith(".ts"));

function migratedTypescriptBlock() {
  return {
    name: "migrated/typescript",
    files: scopeGlobs(".ts"),
    ignores: ["src/**/*.spec.ts", ...VENDORED_SOURCES],
    rules: {
      "@typescript-eslint/explicit-module-boundary-types": "error",
      "@typescript-eslint/no-non-null-assertion": "error",
    },
  };
}

const GLOSSARY_NOT = {
  "app-config": ["AppSettings", "forceUpdate"],
  building: ["buildingId", "buildingNo", "roomId", "level", "bucket", "searchData", "term", "geometryDoc"],
  bus: ["busGroupConfig", "busStop", "seqNo", "trip", "prediction"],
  health: ["isAlive", "isHealthy"],
  journey: ["trip", "itinerary", "corridor"],
  calendar: ["restDay", "holidayCache", "schoolYear"],
  meals: ["restaurant", "diningHall", "mealType"],
  map: ["festivalConfig", "layerConfig", "eventWindow", "currentFestival", "filterButton", "exclusiveGroup", "categoryStyle", "sheetBody", "isFallback"],
  miniapps: ["appRegistry", "inbox", "readBy"],
  notices: ["NoticeDto", "tabConfig", "FindResult"],
  subway: ["subwayStop", "stationLine", "bound", "prevStations", "adapter", "trainId", "badge"],
  ui: ["homeConfig", "widget", "slider", "period", "shortcut", "campusConfig", "busItem", "scrollItem"],
};

function glossaryDenylistBlocks() {
  return Object.entries(GLOSSARY_NOT).map(([module, names]) => ({
    name: `glossary/${module}`,
    files: [`src/${module}/**/*.ts`],
    rules: { "id-denylist": ["error", ...names] },
  }));
}

const jestGlobals = {
  describe: "readonly",
  it: "readonly",
  test: "readonly",
  expect: "readonly",
  beforeEach: "readonly",
  afterEach: "readonly",
  beforeAll: "readonly",
  afterAll: "readonly",
  jest: "readonly",
};

module.exports = [
  js.configs.recommended,
  {
    files: ["**/*.js", "bin/*"],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: "commonjs",
      globals: sharedGlobals,
    },
    rules: {
      "no-unused-vars": ["error", { argsIgnorePattern: "^(_|next)", caughtErrorsIgnorePattern: "^_" }],
      ...sharedRules,
    },
  },
  {
    files: ["**/*.ts"],
    languageOptions: {
      parser: tsparser,
      ecmaVersion: 2022,
      sourceType: "commonjs",
      globals: sharedGlobals,
    },
    plugins: {
      "@typescript-eslint": tseslint,
    },
    rules: {
      "no-unused-vars": "off",
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^(_|next)", caughtErrorsIgnorePattern: "^_" }],
      "no-undef": "off",
      "no-redeclare": "off",
      ...sharedRules,
      "no-shadow": "off",
      "@typescript-eslint/no-shadow": "error",
    },
  },
  {
    files: ["src/**/*.ts"],
    rules: {
      "no-console": "error",
      "no-restricted-syntax": ["error", ...LOG_SYNTAX],
    },
  },
  {
    name: "logging/lines",
    files: ["src/**/*.ts"],
    ignores: ["src/**/*.spec.ts"],
    plugins: { "src-syntax": SRC_SYNTAX_PLUGIN },
    rules: { "src-syntax/log-events": ["error", LOG_EVENT_SYNTAX], "src-syntax/log-errors": "error" },
  },
  {
    name: "readability/src",
    files: ["src/**/*.ts"],
    rules: { "no-nested-ternary": "error", "no-sequences": ["error", { allowInParentheses: false }] },
  },
  migratedTypescriptBlock(),
  ...glossaryDenylistBlocks(),
  {
    name: "boundaries/get-client",
    files: ["src/**/*.ts"],
    ignores: [
      "src/**/*.repository.ts",
      "src/**/*.spec.ts",
      "src/infra/db.ts",
      "src/infra/mongo.ts",
    ],
    rules: {
      "no-restricted-imports": [
        "error",
        { patterns: [GET_CLIENT_PATTERN, MONGO_COLLECTION_PATTERN, QUERY_IMPORT_PATTERN] },
      ],
    },
  },
  {
    name: "boundaries/repository",
    files: ["src/**/*.repository.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              regex: "\\.(?:mapper|service|controller|poller|client)$",
              message:
                "A repository returns documents: the service maps them and calls clients and other services.",
            },
          ],
        },
      ],
    },
  },
  {
    name: "boundaries/pure",
    files: ["src/**/*.rules.ts", "src/**/*.mapper.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        { patterns: [...PURE_IMPORT_PATTERNS, MONGO_PATTERN, QUERY_IMPORT_PATTERN] },
      ],
      "no-restricted-syntax": ["error", ...LOG_SYNTAX, ...CLOCK_SYNTAX],
    },
  },
  {
    name: "boundaries/query",
    files: ["src/**/*.query.ts"],
    rules: {
      "no-restricted-imports": ["error", { patterns: PURE_IMPORT_PATTERNS }],
      "no-restricted-syntax": ["error", ...LOG_SYNTAX, ...CLOCK_SYNTAX],
    },
  },
  {
    name: "boundaries/wire",
    files: ["src/**/*.wire.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              regex: "^(?!zod$)(?!.*\\.(?:wire|constants)$)",
              message:
                "A .wire file imports only zod, other .wire files and .constants: brands, transforms and refinements go in the .schema that wraps it.",
            },
          ],
        },
      ],
    },
  },
  {
    name: "boundaries/lang",
    files: ["src/**/*.controller.ts"],
    rules: {
      "no-restricted-syntax": ["error", ...LOG_SYNTAX, ...LANG_SYNTAX],
    },
  },
  ...migratedSyntaxBlocks(),
  ...featureBoundaryBlocks(),
  {
    name: "boundaries/shared",
    files: ["src/shared/**/*.ts"],
    rules: {
      "@typescript-eslint/no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              regex: `^(?:\\.\\./)+(?:${FEATURES.join("|")})/`,
              message: "src/shared/ holds pure helpers and imports no feature module.",
            },
          ],
        },
      ],
    },
  },
  {
    name: "boundaries/infra",
    files: ["src/infra/**/*.ts"],
    rules: {
      "@typescript-eslint/no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              regex: `^(?:\\.\\./)+(?:http|${FEATURES.join("|")})/`,
              message: "src/infra/ wraps the outside world and the process; it imports neither http/ nor a feature.",
            },
          ],
        },
      ],
    },
  },
  {
    name: "boundaries/perimeter-layer",
    files: ["src/perimeter/**/*.ts"],
    rules: {
      "@typescript-eslint/no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              regex: FEATURE_IMPORT,
              message: "src/perimeter/ is a shared layer and imports no feature module: move what it needs to src/shared/.",
            },
          ],
        },
      ],
    },
  },
  {
    name: "boundaries/perimeter",
    files: ["src/**/*.ts"],
    plugins: { "src-syntax": SRC_SYNTAX_PLUGIN },
    rules: { "src-syntax/perimeter-imports": ["error", { patterns: PERIMETER_IMPLEMENTATION_PATTERNS }] },
  },
  {
    name: "boundaries/http",
    files: ["src/http/**/*.ts"],
    plugins: { "src-syntax": SRC_SYNTAX_PLUGIN },
    rules: { "src-syntax/perimeter-imports": ["error", { patterns: [...PERIMETER_IMPLEMENTATION_PATTERNS, PERIMETER_PORTS_ONLY_PATTERN] }] },
  },
  {
    name: "boundaries/perimeter-implementations",
    files: ["src/perimeter/local-dev/**/*.ts"],
    ignores: ["src/**/*.spec.ts"],
    plugins: { "src-syntax": SRC_SYNTAX_PLUGIN },
    rules: {
      "src-syntax/perimeter-implementation-imports": [
        "error",
        {
          patterns: [
            {
              regex: PERIMETER_OUTSIDE_IMPORT,
              message:
                "A perimeter implementation imports only ../perimeter.ports, the src/shared/ modules eslint.config.js lists, its own folder and packages: take the rest through PerimeterDeps.",
            },
          ],
        },
      ],
    },
  },
  {
    name: "boundaries/perimeter-overlay",
    files: [`src/${COPIED_IN_OVERLAY_FOLDER}/**/*.ts`],
    ignores: ["src/**/*.spec.ts"],
    plugins: { "src-syntax": SRC_SYNTAX_PLUGIN },
    rules: {
      "no-restricted-syntax": ["error", ...LOG_SYNTAX],
      "@typescript-eslint/explicit-module-boundary-types": "error",
      "@typescript-eslint/no-non-null-assertion": "error",
      "src-syntax/generic-names": ["error", ...GENERIC_NAMES],
      "src-syntax/perimeter-implementation-imports": [
        "error",
        {
          patterns: [
            {
              regex: PERIMETER_OVERLAY_OUTSIDE_IMPORT,
              message:
                "The overlay imports only ../perimeter/perimeter.ports, the src/shared/ modules eslint.config.js lists, its own folder and packages: take the rest through PerimeterDeps.",
            },
          ],
        },
      ],
    },
  },
  {
    name: "specs/perimeter-overlay",
    files: [`src/${COPIED_IN_OVERLAY_FOLDER}/**/*.spec.ts`],
    plugins: { "src-syntax": SRC_SYNTAX_PLUGIN },
    rules: {
      "src-syntax/spec-clock": ["error", ...SPEC_CLOCK_SYNTAX],
    },
  },
  {
    name: "perimeter/calls",
    files: ["src/**/*.ts"],
    ignores: ["src/**/*.spec.ts", "src/perimeter/**", "src/private/**"],
    plugins: { "src-syntax": SRC_SYNTAX_PLUGIN },
    rules: {
      "src-syntax/perimeter-calls": [
        "error",
        {
          selector: "CallExpression[callee.name='rateLimit'], CallExpression[callee.property.name='rateLimit']",
          message: "Build a limiter only in src/perimeter/: bind its class through RateLimitPolicy.handlerFor().",
        },
        {
          selector: "CallExpression[callee.property.name='verifyIdToken']",
          message: "Verify a token only in src/perimeter/: bind RequestAuthenticationMiddleware, which asks REQUEST_AUTHENTICATOR.",
        },
        {
          selector: "CallExpression[callee.name='timingSafeEqual'], CallExpression[callee.property.name='timingSafeEqual']",
          message: "Compare a credential only in src/perimeter/: ask INTERNAL_AUTHORIZER or the push authorizer.",
        },
      ],
    },
  },
  {
    // The boundaries above read import declarations: a `require()` or an `import()` call would pass them all,
    // so non-spec src/ loads modules only through `import`.
    name: "boundaries/module-loads",
    files: ["src/**/*.ts"],
    ignores: ["src/**/*.spec.ts"],
    plugins: { "src-syntax": SRC_SYNTAX_PLUGIN },
    rules: {
      "@typescript-eslint/no-require-imports": "error",
      "src-syntax/module-loads": [
        "error",
        { selector: "ImportExpression", message: "Import the module at the top of the file: the import boundaries do not read an `import()` call." },
      ],
    },
  },
  {
    name: "firebase/no-credential",
    files: ["src/**/*.ts"],
    ignores: ["src/**/*.spec.ts"],
    plugins: { "src-syntax": SRC_SYNTAX_PLUGIN },
    rules: {
      "src-syntax/firebase-calls": [
        "error",
        {
          selector: "ImportDeclaration[source.value=/^firebase-admin\\//]:not([source.value=/^firebase-admin\\/(?:app|auth)$/])",
          message: "Import only firebase-admin/app and firebase-admin/auth: the other entry points reach services that need a credential.",
        },
        {
          selector: [
            "ImportDeclaration[source.value='firebase-admin/app'] > :matches(ImportDefaultSpecifier, ImportNamespaceSpecifier, ImportSpecifier[imported.name!='initializeApp'], ImportSpecifier[local.name!='initializeApp'])",
            "ImportDeclaration[source.value='firebase-admin/auth'] > :matches(ImportDefaultSpecifier, ImportNamespaceSpecifier, ImportSpecifier[imported.name!='getAuth'], ImportSpecifier[local.name!='getAuth'])",
          ].join(", "),
          message: "Import `{ initializeApp }` from firebase-admin/app and `{ getAuth }` from firebase-admin/auth, unrenamed: the selectors below read those names.",
        },
        {
          // firebase-admin 14 exports no root namespace, yet its types still declare initializeApp there, so
          // `admin.initializeApp(…)` type-checks and is undefined at runtime.
          selector: `ImportDeclaration[source.value=${FIREBASE_MODULE}]`,
          message: "Import from firebase-admin/app and firebase-admin/auth: the root firebase-admin has no namespace to call.",
        },
        {
          selector: `:matches(ExportNamedDeclaration, ExportAllDeclaration)[source.value=${FIREBASE_REEXPORT}]`,
          message: "Do not re-export Firebase: a use through the re-export escapes these checks.",
        },
        {
          selector: [
            "CallExpression[callee.name='initializeApp'] > ObjectExpression.arguments > :not(Property[key.name='projectId'])",
            "CallExpression[callee.name='initializeApp']:not([arguments.0.type='ObjectExpression']:matches([arguments.length=1], [arguments.length=2][arguments.1.type='Literal'][arguments.1.value=/^[a-z][a-z-]*$/]))",
          ].join(", "),
          message: "initializeApp takes `{ projectId }` alone, and at most a literal app name: the server holds no service-account credential.",
        },
        {
          selector: [
            "CallExpression[callee.property.name='verifyIdToken'][arguments.length!=1]",
            "CallExpression[callee.property.name='verifyIdToken'] > SpreadElement.arguments",
            "MemberExpression[property.name='verifyIdToken']:not(CallExpression > MemberExpression.callee)",
          ].join(", "),
          message: "Call verifyIdToken with the token alone: checkRevoked reads the user record, which needs a service-account credential.",
        },
        {
          selector: [
            "MemberExpression[object.callee.name='getAuth'][property.name!='verifyIdToken']",
            ":not(MemberExpression) > CallExpression[callee.name='getAuth']",
          ].join(", "),
          message: "Call getAuth(app).verifyIdToken() and nothing else on it: every other Auth call needs a service-account credential.",
        },
        {
          selector: [
            "Identifier[name=/^(?:getAuth|initializeApp)$/]:not(ImportSpecifier > Identifier)",
            ":not(CallExpression > Identifier.callee)",
            ":not(ExportSpecifier > Identifier.exported)",
            ":not(ExportNamedDeclaration[source] > ExportSpecifier > Identifier)",
            ":not(MemberExpression[computed=false] > Identifier.property)",
            ":not(:matches(Property, PropertyDefinition, MethodDefinition, TSPropertySignature, TSMethodSignature)[computed=false] > Identifier.key)",
          ].join(""),
          message: "Use getAuth and initializeApp only as calls: a value read, an alias, an argument or an export escapes these checks.",
        },
      ],
    },
  },
  {
    name: "boundaries/import-paths",
    files: ["src/**/*.ts"],
    plugins: { "src-syntax": SRC_SYNTAX_PLUGIN },
    rules: {
      "src-syntax/import-paths": [
        "error",
        {
          patterns: [
            {
              regex: "(?:^|/)[^./][^/]*/\\.\\.(?:/|$)",
              message: "Write the import path without a `..` after a folder name: the boundaries read the path as written.",
            },
          ],
        },
      ],
    },
  },
  {
    name: "boundaries/test-imports",
    files: ["src/**/*.ts"],
    ignores: ["src/**/*.spec.ts"],
    plugins: { "src-syntax": SRC_SYNTAX_PLUGIN },
    rules: {
      "src-syntax/test-imports": [
        "error",
        {
          patterns: [
            {
              regex: "^(?:\\.\\./)+__tests__(?:/|$)",
              message: "Only a spec imports from __tests__: runtime code never depends on the test tree.",
            },
          ],
        },
      ],
    },
  },
  {
    name: "boundaries/cli",
    files: ["src/**/*.ts"],
    plugins: { "src-syntax": SRC_SYNTAX_PLUGIN },
    rules: {
      "src-syntax/cli-imports": [
        "error",
        { patterns: [{ regex: "^(?:\\.\\./)+cli(?:/|$)", message: "The data CLI is not in the production image: the server never imports from cli/." }] },
      ],
    },
  },
  {
    name: "cli/imports",
    files: ["cli/**/*.ts"],
    ignores: ["cli/**/*.spec.ts"],
    plugins: { "src-syntax": SRC_SYNTAX_PLUGIN },
    rules: {
      "src-syntax/cli-imports": [
        "error",
        {
          patterns: [
            {
              regex: CLI_SRC_IMPORT,
              message: "The data CLI takes only schemas, rules, mappers, constants, utils and types from the server: a service or the config would start the server's own setup.",
            },
            { regex: "^(?:\\.\\./)+(?:scripts|__tests__)(?:/|$)", message: "The data CLI runs from a released copy that holds only cli/ and src/." },
          ],
        },
      ],
    },
  },
  {
    name: "cli/module-loads",
    files: ["cli/**/*.ts"],
    ignores: ["cli/**/*.spec.ts", CLI_LOADER],
    plugins: { "src-syntax": SRC_SYNTAX_PLUGIN },
    rules: {
      "@typescript-eslint/no-require-imports": "error",
      "src-syntax/module-loads": ["error", { selector: "ImportExpression", message: "Import the module at the top of the file: the import rule does not read an `import()` call." }],
    },
  },
  {
    name: "cli/printing",
    files: ["cli/**/*.ts"],
    ignores: ["cli/**/*.spec.ts", CLI_PRINTER],
    rules: {
      "no-console": "error",
      "no-restricted-syntax": [
        "error",
        { selector: "MemberExpression[object.name='process'][property.name=/^(?:stdout|stderr|exit|exitCode|abort)$/]", message: PRINT_MESSAGE },
        { selector: "MemberExpression[object.type='ThisExpression'][property.name=/^(?:log|logJson|logToStderr|warn|error|exit)$/]", message: PRINT_MESSAGE },
        { selector: "ImportDeclaration[source.value=/^(?:node:)?process$/]", message: PRINT_MESSAGE },
        { selector: "ImportDeclaration[source.value='@oclif/core'] > ImportSpecifier[imported.name=/^(?:ux|handle|execute|flush)$/]", message: PRINT_MESSAGE },
      ],
    },
  },
  {
    name: "zod/issue-path",
    files: ["src/**/*.ts"],
    ignores: ["src/**/*.spec.ts"],
    plugins: { "src-syntax": SRC_SYNTAX_PLUGIN },
    rules: { "src-syntax/zod-issues": ["error", ...ADD_ISSUE_SYNTAX, ...OBJECT_REFINE_SYNTAX] },
  },
  {
    name: "schemas/no-double-cast",
    files: ["src/**/*.schema.ts"],
    ignores: ["src/**/*.spec.ts"],
    plugins: { "src-syntax": SRC_SYNTAX_PLUGIN },
    rules: { "src-syntax/schema-casts": ["error", ...DOUBLE_CAST_SYNTAX] },
  },
  {
    name: "boundaries/pure-schema",
    files: ["src/**/*.rules.ts", "src/**/*.mapper.ts"],
    plugins: { "src-syntax": SRC_SYNTAX_PLUGIN },
    rules: { "src-syntax/schema-imports": ["error", ...SCHEMA_IMPORT_SYNTAX] },
  },
  {
    name: "naming/generic-names",
    files: scopeGlobs(".ts"),
    ignores: ["src/**/*.spec.ts"],
    plugins: { "src-syntax": SRC_SYNTAX_PLUGIN },
    rules: { "src-syntax/generic-names": ["error", ...GENERIC_NAMES] },
  },
  {
    name: "naming/miniapp-spelling",
    files: ["src/**/*.ts"],
    rules: { "id-match": ["error", "^(?!.*[mM]iniapp[A-Z]).*$", { properties: true, classFields: true }] },
  },
  {
    name: "specs/fixed-clock",
    files: scopeSpecGlobs(),
    plugins: { "src-syntax": SRC_SYNTAX_PLUGIN },
    rules: { "src-syntax/spec-clock": ["error", ...SPEC_CLOCK_SYNTAX] },
  },
  {
    name: "boundaries/literals",
    files: ["src/**/*.ts"],
    ignores: ["src/**/*.spec.ts", "src/**/*.constants.ts"],
    plugins: { "src-syntax": SRC_SYNTAX_PLUGIN },
    rules: { "src-syntax/literals": ["error", ...LITERAL_SYNTAX] },
  },
  {
    name: "time/forms",
    files: ["src/**/*.ts", "cli/**/*.ts"],
    ignores: ["src/**/*.spec.ts", "cli/**/*.spec.ts", "src/shared/**", ...VENDORED_SOURCES, ...TIME_FORM_EXEMPTIONS],
    plugins: { "src-syntax": SRC_SYNTAX_PLUGIN },
    rules: {
      "src-syntax/time-forms": ["error", ...TIME_FORM_SYNTAX],
      "src-syntax/time-imports": ["error", { patterns: TIME_IMPORT_PATTERNS }],
    },
  },
  {
    files: ["__tests__/**/*.{js,ts}"],
    languageOptions: {
      globals: jestGlobals,
    },
  },
  {
    ignores: [
      "node_modules/",
      "coverage/",
      "dist/",
      ".claude/worktrees/",
      ".data/",
      "swagger/swagger-output.json",
      "src/**/*.generated.ts",
    ],
  },
];
