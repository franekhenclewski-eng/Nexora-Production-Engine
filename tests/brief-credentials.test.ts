/**
 * A brief that seems to hold a password or a key is refused before anything is written, and no message repeats it
 * (GF-0113, GF-0120 to GF-0123). The tests check the boundary: what goes in, and that nothing of it comes out. The
 * examples are put together from parts, so that no secret scanner takes one for a real key.
 */
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parse } from "yaml";
import { findCredential } from "../src/brief/credentials.js";
import { parseBrief } from "../src/brief/load.js";
import { validateBrief } from "../src/brief/schema.js";
import type { ProjectBrief } from "../src/index.js";
import { EXIT_ERROR, EXIT_OK, main } from "../src/cli.js";
import { buildPlan } from "../src/plan/build.js";
import { digestBrief } from "../src/plan/identity.js";
import { readPlan } from "../src/plan/read.js";
import { renderPlanMarkdown } from "../src/report/markdown.js";

const mixed = ["Zima", "2026", "!"].join("");
const word = ["sword", "fish"].join("");
const plain = ["sword", "fish"].join("");
const serial = ["AB12C", "DE34F", "GH56I", "JK78L"].join("-");
const year = ["Klon", "2026"].join("");
const product = ["Word", "Press", "2026", "!"].join("");
const at = ["@Klon", "2026"].join("");
const version = ["Word", "press", "24", "!"].join("");
const lower = ["klon", "2026"].join("");
/** As password managers make them: no symbol, and no two digits side by side. */
const random = ["x7Kq", "9mPz", "2LwR"].join("");
const long = ["A", "b", "1"].join("").repeat(100);
const hex = ["9f8e7d6c", "5b4a3928", "1706f5e4", "d3c2b1a0"].join("");
const alnum = ["aB3dE5fG7h", "J9kL1mN3pQ", "5rS7tU9vW1", "xY3zA5bC7d", "E9fG1hJ3kL"].join("");

/** [what is typed, the piece that must appear nowhere] */
const HISTORICAL: [string, string, string][] = [
  ["a slash in the password of a web address", `Panel: https://admin:Pa/${mixed}@db.example`, mixed],
  ["a comma in a key", "Klucz API: Ab12cd34,Xy98zz", "Xy98zz"],
  ["a semicolon in a password", "Password: Ab12cd34;Xy98zz", "Xy98zz"],
  ["a password that is a plain word", `Password: ${word}`, word],
  ["a password of 300 characters", `Password: ${long}`, "b1Ab1"],
];

