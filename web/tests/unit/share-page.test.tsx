import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import type { Metadata } from "next";
import SharePage, { generateMetadata } from "@/app/share/page";

type Query = Record<string, string | string[]>;

const QUERY: Query = { d: "7", v: "5.5", f: "6", name: "Copper Desk" };
const NO_NAME: Query = { d: "7", v: "5.5", f: "6" };

const props = (query: Query) => ({ searchParams: Promise.resolve(query) });

async function renderPage(query: Query) {
  return render(await SharePage(props(query)));
}

function cardImage(container: HTMLElement): HTMLImageElement {
  const images = Array.from(container.querySelectorAll("img")).filter((img) =>
    img.getAttribute("src")?.includes("/api/share-card")
  );
  expect(images).toHaveLength(1);
  return images[0];
}

function titleText(title: unknown): string | undefined {
  if (typeof title === "string") return title;
  const t = title as { absolute?: string; default?: string } | null | undefined;
  return t?.absolute ?? t?.default;
}

interface Image {
  url: string;
  width?: number | string;
  height?: number | string;
  alt?: string;
}

/** The link preview, with the fallbacks Next applies from openGraph to twitter. */
async function preview(query: Query) {
  const metadata: Metadata = await generateMetadata(props(query));
  const og = metadata.openGraph;
  const twitter = metadata.twitter as
    | { card?: string; title?: unknown; images?: unknown }
    | null
    | undefined;

  const list = (images: unknown): Image[] =>
    [images ?? []].flat().map((image) => {
      const value: Image =
        typeof image === "string" || image instanceof URL
          ? { url: String(image) }
          : (image as Image);
      const base = metadata.metadataBase ?? undefined;
      // throws when the address is relative and there is nothing to resolve it
      return { ...value, url: new URL(String(value.url), base).href };
    });

  const ogImages = list(og?.images);
  const twitterImages = twitter?.images ? list(twitter.images) : ogImages;

  return {
    metadata,
    ogTitle: titleText(og?.title),
    twitterTitle: titleText(twitter?.title) ?? titleText(og?.title),
    // Next picks the large card itself when the page says nothing about twitter
    card:
      twitter?.card ??
      (!twitter || twitter.images ? "summary_large_image" : undefined),
    ogImages,
    twitterImages,
  };
}

function expectCardAddress(address: string, expected: Record<string, string>) {
  const url = new URL(address);
  expect(url.origin).toBe("https://proveit.tools");
  expect(url.pathname).toBe("/api/share-card");
  expect(url.searchParams.get("d")).toBe(expected.d);
  expect(url.searchParams.get("v")).toBe(expected.v);
  expect(url.searchParams.get("f")).toBe(expected.f);
  expect(url.searchParams.get("name") ?? "").toBe(expected.name ?? "");
}

