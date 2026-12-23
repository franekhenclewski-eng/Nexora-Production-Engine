/**
 * A brief that seems to hold a password or a key is refused before anything is written, and no message repeats it
 * (GF-0113, GF-0120 to GF-0123). The tests check the boundary: what goes in, and that nothing of it comes out.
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
import { CREDENTIAL_SAMPLES, HISTORICAL, mixed, word } from "./credential-samples.js";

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
  it.each(CREDENTIAL_SAMPLES)("%s", (_, text, secret) => {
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
    "WordPress: wersja 6.4", "Access for people with disabilities: WCAG2.2", "Kontakt: jan.kowalski:biuro@firma.pl", "https://medium.com/@name:post", "https://example.com:8080/@user", "http://[::1]:4321/@vite/client", "password: {\n\nBuild: x1y2z3a4", "https://maps.google.com/maps/@52.1,21.0,15z",
    // What a careful client writes instead of the password.
    "Domena w OVH, hasło: przekażę.", "Hosting: home.pl, login: przekażę, hasło: przekażę", "Hasło do hostingu: dostarczę", "Hasło do hostingu: mam", "Hasło: poufne", "Hasło do hostingu: tel. 600 100 200",
    "Hasło: podane osobno", "Hasło: podawane przez klienta", "Password: TBC", "Password: provided separately", "Password: in 1Password", "API key: pending", "Klucz API: przekażemy",
    // The service a key is for, a slogan that says so, requirements, steps of a form.
    "API key: Mailchimp", "API keys: Stripe, PayU", "Klucze API: Baselinker, InPost", "Klucze API:\n- Mailchimp\n- InPost", "Klucz licencyjny: Windows 11 Pro", "Access token: JWT, 15 min",
    "Nasze hasło: Świeżość", "Hasło w nagłówku: Remonty", "Hasło (slogan): Ciepło", "Rabat na hasło: Wiosna", "Hasło na stronę: #Smak2026", "Hasło główne: Smacznie", "Hasło na stronę: Otwieramy 1.03.2026!",
    "Hasło: co najmniej 8 znaków", "Hasło: maks. 20 znaków", "Hasło: podstawowe", "Password: SSO", "Password: length 12", "Login: e-mail, hasło: PESEL", '"password": {\n  "type": "string",\n  "minLength": 8\n}', "email: string, password: string",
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
  "https://", "https://a ", "https://a,", "login.php?", "https://a:", "https://a).:", "Token ", "Login a ", "a@b.c:", "a@b.c - ", "Hasło do ftp, ", "Hasło - ", "FTP\n", "Hasło (", "aB1", "aPass", "aPassword", "/admin/", "a.b/user/", "~", "~\n", "{ ", "a: {\n", "Map(3) ", "a   a   ", "://[:", "a,", "Hasło,", "hasło|a\n", "--p", "curl ", "x@y.z ", "authorization: a ", "define( ", "hooks.slack.com/services/a/",
])("the time to read %j repeated to 200,000 characters stays short", (piece) => {
  const text = piece.repeat(Math.ceil(200_000 / piece.length));
  // Processor time, not the clock: on a busy machine the clock also counts the wait for other processes.
  const start = process.cpuUsage();
  findCredential(text);
  const { user, system } = process.cpuUsage(start);
  expect((user + system) / 1000).toBeLessThan(2500);
}, 60_000);
