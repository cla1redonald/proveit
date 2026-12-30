import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  CARD_SIZE,
  SITE_URL,
  cardAlt,
  readShareDetails,
  scoreSummary,
  shareQuery,
  type ShareQuery,
} from "@/lib/share";

interface SharePageProps {
  searchParams: Promise<ShareQuery>;
}

async function detailsOrNotFound(searchParams: Promise<ShareQuery>) {
  return readShareDetails(await searchParams) ?? notFound();
}

export async function generateMetadata({
  searchParams,
}: SharePageProps): Promise<Metadata> {
  const details = await detailsOrNotFound(searchParams);

  return {
    // No name here: analytics records the tab title.
    title: "Shared scores — ProveIt",
    robots: { index: false },
    openGraph: {
      title: `ProveIt scores: ${scoreSummary(details)}`,
      images: [
        {
          url: `${SITE_URL}/api/share-card?${shareQuery(details)}`,
          ...CARD_SIZE,
          alt: cardAlt(details),
        },
      ],
    },
    // Next takes the title and image from openGraph.
    twitter: { card: "summary_large_image" },
  };
}

export default async function SharePage({ searchParams }: SharePageProps) {
  const details = await detailsOrNotFound(searchParams);

  return (
    <div className="min-h-screen flex flex-col">
      {/* Header */}
      <header
        className="sticky top-0 z-50"
        style={{
          backgroundColor: "var(--bg-base)",
          borderBottom: "1px solid var(--border-subtle)",
        }}
      >
        <div
          className="mx-auto px-[var(--space-4)] md:px-[var(--space-8)] h-14 md:h-16 flex items-center"
          style={{ maxWidth: "860px" }}
        >
          <Link
            href="/"
            className="font-display"
            style={{
              fontSize: "var(--text-2xl)",
              color: "var(--text-primary)",
              textDecoration: "none",
            }}
          >
            ProveIt
          </Link>
        </div>
      </header>

      <main
        className="flex-1 mx-auto w-full px-[var(--space-4)] md:px-[var(--space-8)] py-[var(--space-8)] flex flex-col items-center gap-[var(--space-6)]"
        style={{ maxWidth: "720px" }}
      >
        {/* ph-no-capture: the card can show the idea's name. */}
        <div className="ph-no-capture w-full">
          {/* next/image refuses a local address with a query string. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={`/api/share-card?${shareQuery(details)}`}
            alt={cardAlt(details)}
            {...CARD_SIZE}
            className="w-full h-auto rounded-[var(--radius-lg)] border"
            style={{ borderColor: "var(--border-default)" }}
          />
        </div>

        <p
          className="font-sans text-sm text-center"
          style={{ color: "var(--text-secondary)" }}
        >
          These scores come from the link. ProveIt doesn&apos;t verify them.
        </p>

        <Link
          href="/"
          className="accent-btn inline-flex w-full md:w-auto items-center justify-center px-[var(--space-6)] py-[var(--space-3)] rounded-[var(--radius-md)] font-sans text-sm font-semibold uppercase tracking-[0.08em]"
        >
          CHECK YOUR OWN IDEA
        </Link>
      </main>
    </div>
  );
}
