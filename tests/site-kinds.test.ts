/**
 * The table by hand of ADR-0009: the kinds of block that each feature of the 24 briefs, and each kind of selling, has at the
 * end of Stage II Part III. It says what the closed list has to hold, not what the present rules give. Numbers are positions.
 */
import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { ProjectBrief } from "../src/brief/schema.js";
import { loadBriefFile } from "../src/brief/load.js";
import { BLOCK_KINDS, FORM_PURPOSES } from "../src/types.js";
import type { BlockKind, FormPurpose } from "../src/types.js";
import { DRAFT_BRIEFS } from "./draft-briefs.js";

type Row = readonly [feature: string, kinds: readonly BlockKind[], purpose?: FormPurpose];
const SHOP = ["products", "product", "cart", "checkout", "payment", "result"] as const;
const TABLE: Readonly<Record<string, readonly Row[]>> = {
  "clinic-modernization": [["Online appointment booking", ["booking"]], ["Multilingual content for foreign patients", ["languages"]], ["Doctor profiles and services list", ["entries", "entry", "text"]]],
  "en-blog-cms": [["Blog with categories and tags", ["entries", "entry"]], ["Editable content (CMS) for non-technical editors", ["editing"]], ["Newsletter sign-up", ["form"], "sign-up"], ["Site search", ["search"]]],
  "en-outdoor-shop": [
    ["Product catalogue with cart and checkout", SHOP], ["Card payments", ["payment", "result"]], ["Customer accounts with order history", ["sign-in", "account"]], ["Booking of guided trips", ["booking"]],
    ["Blog with trip reports", ["entries", "entry"]], ["Site search with filters", ["search"]], ["Newsletter sign-up", ["form"], "sign-up"], ["Live chat support", ["live-chat"]], ["Analytics dashboard for the owner", ["analytics"]],
  ],
  "eshop-handmade": [["Online shop with product catalogue and cart", SHOP], ["Card and BLIK payments", ["payment", "result"]], ["Newsletter sign-up with discount code", ["form"], "sign-up"]],
  "eshop-missing-payment": [["Online store with product pages", SHOP], ["Online payments at checkout", ["checkout", "payment", "result"]]],
  "member-portal": [["Member login and user accounts", ["sign-in", "account"]], ["AI-generated training plans", ["custom"]]],
  "pl-architecture-portfolio": [["Galeria realizacji", ["gallery"]], ["O nas", ["text"]], ["Oferta", ["text"]], ["Formularz kontaktowy", ["form"], "enquiry"], ["Bez bloga", []]],
  "pl-bakery-website": [["Formularz kontaktowy do zamówień okolicznościowych", ["form"], "enquiry"], ["Galeria zdjęć wypieków", ["gallery"]], ["Mapa dojazdu z godzinami otwarcia", ["map", "contact"]]],
  "pl-foundation-donations": [["Darowizny online (karta, BLIK, przelew)", ["payment", "result"]], ["Formularz zgłoszenia wolontariusza", ["form"], "application"], ["Aktualności z realizowanych projektów", ["entries", "entry"]], ["Raporty roczne do pobrania", ["downloads"]]],
  "pl-restaurant-booking": [["Rezerwacja stolików online", ["booking"]], ["Menu z cenami i daniami sezonowymi", ["text"]], ["Galeria zdjęć wnętrza i potraw", ["gallery"]], ["Mapa dojazdu z godzinami otwarcia", ["map", "contact"]]],
  "saas-landing-minimal": [["Waitlist sign-up form", ["form"], "sign-up"]],
  "en-community-forum": [
    ["Member registration and profiles", ["sign-in", "account", "entries", "entry"]], ["Forum with topics, replies and tags", ["outside"]], ["Report a post and moderation queue", ["form", "custom"], "report"],
    ["Events calendar", ["entries", "entry"]], ["Community guidelines", ["text"]],
  ],
  "en-conference-tickets": [
    ["Programme with sessions, times and rooms", ["text"]], ["Speakers", ["entries", "entry"]], ["Tickets through our Eventbrite page", ["outside"]], ["Venue, travel and accessibility information", ["text"]],
    ["Sponsors", ["entries"]], ["Code of conduct", ["text"]], ["Call for speakers form", ["form"], "application"],
  ],
  "en-parts-quote": [
    ["Catalogue of about 400 products in categories with specification tables", ["products", "product"]], ["Quote basket - buyers collect products and request a quote", ["cart", "form"], "quote"],
    ["Data sheets to download", ["downloads"]], ["Certificates", ["text", "downloads"]], ["Contact form", ["form"], "enquiry"],
  ],
  "en-software-docs": [
    ["Getting started guide", ["text"]], ["Guides and tutorials with code examples", ["entries", "entry"]], ["API reference", ["entries", "entry"]], ["Version switcher", ["outside"]], ["Search", ["search"]],
    ["Changelog", ["text"]], ["Edit this page on GitHub link", ["outside"]],
  ],
  "en-wedding-guests": [
    ["Plan of the day", ["text"]], ["RSVP form with meal choice", ["form"], "reply"], ["Travel and accommodation tips", ["text"]], ["Gift list", ["text"]], ["Only guests with the password can see the site", ["sign-in"]],
  ],
  "pl-fotograf-slubny": [["Albumy ze ślubów", ["entries", "entry", "gallery"]], ["Pakiety i ceny", ["text"]], ["O mnie", ["text"]], ["Zapytaj o termin", ["form"], "enquiry"], ["Galerie klientów chronione hasłem", ["sign-in", "gallery"]]],
  "pl-gmina-urzad": [
    ["Aktualności i komunikaty", ["entries", "entry"]], ["Jak załatwić sprawę - karty usług z drukami do pobrania", ["entries", "entry", "downloads"]], ["Wydziały i godziny przyjęć", ["contact"]],
    ["Ogłoszenia o przetargach i naborach", ["entries", "entry"]], ["Kalendarz odbioru odpadów", ["text"]], ["Deklaracja dostępności", ["text"]], ["Odnośnik do BIP", ["outside"]], ["Wyszukiwarka", ["search"]],
  ],
  "pl-hydraulik": [["Zakres usług", ["text"]], ["Cennik", ["text"]], ["Obszar działania", ["text"]], ["Pogotowie hydrauliczne 24h", ["text", "contact"]], ["Opinie klientów", ["entries"]]],
  "pl-kursy-online": [
    ["Katalog kursów z programem i ceną", ["products", "product"]], ["Zakup dostępu do kursu (BLIK, karta)", ["checkout", "payment", "result"]], ["Logowanie i konto kursanta", ["sign-in", "account"]],
    ["Lekcje wideo z napisami i materiałami do pobrania", ["entries", "entry", "media", "downloads"]], ["Postęp w kursie i certyfikat ukończenia", ["custom"]], ["Najczęstsze pytania", ["text"]],
  ],
  "pl-ogloszenia-nieruchomosci": [
    ["Oferty nieruchomości z filtrami (cena, metraż, liczba pokoi)", ["entries"]], ["Strona każdej oferty ze zdjęciami, mapą i opiekunem oferty", ["entry", "gallery", "map", "contact"]], ["Formularz zapytania o ofertę", ["form"], "enquiry"],
    ["Umów prezentację nieruchomości", ["form"], "reservation"], ["Zgłoś nieruchomość do sprzedaży", ["form"], "enquiry"], ["Nasi agenci", ["entries"]],
  ],
  "pl-parafia": [
    ["Porządek mszy świętych", ["text"]], ["Ogłoszenia parafialne", ["entries", "entry"]], ["Intencje mszalne", ["text"]], ["Sakramenty", ["text"]], ["Transmisja mszy na żywo", ["media"]],
    ["Kancelaria parafialna", ["contact"]], ["Wspólnoty i grupy", ["text"]], ["Numer konta do ofiar", ["text"]],
  ],
  "pl-pizzeria-zamowienia": [
    ["Menu z cenami i alergenami", ["products"]], ["Zamówienia na wynos i z dowozem", ["cart", "checkout"], "order"], ["Płatność gotówką lub kartą przy odbiorze", ["text"]], ["Strefa dowozu i godziny otwarcia", ["text", "contact"]],
  ],
  "pl-szkola-podstawowa": [
    ["Aktualności szkolne", ["entries", "entry"]], ["Kalendarz roku szkolnego", ["text"]], ["Plan lekcji", ["text", "downloads"]], ["Jadłospis stołówki", ["text"]], ["Rekrutacja do klasy pierwszej", ["text"]],
    ["Grono pedagogiczne", ["entries"]], ["Dokumenty szkoły do pobrania", ["downloads"]], ["Galeria z wydarzeń", ["gallery"]], ["Deklaracja dostępności", ["text"]], ["Odnośnik do dziennika elektronicznego", ["outside"]],
  ],
};
/** PART-III §1.8. */
const SELLING: readonly Row[] = [
  ["Goods", SHOP, "order"],
  ["Tickets", ["entries", "entry", "outside"]],
  ["Food orders", ["products", "cart", "checkout"], "order"],
  ["Quote basket", ["products", "product", "cart", "form"], "quote"],
  ["Reservation for collection", ["products", "product", "form"], "reservation"],
  ["Subscription with recurring charges", ["text", "payment"]],
  ["Files after purchase", ["products", "product", "checkout", "payment", "result", "downloads"]],
  ["Passes", ["products", "checkout", "payment", "result"]],
  ["Several sellers", ["products", "product", "cart", "checkout"]],
];