describe("/share page", () => {
  it.each([
    ["d missing", { v: "5.5", f: "6" }],
    ["v missing", { d: "7", f: "6" }],
    ["f missing", { d: "7", v: "5.5" }],
    ["d given twice", { d: ["7", "7"], v: "5.5", f: "6" }],
    ["v given twice", { d: "7", v: ["5.5", "6"], f: "6" }],
    ["f given twice", { d: "7", v: "5.5", f: ["6", "2"] }],
    ["an empty score", { d: "", v: "5.5", f: "6" }],
    ["a score below 1", { d: "0.9", v: "5.5", f: "6" }],
    ["a score above 10", { d: "7", v: "10.1", f: "6" }],
    ["two decimal places", { d: "7", v: "5.5", f: "6.25" }],
    ["a word", { d: "seven", v: "5.5", f: "6" }],
  ] as [string, Query][])("AC2: is not found for %s", async (_label, query) => {
    await expect(
      (async () => SharePage(props(query)))()
    ).rejects.toMatchObject({ digest: "NEXT_HTTP_ERROR_FALLBACK;404" });
  });

  it("AC4: the link preview has the scores in its title and the card as a large image", async () => {
    const result = await preview(QUERY);
    const title =
      "ProveIt scores: Desirability 7/10, Viability 5.5/10, Feasibility 6/10";

    expect(result.ogTitle).toBe(title);
    expect(result.twitterTitle).toBe(title);
    expect(result.card).toBe("summary_large_image");

    expect(result.ogImages).toHaveLength(1);
    expect(result.twitterImages).toHaveLength(1);
    const expected = { d: "7", v: "5.5", f: "6", name: "Copper Desk" };
    expectCardAddress(result.ogImages[0].url, expected);
    expectCardAddress(result.twitterImages[0].url, expected);
    expect(Number(result.ogImages[0].width)).toBe(1200);
    expect(Number(result.ogImages[0].height)).toBe(630);
    expect(result.ogImages[0].alt?.trim()).toBeTruthy();
  });

  it("AC4: the preview follows the link's own scores, with no name", async () => {
    const result = await preview({ d: "10", v: "1", f: "9.9" });

    expect(result.ogTitle).toBe(
      "ProveIt scores: Desirability 10/10, Viability 1/10, Feasibility 9.9/10"
    );
    expectCardAddress(result.ogImages[0].url, { d: "10", v: "1", f: "9.9" });
  });

  it("AC4: asks search engines not to index the page", async () => {
    const { robots }: Metadata = await generateMetadata(props(QUERY));

    if (typeof robots === "string") {
      expect(robots).toMatch(/noindex/);
    } else {
      expect(robots?.index).toBe(false);
    }
  });

  it("AC5: shows the card from the app's own address, described with the scores and name", async () => {
    const { container } = await renderPage(QUERY);
    const img = cardImage(container);

    const src = new URL(img.getAttribute("src")!, "http://app.invalid");
    expect(src.origin).toBe("http://app.invalid");
    expect(src.pathname).toBe("/api/share-card");
    expect(src.searchParams.get("d")).toBe("7");
    expect(src.searchParams.get("v")).toBe("5.5");
    expect(src.searchParams.get("f")).toBe("6");
    expect(src.searchParams.get("name")).toBe("Copper Desk");

    for (const text of ["7/10", "5.5/10", "6/10", "Copper Desk"]) {
      expect(img.alt).toContain(text);
    }
  });

  it("AC5: describes a card with no name by its scores", async () => {
    const { container } = await renderPage(NO_NAME);
    const img = cardImage(container);

    for (const text of ["7/10", "5.5/10", "6/10"]) {
      expect(img.alt).toContain(text);
    }
    expect(img.alt).not.toMatch(/undefined|null/);
    const src = new URL(img.getAttribute("src")!, "http://app.invalid");
    expect(src.searchParams.get("name") ?? "").toBe("");
  });

  it("AC5: says the scores are unverified and links to the home page", async () => {
    await renderPage(QUERY);

    expect(
      screen.getByText(
        "These scores come from the link. ProveIt doesn't verify them."
      )
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /check your own idea/i })
    ).toHaveAttribute("href", "/");
  });

  it("AC12: tidies the name in the card, its description and the preview", async () => {
    const query: Query = { ...NO_NAME, name: "  My 🚀 \n R&D #1  " };
    const { container } = await renderPage(query);
    const img = cardImage(container);

    expect(img.alt).toContain("My R&D #1");
    expect(img.alt).not.toContain("🚀");
    const src = new URL(img.getAttribute("src")!, "http://app.invalid");
    expect(src.searchParams.get("name")).toBe("My R&D #1");

    const result = await preview(query);
    expectCardAddress(result.ogImages[0].url, {
      d: "7",
      v: "5.5",
      f: "6",
      name: "My R&D #1",
    });
  });

  it("AC12: uses the first name when the address gives two", async () => {
    const query: Query = { ...NO_NAME, name: ["Copper", "Silver"] };
    const { container } = await renderPage(query);
    const img = cardImage(container);

    expect(img.alt).toContain("Copper");
    expect(img.alt).not.toContain("Silver");
    const src = new URL(img.getAttribute("src")!, "http://app.invalid");
    expect(src.searchParams.getAll("name")).toEqual(["Copper"]);

    const result = await preview(query);
    expectCardAddress(result.ogImages[0].url, {
      d: "7",
      v: "5.5",
      f: "6",
      name: "Copper",
    });
  });

  it("AC13: leaves the card out of automatic capture", async () => {
    const { container } = await renderPage(QUERY);

    expect(cardImage(container).closest(".ph-no-capture")).not.toBeNull();
  });

  it("AC13: the tab title does not carry the name", async () => {
    const { title }: Metadata = await generateMetadata(props(QUERY));

    expect(titleText(title)).toBe("Shared scores — ProveIt");
  });
});
