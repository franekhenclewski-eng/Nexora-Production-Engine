import { z } from "zod";
import { KEBAB_CASE_ID, MAX_SLUG_LENGTH } from "../knowledge/identifiers.js";
import { BUDGET_TIERS, CONTENT_READINESS, DESIGN_CHARACTERS, PROJECT_TYPES } from "../knowledge/vocabulary.js";
import { credentialIssues, FIELD_NAME, findCredential } from "./credentials.js";

/** Most items a brief list (features, KPIs, regions, competitors, mustUse, locales) may hold. */
export const MAX_LIST_ITEMS = 200;
/** Most characters (Unicode code points, after trimming) in one brief string field. */
export const MAX_STRING_LENGTH = 2000;
/** Most characters (Unicode code points) in the free-form `notes` field. */
export const MAX_NOTES_LENGTH = 20000;

/** Scripts that write some words with a joiner: it decides how the letters beside it look (Persian, Hindi, Sinhala). */
const JOINING_SCRIPTS = ["Arab", "Syrc", "Mong", "Deva", "Beng", "Guru", "Gujr", "Orya", "Taml", "Telu", "Knda", "Mlym", "Sinh"];
/** A letter, no mark: U+0951 or the invisible U+180B may stand on a Latin letter too. */
const JOINING_LETTER = String.raw`(?=\p{L})[${JOINING_SCRIPTS.map((script) => String.raw`\p{scx=${script}}`).join("")}]`;
/** The marks on such a letter, without the invisible variation selectors. */
const ITS_MARKS = String.raw`(?:(?![\u180B-\u180F\uFE00-\uFE0F])\p{M}){0,4}`;
/** The signs that silence a vowel: Bengali and Kannada write one between the joiner and the next letter ("র\u200D্যাম"). */
const VIRAMA = String.raw`[\u094D\u09CD\u0A4D\u0ACD\u0B4D\u0BCD\u0C4D\u0CCD\u0D4D\u0DCA]`;

/** Controls, invisible characters and those that turn the direction of a text, without the two joiners. */
const CONTROL = String.raw`[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u061C\u200B\u200E\u200F\u202A-\u202E\u2060\u2066-\u2069\uFEFF]`;
/** Not where U+200D holds an emoji sequence together. */
const NOT_IN_EMOJI = String.raw`(?!(?<=[\p{Extended_Pictographic}\p{Emoji_Modifier}]\uFE0F?)\u200D\p{Extended_Pictographic})`;
/** Not between two such letters, and not after a Malayalam letter with virama, where U+200D spells a final consonant in older texts. */
const NOT_IN_WORD = String.raw`(?!(?<=${JOINING_LETTER}${ITS_MARKS})[\u200C\u200D]${VIRAMA}?${JOINING_LETTER})(?!(?<=(?=\p{L})\p{scx=Mlym}\u0D4D)\u200D)`;

/**
 * Characters a brief string must not contain: C0 controls other than tab and newline (so also NUL and
 * a carriage return outside a CRLF line end), DEL, the C1 controls U+0080-U+009F, the zero-width
 * characters U+200B, U+2060 and U+FEFF, and the bidirectional formatting characters
 * (Bidi_Control) U+061C, U+200E, U+200F, U+202A-U+202E and U+2066-U+2069. Free text except `notes`,
 * the website address and the locales are trimmed first (String.prototype.trim; the enum and date
 * fields must match exactly), which removes a leading or trailing U+000B, U+000C, carriage return or
 * U+FEFF (a BOM) of these; U+200B, U+200C and U+2060 are not whitespace, so they are rejected
 * at the ends of the string too. The joiners U+200C and U+200D are allowed only between two letters of a script whose
 * spelling needs them (JOINING_SCRIPTS). U+200D is also allowed after a Malayalam consonant with virama, at the end of a
 * word too, and inside an emoji sequence (after a pictograph or skin-tone modifier, optionally with U+FE0F, and before a
 * pictograph), so emoji such as "👩‍💻" still pass.
 */
export const FORBIDDEN_CHARACTER = new RegExp(String.raw`${CONTROL}|${NOT_IN_WORD}(?:\u200C|${NOT_IN_EMOJI}\u200D)`, "u");

/** The same for a path, which people type and compare by eye: there a joiner in a word is refused too. */
export const FORBIDDEN_IN_PATH = new RegExp(String.raw`${CONTROL}|\u200C|${NOT_IN_EMOJI}\u200D`, "u");

const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;

/** Length in Unicode code points, so an emoji counts as one character. */
function codePointLength(value: string): number {
  return [...value].length;
}