const OTHERS: [string, string, string][] = [
  ["percent-encoded address", `https://admin%3APa%2F${mixed}%40db.example`, mixed],
  ["percent-encoded password", `https://admin:Pa%2F${word}@db.example`, word],
  ["an @ in the password", `ftp://jan:Pa@${word}@ftp.example`, word],
  ["an e-mail address as the login", `https://jan@firma.pl:${word}@ftp.example`, word],
  ["a login without https://", `jan:${mixed}@ftp.example.pl`, mixed],
  ["a database address", `postgres://app:${word}@db:5432/shop`, word],
  ["a connection string", `Server=db;User Id=sa;Password=${word};`, word],
  ["an environment variable", `DB_PASSWORD=${word}`, word],
  ["a secret key setting", `JWT_SECRET=${word}-${word}`, word],
  ["an address with a key", `https://api.example/?api_key=${"a1b2c3"}${"d4e5f6"}`, "a1b2c3"],
  ["a basic authorization header", `Authorization: Basic ${["YWRtaW46", "WmltYTIwMjYh"].join("")}`, "WmltYTIw"],
  ["a bearer token", `Authorization: Bearer ${["abcdef123456", "ghijkl7890"].join(".")}`, "abcdef123456"],
  ["a live key of a payment provider", ["sk", "live", "abcdefgh12345678"].join("_"), "abcdefgh12345678"],
  ["a JWT", ["eyJhbGciOiJI", "eyJzdWIiOiIx", "c2lnbmF0dXJl"].join("."), "c2lnbmF0dXJl"],
  ["a private key", `-----BEGIN RSA ${"PRIVATE"} KEY-----\nMIIEpAIBAAKC\n-----END RSA ${"PRIVATE"} KEY-----`, "MIIEpAIBAAKC"],
  ["two passwords", `Hasło: ${mixed} / Lato2025?`, "Lato2025"],
  ["a login and a password", `Login/hasło: jan@firma.pl, ${mixed}`, mixed],
  ["a password on the next line", `Hasło do panelu:\n\n${word}`, word],
  ["a list of passwords", `Hasła:\n- admin: ${mixed}\n- jan: Lato2025?`, "Lato2025"],
  ["logins on lines of their own", `Dane logowania:\nadmin\n${mixed}`, mixed],
  ["a password without a colon", `Hasło do panelu WordPress ${mixed}`, mixed],
  ["a password in a sentence", `The password for the panel will be ${mixed}`, mixed],
  ["a plain word in a sentence", `The password is ${word}`, word],
  ["digits", "Hasło do panelu: 4821 9930", "9930"],
  ["a PIN", "PIN: 482193", "482193"],
  ["quotation marks", `Hasło: „${word}”`, word],
  ["Markdown", `**Hasło:** ${word}`, word],
  ["pasted JSON", `{"password": "${word}"}`, word],
  ["a table", `| password | ${mixed} |`, mixed],
  // Labels that say more, and remarks after the value.
  ["a password for the website", `Hasło na stronę: ${mixed}`, mixed],
  ["a company password", `Hasło firmowe: ${mixed}`, mixed],
  ["the password of the admin", `Hasło admina: ${word}`, word],
  ["a temporary password", `Hasło tymczasowe: ${word}`, word],
  ["a numbered password", `Hasło nr 2: ${word}`, word],
  ["a code after its number sign", "Hasło: nr 4821 9930", "9930"],
  ["what the password is about in brackets", `Hasło [admin]: ${word}`, word],
  ["a password and a remark in brackets", `Hasło: ${word} (do zmiany)`, word],
  ["a password and a remark after a dash", `Hasło: ${word} - proszę zmienić`, word],
  ["a password before the login", `Hasło: ${word} login: jan`, word],
  ["a password that will be sent, and is there", `Hasło: przekażę: ${mixed}`, mixed],
  ["a password after a phone number", `Hasło: tel. 600100200, ${mixed}`, mixed],
  ["our password for the panel", `Nasze hasło do panelu: ${mixed}`, mixed],
  ["a main password", `Hasło główne: ${mixed}`, mixed],
  ["a password with a dot", `Hasło: ${["Klon2026", "Ab"].join(".")}`, "Klon2026"],
  ["a word that starts like a description", `Hasło: ${["pod", "kowa"].join("")}`, "podkowa"],
  ["an at sign before a password", `Password: @${["Klon", "2026"].join("")}`, "Klon2026"],
  ["a password after an arrow", `password -> ${word}`, word],
  ["a heading above the password", `Hasło\n${mixed}`, mixed],
  ["a decomposed letter in the label", `${"Klucz dostępu".normalize("NFD")}: ${mixed}`, mixed],
  ["a soft hyphen in the label", `Pass\u00adword: ${word}`, word],
  ["a full-width colon", `hasło\uff1a${word}`, word],
  // What the password is for, and which one it is.
  ["the password of the hosting", `Hasło hostingu: ${word}`, word],
  ["the password of SSH", `Hasło SSH: ${lower}`, lower],
  ["the password of a database", `Hasło bazy danych: ${word}`, word],
  ["the password of the client", `Hasło klienta: ${lower}`, lower],
  ["a new password", `Hasło nowe: ${word}`, word],
  ["a password for several systems", `Hasło do FTP, SSH i bazy: ${word}`, word],
  ["a password with its login in brackets", `Hasło (FTP, login jan): ${word}`, word],
  ["a database password in English", `Database access\nMySQL password: ${word}`, word],
  ["a password after a dash", `Hasło do WP - ${word}`, word],
  ["a bare password after a dash", `Hasło - ${word}`, word],
  // Without a symbol and without two digits side by side.
  ["a random password of a database", `Hasło bazy danych: ${random}`, random],
  ["a random password after a remark", `Hasło: nowe ${random}`, random],
  ["a random password of a company", `Hasło firmowe: ${random}`, random],
  ["a random password after a login", `Login i hasło: jan ${random}`, random],
  ["a random password for FTP", `Dane do FTP: jan ${random}`, random],
  ["a random password in brackets", `Password: {${random}}`, random],
  ["a random password on a line of its own", `Dane logowania:\njan\n${random}`, random],
  ["a random password in a table", `Login\tHasło\njan\t${random}`, random],
  ["a random Wi-Fi password", `Wi-Fi: klon / ${random}`, random],
  // Under a label without a colon.
  ["a password under its label", `Hasło do FTP\n${mixed}`, mixed],
  ["a random password under its label", `Hasło do FTP\n${random}`, random],
  ["a password in a list under its label", `Hasło\n- ${mixed}`, mixed],
  ["a password with a remark under its label", `Hasło\n${mixed} (do zmiany)`, mixed],
  ["a login and a password under their labels", `Login\njan\nHasło\n${lower}`, lower],
  ["a login and a password under a system", `FTP\njan\n${mixed}`, mixed],
  ["a login and a password under a panel", `cPanel:\njan\n${mixed}`, mixed],
  // An address beside the login does not hide it.
  ["a login after the address of a panel", `Panel: https://klon.pl/wp-admin jan ${mixed}`, mixed],
  ["a login after an address that ends in admin", `https://klon.pl/admin: jan / ${mixed}`, mixed],
  ["a login after an address and a colon", `Panel https://klon.pl: jan / ${mixed}`, mixed],
  ["a login after the address of a page in a panel", `Login https://klon.pl/wp-login.php: jan ${mixed}`, mixed],
  ["a login after the address of a hosting panel", `Hosting https://panel.home.pl: jan ${mixed}`, mixed],
  ["a login after an address in brackets", `Panel (https://klon.pl/wp-admin): jan / ${mixed}`, mixed],
  ["a login after an address with a port", `Panel http://klon.pl:2083: jan / ${mixed}`, mixed],
  ["a login after an address without a label", `https://klon.pl/administrator: jan / ${mixed}`, mixed],
  // The name of a system with a year and "!" is a password, not a version.
  ["a system with a year after its login", `WordPress: admin ${product}`, product],
  ["a system with a year after two words", `Hasło to ${product}`, product],
  ["a system with a year after an unusual label", `Hasło księgowości: ${product}`, product],
  ["a system with a year on a line of its own", `Dane logowania:\nadmin\n${product}`, product],
  // The common ways to write a login in a note, each with a plain word.
  ["a password under its login", `Host: ftp.klon.pl\nUser: jan\nPass: ${plain}`, plain],
  ["a password above its login", `DB pass: ${plain}\nDB user: klon`, plain],
  ["a password after a dash in a sentence", `login - admin, hasło - ${plain}`, plain],
  ["a login and a password under one label", `user / password: admin / ${plain}`, plain],
  ["a password for a hosting panel", `Hasło phpMyAdmin: ${plain}`, plain],
  ["a password that begins with an underscore", `Hasło: _${plain}`, plain],
  ["the default password with a mark", "Hasło: Admin!", "Admin!"],
  ["a password after a long arrow", `Hasło --> ${plain}`, plain],
  ["a password after a double arrow", `Hasło ==> ${plain}`, plain],
  ["a password after another arrow", `Hasło do FTP ➜ ${plain}`, plain],
  ["a product name with two digits and a mark", `Hasło do sklepu ${version}`, version],
  ["a product name with two digits and a mark after a login", `Panel: admin, ${version}`, version],
  ["a password in a trail with arrows", `Login » jan » hasło » ${mixed}`, mixed],
  ["a password after a profile", `Login: @studio24 / ${mixed}`, mixed],
  ["a plain password after a profile", `Login Instagram: @studio24 / ${plain}`, plain],
  ["a plain password after a profile and a comma", `Login Instagram: @studio24, ${plain}`, plain],
  ["a password named after a profile", `Login Instagram: @studio24 hasło ${plain}`, plain],
  ["a password after a profile, with a remark", `Login Instagram: @studio24, hasło ${plain}, prosimy o link w stopce`, plain],
  ["a password after a profile, named twice", `Login Instagram: @studio24, hasło ${plain}, prosimy zmienić hasło`, plain],
  ["a password after a profile and a dash", `Login Instagram: @studio24, hasło - ${plain}, link w stopce`, plain],
  ["a password after a profile, before a dash", `Login Instagram: @studio24, hasło ${plain} - prosimy o link w stopce`, plain],
  ["a password after a profile, before oraz", `Login Instagram: @studio24, hasło ${plain} oraz link w stopce`, plain],
  ["a short label after a profile", `User: @studio24, pw ${plain}, role admin`, plain],
  ["a password introduced after a profile", `Login Instagram: @studio24 (password is ${plain})`, plain],
  ["a password that begins like a profile", `Login i hasło: ${at}`, at],
  ["the default login and password under one label", "Login / password: admin / admin", "admin / admin"],
  ["a random password of a profile on a network", `Konto Figma: ${random}`, random],
  ["a key in lower case under a network", `Konto Steam: ${hex}`, hex],
  ["a login and a password under a panel", `Panel:\njan\n${year}`, year],
  ["a login and a password under a CMS", `WordPress:\nadmin\n${year}`, year],
  ["a password in bold under its login", `**Login:** jan\n**Pass:** ${plain}`, plain],
  ["a password under its login after an empty line", `Login: jan\n\nPass: ${plain}`, plain],
  ["a password of a system with a longer name", `phpMyAdmin user: klon\nphpMyAdmin pass: ${plain}`, plain],
  ["a new password after a dash", `New password - ${plain}`, plain],
  ["a password of a system before the label", `FTP password - ${plain}`, plain],
  ["a new password after a dash in Polish", `Nowe hasło – ${plain}`, plain],
  ["a PIN at the end of a sentence", "PIN: 4821.", "4821"],
  ["a PIN before a comma", "PIN do domofonu: 4821, piętro 2", "4821"],
  ["a PIN after a dash", "PIN – 4821", "4821"],
  ["a code of a door in capitals", "Door Code: 4821", "4821"],
  ["accesses in the plural", `Dostępy: jan ${mixed}`, mixed],
  ["a wireless network", `Wifi: Klon ${mixed}`, mixed],
  ["a licence key in groups", `Klucz licencyjny Elementor: ${serial}`, serial],
  ["a product key", `Klucz produktu: ${serial}`, serial],
  ["a PIN of an account", "PIN do konta: 4821", "4821"],
  ["a PIN in lower case", "Pin: 4821", "4821"],
  ["a code of a door in English", "Door code: 4821", "4821"],
  // Without a colon.
  ["a login without a colon", `Login admin ${mixed}`, mixed],
  ["a login of FTP without a colon", `Dane do FTP jan ${mixed}`, mixed],
  ["a token without a colon", `Token to ${hex}`, hex],
  ["a login with a number above its password", `FTP\nklon24\n${mixed}`, mixed],
  ["an e-mail address and a password after a colon", `Gmail jan@klon.pl:${mixed}`, mixed],
  ["an e-mail address and a password after a dash", `jan@klon.pl - ${mixed}`, mixed],
  ["a password in the query of an address", `https://klon.pl/login?user=jan&haslo=${word}`, word],
  ["the password of a profile after its name", `Konto Instagram: @klon / ${mixed}`, mixed],
  ["a technology directly after the label", `Hasło: ${["Windows", "11"].join("")}`, "Windows11"],
  // Pairs, tables and lists.
  ["a Wi-Fi login", `Wi-Fi: klon_guest / ${mixed}`, mixed],
  ["an e-mail address and a password", `jan@klon.pl / ${mixed}`, mixed],
  ["a login under a common heading", `cPanel: klon / ${mixed}`, mixed],
  ["a profile with its password", `Konto Allegro: sklep24 / ${mixed}`, mixed],
  ["a login in a path that is no address", `Dane do panelu: jan/user/${mixed}`, mixed],
  ["a pasted sheet", `Service\tPassword\tLogin\nFTP\t${mixed}\tklon`, mixed],
  ["a table with the password first", `| Hasło | Login |\n|---|---|\n| ${mixed} | jan |`, mixed],
  // Code, commands and keys.
  ["a camel-case field", `dbPassword: "${word}"`, word],
  ["a short field name", `{"user":"jan","pass":"${word}"}`, word],
  ["a variable of code", `$db_pass = '${word}';`, word],
  ["a password for a command", `mysql -u root --password=${word} shop`, word],
  ["a login for a command", `curl -u jan:${word} https://api.klon.pl`, word],
  ["a WordPress setting", `define('DB_PASSWORD', '${word}');`, word],
  ["a cloud connection string", `AccountName=klon;AccountKey=${alnum}==`, alnum],
  ["an authorization header in lower case", `authorization: bearer ${alnum}`, alnum],
  ["an authorization header of another scheme", `Authorization: Token ${hex}`, hex],
  ["a key after the name of the service", `Klucz API PayU: ${hex}`, hex],
  ["a long key without digits", `API key: ${"abcdefgh".repeat(4)}`, "abcdefgh"],
  ["a key of a language model", ["sk", hex + hex].join("-"), hex],
  ["a key of a shop system", ["shpat", hex].join("_"), hex],
  ["a key of a mailing service", `${hex}-us12`, hex],
  ["a bot token", `123456789:AA${alnum}`, alnum],
  ["a webhook", `https://hooks.slack.com/services/T0AB12CD3/B0AB12CD3/${alnum}`, alnum],
  ["a signed address", `https://klon.example/a.pdf?X-Amz-Signature=${hex}`, hex],
  ["a code for a door", "PIN do domofonu: 4821", "4821"],
  ["a code for an alarm", "Kod do alarmu: 4821", "4821"],
  // The words that open a closed page, given in the wish for it.
  ["a gallery and its password", "Gallery protected by the password Rose77", "Rose77"],
  ["a gallery behind its password", "Gallery behind the password Rose77", "Rose77"],
  ["documents and their password", "Documents protected with the password Rose77, please", "Rose77"],
  ["a gallery and its password in Polish", "Galeria chroniona hasłem Kalina77", "Kalina77"],
  ["a page on a password", "Strona na hasło Kalina77 dla gości", "Kalina77"],
  ["a gallery and its access code", "Gallery with access code 4711", "4711"],
  ["a gallery and its code in Polish", "Galeria na kod 4711", "4711"],
  ["a gallery and its PIN", "Galeria z pinem 4711.", "4711"],
  ["photos and their code", "Zdjęcia zabezpieczone kodem 4711 dla rodziny", "4711"],
  // An offer in the same line spares no door.
  ["a password with a year", "Gallery, password Kalina2024", "Kalina2024"],
  ["a free gallery and its password", "Free gallery behind the password Rose77", "Rose77"],
  ["the network for the guests", "Free Wi-Fi with the password Kawa2024", "Kawa2024"],
  ["free materials and their password", "Darmowe materiały na hasło Kalina77", "Kalina77"],
  ["a free way in and its password", "Free access with the password Kalina77", "Kalina77"],
  ["an access code of six digits", "Private gallery, access code 110001", "110001"],
  ["an offer for a group and its password", "Offer for dealers with the password Dealer24", "Dealer24"],
  ["an archive for partners and its password", "Offers for partners: archive with the password Rose77", "Rose77"],
  ["free resources for a group and their password", "Free resources for teachers with the password Teach77", "Teach77"],
  ["free scores for a choir and their password", "Free sheet music for the choir with the password Choir77", "Choir77"],
  ["free templates for members and their password", "Bezpłatne wzory umów dla członków na hasło Umowy77", "Umowy77"],
  ["free recorded lectures and their password", "Bezpłatne wykłady na hasło Wyklad24", "Wyklad24"],
  ["a gift registry and its password", "Gift registry with the password Rose77", "Rose77"],
  ["free materials of a course and their password", "Free course materials with the password Kalina77", "Kalina77"],
  // A price or a gift beside a thing of the site spares no password either.
  ["photos and their password beside cheaper prints", "Zdjęcia dzieci na hasło Kalina24, odbitki taniej", "Kalina24"],
  ["results and their password beside cheaper visits", "Results for patients with the password Rose24, visits cheaper", "Rose24"],
  ["a price list and its password behind a free delivery", "Darmowa dostawa i cennik hurtowy na hasło Kalina24", "Kalina24"],
  ["a gallery and its password behind a free delivery", "Dostawa gratis i galeria na hasło Kalina24", "Kalina24"],
  ["lower prices for a group and their password", "Lower prices for partners with the password Partner24", "Partner24"],
  ["free plans for a group and their password", "Free lesson plans for teachers with the password Teach24", "Teach24"],
  ["a free course for a group and its password", "Darmowy kurs online dla członków na hasło Nauka24", "Nauka24"],
  ["a code of six digits before a gallery", "Gallery with PIN code 560001, delivery by courier", "560001"],
  ["an offer beside a real password", "Kurs taniej na hasło WIOSNA25, nagrania na hasło Kalina77", "Kalina77"],
  ["photos that are 100% private", "Zdjęcia z wesela 100% prywatne na hasło Kalina77", "Kalina77"],
];

