import { withLanguagesWritten } from "./languages.js";

/** What a feature says, without the marks and the words around it: the list of pages and the questions quote and read it so. */

/** The mark at the start of a line in a list: a dash, a dot, a number, or any symbol such as "✓" and the private characters of a word processor. */
export const LIST_MARK = /^[^\S\n]{0,20}(?:(?:[-–—*•·‣→]|[\p{So}\p{Co}]\uFE0F?)\s*|\d{1,2}[.)]\s+)/gmu;

/** The start of a clause that only says that somebody wants what follows ("Online shop, we need a mobile app"). */
const SAYS_WANTED =
  /(?<=^|[,;.:!?\n]\s?|\s(?:and|but|i|oraz|ale)\s)(?:(?:we|i)(?:(?:['’]d|\swould)(?:\salso|\sreally)?\slike|(?:\salso|\sreally)?\s(?:want|need))(?:\sto\s(?:have|add))?|(?:chcemy|chcę|chcielibyśmy|chciałbym|chciałabym)(?:\s(?:też|także|również))?(?:\s(?:mieć|dodać))?)\s(?!to\s)/giu;

export const withoutWishWords = (text: string): string => text.replace(SAYS_WANTED, "");
/** The wording of a feature without its list mark, the words that only say it is wanted, and the full stop at its end; the names of languages are written out. */
export const plainWording = (source: string): string => quotedWording(withLanguagesWritten(source));
/** The same in the words of the client, as a question quotes it. */
export function quotedWording(source: string): string {
  const said = source.replace(LIST_MARK, "").replace(/\s+/g, " ").trim();
  const thing = withoutWishWords(said);
  // "We want a calculator" is about a "Calculator".
  const named = thing === said ? said : thing.replace(/^(?:an?|the|some) /, "").replace(/^\p{Ll}/u, (letter) => letter.toUpperCase());
  // Looked for from the first mark of a row only: from each of them, a long row in the middle would be read again and again.
  return named.replace(/(?<![\s.,;:])[\s.,;:]+$/, "");
}