/** Names the first forbidden character, e.g. "... characters (found U+200B)". */
function forbiddenCharacterMessage(input: unknown): string {
  const found = typeof input === "string" ? FORBIDDEN_CHARACTER.exec(input)?.[0] : undefined;
  const codePoint = found?.codePointAt(0)?.toString(16).toUpperCase().padStart(4, "0");
  return `must not contain control, zero-width or bidirectional formatting characters${codePoint ? ` (found U+${codePoint})` : ""}`;
}

/**
 * Shared checks of every brief string: a length cap and no forbidden (invisible or control) characters.
 * A Windows line end (CRLF) becomes a newline first, as YAML already reads it, so text typed on Windows
 * passes from a JSON brief too; a carriage return alone is refused.
 */
function safeString(schema: z.ZodString, maxLength: number): z.ZodString {
  return schema
    .overwrite((value) => value.replaceAll("\r\n", "\n"))
    .refine((value) => codePointLength(value) <= maxLength, {
      error: `must be at most ${maxLength} characters`,
      abort: true,
    })
    .refine((value) => !FORBIDDEN_CHARACTER.test(value), {
      error: (issue) => forbiddenCharacterMessage(issue.input),
      abort: true,
    });
}

/**
 * Free text of a brief: trimmed, non-empty, at most MAX_STRING_LENGTH characters, no forbidden
 * characters, and at least one letter or digit (so "---", "🎂" or a lone zero-width space is rejected,
 * while Polish diacritics and emoji next to words still pass).
 */
function briefText(requiredMessage?: string): z.ZodString {
  const nonEmpty = z
    .string()
    .trim()
    .min(1, requiredMessage === undefined ? { abort: true } : { error: requiredMessage, abort: true });
  return safeString(nonEmpty, MAX_STRING_LENGTH).refine((value) => LETTER_OR_DIGIT.test(value), {
    error: "must contain at least one letter or digit",
  });
}

/** A brief list: at most MAX_LIST_ITEMS items. */
function briefList<T extends z.ZodType>(item: T) {
  return z.array(item).max(MAX_LIST_ITEMS, `must have at most ${MAX_LIST_ITEMS} items`);
}

/** Slugs that cannot name a folder: device names that OneDrive and Windows reserve. */
export const RESERVED_FOLDER_NAME = /^(?:con|prn|aux|nul|com\d|lpt\d)$/;

/**
 * Project slug: a folder name, so only lower-case ASCII letters and digits in words joined by single
 * hyphens, and no name that OneDrive and Windows reserve. Apart from surrounding whitespace, which is
 * trimmed as in every brief text, another form is refused, not converted, so the folder is always named
 * as the brief says.
 */
const SlugSchema = z
  .string()
  .trim()
  .max(MAX_SLUG_LENGTH, `must be at most ${MAX_SLUG_LENGTH} characters`)
  .regex(KEBAB_CASE_ID, 'must be lower-case ASCII letters and digits joined by single hyphens, e.g. "piekarnia-zloty-klos"')
  .refine((slug) => !RESERVED_FOLDER_NAME.test(slug), {
    error: 'must be another name: OneDrive and Windows reserve this one, so no folder can have it; add a word, e.g. "-project"',
  });

/** Names that only a computer itself or a private network knows. */
const PRIVATE_NAME = /(?:^|\.)(?:localhost|localdomain|local|internal|intranet|private|corp|home|lan|home\.arpa)$/;

/**
 * Website address of the client's current site. People usually write it without a scheme
 * ("www.example.com", "//www.example.com"), so "https://" is added when no "scheme://" is present; the
 * length limit applies to the address with its scheme, so the value kept is itself valid. Afterwards only
 * http(s) URLs with a public host name and no credentials are accepted — never javascript:,
 * mailto:, file: or similar values. An IP address in any spelling, "localhost" and the names of a private network are
 * refused (NX-AUD-186): nobody else can open such a site, and an agent sent to audit it would look around inside a network.
 * A public name that leads to a private address shows only in a lookup, which planning never does. Whitespace, a backslash
 * and more than two slashes after the scheme are refused: the URL parser repairs them, so it would check another address
 * than the one kept.
 */
