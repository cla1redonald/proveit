import { Fragment } from "react";

const TOKEN = /\*\*([^*]+)\*\*|\[([^[\]]{1,300})\]\((https?:\/\/(?:[^\s()]|\([^\s()]*\))+)\)|(https?:\/\/[^\s)\]]+)/g;

function link(href: string, label: string, key: number) {
  return (
    <a key={key} href={href} target="_blank" rel="noopener noreferrer nofollow" className="underline underline-offset-2 break-words">
      {label}
    </a>
  );
}

/** One line of Claude's text, with its **bold**, [links](https://…) and bare addresses shown properly. */
export default function InlineText({ text }: { text: string }) {
  const parts: React.ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(TOKEN)) {
    parts.push(<Fragment key={`t${m.index}`}>{text.slice(last, m.index)}</Fragment>);
    last = m.index + m[0].length;
    if (m[1]) parts.push(<strong key={m.index}><InlineText text={m[1]} /></strong>);
    else if (m[3]) parts.push(link(m[3], m[2], m.index));
    else {
      const url = m[4].replace(/[.,;:]+$/, ""); // punctuation after an address is not part of it
      last -= m[4].length - url.length;
      parts.push(link(url, url.replace(/^https?:\/\/(www\.)?/, ""), m.index));
    }
  }
  return <>{parts}{text.slice(last)}</>;
}
