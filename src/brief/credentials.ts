/**
 * Finds what looks like a password or a key in a brief. A brief is no place for one: the plan embeds the whole brief,
 * the report quotes parts of it, and both are passed on. So a brief that holds one is refused (schema.ts) before
 * anything is written, and the message says where it stands, never what it is.
 *
 * Nothing is cut out or replaced: a pattern that finds a credential often misjudges where it ends. And no pattern finds
 * every credential: a passphrase of plain words, a password nobody names as one, or one after "the password is" that
 * reads like a description passes. The rule for the author stays: never write one into a brief.
 *
 * Every pattern reads a bounded window, so the time grows with the length of the text.
 *
 * The generator takes out of its logs what is found here (src/generator/project/child.ts), whole lines for the same reason.
 */

/** What was found, for the message. */
export type CredentialKind = "a key in a known format" | "a private key" | "a web address with a password or a key" | "a password or a key";

export interface CredentialFinding {
  /** Line of the text, from 1. */
  line: number;
  kind: CredentialKind;
}

/** Longest stretch after a label that is read; a longer value is found by its beginning. */
const WINDOW = 300;

/**
 * Keys and tokens recognized by their own format: Stripe, OpenAI and alike, GitHub, GitLab, Slack, AWS, Google, SendGrid,
 * npm, Shopify, Brevo, Mailchimp, Mailgun, Telegram, Facebook, Atlassian and others with a telling prefix; HTTP headers;
 * JWT. No "_" or "-" in the value after a word-like prefix: "secret_garden_2026_photos" is a name.
 */
export const KNOWN_FORMATS = new RegExp(
  `(?<![A-Za-z0-9_])(?:${[
    "(?:sk|rk|pk)_(?:live|test)_[A-Za-z0-9]{8}",
    "whsec_[A-Za-z0-9+/=]{8}",
    "sk-(?=[A-Za-z_-]{0,100}[0-9])(?=[a-z0-9_-]{0,100}[A-Z])[A-Za-z0-9_-]{16}",
    "gh[pousr]_[A-Za-z0-9]{16}",
    "github_pat_[A-Za-z0-9_]{16}",
    "glpat-[A-Za-z0-9_-]{16}",
    "npm_[A-Za-z0-9]{30}",
    "sk-(?:or-v1-)?[0-9a-f]{32}",
    "shp(?:at|ca|pa|ss)_[0-9a-fA-F]{32}",
    "(?:GOCSPX-|ya29\\.|ATATT3|sq0[a-z]{3}-|pypi-AgEI|HRKU-)(?=[A-Za-z_-]{0,100}[0-9])[A-Za-z0-9_-]{20}",
    "xai-[A-Za-z0-9]{40}",
    "(?:xkeysib|key)-[0-9a-f]{32}",
    "[0-9a-f]{32}-us[0-9]{1,2}(?![0-9])",
    "(?:hf|gsk|ntn|secret|sbp|dop_v1|lin_api|dckr_pat|figd|sntrys|re)_(?=[A-Za-z]{0,60}[0-9])[A-Za-z0-9]{20}",
    "re_(?=[A-Za-z]{0,8}[0-9])[A-Za-z0-9]{8}_[A-Za-z0-9]{16}",
    "[0-9]{8,10}:AA[A-Za-z0-9_-]{30}",
    "EAA(?=[A-Za-z]{0,100}[0-9])[A-Za-z0-9]{40}",
    "xox[a-z]-[A-Za-z0-9-]{10}",
    "(?:AKIA|ASIA)[A-Z0-9]{16}",
    "AIza[A-Za-z0-9_-]{30}",
    "SG\\.[A-Za-z0-9_-]{16,64}\\.[A-Za-z0-9_-]{16}",
    "(?:[Bb]earer|BEARER|Basic) {1,3}(?=[A-Za-z._~+/=-]{0,100}[0-9])[A-Za-z0-9._~+/=-]{16}",
    "eyJ[A-Za-z0-9_-]{8,2000}\\.[A-Za-z0-9_-]{8}",
  ].join("|")})`,
);

/** "authorization: Token …", with any scheme or none. */
const HEADER =
  /\bauthorization["']?\s{0,3}[:=]\s{0,3}["']?(?:[\w-]{1,20} {1,3})?(?!oauth|openid)(?=[^\s"']{0,100}\d)[A-Za-z0-9._~+/=-]{16}/i;

/** Passwords in commands and code: "--password=…", "curl -u user:…", "sshpass -p …", "define('DB_PASSWORD', '…')". */
const COMMAND =
  /--password=[^\s<$]{4}|\bcurl\s(?:.{0,100}\s)?(?:-u|--user)\s{1,3}["']?[\w.@-]{1,60}:[^\s<$]{4}|\bsshpass\s{1,3}-p\s{0,3}["']?[^\s<$]{4}|\bdefine\(\s{0,3}["']\w{0,40}(?:PASSWORD|KEY|SALT)["']\s{0,3},\s{0,3}["'][^"']{4}/;

const PRIVATE_KEY = /-----BEGIN [A-Z ]{0,40}PRIVATE KEY/;

/** The last word in the name of a setting that holds a credential. */
export const SETTING_NAMES = "PASS|PASSWORD|PWD|KEY|SECRET|TOKEN|CREDENTIALS";
/** "DB_PASSWORD=…", "STRIPE_SECRET_KEY: …", "PGPASSWORD=…": a setting with a value of four or more characters. */
const SETTING = new RegExp(`(?<![A-Za-z0-9])(?:[A-Z][A-Z0-9]{0,30}(?:_[A-Z0-9]{1,30}){0,6}_(?:${SETTING_NAMES})|PGPASSWORD)\\s{0,3}[=:]\\s{0,3}["']?[^\\s"'<[{$]{4}`);

/** Reserved characters written as %3A, %40 and %2F. */
const decoded = (text: string): string => text.replace(/%3a/gi, ":").replace(/%40/g, "@").replace(/%2f/gi, "/");

/** "?token=…", "&api_key=…" in a web address. A bare "key=" or "auth=" also names a filter: then the value needs a digit. */
const ADDRESS_KEY =
  /[?&](?:(?:[a-z]{1,20}[_-]){0,3}(?:token|apikey|secret|password|pwd)|(?:[a-z]{1,20}[_-]){1,3}(?:key|sig|signature|pass|auth))=[^&\s]{4}|[?&](?:key|sig|signature|pass|auth)=(?=[^&\s]{0,100}\d)[^&\s]{8}/i;
/** An address that is a key itself, and the key of a cloud connection string. */
const SECRET_ADDRESS =
  /hooks\.slack\.com\/services\/\w{1,20}\/\w{1,20}\/\w{8}|discord(?:app)?\.com\/api\/webhooks\/\d{1,30}\/[\w-]{8}|(?:Account|SharedAccess)Key=[A-Za-z0-9+/]{16}/;

