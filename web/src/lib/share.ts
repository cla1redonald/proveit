/**
 * The details of a shared score card, which travel in the address. Both the
 * server and the browser use this file, so nothing server-only belongs here.
 */

export const SITE_URL = "https://proveit.tools";
export const CARD_SIZE = { width: 1200, height: 630 };

export interface ShareDetails {
  d: number;
  v: number;
  f: number;
  /** Tidied; empty when there is no name. */
  name: string;
}

/** A query string as Next gives it to a page: repeated keys become arrays. */
export type ShareQuery = Record<string, string | string[] | undefined>;

/** From 1 to 10, with at most one decimal place. */
const SCORE = /^([1-9](\.\d)?|10(\.0)?)$/;

const NAME_LENGTH = 60;

/** Everything the card's built-in font cannot be trusted to draw by itself. */
const NOT_IN_NAME =
  /[^ \u0021-\u007e\u00a1-\u00ac\u00ae-\u0113\u0116-\u012b\u012e-\u0137\u0139-\u013e\u0141-\u0148\u014a-\u014d\u0150-\u017e‘’“”–—…•€™ȘșȚț]/g;

export function tidyName(name: string): string {
  return name
    .normalize("NFC")
    .replace(/[\t\n\v\f\r\u0085\u2028\u2029]/g, " ")
    .replace(NOT_IN_NAME, "")
    .replace(/ +/g, " ")
    .trim()
    .slice(0, NAME_LENGTH)
    .trimEnd();
}

function readScore(value: string | string[] | undefined): number | null {
  const given = [value ?? []].flat();
  return given.length === 1 && SCORE.test(given[0]) ? Number(given[0]) : null;
}

/** Null when a score is missing, given twice or not valid. */
export function readShareDetails(query: ShareQuery): ShareDetails | null {
  const d = readScore(query.d);
  const v = readScore(query.v);
  const f = readScore(query.f);
  if (d === null || v === null || f === null) return null;

  return { d, v, f, name: tidyName([query.name ?? []].flat()[0] ?? "") };
}

/** The query string, without the "?", for `/share` and `/api/share-card`. */
export function shareQuery({ d, v, f, name }: ShareDetails): string {
  const params = new URLSearchParams({
    d: String(d),
    v: String(v),
    f: String(f),
  });
  if (name) params.set("name", name);
  return params.toString();
}

export function scoreSummary({ d, v, f }: ShareDetails): string {
  return `Desirability ${d}/10, Viability ${v}/10, Feasibility ${f}/10`;
}

/** The text description of the card picture. */
export function cardAlt(details: ShareDetails): string {
  const subject = details.name ? ` for ${details.name}` : "";
  return `ProveIt scores${subject}: ${scoreSummary(details)}`;
}
