import { fromMarkdown } from "mdast-util-from-markdown";
import type { PhrasingContent, RootContent } from "mdast";

/** Parsed subset of Markdown (ADR 0005). Never contains raw HTML. */
export type RichNode =
  | { type: "text"; value: string }
  | { type: "strong"; children: RichNode[] }
  | { type: "emphasis"; children: RichNode[] }
  | { type: "code"; value: string }
  | { type: "link"; href: string; children: RichNode[] }
  | { type: "break" }
  | { type: "list"; ordered: boolean; items: RichNode[][] }
  | { type: "paragraph"; children: RichNode[] };

export type RichMode = "inline" | "block";

export type RichTextProblem = {
  code: "rich_text_unsupported" | "link_scheme_not_allowed";
  detail: string;
};

const ALLOWED_PROTOCOLS = new Set(["https:", "mailto:"]);
const TABLE_DELIMITER = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)+\|?\s*$/m;

function protocolOf(href: string): string | undefined {
  try {
    return new URL(href).protocol;
  } catch {
    return undefined;
  }
}

function convert(md: string, mode: RichMode, problems: RichTextProblem[]): RichNode[] {
  const unsupported = (detail: string) => problems.push({ code: "rich_text_unsupported", detail });
  const source = (n: { position?: { start: { offset?: number }; end: { offset?: number } } }) =>
    md.slice(n.position?.start.offset ?? 0, n.position?.end.offset ?? 0);
  const literal = (n: Parameters<typeof source>[0]): RichNode => ({
    type: "text",
    value: source(n),
  });

  const inline = (nodes: PhrasingContent[]): RichNode[] =>
    nodes.map((n): RichNode => {
      switch (n.type) {
        case "text":
          return { type: "text", value: n.value };
        case "strong":
        case "emphasis":
          return { type: n.type, children: inline(n.children) };
        case "inlineCode":
          return { type: "code", value: n.value };
        case "break":
          return mode === "block" ? { type: "break" } : { type: "text", value: " " };
        case "link": {
          const protocol = protocolOf(n.url);
          if (protocol && ALLOWED_PROTOCOLS.has(protocol)) {
            return { type: "link", href: n.url, children: inline(n.children) };
          }
          problems.push({
            code: "link_scheme_not_allowed",
            detail: protocol ?? "relative_or_invalid",
          });
          return literal(n);
        }
        case "html":
          unsupported("html");
          return literal(n);
        case "image":
        case "imageReference":
          unsupported("image");
          return literal(n);
        default:
          unsupported(n.type);
          return literal(n);
      }
    });

  const paragraph = (
    n: Extract<RootContent, { type: "paragraph" }>,
  ): Extract<RichNode, { type: "paragraph" }> => {
    if (TABLE_DELIMITER.test(source(n))) unsupported("table");
    return { type: "paragraph", children: inline(n.children) };
  };

  const block = (n: RootContent): RichNode[] => {
    switch (n.type) {
      case "paragraph":
        return [paragraph(n)];
      case "list": {
        if (mode === "inline") {
          unsupported("list_in_inline");
          return [literal(n)];
        }
        const items = n.children.map((item) =>
          item.children.flatMap((c): RichNode[] =>
            c.type === "paragraph" ? paragraph(c).children : block(c),
          ),
        );
        return [{ type: "list", ordered: n.ordered === true, items }];
      }
      case "heading":
        unsupported("heading");
        return [literal(n)];
      case "html":
        unsupported("html");
        return [literal(n)];
      case "blockquote":
        unsupported("blockquote");
        return [literal(n)];
      case "code":
        unsupported("code_block");
        return [literal(n)];
      case "thematicBreak":
        unsupported("thematic_break");
        return [literal(n)];
      default:
        unsupported(n.type);
        return [literal(n)];
    }
  };

  const blocks = fromMarkdown(md).children.flatMap(block);
  if (mode === "block") return blocks;
  // Inline mode: flatten paragraphs into one run; refused blocks stay literal text.
  return blocks.flatMap((b, i): RichNode[] => {
    const sep: RichNode[] = i > 0 ? [{ type: "text", value: " " }] : [];
    return [...sep, ...(b.type === "paragraph" ? b.children : [b])];
  });
}

/** Parse the allowed Markdown subset. Never throws; refused constructs come back as literal text. */
export function parseRichText(md: string, mode: RichMode): RichNode[] {
  return convert(md, mode, []);
}

/** List every construct parseRichText would refuse. */
export function richTextProblems(md: string, mode: RichMode): RichTextProblem[] {
  const problems: RichTextProblem[] = [];
  convert(md, mode, problems);
  return problems;
}

function plain(nodes: RichNode[], sep: string): string {
  return nodes
    .map((n): string => {
      switch (n.type) {
        case "text":
        case "code":
          return n.value;
        case "break":
          return "\n";
        case "list":
          return n.items.map((i) => plain(i, "")).join("\n");
        default:
          return plain(n.children, "");
      }
    })
    .join(sep);
}

/** Plain text with no markup, for exports, tab titles and search. */
export function stripRichText(md: string): string {
  return plain(parseRichText(md, "block"), "\n");
}
