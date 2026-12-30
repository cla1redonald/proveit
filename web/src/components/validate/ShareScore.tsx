"use client";

import { useId, useState } from "react";
import { captureEvent } from "@/lib/posthog";
import {
  CARD_SIZE,
  SITE_URL,
  cardAlt,
  readShareDetails,
  scoreSummary,
  shareQuery,
  tidyName,
  type ShareDetails,
} from "@/lib/share";
import type { ConfidenceScores } from "@/types";

const ACTION =
  "outline-btn inline-flex items-center justify-center px-[var(--space-6)] py-[var(--space-3)] rounded-[var(--radius-md)] font-sans text-sm font-medium uppercase tracking-[0.08em] border";

type Method = "linkedin" | "x" | "copy" | "download";

function captureShare(method: Method) {
  captureEvent("score_shared", { method });
}

/** Null unless all three scores are valid. */
function shareableScores({
  desirability: d,
  viability: v,
  feasibility: f,
}: ConfidenceScores): ShareDetails | null {
  // Scores arrive from Claude unchecked, so a "7" in text is not a score.
  if (![d, v, f].every((score) => typeof score === "number")) return null;
  return readShareDetails({ d: String(d), v: String(v), f: String(f) });
}

/** The card and the four ways to share it. Closing it forgets the name. */
function SharePanel({ id, scores }: { id: string; scores: ShareDetails }) {
  const [name, setName] = useState("");
  const [cardName, setCardName] = useState("");
  const [copiedLink, setCopiedLink] = useState<string | null>(null);
  const [copyFailed, setCopyFailed] = useState(false);

  const details = { ...scores, name: tidyName(name) };
  const link = `${SITE_URL}/share?${shareQuery(details)}`;
  const card = { ...scores, name: cardName };

  const subject = details.name || "my product idea";
  const linkedInHref = `https://www.linkedin.com/sharing/share-offsite/?${new URLSearchParams({ url: link })}`;
  const xHref = `https://x.com/intent/tweet?${new URLSearchParams({
    url: link,
    text: `I ran ${subject} through ProveIt: ${scoreSummary(details)}.`,
  })}`;

  const copyLink = async () => {
    try {
      // Throws too when the browser has no clipboard
      await navigator.clipboard.writeText(link);
    } catch {
      setCopyFailed(true);
      return;
    }
    setCopyFailed(false);
    setCopiedLink(link);
    captureShare("copy");
  };

  return (
    // ph-no-capture: everything in here can carry the idea's name.
    <div
      id={id}
      className="ph-no-capture w-full flex flex-col gap-[var(--space-4)] rounded-[var(--radius-lg)] border p-[var(--space-4)]"
      style={{
        backgroundColor: "var(--bg-surface)",
        borderColor: "var(--border-default)",
      }}
    >
      <div className="flex flex-col gap-[var(--space-2)]">
        <label
          htmlFor={`${id}-name`}
          className="font-sans text-sm"
          style={{ color: "var(--text-primary)" }}
        >
          Idea name (optional)
        </label>
        {/* No maxLength: the name is tidied before it is cut. */}
        <input
          id={`${id}-name`}
          type="text"
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            setCopiedLink(null);
          }}
          onBlur={() => setCardName(details.name)}
          autoComplete="off"
          className="w-full rounded-[var(--radius-md)] border font-sans"
          style={{
            backgroundColor: "var(--bg-base)",
            borderColor: "var(--border-default)",
            color: "var(--text-primary)",
            fontSize: "var(--text-base)",
            padding: "var(--space-2) var(--space-3)",
          }}
          aria-describedby={`${id}-hint`}
        />
        <p
          id={`${id}-hint`}
          className="font-sans text-xs"
          style={{ color: "var(--text-muted)" }}
        >
          Shown on the card, without emoji. Anyone with the link can see it.
        </p>
      </div>

      {/* next/image refuses a local address with a query string. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={`/api/share-card?${shareQuery(card)}`}
        alt={cardAlt(card)}
        {...CARD_SIZE}
        className="w-full h-auto rounded-[var(--radius-lg)] border"
        style={{ borderColor: "var(--border-default)" }}
      />

      <div className="flex flex-col sm:flex-row sm:flex-wrap gap-[var(--space-3)]">
        <a
          href={linkedInHref}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => captureShare("linkedin")}
          className={ACTION}
        >
          SHARE ON LINKEDIN
        </a>
        <a
          href={xHref}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => captureShare("x")}
          className={ACTION}
        >
          SHARE ON X
        </a>
        <button type="button" onClick={copyLink} className={ACTION}>
          {copiedLink === link ? "LINK COPIED" : "COPY LINK"}
        </button>
        <a
          href={`/api/share-card?${shareQuery(details)}`}
          download="proveit-scores.png"
          onClick={() => captureShare("download")}
          className={ACTION}
        >
          DOWNLOAD IMAGE
        </a>
      </div>

      {copyFailed && (
        <div className="font-sans text-sm">
          <p style={{ color: "var(--color-contradicted-fg)" }} role="alert">
            Couldn&apos;t copy the link. Copy it from here:
          </p>
          <p className="break-all select-all" style={{ color: "var(--text-primary)" }}>
            {link}
          </p>
        </div>
      )}
    </div>
  );
}

/** The "SHARE YOUR SCORE" button and its panel, once all three scores are in. */
export default function ShareScore({ scores }: { scores: ConfidenceScores }) {
  const [isOpen, setIsOpen] = useState(false);
  const panelId = useId();
  const shareable = shareableScores(scores);

  if (!shareable) return null;

  return (
    <div className="flex flex-col items-start gap-[var(--space-4)]">
      <button
        type="button"
        onClick={() => setIsOpen((open) => !open)}
        aria-expanded={isOpen}
        aria-controls={isOpen ? panelId : undefined}
        className={ACTION}
      >
        SHARE YOUR SCORE
      </button>
      {isOpen && <SharePanel id={panelId} scores={shareable} />}
    </div>
  );
}
