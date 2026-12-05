// Draws parsed Markdown (markdown.js) as React elements. Text is always text: nothing is used as HTML.
import { parseBlocks, parseInline } from "./markdown.js";

export function Inline({ text }) {
  return <>{parseInline(text).map((node, i) => <InlineNode key={i} node={node} />)}</>;
}

function InlineNode({ node }) {
  const kids = () => node.children.map((child, i) => <InlineNode key={i} node={child} />);
  switch (node.type) {
    case "code": return <code>{node.text}</code>;
    case "strong": return <strong>{kids()}</strong>;
    case "em": return <em>{kids()}</em>;
    case "link": return <a href={node.href} target="_blank" rel="noopener noreferrer">{kids()}</a>;
    default: return node.text;
  }
}

export function CodeBlock({ text, language }) {
  return <pre className="code"><code data-language={language || undefined}>{text}</code></pre>;
}

function List({ block }) {
  const Tag = block.ordered ? "ol" : "ul";
  return (
    <Tag className="md-list" start={block.ordered && block.start !== 1 ? block.start : undefined}>
      {block.items.map((item, i) => (
        <li key={i} style={item.depth ? { marginLeft: `${item.depth * 1.4}em` } : undefined}
            className={item.depth ? (item.ordered ? "nested ordered" : "nested") : undefined}>
          <Inline text={item.text} />
        </li>
      ))}
    </Tag>
  );
}

function Block({ block }) {
  switch (block.type) {
    case "heading": {
      const Tag = `h${Math.min(6, block.level + 1)}`;          // the page's own h1 stays the only h1
      return <Tag className="md-heading"><Inline text={block.text} /></Tag>;
    }
    case "code": return <CodeBlock text={block.text} language={block.lang} />;
    case "list": return <List block={block} />;
    case "table":
      return (
        <div className="md-table">
          <table>
            <thead><tr>{block.header.map((c, i) => <th key={i}><Inline text={c} /></th>)}</tr></thead>
            <tbody>{block.rows.map((row, r) => (
              <tr key={r}>{row.map((c, i) => <td key={i}><Inline text={c} /></td>)}</tr>
            ))}</tbody>
          </table>
        </div>
      );
    case "quote": return <blockquote>{block.blocks.map((b, i) => <Block key={i} block={b} />)}</blockquote>;
    case "rule": return <hr />;
    default: return <p><Inline text={block.text} /></p>;
  }
}

export default function Markdown({ text }) {
  return <div className="md">{parseBlocks(text).map((block, i) => <Block key={i} block={block} />)}</div>;
}
