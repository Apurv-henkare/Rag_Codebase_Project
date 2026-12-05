// A small Markdown reader for the assistant's answers (what Streamlit's st.markdown used to draw).
// It returns plain data; Markdown.jsx turns it into React elements, so no answer text is ever used as HTML.
//
// Blocks: ``` code fences, # headings, - / 1. lists (with nesting), | tables |, > quotes, --- rules, paragraphs.
// Inline: `code`, **bold**, *italic*, [text](https://link).

const FENCE = /^\s*(`{3,}|~{3,})\s*([\w+#.-]*)/;
const HEADING = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/;
const RULE = /^\s{0,3}([-*_])(\s*\1){2,}\s*$/;
const ITEM = /^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/;
const QUOTE = /^\s{0,3}>\s?(.*)$/;
const TABLE_LINE = /^\s*\|?\s*:?-{1,}:?\s*(\|\s*:?-{1,}:?\s*)+\|?\s*$/;

function cells(line) {
  let s = line.trim();
  if (s.startsWith("|")) s = s.slice(1);
  if (s.endsWith("|") && !s.endsWith("\\|")) s = s.slice(0, -1);
  return s.split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, "|"));
}

function startsBlock(line, next) {
  return FENCE.test(line) || HEADING.test(line) || RULE.test(line) || ITEM.test(line) || QUOTE.test(line)
    || (line.includes("|") && next !== undefined && TABLE_LINE.test(next));
}

export function parseBlocks(text) {
  const lines = String(text ?? "").replace(/\r\n?/g, "\n").split("\n");
  const blocks = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }

    const fence = line.match(FENCE);
    if (fence) {
      const close = new RegExp("^\\s*" + fence[1][0] + "{" + fence[1].length + ",}\\s*$");
      const body = [];
      i++;
      while (i < lines.length && !close.test(lines[i])) body.push(lines[i++]);
      i++;                                                       // the closing fence (or the end)
      blocks.push({ type: "code", lang: fence[2].toLowerCase(), text: body.join("\n") });
      continue;
    }
    const heading = line.match(HEADING);
    if (heading) {
      blocks.push({ type: "heading", level: heading[1].length, text: heading[2] });
      i++;
      continue;
    }
    if (RULE.test(line)) { blocks.push({ type: "rule" }); i++; continue; }

    if (line.includes("|") && i + 1 < lines.length && TABLE_LINE.test(lines[i + 1])) {
      const header = cells(line);
      const rows = [];
      i += 2;
      while (i < lines.length && lines[i].trim() && lines[i].includes("|")) rows.push(cells(lines[i++]));
      blocks.push({ type: "table", header, rows });
      continue;
    }
    if (ITEM.test(line)) {
      const first = line.match(ITEM);
      const ordered = /\d/.test(first[2]);
      const items = [];
      const base = first[1].length;
      while (i < lines.length) {
        const m = lines[i].match(ITEM);
        if (m) {
          items.push({ depth: Math.max(0, Math.floor((m[1].length - base) / 2)), text: m[3],
                       ordered: /\d/.test(m[2]), number: /\d/.test(m[2]) ? parseInt(m[2], 10) : null });
          i++;
        } else if (lines[i].trim() && /^\s+/.test(lines[i]) && items.length) {
          items[items.length - 1].text += " " + lines[i].trim();   // a wrapped item
          i++;
        } else if (!lines[i].trim() && i + 1 < lines.length && ITEM.test(lines[i + 1])) {
          i++;                                                   // a blank line between items
        } else {
          break;
        }
      }
      blocks.push({ type: "list", ordered, start: items[0].number ?? 1, items });
      continue;
    }
    if (QUOTE.test(line)) {
      const body = [];
      while (i < lines.length && QUOTE.test(lines[i])) body.push(lines[i++].match(QUOTE)[1]);
      blocks.push({ type: "quote", blocks: parseBlocks(body.join("\n")) });
      continue;
    }
    const para = [line.trim()];
    i++;
    while (i < lines.length && lines[i].trim() && !startsBlock(lines[i], lines[i + 1])) para.push(lines[i++].trim());
    blocks.push({ type: "paragraph", text: para.join(" ") });
  }
  return blocks;
}

// `code` | **bold** | *italic* (not "a * b") | [text](http link)
const INLINE = /(`+)([\s\S]*?[^`])\1(?!`)|\*\*(?=\S)([\s\S]*?\S)\*\*|\*(?=[^\s*])([^*]*?[^\s*])\*|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g;

export function parseInline(text) {
  const out = [];
  const s = String(text ?? "");
  const inline = new RegExp(INLINE.source, "g");    // its own copy: the nested calls below must not move ours
  let last = 0;
  for (let m = inline.exec(s); m; m = inline.exec(s)) {
    if (m.index > last) out.push({ type: "text", text: s.slice(last, m.index) });
    if (m[1]) out.push({ type: "code", text: m[2].replace(/^ (.*) $/, "$1") });
    else if (m[3] !== undefined) out.push({ type: "strong", children: parseInline(m[3]) });
    else if (m[4] !== undefined) out.push({ type: "em", children: parseInline(m[4]) });
    else out.push({ type: "link", href: m[6], children: parseInline(m[5]) });
    last = inline.lastIndex;
  }
  if (last < s.length) out.push({ type: "text", text: s.slice(last) });
  return out;
}
