// Detector for the per-PR approval removed by the full-merge-autonomy amendment (NEXORA-OP-1 §2.5, 2026-12-20): a
// rule that ties a merge (or a PR's head) to the user's say. What it covers is a word list, not every wording:
//   - an approval word (APPROVAL: approv*, confirm*, authori[sz]*, consent*, go-ahead, sign-off, signs off, OK/okay
//     with or without an ending, permission (singular, and not permission-core or permission keys, settings, modes,
//     rules or prompts), agreement, agree(s/d) to, say(s) yes, say-so) within 80 characters of "merg*" or "head", either order;
//   - a phrase that leaves the merge to the user (USER_DECIDES): "only the user may/can/... merge", "merged only by
//     the user", "ask(s/ed/ing) the user" within 40 characters of "merg*" (either order), and "the user (may/must/...)
//     merge(s) a/any/every PR that/which/changing/touching ...".
// A sentence that ties a merge to the user in other words (one with none of these words or phrases) is not caught;
// each wording added here comes with self-tests (tests/merge-gate-policy-text.test.ts). A match is a finding, except
// in these cases, checked clause by clause:
//   - the approval is denied ("with no go-ahead", "needs no approval", "not a confirmation") in a clause that is not an
//     exception ("except ...", "unless ...", "but ...", "still ...") and not a prohibition ("never ... without");
//   - the clause hands a PR opened by another account to the user, and names nothing of the permission core;
//   - the word is used in another sense (OTHER_SENSES): the gate confirming the outcome it read, or a merge outside the
//     gate, which stays prohibited.
// A denial in one clause never excuses another, so "no go-ahead is needed, except ...: that one still needs the user's
// approval for its head" is a finding. Used by tests/graphify-ledger.test.ts and tests/merge-gate-policy-text.test.ts.

/**
 * A word that asks for someone's say: approval, confirmation, authorization, consent, go-ahead, sign-off, OK,
 * permission (not the "permission core", permission keys, settings, modes, rules or prompts), agreement, saying yes.
 */
const APPROVAL = String.raw`(?:approv\w*|confirm\w*|authori[sz]\w*|consent\w*|go-ahead|sign-off|signs? off|ok(?:ay)?(?:s|'?d|ed)?\b|permission(?!s|[- ](?:core|keys?|settings?|modes?|rules?|prompts?|system|checks?))|agreement|agree[sd]? to|says? yes|say-so)`;
/** What the approval would be for: a merge or a PR's head. */
const MERGE = String.raw`(?:merg\w*|head)`;
const NEAR = [
  new RegExp(String.raw`\b${APPROVAL}.{0,80}?\b${MERGE}\b`, "i"),
  new RegExp(String.raw`\b${MERGE}\b.{0,80}?\b${APPROVAL}`, "i"),
];
/**
 * A phrase that leaves the merge to the user without an approval word: "only the user may merge", "merged only by the
 * user", "ask the user before merging" (either order, within 40 characters), "the user merges a PR that changes ...".
 */
const USER_DECIDES = [
  /\bonly the user\b(?:\s+\w+){0,3}?\s+merg\w*/i,
  /\bmerg\w*\s+only\s+by\s+the\s+user\b/i,
  /\bask\w*\s+the\s+user\b.{0,40}?\bmerg\w*/i,
  /\bmerg\w*.{0,40}?\bask\w*\s+the\s+user\b/i,
  /\bthe user\s+(?:(?:may|must|can|should|will|has to|needs? to|still|always|alone)\s+)*merges?\s+(?:a|any|every|each|the)\s+(?:PR|pull request)s?\s+(?:that|which|changing|touching)\b/i,
];
/** A denial of a USER_DECIDES phrase: "no need to ask the user before merging", "never asks the user". */
const USER_DECIDES_DENIED = /\b(?:no need to|never|not|no longer|without|don't|do not|does not|doesn't)\s+(?:\w+\s+){0,1}?ask\w*\s+the\s+user\b/i;

/** A denial right before the approval word: "no go-ahead", "not a confirmation", "without the user's approval". */
const DENIED = new RegExp(
  String.raw`\b(?:no|not an?|nor an?|nor|without(?: an?| the| any)?)\s+(?:(?:user|owner)'s\s+|(?:explicit|separate|further|written|prior|per-PR)\s+)*${APPROVAL}`,
  "gi",
);
/** Words that open an exception or a remaining requirement: a denial before them excuses nothing after them. */
const EXCEPTION = String.raw`\b(?:except|unless|but|however|still|other than|apart from|save for|until|only (?:after|once|when|if|with))\b`;
/** A prohibition that turns "without approval" into a requirement for one ("never merge without the user's approval"). */
const PROHIBITION = /\b(?:never|not|cannot|must not|do not|only)\b|n't\b/i;
/** A PR opened by another account, which the user merges (the one case where the user still decides on a merge). */
const OTHER_ACCOUNT = /\bopened by (?:anyone else|another account|someone else|a different account|other accounts?|anybody else)\b/i;
/** The permission core: a clause that names any of it is not excused by the other-account hand-off. */
const PERMISSION_CORE =
  /permission[- ]core|protected|polic(?:y|ies)|\bhook\b|\bgate\b|\bci\b|ci\.yml|\.claude|settings|package\.json|package-lock|check:policy|merge-pr|docs\/policy/i;