const ALL = [...HISTORICAL, ...OTHERS];

const base = {
  project: { name: "Pracownia Klon", purpose: "Company website" },
  goals: { primaryOutcome: "More enquiries" },
  audience: { primary: "Local customers" },
  features: ["Contact form"],
};

/** The brief with the text in one of its fields. */
const FIELDS: [string, (text: string) => unknown][] = [
  ["project.name", (text) => ({ ...base, project: { ...base.project, name: text } })],
  ["project.purpose", (text) => ({ ...base, project: { ...base.project, purpose: text } })],
  ["goals.primaryOutcome", (text) => ({ ...base, goals: { primaryOutcome: text } })],
  ["goals.kpis.1", (text) => ({ ...base, goals: { ...base.goals, kpis: ["10 enquiries", text] } })],
  ["audience.primary", (text) => ({ ...base, audience: { primary: text } })],
  ["features.1", (text) => ({ ...base, features: ["Contact form", text] })],
  ["constraints.mustUse.0", (text) => ({ ...base, constraints: { mustUse: [text] } })],
  ["notes", (text) => ({ ...base, notes: `The client calls on Monday.\n${text}` })],
];

describe("a brief with a credential is refused", () => {
  it.each(ALL)("%s", (_, text, secret) => {
    for (const [field, make] of FIELDS) {
      const result = validateBrief(make(text));
      expect(result.ok, field).toBe(false);
      if (result.ok) continue;
      expect(result.errors.join("\n"), field).toContain(`${field}: `);
      expect(result.errors.join("\n"), field).toMatch(/looks like it holds (?:a|an) .+\. A brief must hold none/);
      expect(JSON.stringify(result).toLowerCase(), field).not.toContain(secret.toLowerCase());
    }
  });

  it("a password in the entry after its label is found, and the message names the list", () => {
    const result = validateBrief({ ...base, features: ["Contact form", "Hasło:", mixed] });
    expect(result).toMatchObject({ ok: false, errors: [expect.stringMatching(/^features: line 2 looks like it holds/)] });
  });

  it("a list of required tools with their versions is an ordinary list", () => {
    for (const mustUse of [["WordPress", "Divi4.27"], ["WordPress", "Avada7.11"], ["WordPress", "Elementor Pro", "Astra4.11"], ["WordPress", "WooCommerce9.4", "Bricks1.12"], ["CMS", "Wagtail6.31"]]) {
      expect(validateBrief({ ...base, constraints: { mustUse } }).ok, mustUse.join(", ")).toBe(true);
    }
    expect(validateBrief({ ...base, constraints: { mustUse: ["WordPress", "admin", mixed] } }).ok).toBe(false);
  });

  it("the address of a login page or a panel is an ordinary address of the existing website", () => {
    for (const existingWebsite of ["https://klon.pl/wp-login.php?redirect_to=%2Fwp-admin", "https://klon.pl/panel?lang=PL&v=2026"]) {
      expect(validateBrief({ ...base, business: { existingWebsite } }).ok, existingWebsite).toBe(true);
    }
  });

  it("nearly every random password of 16 letters, in both cases, and digits is found after the usual labels", () => {
    const letters = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
    let state = 7;
    const next = (): number => (state = (state * 48271) % 2147483647);
    const passwords = Array.from({ length: 500 }, () => Array.from({ length: 16 }, () => letters[next() % letters.length] ?? "").join("")).filter((made) => /\d/.test(made));
    for (const label of ["Hasło bazy danych: ", "Login i hasło: jan ", "Hasło do FTP\n", "Wi-Fi: klon / "]) {
      const found = passwords.filter((made) => findCredential(`${label}${made}`) !== undefined).length;
      expect(found / passwords.length, label).toBeGreaterThan(0.9);
    }
  });

  it("the most common default login is found", () => {
    for (const text of ["Login: admin, hasło: admin", "Login: admin\nPassword: admin"]) expect(findCredential(text)?.kind).toBe("a password or a key");
    expect(findCredential("Hasło: admin / klient")).toBeUndefined();
  });

  it("the message names the line of a text of several lines, and every field that holds one", () => {
    const result = validateBrief({ ...base, features: ["Contact form", `Password: ${word}`], notes: `One.\n\nHasło: ${mixed}` });
    expect(result.ok ? [] : result.errors).toEqual([
      expect.stringMatching(/^features\.1: looks like it holds a password or a key\./),
      expect.stringMatching(/^notes: line 3 looks like it holds a password or a key\./),
    ]);
  });

  it("buildPlan and readPlan refuse it too, without repeating it", () => {
    const brief = { ...base, notes: `Password: ${word}` };
    expect(() => buildPlan(brief)).toThrow(/looks like it holds/);
    expect(() => buildPlan(brief)).not.toThrow(word);
    const plan = buildPlan(base);
    const edited = { ...plan, brief: { ...plan.brief, notes: `Password: ${word}` } };
    const read = readPlan({ ...edited, briefDigest: digestBrief(edited.brief) });
    expect(read.ok).toBe(false);
    expect(JSON.stringify(read)).not.toContain(word);
  });

  it("readPlan refuses a brief whose field is named after a credential, without repeating it", () => {
    const plan = buildPlan(base as ProjectBrief);
    for (const value of ["x", `Password: ${word}`]) {
      const brief = { ...plan.brief, [`Password: ${word}`]: value };
      const read = readPlan({ ...plan, brief, briefDigest: digestBrief(brief) });
      expect(read.ok).toBe(false);
      expect(JSON.stringify(read)).toContain("brief.(unnamed field): looks like it holds");
      expect(JSON.stringify(read)).not.toContain(word);
    }
  });

  it("a credential typed as a field name is not repeated, another unknown field is named", () => {
    const secret = validateBrief({ ...base, [`Password: ${word}`]: "x" });
    expect(secret.ok ? "" : secret.pretty).toContain("Unrecognized key (its name is not repeated here)");
    expect(JSON.stringify(secret)).not.toContain(word);
    const typo = validateBrief({ ...base, password: word, note: "x" });
    expect(typo.ok ? "" : typo.pretty).toContain('Unrecognized keys: "password", "note"');
    expect(JSON.stringify(typo)).not.toContain(word);
  });
});

