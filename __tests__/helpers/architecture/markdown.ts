export interface Heading {
  level: number;
  text: string;
  line: number;
}

const FENCE_OPEN = /^ {0,3}(`{3,}|~{3,})/;
const HEADING = /^ {0,3}(#{1,6})\s+(.*?)(?:\s+#+)?\s*$/;

export function parseDoc(text: string): { headings: Heading[] } {
  const raw = (text.endsWith("\n") ? text.slice(0, -1) : text).split("\n");
  const headings: Heading[] = [];
  let start = 0;
  if (raw[0] === "---") {
    const end = raw.indexOf("---", 1);
    if (end > 0) start = end + 1;
  }
  let fence: string | undefined;
  let inComment = false;
  for (let i = start; i < raw.length; i++) {
    const textLine = raw[i]!;
    if (fence) {
      const closing = new RegExp(`^ {0,3}${fence[0]}{${fence.length},}\\s*$`);
      if (closing.test(textLine)) fence = undefined;
      continue;
    }
    if (inComment || textLine.trimStart().startsWith("<!--")) {
      const close = textLine.indexOf("-->", inComment ? 0 : textLine.indexOf("<!--") + 4);
      inComment = close < 0;
      continue;
    }
    const open = FENCE_OPEN.exec(textLine);
    if (open) {
      fence = open[1]!;
      continue;
    }
    const heading = HEADING.exec(textLine);
    if (heading) headings.push({ level: heading[1]!.length, text: heading[2]!, line: i + 1 });
  }
  return { headings };
}
