/**
 * The value of a password that a wish gives away ("Gallery behind the password Rosemary"). Titles, addresses and the menu are read by
 * everybody, so it stands in none of them. "Pod hasłem" also brings in a motto and is never touched.
 */
import { normalizeText } from "../knowledge/text.js";

/** What tells a plain word that is a password from the words of the wish. */
export interface PasswordWords {
  /** Whether the words before the password name something that it closes: without that the word may be the thing itself ("Behind the password sermons"). */
  isBehindThing: (before: string) => boolean;
  /** Whether a word names a group, a thing, a place or a time, or only fills the sentence. */
  meansSomething: (word: string) => boolean;
}

const PASSWORD = String.raw`password|access code|has(?:ło|lo|łem|lem|ła|la)|haśle|hasle|kod(?:em|u)? dost[ęe]pu`;
const CODE = String.raw`passcode|pin code|kodem|kod|code|pinem|pin`;
const wordFor = (body: string): RegExp => new RegExp(String.raw`(?<![\p{L}\p{N}])(?<!(?<!\p{L})pod )(?:${body})(?![\p{L}\p{N}])`, "giu");
const AT_ALL = wordFor(PASSWORD);
const BEFORE_A_DOOR = wordFor(`${PASSWORD}|${CODE}`);
/** These have many meanings ("the game Kod Enigmy"), so a plain word behind them counts only where they open something. */
const BARE_CODE = /^(?:kod|code|pin)$/iu;
const OPENS_WITH = /(?<!\p{L})(?:na|with|by|behind|with the|with a|behind the|behind a)\s+$/iu;

/** "Hasło do galerii: …", "the password is …": what `for` holds stays. */
const FOR = String.raw`^(?<for>(?:\s+(?:do|dla|for|to|of)(?:\s+\p{L}{1,30}){1,3}?)?)`;
const LINK = String.raw`\s*(?:[:=(]|[-–—](?=\s)|(?:is|to|jest|brzmi)(?!\p{L}))?\s*`;
const QUOTED = new RegExp(String.raw`${FOR}${LINK}["„“”'‘’«][^"„“”'‘’«»]{1,80}["“”'’»]\)?`, "u");
/** No class ("3b"), no count ("8+ characters") and no price. */
const WITH_DIGITS = new RegExp(
  String.raw`${FOR}${LINK}(?!\d{1,2}\p{L}?\+?(?![\p{L}\p{N}]))(?=[^\s,;()]{0,40}\d)[^\s,;()]{2,40}(?:\s\d{2,8}){0,3}(?<![.!?])(?=[.!?]?(?:[\s,;()]|$))\)?(?!\s+(?:characters?|znak\p{L}*|digits?|cyfr\p{L}*|pln|zł|eur|usd|m|km)(?!\p{L}))`, "iu",
);
/** One or two words up to the end of the clause, to whom it is for or to a further thing ("Kraków i okolice" is one name). */
const PLAIN = /^(?<for>)\s+(?:(?:is|to|brzmi)\s+(?=\p{Lu}))?(?<words>\p{L}[\p{L}'’-]{2,40}(?:\s+(?:\p{L}[\p{L}'’-]{2,40}|\d{2,8}))??)(?=\s*(?:[,;.!?)]|$)|\s+(?:for|dla|only|tylko|wyłącznie)(?!\p{L})|\s+(?:and|i|oraz)\s+(?!okolic|surrounding)\p{Ll})/u;
/** "Documents behind a password invoices": in small letters it is the password only behind "the password" and the like. */
const ANY_PASSWORD = /(?<!\p{L})(?:an?|with|behind|by)\s+$/iu;

function valueBehind(after: string, before: string, word: string, words: PasswordWords | undefined): RegExpExecArray | null {
  const certain = QUOTED.exec(after) ?? WITH_DIGITS.exec(after);
  if (certain !== null) return certain;
  if (words === undefined || (BARE_CODE.test(word) && !OPENS_WITH.test(before)) || !words.isBehindThing(before)) return null;
  const plain = PLAIN.exec(after);
  const value = plain?.groups?.["words"] ?? "";
  if (/^\p{Ll}/u.test(value) && ANY_PASSWORD.test(before)) return null;
  return value.split(/\s+/).some((part) => !/^\d/.test(part) && words.meansSomething(part)) ? null : plain;
}

/** The wording without the values. `words` is given for a page that a password closes: only there a plain word may be one. */
export function withoutPasswordValue(wording: string, words?: PasswordWords): string {
  let kept = "";
  let at = 0;
  for (const match of wording.matchAll(words === undefined ? AT_ALL : BEFORE_A_DOOR)) {
    if (match.index < at) continue;
    const end = match.index + match[0].length;
    const value = valueBehind(wording.slice(end, end + 200), wording.slice(Math.max(0, match.index - 200), match.index), match[0], words);
    if (value === null) continue;
    kept += wording.slice(at, end) + (value.groups?.["for"] ?? "");
    at = end + value[0].length;
  }
  return at === 0 ? wording : (kept + wording.slice(at)).replace(/\s+(?=[,;.!?)]|$)/gu, "").trim();
}

const QUOTED_PASSWORD = /(?<=(?<![\p{L}\p{N}])(?:password|has(?:ło|łem|ła)|haśle)\s{1,3})["„“”'‘’«][^"„“”'‘’«»]{1,80}["“”'’»]/giu;
/** The wording without a password in quotation marks, whose words ("red door") say nothing of what is closed. */
export const withoutQuotedPassword = (wording: string): string => (normalizeText(wording).includes("pod haslem") ? wording : wording.replace(QUOTED_PASSWORD, " "));