const WebsiteUrlSchema = safeString(z.string().trim(), MAX_STRING_LENGTH)
  .transform((value) => (/^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? value : `https://${value.replace(/^\/\//, "")}`))
  .refine((value) => codePointLength(value) <= MAX_STRING_LENGTH, {
    error: `must be at most ${MAX_STRING_LENGTH} characters, including https://`,
    abort: true,
  })
  .refine((value) => {
    if (/[\s\\]|^[^:]*:\/{3}/.test(value)) return false;
    try {
      const url = new URL(value);
      return (
        (url.protocol === "http:" || url.protocol === "https:") &&
        url.username === "" &&
        url.password === "" &&
        // The parser has already made one spelling of all of them: "2130706433" and "0x7f.1" are "127.0.0.1", which ends in a digit.
        /^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:[a-z]+|xn--[a-z0-9-]+)$/.test(url.hostname) &&
        !PRIVATE_NAME.test(url.hostname)
      );
    } catch {
      return false;
    }
  }, "must be the public address of a website (http or https), e.g. https://example.com or www.example.com, and no IP address or name inside a network");

/**
 * A host name made of labels that start and end with a letter or digit, under an alphabetic (or
 * punycode) top-level domain: no IP address ("192.168.0.1", or "1.2", which URL reads as 1.0.0.2).
 */
export const DOMAIN_NAME =
  /^(?!-)[a-z0-9-]{1,63}(?<!-)(?:\.(?!-)[a-z0-9-]{1,63}(?<!-))*\.(?:[a-z]{2,63}|xn--[a-z0-9-]+)$/;

/**
 * Domain name the new website uses ("example.com", "www.example.pl"), without scheme, path or port.
 * Canonicalized to lowercase (internationalized names in punycode, as browsers resolve them). Punycode is
 * longer than the name given, so the length limit applies to it too: the value kept is itself valid.
 */
