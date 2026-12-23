import { NEGATORS, normalizeText } from "../knowledge/text.js";
import type { Capability } from "../types.js";
import { MANNER_CAPABILITIES } from "./features.js";

/**
 * The certainty test of the conflict gaps that read free text (capability-conflict and
 * project-type-conflict, see conflictGaps in gaps.ts). Which sentences contradict each other cannot be
 * settled by word lists, so this one works the other way round: only a statement made of nothing but
 * the names, qualifiers and fillers below is plain. Any other word (a part, an audience, a place, a
 * time, a manner, a link, or one nobody thought of) makes the reading uncertain, and an uncertain
 * reading never blocks a plan. A word missing here therefore costs a question, not a blocked brief.
 */

const words = (pattern: string, flags = ""): RegExp => new RegExp(`(?<![a-z0-9])(?:${pattern})(?![a-z0-9])`, flags);

/** Plain names of a capability in normalized text, one entry per thing named: a login is not an account. */
const PLAIN_NAMES: ReadonlyArray<readonly [Capability, RegExp]> = [
  ["contact-form", words("contact form|formularza? kontaktow(?:y|ego)")],
  ["e-commerce", words("(?:web ?|e ?)?shop|(?:online|web) store|e ?commerce|(?:e ?)?sklep(?:u|em)?")],
  ["payments", words("payments?|platnosci")],
  ["blog", words("blog(?:a|u|iem)?")],
  ["cms", words("cms")],
  ["booking", words("bookings?|reservations?|rezerwacj[aei]")],
  ["newsletter", words("newsletter(?:a|u|em)?")],
  ["multilingual", words("multilingual(?: (?:web)?site)?|(?:stron[ay] )?wielojezyczn(?:a|ej|y|ego)")],
  ["user-accounts", words("accounts?|kont[oa]?")],
  ["user-accounts", words("log ?in|logowani[ea]")],
  ["search", words("(?:site )?search|wyszukiwark[ai]")],
  ["analytics", words("analytics|analityk[ai]")],
  ["gallery", words("gallery|galeri[aei]")],
  ["maps", words("map[ay]?")],
  ["live-chat", words("chat|czatu?")],
  ["file-downloads", words("downloads|pobierani[ea]")],
];

/**
 * Words that say which shop, account or booking is meant without making it another thing. What the
 * exclusion names must be named by the requirement too: "Accounts" next to "No customer accounts" may
 * be the staff's, "Payments" next to "No online payments" may be taken on site.
 */
const PLAIN_QUALIFIERS: readonly RegExp[] = [
  words("online|internetow[a-z]*|web(?= ?s)|webshop|e ?shop|e ?commerce|e ?sklep(?:u|em)?"),
  words("customers?|clients?|klient(?:a|ow)"),
  words("members?"),
  words("live|na zywo"),
  words("sign ?up|zapis(?:y|u|ow)? (?:na|do)"),
  words("with (?:a )?(?:cart|checkout)|z koszykiem"),
];
/** The qualifier of what a website sells or books: constraints.mustUse and project.type imply it. */
const ONLINE = PLAIN_QUALIFIERS.slice(0, 1);

const PLAIN_FILLER = words("a|an|any|at all|users?|uzytkownik(?:a|ow)|potrzebujemy|chcemy", "g");

/** Clauses of a list. A dash, a colon or a bracket relates two clauses, so it stays and is no plain word. */
const LIST_BREAK = /[,;.!\n]/;

interface PlainStatement {
  name: (typeof PLAIN_NAMES)[number];
  qualifiers: readonly RegExp[];
  negated: boolean;
}

/** The statement a clause makes when it names one capability and nothing else; undefined otherwise. */
function plainStatement(clause: string): PlainStatement | undefined {
  const normalized = normalizeText(clause);
  const [first = "", ...others] = normalized.split(" ");
  const negated = NEGATORS.has(first);
  const text = negated ? others.join(" ") : normalized;
  const name = PLAIN_NAMES.find(([, pattern]) => pattern.test(text));
  if (name === undefined) return undefined;
  const qualifiers = PLAIN_QUALIFIERS.filter((pattern) => pattern.test(text));
  const rest = [name[1], ...qualifiers, PLAIN_FILLER].reduce((left, pattern) => left.replace(pattern, " "), text);
  return rest.trim() === "" ? { name, qualifiers, negated } : undefined;
}

/** Often a link to a product elsewhere, or a page about bank accounts or accounting: not certain, as "User accounts" is. */
const BARE_LOGIN = /^(?:log ?in|logowanie|accounts?|kont[oa])[.!]?$/;

/** The plain requirement a whole feature states ("Online shop with checkout", "Konta klientów"). */
function plainRequirement(feature: string, capability: Capability): PlainStatement | undefined {
  if (BARE_LOGIN.test(normalizeText(feature))) return undefined;
  const statement = plainStatement(feature.replace(/[.!]\s*$/, ""));
  return statement?.negated === false && statement.name[0] === capability ? statement : undefined;
}

/**
 * The plain negation of a capability, as the whole feature ("No online shop") or a clause of a list of
 * plain statements ("Contact form, no newsletter"; not "Home page, no newsletter", which names a
 * place). Next to a wanted thing, "no login" and "no payments" may say how that thing works.
 */
function plainExclusion(feature: string, capability: Capability): PlainStatement | undefined {
  const statements: PlainStatement[] = [];
  for (const clause of feature.split(LIST_BREAK).filter((part) => part.trim() !== "")) {
    const statement = plainStatement(clause);
    if (statement === undefined) return undefined;
    statements.push(statement);
  }
  if (MANNER_CAPABILITIES.has(capability) && statements.some((statement) => !statement.negated)) return undefined;
  return statements.find((statement) => statement.negated && statement.name[0] === capability);
}

/** True when a feature states the capability plainly, as a feature of its own. */
export function requiresPlainly(feature: string, capability: Capability): boolean {
  return plainRequirement(feature, capability) !== undefined;
}

/**
 * True when it is certain that the features contradict each other about the capability: one plainly
 * rules out by name what another one, or the brief outside its features (`stated`), plainly requires.
 */
export function contradictsPlainly(
  capability: Capability,
  requiring: readonly string[],
  rulingOut: readonly string[],
  stated: boolean,
): boolean {
  const requirements = requiring.flatMap((feature) => plainRequirement(feature, capability) ?? []);
  return rulingOut
    .flatMap((feature) => plainExclusion(feature, capability) ?? [])
    .some(({ name, qualifiers }) => {
      const covers = (named: readonly RegExp[]): boolean => qualifiers.every((qualifier) => named.includes(qualifier));
      return (
        (stated && covers(ONLINE)) ||
        requirements.some((requirement) => requirement.name === name && covers(requirement.qualifiers))
      );
    });
}