describe("no message repeats what the brief says", () => {
  it.each<[string, "yaml" | "json", string]>([
    ["a nested mapping", "yaml", `a: 1\nnotes: x: ${word}\n`],
    ["an alias", "yaml", `notes: *${word}\n`],
    ["a YAML version", "yaml", `%YAML ${word}\n---\na: 1\n`],
    ["an unknown escape", "yaml", `notes: "\\q${word}"\n`],
    ["a block header", "yaml", `notes: |${word}\n`],
    ["an unknown tag", "yaml", `notes: !${word} x\n`],
    ["an open list", "yaml", `features: [a, ${word}\nb: 1`],
    ["a value without quotation marks", "json", `{"notes": ${word}}`],
    ["a value without quotation marks in a long text", "json", `{"name": "${"a".repeat(80)}",\n "notes": ${word}, "x": "${"b".repeat(80)}"}`],
    ["a second comma", "json", `{"notes": "${word}",, }`],
    ["an open object", "json", `{"notes": "${word}"`],
    ["a wrong type", "yaml", `notes: [${word}]\nfeatures: {${word}: 1}\n`],
    ["a wrong locale, domain, address, slug and date", "yaml", `project: {locales: ["${word} ${word}"], slug: "${word} X", domain: "${word} x"}\nbusiness: {existingWebsite: "${word} x"}\nconstraints: {deadline: ${word}}\n`],
  ])("%s", (_, format, text) => {
    const warned = vi.spyOn(process, "emitWarning").mockImplementation(() => undefined);
    const result = parseBrief(text, format);
    expect(result.ok).toBe(false);
    expect(JSON.stringify(result)).not.toContain(word);
    expect(JSON.stringify(warned.mock.calls)).not.toContain(word);
    warned.mockRestore();
  });

  it("a syntax error says where it is", () => {
    const errorOf = (text: string, format: "yaml" | "json"): string => {
      const result = parseBrief(text, format);
      return result.ok ? "" : (result.errors[0] ?? "");
    };
    expect(errorOf("a: 1\nnotes: x: y\n", "yaml")).toBe("YAML syntax error at line 2, column 8: Nested mappings are not allowed in compact mappings");
    expect(errorOf('{"a": 1,, }', "json")).toBe("JSON syntax error at line 1, column 9");
    expect(errorOf(`{"a": "${"x".repeat(60)}",\n "notes": yes, "b": "${"y".repeat(60)}"}`, "json")).toMatch(/^JSON syntax error near line [12], column \d+$/);
  });
});