const DomainSchema = safeString(z.string().trim(), MAX_STRING_LENGTH).transform((value, ctx) => {
  try {
    const url = new URL(`https://${value}`);
    if (/^[^/:?#@\s]+$/.test(value) && url.pathname === "/" && DOMAIN_NAME.test(url.hostname)) {
      if (codePointLength(url.hostname) <= MAX_STRING_LENGTH) return url.hostname;
      ctx.addIssue({ code: "custom", message: `must be at most ${MAX_STRING_LENGTH} characters in its canonical form` });
      return z.NEVER;
    }
  } catch {
    // reported below
  }
  ctx.addIssue({ code: "custom", message: 'must be a domain name (e.g. "example.com")' });
  return z.NEVER;
});

/**
 * BCP 47 language tag, canonicalized ("EN" -> "en", "en-gb" -> "en-GB"); invalid tags are rejected. The
 * canonical tag can be longer ("sh" -> "sr-Latn"), so the length limit applies to it too: the value kept is
 * itself valid.
 */
const LocaleSchema = safeString(z.string().trim().min(2), MAX_STRING_LENGTH).transform((tag, ctx) => {
  try {
    const [canonical] = Intl.getCanonicalLocales(tag);
    if (canonical !== undefined) {
      if (codePointLength(canonical) <= MAX_STRING_LENGTH) return canonical;
      ctx.addIssue({ code: "custom", message: `must be at most ${MAX_STRING_LENGTH} characters in its canonical form` });
      return z.NEVER;
    }
  } catch {
    // reported below
  }
  ctx.addIssue({ code: "custom", message: 'must be a valid BCP 47 language tag (e.g. "pl", "en-GB")' });
  return z.NEVER;
});

const COLOR_MESSAGE = 'must be a colour as "#rrggbb" or "#rgb", in quotes (in YAML an unquoted # starts a comment)';
/**
 * A colour as brand guidelines give it for the web: "#7A1F3D" or "#abc", kept as "#7a1f3d". Another form (rgb(), a name, a
 * Pantone or CMYK value, one with transparency) is refused, so that whoever writes the brief converts it and sees the result.
 */
const ColorSchema = z
  .string(COLOR_MESSAGE)
  .trim()
  .regex(/^#(?:[0-9a-f]{3}){1,2}$/i, COLOR_MESSAGE)
  .overwrite((value) => value.toLowerCase().replace(/^#(.)(.)(.)$/, "#$1$1$2$2$3$3"));

/**
 * The minimal project brief (NEXORA principle: minimal project intake).
 *
 * Only five things are required: project name, purpose, primary outcome, primary audience and at
 * least one essential feature. Everything else is optional — NEXORA analyses the gaps and documents
 * assumptions instead of asking repeated questions.
 */
export const ProjectBriefSchema = z
  .object({
    project: z
      .object({
        name: briefText("project.name is required"),
        /**
         * Stable id of the project, naming its working folder, its repository and its Microsoft 365 subfolder. Derived
         * from the name when absent (projectSlug, src/plan/identity.ts); set it when another project
         * already uses that slug, or to keep the folders when the name changes.
         */
        slug: SlugSchema.optional(),
        purpose: briefText("project.purpose is required"),
        type: z.enum(PROJECT_TYPES).optional(),
        /** BCP 47 language tags, e.g. ["pl", "en"]. First entry is the primary locale. */
        locales: briefList(LocaleSchema).min(1).optional(),
      })
      .strict(),
    business: z
      .object({
        name: briefText().optional(),
        industry: briefText().optional(),
        brandContext: briefText().optional(),
        existingWebsite: WebsiteUrlSchema.optional(),
        /** Domain the new website uses, when already decided; settles the domain gap. */
        domain: DomainSchema.optional(),
        /**
         * Informational only: validated and carried in the plan's `brief` (so also covered by
         * `briefDigest`), but no planning rule reads it, so it changes nothing else in the plan.
         */
        competitors: briefList(briefText()).optional(),
      })
      .strict()
      .optional(),
    goals: z
      .object({
        primaryOutcome: briefText("goals.primaryOutcome is required"),
        kpis: briefList(briefText()).optional(),
      })
      .strict(),
    audience: z
      .object({
        primary: briefText("audience.primary is required"),
        regions: briefList(briefText()).optional(),
      })
      .strict(),
    features: briefList(briefText()).min(1, "at least one essential feature is required"),
    constraints: z
      .object({
        budgetTier: z.enum(BUDGET_TIERS).optional(),
        /** ISO date (YYYY-MM-DD). */
        deadline: z.iso.date().optional(),
        preferredStack: briefText().optional(),
        hosting: briefText().optional(),
        mustUse: briefList(briefText()).optional(),
      })
      .strict()
      .optional(),
    assets: z
      .object({
        logo: z.boolean().optional(),
        brandGuidelines: z.boolean().optional(),
        content: z.enum(CONTENT_READINESS).optional(),
        /**
         * Informational only: validated and carried in the plan's `brief` (so also covered by
         * `briefDigest`), but no planning rule reads it (content readiness comes from `content`), so it
         * changes nothing else in the plan.
         */
        images: z.enum(CONTENT_READINESS).optional(),
      })
      .strict()
      .optional(),
    /**
     * What the design starts from. Without a character `business.industry` decides for a company website or a modernization,
     * when the engine knows the trade, and otherwise the kind of site. The client approves the design in every case.
     */
    design: z
      .object({
        character: z.enum(DESIGN_CHARACTERS).optional(),
        /** The main colour of the brand: buttons and coloured sections. */
        primaryColor: ColorSchema.optional(),
      })
      .strict()
      .optional(),
    /**
     * Free-form; may be empty, but is capped at MAX_NOTES_LENGTH characters and has no forbidden characters.
     * Read only for a redesign or migration, the platform being left and the language the brief is written
     * in; a sentence that names a capability or a language of the site the plan lacks, or refuses a capability it
     * has (or a language, in the bare form "No German version"), gives a question (notes-requirements gap), never
     * work. Requirements belong in features, constraints and project.locales.
     */
    notes: safeString(z.string(), MAX_NOTES_LENGTH).optional(),
  })
  .strict()
  .superRefine((brief, ctx) => {
    for (const { path, message } of credentialIssues(brief)) ctx.addIssue({ code: "custom", path: [...path], message });
  });

export type ProjectBrief = z.infer<typeof ProjectBriefSchema>;

export type BriefValidationResult =
  | { ok: true; brief: ProjectBrief }
  | { ok: false; errors: string[]; pretty: string };

/** Names the unknown fields that look like field names. */
function unknownFieldMessage(issue: z.core.$ZodRawIssue): string | undefined {
  if (issue.code !== "unrecognized_keys") return undefined;
  const named = (issue["keys"] as string[]).filter((key) => FIELD_NAME.test(key) && findCredential(key) === undefined);
  return named.length > 0
    ? `Unrecognized ${named.length > 1 ? "keys" : "key"}: ${named.map((key) => JSON.stringify(key)).join(", ")}`
    : "Unrecognized key (its name is not repeated here)";
}

/**
 * Validate unknown input (parsed YAML/JSON) as a ProjectBrief. Never throws. A brief that seems to hold a password or a
 * key is refused (credentials.ts). No message repeats a value of the brief; an unknown field is named.
 */
export function validateBrief(input: unknown): BriefValidationResult {
  const result = ProjectBriefSchema.safeParse(input, { error: unknownFieldMessage });
  if (result.success) return { ok: true, brief: result.data };
  const errors = result.error.issues.map((issue) => {
    const path = issue.path.map(String).join(".");
    return path ? `${path}: ${issue.message}` : issue.message;
  });
  return { ok: false, errors, pretty: z.prettifyError(result.error) };
}
