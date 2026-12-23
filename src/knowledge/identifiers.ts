/** The form and length of the identifiers the brief, the catalog, the registry and the plan share. */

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