describe("the CLI writes and prints nothing of a brief with a credential", () => {
  let folder = "";
  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), "nexora-credentials-"));
  });
  afterEach(() => rmSync(folder, { recursive: true, force: true }));

  const run = async (...args: string[]): Promise<{ code: number; output: string }> => {
    let output = "";
    const io = { stdout: (text: string) => void (output += text), stderr: (text: string) => void (output += text) };
    return { code: await main(args, io), output };
  };

  it.each(HISTORICAL)("with %s", async (_, text, secret) => {
    const brief = join(folder, "brief.json");
    writeFileSync(brief, JSON.stringify({ ...base, notes: text }), "utf8");
    const out = join(folder, "plan.out");
    for (const args of [["validate", brief], ["plan", brief], ["plan", brief, "--format", "json"], ["plan", brief, "--out", out], ["plan", brief, "--format", "json", "--out", out]]) {
      const { code, output } = await run(...args);
      expect(code).toBe(EXIT_ERROR);
      expect(output).toMatch(/looks like it holds[^]*→ at notes/);
      expect(output).not.toContain(secret);
    }
    expect(existsSync(out)).toBe(false);
    expect(readdirSync(folder)).toEqual(["brief.json"]);
  });

  it("the same brief without it is planned", async () => {
    const brief = join(folder, "brief.json");
    writeFileSync(brief, JSON.stringify({ ...base, notes: "The password is sent when the hosting access is asked for." }), "utf8");
    expect((await run("validate", brief)).code).toBe(EXIT_OK);
    expect((await run("plan", brief, "--out", join(folder, "PLAN.md"))).code).toBe(EXIT_OK);
  });
});

