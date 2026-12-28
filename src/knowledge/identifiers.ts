/** The form and length of the identifiers the brief, the catalog, the registry and the plan share. */
import { createHash } from "node:crypto";
import { normalizeText } from "./text.js";

/** Kebab-case identifier, e.g. "core-development". */
export const KEBAB_CASE_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Most characters in a slug: the brief's optional `project.slug`, and every slug the engine derives. */
export const MAX_SLUG_LENGTH = 40;

/** Letters that Unicode NFKD does not decompose into an ASCII base letter. */
const TRANSLITERATIONS: Record<string, string> = {
  ł: "l",
  đ: "d",
  ø: "o",
  æ: "ae",
  œ: "oe",
  ß: "ss",
  þ: "th",
  ð: "d",
  ħ: "h",
  ı: "i",
};

/**
 * ASCII kebab-case slug of at most MAX_SLUG_LENGTH (40) characters (e.g. "Konfigurator mebli 3D" ->
 * "konfigurator-mebli-3d"). Diacritics are stripped; `fallback` is returned when nothing remains.
 * Lower-cased after NFKD, which can give capitals ("№" is "No"). The signs ™ and ℠, which NFKD would spell as
 * letters, are dropped like ® and ©.
 */
export function slugify(text: string, fallback = "feature"): string {
  const ascii = text
    .replace(/[\u2120\u2122]/g, " ")
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[łđøæœßþðħı]/g, (ch) => TRANSLITERATIONS[ch] ?? ch)
    .replace(/[\u0300-\u036f]/g, "");
  // The first step leaves no two hyphens in a row, so at most one stands at each end.
  const slug = ascii
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, MAX_SLUG_LENGTH)
    .replace(/-$/, "");
  return slug === "" ? fallback : slug;
}

/** Eight hexadecimal digits that stand for a text; spelling that normalizeText evens out does not change them. */
const shortDigest = (text: string): string => createHash("sha256").update(normalizeText(text), "utf8").digest("hex").slice(0, 8);
/** `slug` with the digest of `text` at its end; at most MAX_SLUG_LENGTH characters. */
export const withDigest = (slug: string, text: string): string => `${slug.slice(0, MAX_SLUG_LENGTH - 9).replace(/-$/, "")}-${shortDigest(text)}`;

/**
 * The id of each title, also used as its address. It is the slug of the title; where other titles give the same slug, or
 * `taken` refuses it, each of them ends in a digest of its words, and a title that gives no slug is "page-<digest>". So an id
 * depends on its own words and on the set of the others, never on their order (168). The same title again has the same id.
 */
export function titleIds(titles: readonly string[], taken: (slug: string) => boolean): string[] {
  const slugs = titles.map((title) => {
    const slug = slugify(title, "");
    // A slug that was cut ends with a whole word.
    return slug.length >= MAX_SLUG_LENGTH - 1 && slugify(title.slice(0, title.length - 1), "") === slug ? slug.replace(/-[a-z0-9]*$/, "") : slug;
  });
  const said = new Map<string, Set<string>>();
  titles.forEach((title, index) => {
    const slug = slugs[index] ?? "";
    said.set(slug, (said.get(slug) ?? new Set()).add(normalizeText(title)));
  });
  return titles.map((title, index) => {
    const slug = slugs[index] ?? "";
    if (slug === "") return `page-${shortDigest(title)}`;
    if (said.get(slug)?.size === 1 && !taken(slug)) return slug;
    return withDigest(slug, title);
  });
}
