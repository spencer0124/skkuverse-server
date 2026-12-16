/**
 * A notices `v2` flow reaches another flow of the module only through its `.module` and `.service` and the stored
 * shapes of its `.document` and `.types`: never a wire, controller, mapper, schema, rules, query or constants file of
 * the list, detail, tabs, attachment or dispatch flows, so each flow can change its own wire without touching a `v2`
 * file. A `v2` file may import the notices root and its own folder. A spec may also name another flow's `.repository`,
 * to put a fake under the service it builds.
 */
import path from "path";
import { importsOf, parseSource, resolveRelative } from "../helpers/architecture/ast";
import { filesUnder, readSource } from "../helpers/architecture/tree";

const V2_ROOT = "src/notices/v2/";
const SHARED_FLOWS = ["blocks", "schedule"];
const ALLOWED_ROLES = new Set(["module", "service", "document", "types"]);
const SPEC_ROLES = new Set([...ALLOWED_ROLES, "repository"]);

const roleOf = (target: string): string => path.posix.basename(target).split(".").at(-1) ?? "";

/** `<importer> → <target>` for each import of a `v2` file that reaches another flow past its door. */
export function noticesV2ImportViolations(file: string, source: string): string[] {
  const out = importsOf(parseSource(file, source)).flatMap(({ specifier }) => {
    const target = resolveRelative(file, specifier);
    if (target === undefined || target.startsWith(V2_ROOT)) return [];
    const flow = /^src\/notices\/([^/]+)\//.exec(target)?.[1];
    if (flow === undefined || SHARED_FLOWS.includes(flow) || flow === "v2") return [];
    const allowed = file.endsWith(".spec.ts") ? SPEC_ROLES : ALLOWED_ROLES;
    return allowed.has(roleOf(target)) ? [] : [`${file} → ${target}`];
  });
  return [...new Set(out)];
}

describe("notices v2 import rule applies as specified", () => {
  const file = "src/notices/v2/list/notices-v2-list.service.ts";

  it("lets a v2 file import the root, its own folder, the shared flows and another flow's module, service and stored shapes", () => {
    // Arrange
    const source = [
      'import { NoticesListService } from "../../list/notices-list.service";',
      'import type { NoticeListRow } from "../../list/notices-list.document";',
      'import type { NoticePage } from "../../list/notices-list.types";',
      'import { NoticesDetailModule } from "../../detail/notices-detail.module";',
      'import { toSourceIds } from "../../notices.rules";',
      'import { noticeBrief } from "../../notices.wire";',
      'import { NoticesBlocksService } from "../../blocks/notices-blocks.service";',
      'import { toListV2 } from "./notices-v2-list.mapper";',
      'import { NoticesV2Module } from "../notices-v2.module";',
      'import { NoticesRateLimitMiddleware } from "../../../http/notices-rate-limit.middleware";',
    ].join("\n");

    // Act & Assert
    expect(noticesV2ImportViolations(file, source)).toEqual([]);
  });

  it("lets a spec name another flow's repository, and no source file", () => {
    // Arrange
    const source = 'import type { NoticesListRepository } from "../../list/notices-list.repository";';

    // Act & Assert
    expect(noticesV2ImportViolations("src/notices/v2/list/notices-v2-list.service.spec.ts", source)).toEqual([]);
    expect(noticesV2ImportViolations(file, source)).toEqual([`${file} → src/notices/list/notices-list.repository`]);
  });

  it.each([
    ["another flow's wire", 'import type { NoticeTabs } from "../../tabs/notices-tabs.wire";', "src/notices/tabs/notices-tabs.wire"],
    ["another flow's mapper", 'import { toNextPage } from "../../list/notices-list.mapper";', "src/notices/list/notices-list.mapper"],
    ["another flow's controller", 'import { NoticesTabsController } from "../../tabs/notices-tabs.controller";', "src/notices/tabs/notices-tabs.controller"],
    ["another flow's rules file", 'import { selectShownRows } from "../../list/notices-list.rules";', "src/notices/list/notices-list.rules"],
    ["another flow's query file", 'import { LIST_PROJECTION } from "../../list/notices-list.query";', "src/notices/list/notices-list.query"],
  ])("rejects %s", (_case, source, target) => {
    // Act & Assert
    expect(noticesV2ImportViolations(file, source)).toEqual([`${file} → ${target}`]);
  });
});

describe("src/notices/v2/", () => {
  it("imports no wire, controller, mapper, schema, rules, query or constants file of another flow", () => {
    // Arrange
    const files = filesUnder("src/notices/v2").filter((f) => f.endsWith(".ts"));

    // Act
    const violations = files.flatMap((f) => noticesV2ImportViolations(f, readSource(f)));

    // Assert
    expect(files.length).toBeGreaterThan(0);
    expect(violations).toEqual([]);
  });
});