describe("the report does not repeat the notes", () => {
  it("a passphrase that no pattern finds, and a private remark, stay out of the report and its questions", () => {
    const notes = "We also need an online shop, the words are correct horse battery staple.\nThe owner is getting divorced.";
    const plan = buildPlan({ ...base, notes });
    expect(plan.gaps.find((gap) => gap.id === "notes-requirements")?.question).toContain("line 1 (e-commerce");
    const report = renderPlanMarkdown(plan);
    expect(report).toContain("## Notes from the brief");
    for (const text of ["horse", "divorced"]) expect(report).not.toContain(text);
  });
});

describe("ordinary texts are no credentials", () => {
  it.each([
    "Reset hasła", "Reset hasła: kontakt@firma.pl", "Zmiana hasła: 2-etapowa", "Odzyskiwanie hasła: e-mail/SMS", "Logowanie: hasło + SMS", "Panel klienta: login i hasło",
    "Client area with a password", "Login with e-mail and password", "Password: required for members", "Password: min. 8 characters", "Password: 8+ characters", "Password: at least 8 characters",
    "Password reset: via e-mail", "Password recovery: https://example.com/reset?x=1", "Password login: OAuth2.0", "Passwords SHA-256 hashed", "Passwords: hashed with bcrypt", "Password-protected gallery: weddings 2026",
    "Hasło reklamowe: Smaki-2026!", "Hasło reklamowe: Smacznie i zdrowo od 1923 roku", "Hasło kampanii: #ZimaZNami", "Hasło: #SmaczniePolsko", "Hasło: 100% natury", "Hasło: Od 1923 roku", "Hasło: Świeżo i smacznie!",
    "Secret Garden: www.secret-garden.pl", "Secret Garden: kontakt@secret-garden.pl", "Secret Garden: tel. +48-600-100-200", "Secret Escape Room: 60-minute games", "Secret recipe: pepper+salt",
    "Token: ERC-20", "Token price: 120.00", "Token sale: 2026-Q1", "Token: 10.00PLN", "Klucz udarowy: 1200Nm/18V", "Klucz oczkowy: 299.99zł", "Klucz: rozmiar M12x1.5", "Klucz do sukcesu: B2B-marketing",
    "Key dates: 1 May, 3 June", "Key features: 3D tour, 24h booking", "Season pass: 2025/2026", "Day pass: 120PLN/day", "Enamel pin: 2026", "Pin: 1500 PLN", ["Kurs sk", "learn-podstawy-programowania"].join("-"),
    "API key: required (RFC-6749)", "Credentials: ISO-27001", "Credentials: PhD, MBA2020", "Dostęp do kursów: 12 miesięcy", "Dostęp: ul. Długa 12, parking", "Konto: PL61 1090 1014 0000 0712 1981 2874", "Panel: rezerwacje, kalendarz, B2B",
    "WordPress: wersja 6.4", "Access for people with disabilities: WCAG2.2", "Kontakt: jan.kowalski:biuro@firma.pl", "https://medium.com/@name:post", "https://example.com:8080/@user", "https://maps.google.com/maps/@52.1,21.0,15z",
    // What a careful client writes instead of the password.
    "Domena w OVH, hasło: przekażę.", "Hosting: home.pl, login: przekażę, hasło: przekażę", "Hasło do hostingu: dostarczę", "Hasło do hostingu: mam", "Hasło: poufne", "Hasło do hostingu: tel. 600 100 200",
    "Hasło: podane osobno", "Hasło: podawane przez klienta", "Password: TBC", "Password: provided separately", "Password: in 1Password", "API key: pending", "Klucz API: przekażemy",
    // The service a key is for, a slogan that says so, requirements, steps of a form.
    "API key: Mailchimp", "API keys: Stripe, PayU", "Klucze API: Baselinker, InPost", "Klucze API:\n- Mailchimp\n- InPost", "Klucz licencyjny: Windows 11 Pro", "Access token: JWT, 15 min",
    "Nasze hasło: Świeżość", "Hasło w nagłówku: Remonty", "Hasło (slogan): Ciepło", "Rabat na hasło: Wiosna", "Hasło na stronę: #Smak2026", "Hasło główne: Smacznie", "Hasło na stronę: Otwieramy 1.03.2026!",
    "Hasło: co najmniej 8 znaków", "Hasło: maks. 20 znaków", "Hasło: podstawowe", "Password: SSO", "Password: length 12", "Login: e-mail, hasło: PESEL", "email: string, password: string",
    "Rejestracja: e-mail → hasło → weryfikacja", "Enter e-mail → enter password → dashboard",
    "Hasło - wymagane", "Password – case-sensitive", "Password – visible/hidden", "Password - masked", "Hasło - ukryte", "Hasło do galerii - automatyczne", "Password email: automatic", "Hasło e-mail: szablon", "Hasło klienta: generowane", "Hasło serwera: KeePass", "Password - unchanged", "Password: auto-generated", "Password: any", "Password: n.d.", "Hasło do FTP: niepotrzebne", "Hasło do hostingu: mailem", "Hasło: losowe", "Nowe hasło: potwierdzenie",
    "Konto na Behance: KlonStudio24", "Konto Patreon: KlonStudio24", "Konto na GitLabie: KlonDev2026", "Rejestracja → hasło → panel klienta", "Rejestracja --> hasło --> panel klienta",
    // Steps of a form, trails, and what a form asks for.
    "Login » Hasło » Dashboard", "Strona główna » Konto » Hasło » Zmień", "E-mail ➜ hasło ➜ dashboard", "e-mail --> password --> dashboard", "Przycisk «Hasło» widoczny",
    "Login / password: required / required", "Login / hasło: wymagane / opcjonalne", "Login / password: Google / Facebook", "Login / password: admin / staff",
    // Profiles, articles, versions, standards and contacts.
    "Konto Allegro: BMW4x4Parts", "Konto YouTube: DJ2K24Mix", "Konto Figma: KlonStudio24", "Konto Figma: www.figma.com/@klon24", "Panel: JKM550M-72HL4-BDVP", "Panel sterowania: 6AV2123-2GB03-0AX0", "Login: Windows365", "Dostęp: Python312", "CMS: PrestaShop178",
    "Do we need SSH on Ubuntu22.04?", "SSH na Debian12?", "Login on iOS17!", "User story US#1204", "Panel:\nZamówienia\nFaktury2026", "CMS:\nElementor\nDivi4.27",
    "User: tourist\nSki pass: Zakopane", "City pass: Kraków\nLogin: optional", "Wi-Fi: IEEE802.11ax", "Wi-Fi: 100Mbit/20Mbit", "Wi-Fi: sieć Hotel_Goscie24",
    "biuro@example.com - tel.+48600100200", "biuro@example.com - WhatsApp:+48600100200", "biuro@example.com – Instagram:@studio24", "biuro@example.com – NIP=5252525252", "Login działa na macOS14!", "Login działa na iOS17.5!", "Login działa na Android9!", "Login via SAML2.0!", "Login Instagram: @studio24", "Panel: @studio24", "Login Instagram: @studio24, hasło prześlemy osobno", "Login Instagram: @studio24, password later", "Login Instagram: @studio24, password on request",
    // Remarks after a profile that name a password without giving it, or a slogan.
    "Login Instagram: @studio24, galerie klientów chronione hasłem, link w stopce", "Login Instagram: @studio24, zamówienia przez PW, link w stopce",
    "Login Instagram: @studio24, we will send you the password, please link the profile", "Login Instagram: @studio24, konkurs pod hasłem Lato, link w stopce",
    "Login Instagram: @studio24, hasło kampanii - Lato z nami", "Login Instagram: @studio24, hasło n.d., prosimy o link w stopce",
    "Login Instagram: @studio24, hasło kampanii: Lato z nami", "Login Instagram: @studio24, hasło: ***, prosimy o link", "Instagram login: @studio24 (12k followers)", "Username: @studio24 (Instagram)", "biuro@example.com: pon-pt=8-16h", "PIN: 1500.50 zł", "Hasło: 2026, nowy sezon", "New password - optional", "Admin password – reset",
    "Hasło: #KlonLato", "Klucz do sukcesu: KLON-2026-LATO", "Pin: 4821 sztuk", "Pin enamel: 2026", "Ski pass: Zakopane\nHotel: Klon", "User: klient\nPass: wymagane", "Wi-Fi: WPA2/WPA3", "Wi-Fi: 5GHz, 1000Mbps", "Dostępy: klient, admin", "Entry code of conduct 2026",
    "Hasło SSH: przekażemy", "Hasło do galerii, cennik: PDF", "Rejestracja - hasło - weryfikacja", "Password visibility: toggle", "Login\nHasło\nKod SMS", "Panel\nFaktury2026\nZamówienia",
    "Hasło na plakacie: Kraków 2026", "Hasło na ulotce: Promocja", "Hasło w banerze: Remonty 2026", "Hasło na slajdzie: Lato 2026", "Hasło na okładce: Nowy rok",
    // Technologies with their version.
    "Dostęp do aplikacji: iOS16+, Android12+", "CMS: WordPress 6.7+, WooCommerce9+", "Login: OAuth2, SAML2.0", "API keys: Google Maps, reCAPTCHA v3", "Passwords are hashed with Argon2id", "WordPress: PHP8.2+, MySQL8.0+",
    "Panel\nLaravel11.x", "Panel:\nZamówienia\nFaktury2026", "Dostęp do aplikacji: Chrome131+, Firefox133+", "Dostęp do aplikacji: iOS17?", "Login: Windows2022, Office2024", "CMS: Laravel11.x", "Key visual Lato2026!", "Zobacz panel (https://klon.pl/wp-admin). Kalendarz 2026.",
    "Panel: React18/Next.js14", "API key: OpenAI GPT-4o", "Access token: JWT/RS256", "SSH key: ed25519", "Klucz licencyjny: Adobe CS6", "License keys: Windows11, Office2024", "CMS\nWordPress6.7+\nElementor3.25",
    // Links and profiles the website shows.
    "Strona logowania: https://klon.pl/wp-login.php?redirect_to=%2Fwp-admin", "Panel: https://klon.pl/wp-admin/admin.php?page=wc-settings&tab=checkout", "klon.pl/login.php?next=Panel2026&lang=PL", "CMS: https://cms.klon.pl/?p=123",
    "Login page: https://app.klon.com/login?next=/dashboard", "Panel klienta: https://klon.pl/panel?lang=PL&v=2026", "https://forum.klon.pl/user=JanKowalski85", "Konto YouTube: https://www.youtube.com/@KlonStudio24",
    "Kontakt: biuro@klon.pl, @StudioRuch24", "biuro@klon.pl / @StudioRuch24", "Konto GitHub: KlonDev2026", "Konto na X: KlonStudio24", "Konto Threads: KlonStudio24", "Konto na Twitchu: KlonGaming24",
    "Account: Instagram @KlonStudio24", "Konto na Instagramie: @Klon.Studio24, konto na TikToku: @KlonStudio24", "Panel: Web2Print4You",
    "Mapa: https://www.google.com/maps/place/Piekarnia+Pod+K%C5%82osem/@50.0614,19.9366,17z", "https://www.google.com/maps/place/Bakery+No7/@51.5,-0.12,17z", "https://firma.pl/newsletter?email=jan@firma.pl",
    "https://calendar.google.com/calendar/embed?src=biuro%40firma.pl&ctz=Europe%2FWarsaw", "https://sklep.pl/szukaj?key=kwiaty", "https://firma.pl/kontakt?auth=google",
    "https://www.reddit.com/user/PiekarniaKlos24", "https://allegro.pl/uzytkownik/MotoCzesci24", "https://firma.pl/konto/KartaKlienta24", "https://shop.com/login?return=Koszyk2026",
    "Konto Instagram: @piekarnia_klos2026", "Konto: @studio.ruch24", "Konto Allegro: MotoCzesci24", "Our account on Etsy: HandmadeByAnna85", "Rezerwacje:rezerwacje24@hotel.pl", "Kontakt: jan@klon.pl, Klon2026",
    "Hosting: OVH, plan Pro2026", "Hosting: Vercel, Next.js15", "Ski pass: Zakopane", "SkiPass: Zakopane", "MasterPass: płatności", "PIN badges 2026", "Brelok i klucz: 868.35MHz", "Access: 1000Mbps",
    ["secret", "garden_wedding_venue_2026_photos"].join("_"), "Authorization: OAuth2.0/OpenIDConnect", "Konto: pl61109010140000071219812874",
    // A door without its key, and codes for a discount.
    "Gallery protected by the password from the invitation", "Galeria na kod z zaproszenia", "Galeria chroniona hasłem dla rodziny", "Gallery with an access code for 1500 guests", "Access by PIN 1500 PLN", "Login with password SHA256",
    "Pages protected with password OAuth2", "Rabat na hasło Lato26", "Konkurs pod hasłem Wiosna26", "Rabat 10% na kod 2026", "Zniżka z hasłem LATO2026", "Discount with the password SPRING26",
    "Na hasło MAMA20 deser gratis", "10% taniej na hasło LATO25", "Free coffee with the password COFFEE1", "10% off with the password SUMMER25", "Darmowa dostawa na hasło DOSTAWA0", "Bon na hasło BON2025", "Get a gift with the password GIFT24",
    // What is sold or given away, although its name speaks of photos, a course or an entry.
    "Sesje zdjęciowe taniej na hasło LATO25", "Zdjęcia -20% na hasło LATO25", "Free photo shoot with the password SUMMER25", "Free delivery of photo prints with the password PRINT25",
    "Kurs taniej na hasło WIOSNA25", "Free course with the password LEARN25", "Darmowa lekcja próbna na hasło START24", "Darmowy wstęp do muzeum na hasło NOC2025", "Tańsze bilety na hasło TEATR25",
    "Darmowa dostawa dokumentów na hasło KURIER1", "20% off prints for members with the password PRINT25", "Kawa gratis dla gości na hasło KAWA24",
    "Pierwsza wizyta gratis na hasło START24", "Gratis pamiątkowe zdjęcie na hasło FOTO25", "Wstęp wolny na hasło NOC2025", "Free entry with the password NIGHT25", "Dostawa w cenie na hasło DOM2025",
    "Album ze zdjęciami 20% taniej na hasło ALBUM25", "First visit half price with the password START24", "Voucher na hasło Róża24", "Delivery to PIN code 560001",
    "Delivery only to areas with pin code 110001", "Map with a pin 1200 m from the station", "Mapa z pinem 1200 m od dworca", "Zamki na kod 2024 rok", "Serwis zamków na kod 1000 modeli",
    "Codes with 4 digits, access code 24/7",
  ])("%s", (text) => {
    expect(findCredential(text)).toBeUndefined();
  });

  it("nothing in the example briefs or in the workflow catalog looks like one", () => {
    for (const folder of ["examples/briefs", "workflows/catalog"]) {
      for (const file of readdirSync(folder).filter((name) => name.endsWith(".yaml"))) {
        const texts = JSON.stringify(parse(readFileSync(join(folder, file), "utf8")), null, 1).split("\n").map((line) => line.replace(/^\s*"\w+": /, ""));
        expect(texts.filter((line) => findCredential(line) !== undefined), file).toEqual([]);
      }
    }
  });
});

it.each([
  "password ", "password: ", "password: a", "password", "hasło do ", "login: a ", "token: ", "://a:", "://a:b@", "%3a%40", "-----BEGIN ", "eyJ-", "eyJaaaaaaaa.", "sk-", "Bearer ", "Basic a", "A_", "A_KEY", "a:", "PIN ", "1 ", "/", "\n", "password:\n", " ",
  "https://", "https://a ", "https://a,", "login.php?", "https://a:", "https://a).:", "Token ", "Login a ", "a@b.c:", "a@b.c - ", "Hasło do ftp, ", "Hasło - ", "FTP\n", "Hasło (", "aB1", "aPass", "aPassword", "/admin/", "a.b/user/", "a,", "Hasło,", "hasło|a\n", "--p", "curl ", "x@y.z ", "authorization: a ", "define( ", "hooks.slack.com/services/a/",
])("the time to read %j repeated to 200,000 characters stays short", (piece) => {
  const text = piece.repeat(Math.ceil(200_000 / piece.length));
  // Processor time, not the clock: on a busy machine the clock also counts the wait for other processes.
  const start = process.cpuUsage();
  findCredential(text);
  const { user, system } = process.cpuUsage(start);
  expect((user + system) / 1000).toBeLessThan(2500);
});
