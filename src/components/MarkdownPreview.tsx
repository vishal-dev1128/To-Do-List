import React from 'react';
import { Check } from 'lucide-react';

interface MarkdownPreviewProps {
  source: string;
  onToggleCheckbox?: (lineIndex: number) => void;
}

function isSafeHttpUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

function renderInline(text: string, keyPrefix: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  // Matches: [label](url), `code`, **bold**, ~~strike~~, *italic*
  const pattern =
    /(\[[^\]]+\]\([^)]+\)|`[^`]+`|\*\*[^*]+\*\*|~~[^~]+~~|\*[^*\n]+\*)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let part = 0;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    const k = `${keyPrefix}-${part++}`;

    if (token.startsWith('[')) {
      const linkMatch = token.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
      if (linkMatch && isSafeHttpUrl(linkMatch[2].trim())) {
        nodes.push(
          <a
            key={k}
            href={linkMatch[2].trim()}
            target="_blank"
            rel="noopener noreferrer"
            className="underline underline-offset-2 opacity-90 hover:opacity-100"
            style={{ color: 'var(--accent)' }}
          >
            {linkMatch[1]}
          </a>
        );
      } else {
        nodes.push(token);
      }
    } else if (token.startsWith('`')) {
      nodes.push(
        <code
          key={k}
          className="px-1.5 py-0.5 rounded font-mono-num text-[0.85em] border"
          style={{
            backgroundColor: 'var(--bg-glass)',
            borderColor: 'var(--border-glass)',
            color: 'var(--text-primary)',
          }}
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith('**')) {
      nodes.push(
        <strong key={k} className="font-semibold" style={{ color: 'var(--text-primary)' }}>
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('~~')) {
      nodes.push(
        <del key={k} className="opacity-55">
          {token.slice(2, -2)}
        </del>
      );
    } else if (token.startsWith('*')) {
      nodes.push(
        <em key={k} className="italic">
          {token.slice(1, -1)}
        </em>
      );
    }
    lastIndex = pattern.lastIndex;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }
  return nodes;
}

export const MarkdownPreview: React.FC<MarkdownPreviewProps> = ({
  source,
  onToggleCheckbox,
}) => {
  if (!source.trim()) {
    return (
      <p className="text-xs italic py-2" style={{ color: 'var(--text-muted)' }}>
        Nothing to preview yet. Supports headings, **bold**, *italic*, `code`, links, and - [ ] checklists.
      </p>
    );
  }

  const lines = source.split('\n');
  const elements: React.ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Fenced code block
    if (line.trim().startsWith('```')) {
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      elements.push(
        <pre
          key={`code-${i}`}
          className="p-2.5 rounded-xl border text-xs font-mono-num overflow-x-auto"
          style={{
            backgroundColor: 'var(--bg-glass)',
            borderColor: 'var(--border-glass)',
            color: 'var(--text-primary)',
          }}
        >
          <code>{codeLines.join('\n')}</code>
        </pre>
      );
      i++;
      continue;
    }

    // Horizontal rule
    if (/^\s*([-*_]){3,}\s*$/.test(line)) {
      elements.push(
        <hr key={`hr-${i}`} className="my-2 border-t" style={{ borderColor: 'var(--border-glass)' }} />
      );
      i++;
      continue;
    }

    // Heading
    const headingMatch = line.match(/^(#{1,3})\s+(.*)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const cls =
        level === 1
          ? 'text-base font-display font-bold mt-1'
          : level === 2
          ? 'text-sm font-display font-semibold mt-1'
          : 'text-xs font-semibold uppercase tracking-wide mt-1';
      elements.push(
        <p key={`h-${i}`} className={cls} style={{ color: 'var(--text-primary)' }}>
          {renderInline(headingMatch[2], `h-${i}`)}
        </p>
      );
      i++;
      continue;
    }

    // Blockquote
    if (line.startsWith('>')) {
      elements.push(
        <blockquote
          key={`bq-${i}`}
          className="pl-3 border-l-2 text-xs italic"
          style={{ borderColor: 'var(--border-glass-strong)', color: 'var(--text-secondary)' }}
        >
          {renderInline(line.replace(/^>\s?/, ''), `bq-${i}`)}
        </blockquote>
      );
      i++;
      continue;
    }

    // Interactive Task Checkbox (- [ ] / - [x])
    const checkMatch = line.match(/^\s*[-*]\s+\[([ xX])\]\s+(.*)$/);
    if (checkMatch) {
      const lineIdx = i;
      const checked = checkMatch[1].toLowerCase() === 'x';
      elements.push(
        <button
          key={`chk-${i}`}
          type="button"
          onClick={() => onToggleCheckbox?.(lineIdx)}
          className="w-full flex items-start gap-2 text-left text-xs leading-relaxed py-0.5 hover:opacity-90"
        >
          <span
            className="mt-0.5 w-3.5 h-3.5 rounded border flex items-center justify-center shrink-0 transition-colors"
            style={{
              backgroundColor: checked ? 'var(--accent)' : 'transparent',
              borderColor: checked ? 'var(--accent)' : 'var(--border-glass-strong)',
              color: 'var(--accent-contrast)',
            }}
          >
            {checked && <Check className="w-2.5 h-2.5" strokeWidth={3} />}
          </span>
          <span
            className={checked ? 'line-through opacity-55' : ''}
            style={{ color: 'var(--text-primary)' }}
          >
            {renderInline(checkMatch[2], `chk-${i}`)}
          </span>
        </button>
      );
      i++;
      continue;
    }

    // Unordered bullet
    const ulMatch = line.match(/^\s*[-*]\s+(.*)$/);
    if (ulMatch) {
      elements.push(
        <div key={`ul-${i}`} className="flex items-start gap-2 text-xs leading-relaxed pl-1">
          <span className="mt-1.5 w-1 h-1 rounded-full shrink-0" style={{ backgroundColor: 'var(--text-muted)' }} />
          <span style={{ color: 'var(--text-secondary)' }}>
            {renderInline(ulMatch[1], `ul-${i}`)}
          </span>
        </div>
      );
      i++;
      continue;
    }

    // Ordered list
    const olMatch = line.match(/^\s*(\d+)\.\s+(.*)$/);
    if (olMatch) {
      elements.push(
        <div key={`ol-${i}`} className="flex items-start gap-2 text-xs leading-relaxed pl-1">
          <span className="font-mono-num shrink-0 opacity-65" style={{ color: 'var(--text-muted)' }}>
            {olMatch[1]}.
          </span>
          <span style={{ color: 'var(--text-secondary)' }}>
            {renderInline(olMatch[2], `ol-${i}`)}
          </span>
        </div>
      );
      i++;
      continue;
    }

    // Blank line
    if (!line.trim()) {
      elements.push(<div key={`sp-${i}`} className="h-1.5" />);
      i++;
      continue;
    }

    // Paragraph
    elements.push(
      <p key={`p-${i}`} className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
        {renderInline(line, `p-${i}`)}
      </p>
    );
    i++;
  }

  return <div className="space-y-1 break-words">{elements}</div>;
};