const DIR = fileURLToPath(new URL("../examples/briefs/", import.meta.url));
const briefs: [string, ProjectBrief][] = [
  ...readdirSync(DIR).map((file): [string, ProjectBrief] => {
    const loaded = loadBriefFile(DIR + file);
    if (!loaded.ok) throw new Error(loaded.pretty);
    return [file.replace(/\.[a-z]+$/, ""), loaded.brief];
  }),
  ...DRAFT_BRIEFS.map(({ id, brief }): [string, ProjectBrief] => [id, brief]),
];

describe("the table by hand of the kinds of block", () => {
  it("has each feature of each brief, and no other", () => {
    expect(Object.fromEntries(Object.entries(TABLE).map(([id, rows]) => [id, rows.map(([feature]) => feature)]))).toEqual(Object.fromEntries(briefs.map(([id, { features }]) => [id, features])));
  });
  it("names kinds and purposes of the closed lists, and every kind is needed by one of its rows", () => {
    const rows = [...Object.values(TABLE).flat(), ...SELLING];
    expect(new Set(rows.flatMap(([, kinds]) => kinds))).toEqual(new Set(BLOCK_KINDS));
    // Reviews, guest books, condolences and petitions are in no brief: PART-III §1.5 and P18.
    expect(new Set([...rows.flatMap(([, , purpose]) => purpose ?? []), "contribution"])).toEqual(new Set(FORM_PURPOSES));
  });
});