/**
 * "user:password" at the start of what follows the "://" of an address, also with "/" or "@" in the password. The colon
 * stands before any slash; "example.com:8080/@name" and "[::1]:4321/@name" are a port and a path.
 */
export function loginWithPassword(rest: string): string | undefined {
  const login = rest.slice(0, Math.max(0, rest.lastIndexOf("@")));
  return /^[^/:]{0,200}:./.test(login) && !/^(?:localhost|\[[\da-f]*:[\da-f:.]+\]|[\w-]+(?:\.[\w-]+)+):\d{1,5}(?:[/?#,;]|$)/.test(login) ? login : undefined;
}

/** "https://user:password@host", also with a slash, a comma or an "@" in the password, and with an e-mail address as the user. */
function addressWithPassword(line: string): boolean {
  if (ADDRESS_KEY.test(line) || SECRET_ADDRESS.test(line)) return true;
  for (const text of new Set([line, decoded(line)])) {
    for (const match of text.matchAll(/:\/\/(\S{1,2000})/g)) {
      if (loginWithPassword(match[1] ?? "") !== undefined) return true;
    }
    // The same without "https://": the password must look like one ("mailto:", "Rezerwacje:" are no logins).
    for (const match of text.matchAll(/(?<!\S)(?!(?:mailto|e-?mail|mail|kontakt|contact|adres|address|rodo|iod|rezerwacje|bookings?):)[\w.-]{1,60}:(?!\/\/)([^\s@]{4,200})@[\w-]{1,60}\.\w/gi)) {
      if (isMixed(match[1] ?? "")) return true;
    }
  }
  return false;
}

const LETTER = /\p{L}/u;
const DIGIT = /\d/;

/** Streets, tags, e-mail and web addresses. */
const ADDRESS_LIKE = [
  /^(?:ul|al|os|pl)\.\p{L}+\d*$|^\p{L}+#\d{1,3}$|^\d+%\p{L}*$/iu,
  /^[\p{L}\d._+-]+@[\p{L}\d-]+(?:\.[\p{L}\d-]+)+$/u,
  /^[\p{L}\d-]+(?:\.[\p{L}\d-]+)*\.\p{L}{2,10}(?:[/?#:]\S*)?$/u,
];

/** Amounts, sizes, times and standards that mix letters and digits, and names such as "B2B" or "Przelewy24". */
const ORDINARY = [
  /^[$€£]?\d[\d.,:x×/–-]*(?:zł|pln|eur|usd|gbp|chf|%|mm|cm|km|m|nm|kg|g|l|ml|v|w|kw|kwp|kwh|ah|mah|hz|khz|mhz|ghz|mbps|gbps|kbit|mbit|gbit|a|h|min|s|sek|sec|mo|mies|rok|r|szt|pcs|px|cala|cale|gb|mb|kb|tb|bit|bits|k|th|st|nd|rd|day|days|dni|d)?(?:\/[\d.,]*\p{L}{1,5})?\+?$/iu,
  /^\d+(?:\p{L}{1,3})?[-–]\p{L}+$/u,
  /^\d{4}[-/](?:q[1-4]|\d{1,2}[-/]\d{1,2})$/i,
  /^(?:oauth|openid|sha|aes|rsa|md|bcrypt|argon|scrypt|pbkdf|base|utf|iso|rfc|erc|bip|web|tls|ssl|http|http\/|ipv|wcag|php|html|css|es|mp|h|w|p|b)[- /]?\d+(?:[./:-]\d+)*[a-z]?$/i,
  /^(?:b2b|b2c|p2p|c2c|przelewy24|office365|microsoft365|m365|bitrix24|home24|e-mail2\p{L}+|h\.?26[45]|a11y|i18n|l10n|k8s|s3|ec2|2fa|mfa|u2f|fido2|m\d+x[\d.]+)$/iu,
  /^ieee[- ]?802(?:\.\d+)*[a-z]{0,2}$/i,
  ...ADDRESS_LIKE,
];

const isOrdinary = (token: string): boolean => ORDINARY.some((pattern) => pattern.test(token));

/** The token without quotation marks, brackets and closing punctuation. */
const bare = (token: string): string => token.replace(/^[("'„“”«»‚‘’{[<]+/, "").replace(/[)"'„“”«»‚‘’}\]>.,;:!?]+$/, "");

/** Letters mixed with digits, or with symbols inside, as no ordinary word is. */
function isMixed(token: string): boolean {
  const core = bare(token);
  if (core === "" || isOrdinary(core)) return /^[!@#$%^&*?]{4,}$/.test(token);
  // "AWS/KMS2024", "SMS+e-mail": each part is ordinary by itself.
  const parts = core.split(/[/+&-]/);
  if (parts.length > 1 && parts.every((part) => part === "" || /^\p{L}+$/u.test(part) || isOrdinary(part))) return false;
  if (LETTER.test(core) && DIGIT.test(core)) return true;
  return /[!$%^*~=?#@][!@#$%^&*?]|\p{L}[!$%^*~=?#]\p{L}/u.test(core) || /^[!@#$%^&*?]{4,}$/.test(token);
}

/** A mixed token that is no name with a number ("Kwiatowa12", "page2", "AWS-Certified2025"). */
const isDistinct = (token: string): boolean => {
  const core = bare(token);
  return isMixed(token) && (isComplex(token) || !core.split(/[/-]/).every((part) => /^(?:\p{L}+\d{0,4}|\d+\p{L}{0,3}|\d*\p{L}{1,3}\d*\p{L}{0,3})$/u.test(part) && !/^\p{Ll}+\d{3,}$/u.test(part) || isOrdinary(part)));
};

/** A long key in lower case, as PayU and Mailchimp give them; "pl61…" with digits only is a bank account. */
const LOWER_CASE_KEY = /^(?=[a-z]{0,60}\d)(?=\d{0,60}[a-z])(?![a-z]{2}\d+$)[a-z0-9]{24,}(?:-us\d{1,2})?$/;

/** "x7Kq9mPz2LwR": upper and lower case and digits in five or more short pieces; "Web2Print4You" has longer words. */
const isRandom = (core: string): boolean => {
  if (!/^(?=.{0,60}\p{Lu})(?=.{0,60}\p{Ll})(?=.{0,60}\d)[\p{L}\d]{8,200}$/u.test(core)) return false;
  const pieces = core.match(/\p{Lu}?\p{Ll}+|\p{Lu}+|\d+/gu)?.length ?? 0;
  return pieces >= 5 && core.length <= 2.4 * pieces;
};

/**
 * "AB12C-DE34F-GH56I": a licence key in groups of one length, of which two or more mix letters with digits;
 * "KLON-2026-LATO" is a name and "6AV2123-2GB03-0AX0" the number of an article.
 */
const isSerial = (core: string): boolean => {
  const parts = /^[A-Z\d]{4,8}(?:-[A-Z\d]{4,8}){2,9}$/.test(core) ? core.split("-") : [];
  return parts.every((part) => part.length === parts[0]?.length) && parts.filter((part) => /[A-Z]/.test(part) && DIGIT.test(part)).length >= 2;
};

/** Upper and lower case or a symbol besides the letters and digits, as a login name never is; or a long key. */
const isComplex = (token: string): boolean =>
  LOWER_CASE_KEY.test(bare(token)) ||
  isRandom(bare(token)) ||
  isSerial(bare(token)) ||
  isMixed(token) && token.length >= 6 && DIGIT.test(token) && !/^\p{Lu}\p{Ll}+\d{1,2}[.,;:]?$/u.test(token) && (/[!@#$%^&*?+=]/.test(token) || (/\p{Lu}/u.test(token) && /\p{Ll}/u.test(token) && /\d{2}/.test(token)));

/** Technologies with their version, and algorithms; not directly after "password:", where any value counts. */
const TECHNICAL =
  /^(?:(?:office|windows)20\d\d\+?|(?:chrome|firefox|edge|safari)\d{3}\+?|(?:ios|ipados|macos|android|windows|office|chrome|safari|firefox|edge|cs|php|mysql|mariadb|postgresql|sqlite|redis|wordpress|woocommerce|elementor|prestashop|magento|shopware|drupal|joomla|typo|react|vue|nuxt|next|angular|svelte|astro|laravel|symfony|django|node|python|java|typescript|tailwind|bootstrap|jquery|oauth|saml|openid|recaptcha|gpt-?|v)(?:\.?js)?-?(?!123(?!\d))\d{1,3}(?:\.\d+){0,2}(?:\.(?:\d+|x))?\+?|gpt-\d[a-z\d.-]{0,12}|[rhep]s\d{3}|ed25519|argon2(?:id|i|d)?|pbkdf2(?:-sha\d{3})?)$/i;
/** "iOS17!" and "SAML2.0!" end a sentence; any other version with a "!" is how passwords are made of the name of a product. */
const isTechnical = (token: string): boolean => DIGIT.test(token) && !/(?<!!|(?:\.\d{1,2}|(?:ios|ipados|macos|android)\d{1,2})\+?)!\P{L}*$/iu.test(token) && bare(token).split("/").every((part) => TECHNICAL.test(part) || /^\p{Lu}{2,5}$/u.test(part));
/** Complex, and no technology with its version. */
const isSecret = (token: string): boolean => isComplex(token) && !isTechnical(token);

/** First words of what describes a password instead of giving one, and placeholders. */
const DESCRIPTION =
  /^(?:\d+\+?$|\d+[-–]\p{L}|(?:required|optional|needed|necessary|mandatory|none|no|not|yes|n\/a|tbd|later|will|must|should|can|may|for|from|only|at|min|max|minimum|maximum|via|by|with|without|and|or|see|sent|set|given|same|unknown|forgotten|hidden|secure|strong|weak|hash\p{L}*|salt\p{L}*|encrypt\p{L}*|stor(?:e|ed|age|ing)|generat\p{L}*|protected|login|log|users?|members?|clients?|customers?|admins?|panel|form|e-?mail\p{L}*|sms|oauth\p{L}*|google|facebook|apple|passkeys?|biometric\p{L}*|two|2fa|mfa|reset|change|recovery|policy|bcrypt|argon2(?:id|i|d)?|brak|tak|nie|bez|od|do|dla|na|w|po|przez|z|ze|i|oraz|lub|albo|tylko|wymagan\p{L}*|opcjonaln\p{L}*|potrzebn\p{L}*|obowiązkow\p{L}*|konieczn\p{L}*|pod(?:a[jnmćw]|obn|cza|leg|stawow|wójn)\p{L}*|wyśl\p{L}*|prześl\p{L}*|ustal\p{L}*|ustaw\p{L}*|później|osobno|telefonicznie|szyfrowan\p{L}*|haszowan\p{L}*|siln(?:[aey]\p{L}{0,2}|i?e)|bezpieczn\p{L}*|jednorazow\p{L}*|własn\p{L}*|now[ey]|klient\p{L}*|użytkowni\p{L}*|pracowni\p{L}*|formularz\p{L}*|cennik|zmiana|cena|cen[ay]|price|przeka\p{L}*|dostarcz\p{L}*|uzupełni\p{L}*|uzgodni\p{L}*|posiada\p{L}*|mam|mamy|ma|zapomnia\p{L}*|nieznan\p{L}*|poufn\p{L}*|zamówi\p{L}*|tel|zadzwoni\p{L}*|co|przynajmniej|maks|maksymaln\p{L}*|długość|ważn\p{L}*|litery|znak\p{L}*|dowoln\p{L}*|nip|pesel|tbc|pending|ordered|provided|confidential|missing|separately|call|ask|in|expir\p{L}*|length|unique|numeric|alphanumeric|auth0|sso|otp|totp|automat\p{L}*|generowan\p{L}*|ukryt\p{L}*|mask(?:ed|ing|owan\p{L}*)|visible|case-sensitive|template|szablon|branded|keepass\p{L}*|bitwarden|any|auto-?generat\p{L}*|unchanged|unique|random|custom|soon|lost|verbally|resend|weekly|monthly|enabled|disabled|tba|n\.d|b\/d|losow\p{L}*|unikaln\p{L}*|indywidualn\p{L}*|potwierdz\p{L}*|nie(?:potrzebn|wymagan)\p{L}*|zbędn\p{L}*|mailem|mailowo|sms-?em|ustnie|osobiście|listownie|oddzielnie|wkrótce|niebawem|jutro|zgubion\p{L}*|zaginę\p{L}*|zmienić|czekamy|szukamy|wysyłka|string|text|tekst|varchar\S*|x{3,}|\.{3}|…)$)/iu;
/** What a number belongs to: "8 characters", "1500 PLN". */
const COUNTED = /^(?:characters?|chars?|znak\p{L}*|digits?|cyfr\p{L}*|letters?|liter\p{L}*|pln|zł|eur|usd|pcs|szt\p{L}*|years?|lat|users?|osób|kont|days?|dni)\b/iu;

const describes = (word: string): boolean => {
  const core = bare(word).toLowerCase();
  if (core === "" || /^[<[{*#]|^_.*_\W*$/.test(word)) return !/[!@#$%^&*?]{4}/.test(word);
  return DESCRIPTION.test(core) || /^\.{2,}$|^…$/.test(word) || core.split(/[/+&]/).every((part) => DESCRIPTION.test(part));
};

/** Four or more digits, also in groups ("4821 9930", "4821-9930"), that count nothing. */
function startsWithCode(value: string): boolean {
  const match = /^["'„“”(]?\d[\d -]{2,40}\d(?![\d\p{L}.,/%])/u.exec(value);
  return match !== null && !COUNTED.test(value.slice(match[0].length).trim());
}

const tokensOf = (text: string, count: number): string[] => text.split(/[\s|,;]+/).filter((token) => token !== "").slice(0, count);

/** The value after "Password:" or "API key =": anything given there but a description, or a text of several plain words. */
function givesValue(value: string, passphrase: boolean): boolean {
  if (startsWithCode(value)) return true;
  const words = tokensOf(value, 5);
  const [first] = words;
  if (first === undefined || first.startsWith("#")) return false;
  // "admin" is the most common default password; "admin / client" is a list of roles.
  if (/^["'„“]?admin["'”]?!{0,3}(?:[.,;]|\s*$)/iu.test(value)) return true;
  // "Klon2026.Ab" has the form of a domain, but not the look of one.
  if (ADDRESS_LIKE.some((pattern) => pattern.test(bare(first))) && /^(?=[^\d]{0,60}\d)(?=\P{Lu}{0,60}\p{Lu})(?=\P{Ll}{0,60}\p{Ll})(?!www\.)(?!\S{0,100}\.(?:pl|com|eu|net|org)$)[^\s/:]{6,}$/u.test(bare(first))) return true;
  if (describes(first)) return words.slice(0, 4).some(isComplex);
  if (isOrdinary(bare(first)) && !/^[a-z]+(?:[.-][a-z]+)+$/.test(bare(first))) return words.slice(1, 4).some(isMixed);
  if (words.slice(0, 4).some(isMixed)) return true;
  // One word up to the end of the clause: "swordfish", "letmein, login: admin".
  const clause = value.split(/[,;|]|[.!?](?:\s|$)|\s(?:(?:and|or|i|oraz|lub|albo)\s+(?=login|user|admin|pass|has)|(?:login|user|\/)[\s:=]|[-–—]\s|\()/iu)[0] ?? "";
  const plain = clause.trim().split(/\s+/);
  if (plain.length === 1) return bare(first).length >= 3;
  // Several words: a passphrase, a quoted value, or a short clause with a number ("Zima 2026!").
  const numbered = plain.some((word) => DIGIT.test(word) && !isOrdinary(bare(word).replace(/^\d+$/, "")));
  return passphrase || /^["'„“”].*\d.*["'„“”]/u.test(value) || (plain.length <= 5 && numbered && !plain.some((word) => !DIGIT.test(word) && describes(word)));
}

const PASSWORD = "pass(?:words?|phrases?|codes?|wd)|passwort|pwd|psw|pw|has[lł](?:o|a|em)|kod(?:y|u)? dost[eę]pu|pin code|kod pin";
const KEY =
  "(?:api|access|secret|private|licen[cs]e|auth|client|app|ssh|encryption|deploy|bearer|refresh)[ _-]?(?:key|token|secret)s?|klucz(?:e|a)?(?: do)? (?:api|prywatn[ye]|dost[eę]pu|licencyjn[ye]|szyfruj[aą]c[ye])";
const LABEL = new RegExp(`(?<![\\p{L}\\p{N}])(?:(?<password>${PASSWORD})|(?<key>${KEY})|(?<pair>login(?: i has[lł]o)?|user(?:name)?|u[zż]ytkownik|credentials|dane (?:do )?logowania|dane dost[eę]powe|dost[eę]py?|wi-?fi|access|s?ftp|ssh|c?panelu?|loginy|log in|sign in|creds|cms|wordpress|admin|root|konto|account)|(?<weak>tokens?|secrets?|sekret|klucz|key|pass))(?![\\p{L}\\p{N}])`, "giu");
/** "PIN" in capitals: an enamel pin is no code, unless it begins the line and a number ends it ("Pin: 4821"). */
const PIN =
  /(?<![\p{L}\p{N}])(?:PIN|(?<=^\P{L}{0,10})[Pp]in(?=(?: do \p{L}{3,20})?\s?:\s{0,3}\d{4,8}\s*$)|[Kk]od(?= do (?:alarmu|domofonu|drzwi|bramy|furtki|sejfu))|KOD(?= DO (?:ALARMU|DOMOFONU|DRZWI|BRAMY|FURTKI|SEJFU))|(?<=(?:[Dd]oor|DOOR|[Gg]ate|GATE|[Aa]larm|ALARM|[Ee]ntry|ENTRY) )(?:[Cc]ode|CODE))(?![\p{L}\p{N}])/gu;
/** What a code is for, and its value: ": 4821", " do domofonu: 4821". */
const PIN_VALUE =
  /^(?:\s+(?:do\s+)?(?:karty|domofonu|alarmu|drzwi|bramy|furtki|sejfu|telefonu|sim|terminala|konta|kont|bankowości|banku|aplikacji|panelu|kasy|komputera))?\s{0,3}(?:[:=–—-]\s{0,3}|(?:is|to)\s)?(.*)$/isu;

/** "hasło" is a slogan, too, and a crossword entry. */
const SLOGAN =
  /^\s*(?:reklamow|kampani|przewodni|promocyjn|wyborcz|dnia|miesiąca|roku|krzyżów|marketingow|(?:na|w) (?:baner|plaka[tc]|ulot[kc]|slajd|okład[kc]|nagłówku|stopce)|sezonu|akcji|\((?:slogan|motto|claim)\))/iu;
/** "Hasło firmowe", "hasło na stronę": a slogan or a password, so only a value that no slogan has is refused. */
const MAYBE_SLOGAN = /^\s*(?:firm|mark|sklepu|na stron)/iu;
const SLOGAN_BEFORE = /(?:nasze|w nagłówku(?: duże)?|slogan i|motto i|napis i|rabat(?: \d{1,3}%)? na) $/iu;
/** Functions around a password: "password reset: …", "zmiana hasła: …". */
const FUNCTION = /^[\s-]*(?:reset|recover|chang|strength|hash|polic|manager|protect|login|free|generat|less|field|form|rules?|require|zmian|odzysk|przypom)/iu;
const FUNCTION_BEFORE = /(?:reset\p{L}*|zmian\p{L}*|odzyskiwani\p{L}*|przypomn\p{L}*|przypomin\p{L}*|generowani\p{L}*|zapomnian\p{L}*|forgot\p{L}*|recover\p{L}*|chang\p{L}*|bez|z|with|without|by|via)\s+(?:the |a |your )?$/iu;
/** What a password is for, and which one it is: "hasło SSH", "hasło do FTP, SSH i bazy", "hasło bazy danych", "new password". */
const SYSTEM =
  "(?:s?ftp|ssh|wp|wordpress|my ?sql|sql|postgres(?:ql)?|db|ovh|smtp|imap|vpn|crm|erp|cms(?:-?a)?|c?panelu?|phpmyadmin|directadmin|plesk\\p{L}*|sieci|gmail\\p{L}*|google|facebook\\p{L}*|instagram\\p{L}*|allegro|domeny|serwera|server|router\\p{L}*|baz[ayę](?: danych)?|database|hosting\\p{L}*|poczt\\p{L}*|e-?mail\\p{L}*|mail|wi-?fi|admin\\p{L}*|root\\p{L}*)";
const WHICH = "(?:klienta|użytkownika|konta|dostępu|dostępowe|logowania|user|account|now[eay]|star[eay]|domyśln[eay]|testow[eay]|obecne|aktualne|new|old|current|default|test|temporary|\\d{1,2})";
const ABOUT_SYSTEM = new RegExp(`^\\s+(?:(?:do|dla|to|for)\\s+)?(?:${SYSTEM}(?:\\s*(?:,|/|i|oraz|and|&)\\s*${SYSTEM}){0,5}|${WHICH})(?:\\s+[\\p{L}\\d._@-]{1,40}){0,2}\\s*$`, "iu");
/** What may stand before the label of "Hasło - …": nothing, "new" or "FTP", or the login in the same line. */
const DASH_BEFORE = new RegExp(`^\\P{L}*(?:(?:${SYSTEM}|${WHICH})\\s+){0,2}$|(?<!\\p{L})(?:login|user|użytkownik)\\s{0,3}[-–—:]\\s{0,3}\\S{1,40}\\s{0,3}[,;/|]\\s{0,3}$`, "iu");
/** What a label may be about before its colon: "do panelu", "for the admin panel", "(admin)", "WordPress". */
const ABOUT = /^(?:['’]s)?(?:\s*(?:\([^)]{0,60}\)|\[[^\]]{0,60}\]))?(?:\s+(?:admin\p{L}*|root\p{L}*|tymczasow\p{L}*|startow\p{L}*|brzmi|nr\s*\d{1,2}))?(?:\s+(?:to|for|of|in|at|do|dla|od|w|we|na|z|ze|the|our|is|jest|wordpress|ftp|admin|wi-?fi|cms|root|smtp|sql)(?:\s+[^,;:=|]{0,100})?)?\s*$/iu;

const isAbout = (text: string): boolean => (!text.replace(/\([^)]*\)/, "").includes(",") && ABOUT.test(text)) || ABOUT_SYSTEM.test(text);

const ARROW = "(?:[-=–—]{1,3}>|[→➜➔»])";
const JOINED = new RegExp(`^((?:\\s{0,3}\\([^()]{0,60}\\))?[^,;:=|→]{0,120}?|\\s+(?:do|dla|to|for)\\s[^;:=|→]{0,80}?)\\s*(?:${ARROW}|[:=|]+)\\s*(\\S.*)?$`, "su");
const WORD_JOINED = /^([^,;:=|]{0,80}?)(?:['’]s|\s+(?:is|are|will be|to|jest|brzmi|[-–—]))\s+(\S.*)$/su;

/** "e-mail → password → dashboard": a step between two arrows. */
const FLOW_BEFORE = new RegExp(`${ARROW}\\s*(?:\\p{L}{1,20}\\s)?$`, "u");
const FLOW_AFTER = new RegExp(`^\\s*${ARROW}`, "u");
/** "Konto Allegro: MotoCzesci24", "Konto: @studio.ruch24": the name of a profile, which the website links to. */
const PROFILE = /^(?:@[\p{L}\d._]{2,40}|[\p{L}\d._]{3,40})(?=[\s,;/|]|$)/u;
/** "SSH on Ubuntu22.04?" asks about a version, and "US#1204" is the number of a task. */
const NO_SYMBOL = /^\p{L}+\d{1,2}(?:\.\d{1,2}|FA)?\?$|^\p{Lu}{1,4}#\d+\P{L}?$/u;
/** "@Studio.Ruch24": a profile, wherever it stands. */
const HANDLE = /^@[\p{L}\d._]{2,40}[,;]?$/u;
const NETWORK = /(?<![\p{L}\d])x(?![\p{L}\d])|github|threads|twitch|discord|telegram|spotify|instagram|facebook|tiktok|youtube|linkedin|twitter|pinterest|allegro|olx|vinted|etsy|booksy|booking|behance|dribbble|vimeo|soundcloud|bandcamp|patreon|steam|snapcha|mastodon|gitlab|substack|medium|whatsapp|messenger|skype|figma/iu;

/** A value of which only the beginning stands beside its label: "{", "string[] = [", "Map(3) {", or "|" in YAML. */
const OPENING = /^(?:\p{L}+(?:(?:\(\d{1,6}\)|\[\]){1,3}\s*|\s+)(?:=\s*)?)?[{[\s]+$|^[|>][+-]?\d?\s*$/u;
const LIST_MARK = /^\s*(?:[-*•]|\d+[.)])\s+/;

/** Whether what stands after a label is a credential. `next`, `afterNext`: the lines after it, for a label that ends its line. */
function follows(groups: Record<string, string | undefined>, before: string, after: string, next: string, afterNext: string): boolean {
  const joined = JOINED.exec(after);
  const value = joined === null ? undefined : (joined[2]?.replace(OPENING, "") || next.replace(LIST_MARK, ""));
  if (groups["password"] !== undefined || groups["key"] !== undefined) {
    const label = groups["password"] ?? groups["key"] ?? "";
    if (SLOGAN.test(after)) return false;
    if (MAYBE_SLOGAN.test(after)) return tokensOf(value ?? after, 5).some((token) => !token.startsWith("#") && isComplex(token));
    // A label alone in its line, without a colon: the value is the next line.
    if (joined === null && /^\P{L}*$/u.test(before) && !FUNCTION.test(after) && isAbout(after)) {
      const below = next.replace(LIST_MARK, "").trim();
      if (isSecret(tokensOf(below, 1)[0] ?? "") || (after.trim() === "" && !/\s/.test(below) && DIGIT.test(below) && isDistinct(below) && !isTechnical(below))) return true;
    }
    // Where a plain word is a slogan, a step of a form or the name of a service, only a value that looks like one counts.
    const plainWords =
      (/^has/iu.test(label) && SLOGAN_BEFORE.test(before) && /^\s*:/.test(after)) ||
      (FLOW_BEFORE.test(before) && FLOW_AFTER.test(after)) ||
      (groups["key"] !== undefined && !/secret/i.test(label));
    const functional = FUNCTION.test(after) || FUNCTION_BEFORE.test(before) || /em$/iu.test(groups["password"] ?? "");
    if (value !== undefined && !functional && isAbout(joined?.[1] ?? "")) {
      const isKey = (token: string): boolean => (isMixed(token) && !isTechnical(token)) || (groups["key"] !== undefined && /^[A-Za-z]{16,}$/.test(bare(token)));
      if (plainWords ? startsWithCode(value) || tokensOf(value, 4).some(isKey) : givesValue(value, /phrase/i.test(label))) return true;
    } else if (value !== undefined && tokensOf(value, 3).some(isSecret)) return true;
    // "login / password: admin / …"; "required / required" and "Google / LinkedIn" describe the form.
    const both = /(?:login|user(?:name)?|użytkownik)\s?\/\s?$/iu.test(before) ? /^\s?[:=]\s{0,3}([\w.@-]{1,60})\s?\/\s?(?!client|user|klient|gość|guest|staff|editor)(\S{4,60})\s*$/iu.exec(after) : null;
    if (both !== null && (/^admin\W*$/i.test(both[2] ?? "") || !describes(both[2] ?? "")) && (/^(?:admin|user)$/i.test(both[1] ?? "") || !describes(both[1] ?? ""))) return true;
    // "Hasło - swordfish", "Hasło do WP - swordfish": one word after a dash, up to the end of the line.
    const dashed = /^(.{0,60}?)\s[-–—]\s+(\S{4,200})\s*$/su.exec(after);
    if (dashed !== null && !functional && DASH_BEFORE.test(before) && groups["password"] !== undefined && isAbout(dashed[1] ?? "") && givesValue(dashed[2] ?? "", false)) return true;
    const said = WORD_JOINED.exec(after);
    if (said !== null && !functional) {
      const text = said[2] ?? "";
      if (startsWithCode(text) || tokensOf(text, 3).some((token) => isDistinct(token) && !isTechnical(token))) return true;
      if (/\sis\s+$/i.test(after.slice(0, after.length - text.length)) && /^["'„“]?[\p{L}\d-]{4,40}["'”]?[.!]?$/u.test(text) && !describes(text) && !/(?:ed|able|ible|ive|al|ory|ary|ful|ant|ent|ing|less)\W*$/i.test(text)) return true;
    }
    // Without a joint: "hasło do panelu WordPress …", "use password …".
    const words = tokensOf(after, 7);
    if (/^\s+\d{5,}(?![\d\p{L}.,%])(?!\s*(?:pln|zł|users?|znak))/iu.test(after)) return !functional;
    return words.some((word, index) => (index === 0 ? word.length >= 6 && DIGIT.test(word) && isDistinct(word) : isComplex(word)) && !isTechnical(word));
  }
  // "FTP", "jan" and the password, each in a line of its own. Without a colon, or under a panel or a CMS, a line can
  // also be an entry of a menu or a plugin with its version: "Panel", "Faktury2026"; "WordPress", "Divi4.27".
  // After a colon and a login in lower case ("Panel:", "jan") a word with a number is a password, not an entry.
  const named = value === undefined || (/^(?:panel|cms|wordpress)/iu.test(groups["pair"] ?? "") && !(/^[a-z][a-z\d._@-]{1,40}$/.test(next.trim()) && /^\p{L}+\d+$/u.test(afterNext.trim())));
  const listed =
    /^(?:login|user|dane|credentials|s?ftp|ssh|c?panel|cms|wordpress)/iu.test(groups["pair"] ?? "") &&
    [next, afterNext].map((line) => line.trim()).some((line) => isSecret(line) && !/\s/.test(line) && !(named && /^\p{L}+\d+(?:\.[\dx]+){0,3}\+?$/u.test(line)));
  if (value === undefined && listed && /^\P{L}*$/u.test(before) && after.trim() === "") return true;
  if (value === undefined && /^pass$/i.test(groups["weak"] ?? "")) return tokensOf(after.replace(/^\s*[-–—]/, ""), 1).some(isComplex);
  // "Login admin …", "Token is …": without a colon only what no name is, a value with a symbol or a long key.
  if (value === undefined && /^(?:login|user|dane|credentials|s?ftp|ssh|token|secret|sekret|klucz)/iu.test(groups["pair"] ?? groups["weak"] ?? "") &&
    tokensOf(after, 3).some((token) => LOWER_CASE_KEY.test(bare(token)) || (isSecret(token) && /[!@#$%^&*?=]/.test(token) && !HANDLE.test(token) && !NO_SYMBOL.test(token)))) return true;
  if (value === undefined) return /^\s*[/]\s*(\S+)/.test(after) && tokensOf(after.replace(/^\s*\//, ""), 1).some(isMixed);
  // "user: admin pass: …", '"pass":"…"', "db_pass = …"; "Ski pass: Zakopane" is a ticket.
  if (/^pass$/i.test(groups["weak"] ?? "") && /["'_]$|(?:login|user|admin)/i.test(before) && /^["']?\p{L}{4,}/u.test(value) && !describes(value.split(/\s/)[0] ?? "")) return true;
  if (groups["weak"] !== undefined) return tokensOf(value, 3).some((token) => bare(token).length >= 8 && DIGIT.test(token) && isDistinct(token));
  // "login: admin / …", "dane logowania: admin, …": the login itself may hold digits.
  const isAccount = /^(?:konto|account)$/iu.test(groups["pair"] ?? "");
  // "Login Instagram: @studio24": a profile, alone or before a remark; before a single other word, or a value that the
  // text calls its password, it is the login of a pair.
  const first = tokensOf(value, 1)[0] ?? "";
  const rest = value.trimStart().slice(first.length);
  const remark = rest.replace(/^.*(?:has[lł]o(?:\s+to)?|pass(?:word)?(?:\s+is)?)(?!\p{L})/iu, "").split(/\s+/).filter((word) => /[\p{L}\d]/u.test(word));
  // "hasło …, prosimy o link": a password that the text names and that ends its clause.
  const given = [...rest.matchAll(/(?<!\p{L}|pod )(?:has[lł](?:o|em)(?:\s+(?:to|jest|brzmi))?|(?:pass(?:word|code)?|pwd|pw)(?:\s+is)?)(?:\s?[:=–—-])?\s+["'„“]?(n\.d|[\p{L}\d]\S*?)["'”]?(?=[,;.!)]|\s+(?:\(|(?:[–—-]|i|oraz|and)\s)|\s*$)/giu)];
  const alone = !/^\s*[/|]/.test(rest) && given.every((match) => describes(match[1] ?? "") || SLOGAN.test(match[1] ?? "")) && (remark.length !== 1 || describes(remark[0] ?? "") || NETWORK.test(remark[0] ?? ""));
  const handle = /^(?:login|user(?:name)?|panelu?)$/iu.test(groups["pair"] ?? "") && HANDLE.test(first) && alone ? first.length : 0;
  const profile = isAccount ? PROFILE.exec(value)?.[0] : undefined;
  const linked = profile !== undefined && !(profile.length >= 12 && isRandom(profile)) && !LOWER_CASE_KEY.test(profile) && !ADDRESS_LIKE.some((pattern) => pattern.test(bare(tokensOf(value, 1)[0] ?? ""))) && (profile.startsWith("@") || NETWORK.test(`${before.slice(-12)}${joined?.[1] ?? ""}`));
  // "Wi-Fi: sieć Hotel_Goscie24": the name of the network.
  const network = /^wi/iu.test(groups["pair"] ?? "") ? (/^(?:sieć|network|ssid):?\s+[^\s,;/|]{1,40}/iu.exec(value)?.[0].length ?? 0) : 0;
  if (tokensOf(value.trimStart().slice(linked ? profile.length : network + handle), 6).some((token) => isSecret(token) && !(isAccount && HANDLE.test(token)))) return true;
  const pair = /^\S{1,60}?\s*[/|,;]\s*(\S+)/.exec(value);
  if (pair !== null && bare(pair[1] ?? "").length >= 6 && isDistinct(pair[1] ?? "") && !isTechnical(pair[1] ?? "") && !(isAccount && HANDLE.test(pair[1] ?? ""))) return true;
  return listed;
}

/** "reddit.com/user/Name24", "shop.com/login?return=…": the label is a part of a web address. */
const inAddress = (text: string, start: number, end: number): boolean =>
  /^(?:\/[\w.@-]+(?:[/?#]|$)|(?:\.\w{2,5})?\?)/.test(text.slice(end, end + 100).split(/\s/)[0] ?? "") &&
  /(?<!\S)[\w-]{1,60}(?:\.[\w-]{1,60}){1,6}(?:\/\S{0,200})?\/$/.test(text.slice(Math.max(0, start - 200), start));

/** "Wi-Fi: klon / …", "jan@example.com / …": a login and, at the end of the line, what is no other word. */
const LOGIN_PAIR =
  /(?::\s{0,3}[\w.@+-]{1,60}\s{0,3}\/(?=\s)|(?:^|\s)[\w.+-]{1,60}@[\w-]{1,60}\.[\w.-]{1,60}(?:\s{0,3}[/|,;–—-]?(?=\s)|\s{0,3}:))\s{0,3}(\S{6,200})\s*$/u;

/**
 * The line without its "https://…" addresses, for the labels that name a login: "panel" or "login" inside an address is
 * none, and addressWithPassword() reads the address itself. The address of a panel stays the label "panel", and the
 * punctuation after an address stays, as it belongs to the sentence: "Panel https://example.com: jan / …".
 */
const withoutAddresses = (line: string): string =>
  line.replace(/https?:\/\/[^\s,;|]{1,2000}/gi, (match) => {
    const end = /[).:]{0,5}$/.exec(match)?.[0] ?? "";
    return `${/[/.-](?:admin\w{0,20}|login|c?panel)(?=[/.?:-]|$)/i.test(match.slice(0, match.length - end.length)) ? "panel" : ""}${end}`;
  });

/** "**Password:** x", "`x`" and "<b>": the marks say nothing here. The address of a panel is part of what a label is about. */
const plain = (text: string): string =>
  text.replace(/<\/?[a-z]{1,10}>|\*\*|__|`|["'](?=\s{0,3}[:=])/gi, "").replace(/«([^«»]{1,60})»/g, "$1").replace(/(?<![\p{L}\p{N}])[a-z][a-z+.-]{1,10}:\/\//giu, "");

function labelled(line: string, next: string, afterNext: string): boolean {
  // "dbPassword" is a label, too; "SkiPass" is a name.
  const prepared = (raw: string): string =>
    plain(raw)
      .replace(/(?<=\p{Ll})(?=(?:Password|Passwd|Pwd)\s{0,3}[=:])/gu, " ")
      .replace(/\*(?=[:=\s]|$)|(?<=^|\s)\*(?=\p{L})/gu, "");
  const text = prepared(line);
  const following = plain(next);
  const unlinked = prepared(withoutAddresses(line));
  for (const strong of [true, false]) {
    const read = strong ? text : unlinked;
    for (const match of read.matchAll(LABEL)) {
      const end = match.index + match[0].length;
      const groups = match.groups ?? {};
      if ((groups["password"] !== undefined || groups["key"] !== undefined) !== strong || (groups["pair"] !== undefined && inAddress(read, match.index, end))) continue;
      if (follows(groups, read.slice(Math.max(0, match.index - 40), match.index), read.slice(end, end + WINDOW), following.slice(0, WINDOW), afterNext.slice(0, WINDOW))) return true;
    }
  }
  for (const match of text.matchAll(PIN)) {
    const rest = text.slice(match.index + match[0].length, match.index + 60);
    const value = PIN_VALUE.exec(rest)?.[1] ?? "";
    // The comma or full stop after "4821" belongs to the sentence; in "1500.50" it belongs to the number.
    if (startsWithCode((value === "" && /[:=]\s*$/.test(rest) ? following.trim() : value).replace(/(?<=\d)[.,](?!\d)/g, ";"))) return true;
  }
  const paired = LOGIN_PAIR.exec(unlinked)?.[1];
  // "biuro@example.com - tel.+48…", "IG:@studio24", "pon-pt=8-16h": other ways to reach the same office.
  return paired !== undefined && !/^(?:(?:tel|kom|mob|fax|phone|ig|fb|nip)[.:=]|\p{L}{2,10}[.:][+@]|(?:pon|pn|mon)\.?[-–])/iu.test(paired) && isComplex(paired) && (/[!@#$%^&*?+=]/.test(paired) || isRandom(bare(paired))) && !HANDLE.test(paired) && !paired.startsWith("+");
}

/** "User: jan" and "Pass: …" in lines next to each other; "Ski pass: Zakopane" alone is a ticket. */
const PASS_LINE = new RegExp(`^\\P{L}*(?:(?:${SYSTEM}|user|app)\\s)?pass\\s{0,3}[:=]\\s{0,3}(\\S{4,60})\\s*$`, "iu");
const LOGIN_LINE = new RegExp(`^\\P{L}*(?:(?:${SYSTEM}|\\p{L}{2,5})\\s)?(?:user(?:\\s?name)?|login|użytkownik)\\s{0,3}[:=]\\s{0,3}\\S`, "iu");
const passOfLogin = (line: string, neighbours: readonly string[]): boolean => {
  const value = PASS_LINE.exec(plain(line))?.[1];
  return value !== undefined && !describes(value) && neighbours.some((other) => LOGIN_LINE.test(plain(other)));
};

const CELL_LABEL = new RegExp(`^["'*\\s]*(?:${PASSWORD})["'*\\s]*$`, "iu");

/** The lines whose cell under the heading "Password" holds one, in a table or a pasted sheet. */
function passwordCells(lines: readonly string[]): number[] {
  const found: number[] = [];
  let column: { separator: string; index: number } | undefined;
  for (const [number, line] of lines.entries()) {
    if (line.trim() === "") {
      column = undefined;
      continue;
    }
    if (column !== undefined && isComplex((line.split(column.separator)[column.index] ?? "").trim())) found.push(number);
    for (const separator of ["\t", "|", ";", ","]) {
      const cells = line.includes(separator) ? line.split(separator) : [];
      const index = cells.findIndex((cell) => cell.length <= 40 && CELL_LABEL.test(cell));
      if (index !== -1) column = { separator, index };
    }
  }
  return found;
}

/** Entries of a list without a mark: "jan: …" or "jan / …"; up to two words and one that looks like a password. */
const ENTRY_FORMS = [
  /^\s*[^\s:=]{1,60}(?: {1,8}[^\s:=]{1,60}){0,2}(?:\s?[:=]|\s[/|–-]\s)\s*\S/,
  /^\s*(?:\S{1,60}\s+){0,2}(?=\S*[\d!@#$%^&*?+=])\S{4,}\s*$/,
];

/** A label of several values, and what stands after it: the list can begin in its line. */
const LIST_LABEL =
  /(?<![\p{L}\p{N}])(?:pass(?:word|phrase|code)s|has[lł]a|keys|klucze|tokens|secrets|credentials|creds|dane (?:do )?logowania|dane dost[eę]powe|dost[eę]py|loginy|logins)(?![\p{L}\p{N}])[^:=]{0,100}[:=]\s*(\S.*)$/iu;

/** An empty line, or what a tool draws below a line of code: "~~~~", "  |   ^". It is no value, and no end of a list. */
const UNDERLINE = /^[\s~^|]*$/;

const isMarked = (line: string): boolean => /^\s*(?:[-*•+–—]|\d+[.)])\s/.test(line);
const indentOf = (line: string): number => line.length - line.trimStart().length;

/**
 * Whether a line belongs to the list that begins with `first`: with a mark, or indented at least as far. Only an entry with
 * a mark follows after an empty line; tools indent most of their output, and that list would not end.
 */
function continuesList(first: string, line: string, isNext: boolean): boolean {
  const deeper = indentOf(line) - indentOf(first);
  if (isMarked(line)) return deeper >= 0 && (isNext || isMarked(first));
  return isNext && (deeper > 0 || (deeper === 0 && !isMarked(first)));
}

/**
 * Every credential the text seems to hold, in the order of the lines. `last` is the last line it can stand on: a label can
 * have its value in one of the next two lines that are not empty, or a list of values that begins there or in its own line.
 */
export function credentialsIn(text: string): (CredentialFinding & { last: number })[] {
  // The same letters however they were typed: composed, with a soft hyphen inside a word, or with a full-width colon.
  const lines = text.normalize("NFC").replaceAll("\u00ad", "").replaceAll("\uff1a", ":").split("\n");
  const found: (CredentialFinding & { last: number })[] = [];
  let next = "";
  let afterNext = "";
  let nextAt = 0;
  let afterNextAt = 0;
  /** Whether the next line follows directly, without an empty one. */
  let isNext = false;
  /** For each form the last line of the list that begins in the next line; 0 when none does. */
  let lists = ENTRY_FORMS.map(() => 0);
  /** For each line the last one of the list that begins there with a mark or an indentation, and the next that is not empty. */
  const ends: number[] = [];
  const below: number[] = [];
  for (let index = lines.length - 1; index >= 0; index--) {
    const line = lines[index] ?? "";
    if (UNDERLINE.test(line)) {
      isNext &&= line.trim() !== "";
      continue;
    }
    // Below a bracket that opens the value directly follows.
    const [value, afterValue] = isNext || !/[{[]\s*$/.test(line) ? [next, afterNext] : ["", ""];
    let above = index - 1;
    while (above > 0 && (lines[above] ?? "").trim() === "") above--;
    const kind: CredentialKind | undefined = PRIVATE_KEY.test(line)
      ? "a private key"
      : KNOWN_FORMATS.test(line) || HEADER.test(line)
        ? "a key in a known format"
        : addressWithPassword(line)
          ? "a web address with a password or a key"
          : SETTING.test(line) || COMMAND.test(line) || labelled(line, value, afterValue) || passOfLogin(line, [lines[above] ?? "", next])
            ? "a password or a key"
            : undefined;
    if (kind !== undefined) {
      const isBelow = kind === "a password or a key" && labelled(line, value, afterValue) && !labelled(line, "", "");
      const own = LIST_LABEL.exec(line)?.[1] ?? "";
      const like = lists.filter((_, at) => ENTRY_FORMS[at]?.test(own));
      const end = ends[nextAt] ?? 0;
      const isDeeper = indentOf(next) > indentOf(line);
      const last = [index + 1];
      if (isBelow) last.push(nextAt, afterNextAt, ...lists, isDeeper || isMarked(next) ? end : 0);
      else if (isNext && like.length > 0) last.push(...like, isDeeper ? end : 0);
      found.push({ line: index + 1, kind, last: Math.max(...last) });
    }
    lists = ENTRY_FORMS.map((form, at) => (form.test(line) ? Math.max(isNext ? (lists[at] ?? 0) : 0, index + 1) : 0));
    let end = index + 1;
    below[end] = nextAt;
    for (let other = nextAt; other > 0 && continuesList(line, lines[other - 1] ?? "", other === end + 1); other = below[end] ?? 0) end = ends[other] ?? other;
    ends[index + 1] = end;
    afterNext = next;
    next = line;
    afterNextAt = nextAt;
    nextAt = index + 1;
    isNext = true;
  }
  found.push(...passwordCells(lines).map((row) => ({ line: row + 1, kind: "a password or a key" as const, last: row + 1 })));
  return found.sort((a, b) => a.line - b.line);
}

/** The first credential the text seems to hold, or undefined. */
export const findCredential = (text: string): CredentialFinding | undefined => credentialsIn(text)[0];

export const NO_CREDENTIALS =
  "A brief must hold none, because the plan and the report repeat it: remove it, and give it only when a workflow asks for that access, never in a brief. If it is none, word it differently, for example 'slogan' instead of 'hasło'.";

type Path = readonly (string | number)[];

/** A name of a field that may stand in a message; any other can be a pasted line of the brief. */
export const FIELD_NAME = /^[A-Za-z_][\w-]{0,39}$/;

/** Every text of a value with its path: the names of the fields too, and a list of texts also as one text. */
function textsOf(value: unknown, path: Path = []): { path: Path; text: string }[] {
  if (typeof value === "string") return [{ path, text: value }];
  if (Array.isArray(value)) {
    const items = value.flatMap((item, index) => textsOf(item, [...path, index]));
    // "Password:" can be one entry of a list and its value the next.
    const joined = value.length > 1 && value.every((item) => typeof item === "string") && items.every(({ text }) => findCredential(text) === undefined);
    return joined ? [{ path, text: value.join("\n") }] : items;
  }
  if (typeof value === "object" && value !== null) {
    return Object.entries(value).flatMap(([key, item]) => {
      const here = [...path, FIELD_NAME.test(key) && findCredential(key) === undefined ? key : "(unnamed field)"];
      return [{ path: here, text: key }, ...textsOf(item, here)];
    });
  }
  return [];
}

/** A message for each text of a brief that seems to hold a credential. It says where, and never what. */
export function credentialIssues(brief: unknown): { path: Path; message: string }[] {
  return textsOf(brief).flatMap(({ path, text }) => {
    const found = findCredential(text);
    if (found === undefined) return [];
    const where = text.includes("\n") ? `line ${found.line} looks` : "looks";
    return [{ path, message: `${where} like it holds ${found.kind}. ${NO_CREDENTIALS}` }];
  });
}