/**
 * Phrases that use the words in another sense, replaced before the check: the gate confirming the outcome it read
 * ("confirms the PR is merged"), and a merge outside the gate, which stays prohibited ("merge into `main` except
 * through the gated `npm run merge-pr`", "Merging into `main` other than through §2.5"): no per-PR approval either.
 */
const OTHER_SENSES: Array<[RegExp, string]> = [
  [/\bconfirm\w* (?:that )?(?:the PR|it|the merge) (?:is|was|has been) merged\b/gi, "reads the outcome"],
  [/\bmerg\w* into `?main`?\**,? (?:except|other than) through (?:the gated `npm run merge-pr`|§2\.5)/gi, "a raw merge"],
];

/** The text in units a statement lives in: paragraphs, headings, each list item and each table row on its own. */
function unitsOf(text: string): string[] {
  return text
    .split(/\n\s*\n/)
    .flatMap((paragraph) => paragraph.split(/\n(?=\s*(?:[-*] |\d+\. |\||#{1,6} ))|(?<=^#{1,6} [^\n]*)\n/m))
    .map((unit) => unit.replace(/\s+/g, " ").trim())
    .filter((unit) => unit.length > 0);
}

/** The text as sentences (whitespace collapsed), never across a paragraph, heading, list item or table row. */
export function sentencesOf(text: string): string[] {
  return unitsOf(text)
    .flatMap((unit) => unit.split(/(?<=[.!?])\s+(?=[A-Z*`(_\d-])/))
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

/** The sentence in clauses: split at ";" and ":", and before every exception word (which opens its own clause). */
function clausesOf(sentence: string): Array<{ text: string; exception: boolean }> {
  const opensException = new RegExp(String.raw`^\W*${EXCEPTION}`, "i");
  return sentence
    .split(/;\s+|:\**\s+/)
    .flatMap((part) => part.split(new RegExp(String.raw`(?=${EXCEPTION})`, "i")))
    .map((text) => text.trim())
    .filter((text) => text.length > 0)
    .map((text) => ({ text, exception: opensException.test(text) }));
}

/**
 * The clause ties a merge or a head to an approval that is not plainly denied and is not the hand-off of a PR opened
 * by another account (`handOff`: the sentence names such a PR, so "those", "them" or "such PRs" in the clause are those).
 */
function clauseTiesMergeToApproval(clause: { text: string; exception: boolean }, handOff: boolean): boolean {
  const text = clause.text;
  const near = NEAR.some((re) => re.test(text));
  // "merge without asking the user" is a prohibition that requires the asking: only a plain denial excuses it.
  const userDecides =
    USER_DECIDES.some((re) => re.test(text)) && !(USER_DECIDES_DENIED.test(text) && !/\b(?:never|not|only)\b[^.]*\bwithout\b/i.test(text));
  if (!near && !userDecides) return false;
  const aboutOthers = OTHER_ACCOUNT.test(text) || (handOff && /\b(?:those|them|such (?:a )?PRs?)\b/i.test(text));
  if (aboutOthers && !PERMISSION_CORE.test(text)) return false;
  if (clause.exception || userDecides) return true;
  // Excused only when every approval word in the clause is denied and nothing turns the denial into a requirement.
  const approvals = text.match(new RegExp(String.raw`\b${APPROVAL}`, "gi")) ?? [];
  const denials = text.match(DENIED) ?? [];
  if (denials.length < approvals.length) return true;
  return /\bwithout\b/i.test(denials.join(" ")) && PROHIBITION.test(text);
}

/** The sentences of `text` that tie a merge (or a PR's head) to the user's say in the wordings listed at the top. */
export function mergeApprovals(text: string): string[] {
  return sentencesOf(text).filter((sentence) => {
    const plain = OTHER_SENSES.reduce((rest, [re, by]) => rest.replace(re, by), sentence);
    const handOff = OTHER_ACCOUNT.test(plain);
    return clausesOf(plain).some((clause) => clauseTiesMergeToApproval(clause, handOff));
  });
}
