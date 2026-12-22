/**
 * Credentials a client typed into the brief ("Hasło do panelu: …", "API key: …"). The Markdown report is read and passed
 * on by people, so it shows a placeholder in their place. Only plain forms are found: keys whose format is known, a
 * private key block, a password in a web address, and a value that is no plain word after a word for a credential.
 * The JSON plan embeds the brief as it is (its digest depends on it).
 */

export const REMOVED_CREDENTIAL = "[credential removed]";

/** Keys and tokens recognized by their own format: Stripe, OpenAI, GitHub, GitLab, Slack, AWS, Google, SendGrid, JWT. */
const KNOWN_FORMATS = new RegExp(
  `(?<![A-Za-z0-9_])(?:${[
    "(?:sk|rk|pk)_(?:live|test)_[A-Za-z0-9]{8,}",
    "whsec_[A-Za-z0-9+/=]{8,}",
    "sk-[A-Za-z0-9_-]{16,}",
    "gh[pousr]_[A-Za-z0-9]{16,}",
    "github_pat_[A-Za-z0-9_]{16,}",
    "glpat-[A-Za-z0-9_-]{16,}",
    "xox[a-z]-[A-Za-z0-9-]{10,}",
    "(?:AKIA|ASIA)[A-Z0-9]{16}",
    "AIza[A-Za-z0-9_-]{30,}",
    "SG\\.[A-Za-z0-9_-]{16,}\\.[A-Za-z0-9_-]{16,}",
    "Bearer (?=[A-Za-z._~+/=#-]{0,200}[0-9])[A-Za-z0-9._~+/=#-]{16,}",
    "eyJ[A-Za-z0-9_-]{8,}\\.[A-Za-z0-9_-]{8,}(?:\\.[A-Za-z0-9_-]+)?",
  ].join("|")})`,
  "g",
);

/** A private key block, up to its last line or, when that is missing, to the end of the text. */
const PRIVATE_KEY = /-----BEGIN [A-Z ]{0,40}PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]{0,40}PRIVATE KEY-----|$)/g;

/** The password of "https://user:password@host". */
const ADDRESS_PASSWORD = /(:\/\/[^\s/:@]{1,100}:)[^\s/@]{1,200}(?=@)/g;

const PASSWORD = "(?:pass(?:words?|phrase|code|wd)|pwd|has[lł][oa])";
const LABEL =
  `(?:${PASSWORD}|(?:api|access|secret|private|licen[cs]e)[ _-]?(?:key|token)|client[ _-]?secret|secret|token|credentials|dane (?:do )?logowania|klucz(?: api| prywatny| dost[eę]pu| licencyjny)?)`;
/** Up to five words between the label and its value ("Hasło do panelu WordPress: …"). */
const ABOUT = "(?:[ \\t]{1,3}[\\p{L}\\p{N}._()-]{1,40}){0,5}?";
const JOINT = "(?:[ \\t]{0,3}(?::|=>?|->)|[ \\t]{1,3}(?:[-–—]|is|to|jest)(?=[ \\t]))\\s{0,3}";
/** The login before the password ("admin / …"). */
const LOGIN = "(?:[^\\s,;/]{1,60}[ \\t]{1,3}[/|,][ \\t]{1,3})?";
/** Six or more characters without white space: a letter, and a digit or a symbol. A plain word, a price or a year is none. */
const VALUE = "(?=[^\\s\\p{L}]{0,200}\\p{L})(?=[^\\s\\d!@#$%^&*+=]{0,200}[\\d!@#$%^&*+=])[^\\s,;]{6,200}";
const LABELLED = new RegExp(`(?<![\\p{L}\\p{N}])(${LABEL}${ABOUT}${JOINT}${LOGIN})${VALUE}`, "giu");
/** Without a joint ("login admin, hasło …") a password needs a letter and a digit, and "2-factor" is none. */
const DIRECT = new RegExp(
  `(?<![\\p{L}\\p{N}])((?:${PASSWORD}[ \\t]{1,3}|pass[:=][ \\t]{0,3})["'„“”]?)(?!\\d{1,2}-\\p{L})(?=[^\\s\\d,;]{0,200}\\d)(?=[^\\s\\p{L},;]{0,200}\\p{L})[^\\s,;]{6,200}`,
  "giu",
);
/** A password or a PIN of digits only counts right after its label ("Hasło: 4821"). */
const DIGITS = new RegExp(`(?<![\\p{L}\\p{N}])((?:${PASSWORD}|pin)[ \\t]{0,3}[:=][ \\t]{0,3})\\d{4,200}(?![\\d\\p{L}])`, "giu");

/** The text with everything that looks like a credential replaced by a placeholder. */
export function withoutCredentials(text: string): string {
  return text
    .replace(PRIVATE_KEY, REMOVED_CREDENTIAL)
    .replace(ADDRESS_PASSWORD, `$1${REMOVED_CREDENTIAL}`)
    .replace(KNOWN_FORMATS, REMOVED_CREDENTIAL)
    .replace(LABELLED, `$1${REMOVED_CREDENTIAL}`)
    .replace(DIRECT, `$1${REMOVED_CREDENTIAL}`)
    .replace(DIGITS, `$1${REMOVED_CREDENTIAL}`);
}
