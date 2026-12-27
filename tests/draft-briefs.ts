/**
 * The drafts of the example briefs that Stage II Part III adds (docs/roadmap/stage-2/PART-III.md §1.5 says what each one
 * proves and which pull request brings it). They stand here and not in examples/briefs/, because the engine cannot plan
 * all their pages and functions yet, and a golden plan would record that as right. The pull request that brings the rules
 * of a draft moves it to examples/briefs/ and adds its golden plan. Every client and event is made up; whether a
 * business of the same name exists is checked before that move.
 */
import type { ProjectBrief } from "../src/brief/schema.js";

export interface DraftBrief {
  /** The name of its file in examples/briefs/, without the extension, once it moves there. */
  id: string;
  brief: ProjectBrief;
}

export const DRAFT_BRIEFS: readonly DraftBrief[] = [
  {
    // Member community: topics, replies, profiles, moderation.
    id: "en-community-forum",
    brief: {
      project: { name: "Hive & Meadow", purpose: "Online community for hobby beekeepers who ask questions and share seasonal records." },
      business: { name: "Hive & Meadow", industry: "beekeeping" },
      goals: { primaryOutcome: "New members get an answer to their first question within a day." },
      audience: { primary: "Hobby beekeepers in their first three years", regions: ["United Kingdom", "Ireland"] },
      features: [
        "Member registration and profiles",
        "Forum with topics, replies and tags",
        "Report a post and moderation queue",
        "Events calendar",
        "Community guidelines",
      ],
      constraints: { budgetTier: "medium", preferredStack: "SvelteKit", hosting: "VPS" },
      assets: { logo: true, content: "partial" },
    },
  },
  {
    // One-day conference with a programme, speakers and tickets sold by an outside ticket system.
    id: "en-conference-tickets",
    brief: {
      project: { name: "Harbour Data Day 2027", purpose: "Website of a one-day conference on open data in port cities." },
      business: { name: "Harbour Data Association", industry: "conferences" },
      goals: { primaryOutcome: "Sell 300 tickets before the early-bird deadline." },
      audience: { primary: "Analysts, city officials and students who work with open data", regions: ["Ireland", "Netherlands"] },
      features: [
        "Programme with sessions, times and rooms",
        "Speakers",
        "Tickets through our Eventbrite page",
        "Venue, travel and accessibility information",
        "Sponsors",
        "Code of conduct",
        "Call for speakers form",
      ],
      constraints: { budgetTier: "low", deadline: "2027-06-15", preferredStack: "Next.js", hosting: "GitHub Pages" },
      assets: { logo: true, content: "partial" },
    },
  },
  {
    // Industrial catalogue with a quote basket instead of a payment, in English and Arabic.
    id: "en-parts-quote",
    brief: {
      project: { name: "Coldford Fasteners", purpose: "Product catalogue of an industrial supplier where buyers ask for a quote.", locales: ["en", "ar"] },
      business: { name: "Coldford Fasteners", industry: "industrial supplies" },
      goals: { primaryOutcome: "More quote requests from purchasing departments." },
      audience: { primary: "Purchasing departments of machine builders", regions: ["United Kingdom", "United Arab Emirates"] },
      features: [
        "Catalogue of about 400 products in categories with specification tables",
        "Quote basket - buyers collect products and request a quote",
        "Data sheets to download",
        "Certificates",
        "Contact form",
      ],
      constraints: { budgetTier: "medium", preferredStack: "Next.js" },
      assets: { logo: true, brandGuidelines: true, content: "ready", images: "ready" },
    },
  },
  {
    // Documentation of an open-source library: guides, reference, versions, search.
    id: "en-software-docs",
    brief: {
      project: { name: "Tidewire", purpose: "Documentation site for an open-source message queue library." },
      business: { name: "Tidewire", industry: "software" },
      goals: { primaryOutcome: "Developers publish their first message within ten minutes." },
      audience: { primary: "Backend developers" },
      features: [
        "Getting started guide",
        "Guides and tutorials with code examples",
        "API reference",
        "Version switcher",
        "Search",
        "Changelog",
        "Edit this page on GitHub link",
      ],
      constraints: { budgetTier: "low" },
      assets: { logo: true, content: "ready" },
    },
  },
  {
    // Private occasion: a wedding site for guests only, in two languages.
    id: "en-wedding-guests",
    brief: {
      project: { name: "Maja & Tom", purpose: "Wedding website for our guests with the plan of the day and an RSVP.", locales: ["en", "pl"] },
      goals: { primaryOutcome: "All guests answer the invitation by the end of April." },
      audience: { primary: "Invited guests from two countries" },
      features: [
        "Plan of the day",
        "RSVP form with meal choice",
        "Travel and accommodation tips",
        "Gift list",
        "Only guests with the password can see the site",
      ],
      constraints: { budgetTier: "low", deadline: "2027-02-15" },
    },
  },
  {
    // Photographer on a dark ground: albums, packages, private client galleries.
    id: "pl-fotograf-slubny",
    brief: {
      project: { name: "Światło i Cień", purpose: "Portfolio fotografki ślubnej z albumami i ofertą pakietów." },
      business: { name: "Światło i Cień", industry: "fotografia ślubna", brandContext: "Czarne tło, duże zdjęcia, złoty akcent." },
      goals: { primaryOutcome: "Zapytania o wolne terminy ślubów." },
      audience: { primary: "Pary planujące ślub", regions: ["Polska"] },
      features: [
        "Albumy ze ślubów",
        "Pakiety i ceny",
        "O mnie",
        "Zapytaj o termin",
        "Galerie klientów chronione hasłem",
      ],
      constraints: { budgetTier: "medium", preferredStack: "SvelteKit" },
      assets: { logo: true, content: "ready", images: "ready" },
    },
  },
  {
    // Municipal office: notices, matters to settle, departments, accessibility statement.
    id: "pl-gmina-urzad",
    brief: {
      project: { name: "Gmina Przykładowa", purpose: "Oficjalna strona urzędu gminy z informacjami dla mieszkańców i przedsiębiorców.", locales: ["pl", "uk"] },
      business: { name: "Urząd Gminy Lipowa Dolina", industry: "urząd gminy" },
      goals: { primaryOutcome: "Mieszkańcy sami znajdują, jak załatwić sprawę, i rzadziej dzwonią do urzędu." },
      audience: { primary: "Mieszkańcy gminy, w tym osoby starsze i osoby z niepełnosprawnościami", regions: ["Polska"] },
      features: [
        "Aktualności i komunikaty",
        "Jak załatwić sprawę - karty usług z drukami do pobrania",
        "Wydziały i godziny przyjęć",
        "Ogłoszenia o przetargach i naborach",
        "Kalendarz odbioru odpadów",
        "Deklaracja dostępności",
        "Odnośnik do BIP",
        "Wyszukiwarka",
      ],
      constraints: { budgetTier: "medium" },
      assets: { logo: true, content: "partial" },
    },
  },
  {
    // Local trade: a plumber who wants calls, without a form.
    id: "pl-hydraulik",
    brief: {
      project: { name: "Hydraulik Zdrój", purpose: "Strona hydraulika, który przyjeżdża do awarii i wykonuje instalacje." },
      business: { name: "Hydraulik Zdrój", industry: "usługi hydrauliczne" },
      goals: { primaryOutcome: "Więcej telefonów z najbliższej okolicy." },
      audience: { primary: "Właściciele domów i mieszkań w promieniu 20 km", regions: ["Polska"] },
      features: [
        "Zakres usług",
        "Cennik",
        "Obszar działania",
        "Pogotowie hydrauliczne 24h",
        "Opinie klientów",
      ],
      constraints: { budgetTier: "low" },
      assets: { logo: false, content: "none" },
    },
  },
  {
    // Platform with paid video courses, accounts and progress.
    id: "pl-kursy-online",
    brief: {
      project: { name: "Akademia Warsztat Drewna", purpose: "Platforma z kursami wideo stolarstwa dla początkujących." },
      business: { name: "Akademia Warsztat Drewna", industry: "edukacja" },
      goals: { primaryOutcome: "Sprzedaż kursów i ukończone lekcje." },
      audience: { primary: "Hobbyści, którzy zaczynają pracę z drewnem", regions: ["Polska"] },
      features: [
        "Katalog kursów z programem i ceną",
        "Zakup dostępu do kursu (BLIK, karta)",
        "Logowanie i konto kursanta",
        "Lekcje wideo z napisami i materiałami do pobrania",
        "Postęp w kursie i certyfikat ukończenia",
        "Najczęstsze pytania",
      ],
      constraints: { budgetTier: "high", mustUse: ["Przelewy24"] },
      assets: { logo: true, brandGuidelines: true, content: "ready", images: "ready" },
    },
  },
  {
    // Estate agency: listings with filters and a page of each property, imported from the agency's system.
    id: "pl-ogloszenia-nieruchomosci",
    brief: {
      project: { name: "Biuro Nieruchomości Nad Zalewem", purpose: "Strona biura nieruchomości z ofertami mieszkań, domów i działek na sprzedaż i wynajem." },
      business: { name: "Biuro Nieruchomości Nad Zalewem", industry: "nieruchomości" },
      goals: { primaryOutcome: "Więcej telefonów i zapytań o konkretne oferty." },
      audience: { primary: "Osoby szukające mieszkania lub domu w regionie", regions: ["Polska"] },
      features: [
        "Oferty nieruchomości z filtrami (cena, metraż, liczba pokoi)",
        "Strona każdej oferty ze zdjęciami, mapą i opiekunem oferty",
        "Formularz zapytania o ofertę",
        "Umów prezentację nieruchomości",
        "Zgłoś nieruchomość do sprzedaży",
        "Nasi agenci",
      ],
      constraints: { budgetTier: "medium", preferredStack: "SvelteKit" },
      assets: { logo: true, content: "ready", images: "ready" },
    },
  },
  {
    // Parish: mass times, notices, intentions, live broadcast.
    id: "pl-parafia",
    brief: {
      project: { name: "Parafia św. Floriana (przykład)", purpose: "Strona parafii z porządkiem mszy, ogłoszeniami i informacjami o sakramentach." },
      business: { name: "Parafia św. Floriana (przykład)", industry: "parafia" },
      goals: { primaryOutcome: "Parafianie sprawdzają godziny mszy i ogłoszenia na telefonie." },
      audience: { primary: "Parafianie i goście", regions: ["Polska"] },
      features: [
        "Porządek mszy świętych",
        "Ogłoszenia parafialne",
        "Intencje mszalne",
        "Sakramenty",
        "Transmisja mszy na żywo",
        "Kancelaria parafialna",
        "Wspólnoty i grupy",
        "Numer konta do ofiar",
      ],
      constraints: { budgetTier: "low" },
      assets: { logo: false, content: "partial" },
    },
  },
  {
    // Food orders for collection and delivery, paid on collection.
    id: "pl-pizzeria-zamowienia",
    brief: {
      project: { name: "Pizzeria Pod Piecem", purpose: "Strona pizzerii z menu i zamówieniami online na wynos i z dowozem." },
      business: { name: "Pizzeria Pod Piecem", industry: "gastronomia" },
      goals: { primaryOutcome: "Więcej zamówień bez prowizji portali." },
      audience: { primary: "Mieszkańcy miasteczka", regions: ["Polska"] },
      features: [
        "Menu z cenami i alergenami",
        "Zamówienia na wynos i z dowozem",
        "Płatność gotówką lub kartą przy odbiorze",
        "Strefa dowozu i godziny otwarcia",
      ],
      constraints: { budgetTier: "low" },
      assets: { logo: true, content: "ready", images: "partial" },
    },
  },
  {
    // Primary school: a rebuilt WordPress site with a calendar, menus, recruitment.
    id: "pl-szkola-podstawowa",
    brief: {
      project: { name: "Szkoła Podstawowa pod Kasztanami", purpose: "Przebudowa strony szkoły podstawowej, żeby rodzice szybko znajdowali aktualne informacje." },
      business: { name: "Szkoła Podstawowa pod Kasztanami", industry: "szkoła podstawowa", existingWebsite: "https://szkola-pod-kasztanami.example" },
      goals: { primaryOutcome: "Rodzice znajdują plan lekcji, jadłospis i terminy bez telefonu do sekretariatu." },
      audience: { primary: "Rodzice i uczniowie", regions: ["Polska"] },
      features: [
        "Aktualności szkolne",
        "Kalendarz roku szkolnego",
        "Plan lekcji",
        "Jadłospis stołówki",
        "Rekrutacja do klasy pierwszej",
        "Grono pedagogiczne",
        "Dokumenty szkoły do pobrania",
        "Galeria z wydarzeń",
        "Deklaracja dostępności",
        "Odnośnik do dziennika elektronicznego",
      ],
      constraints: { budgetTier: "low", hosting: "hosting współdzielony w home.pl" },
      assets: { logo: true, content: "partial" },
      notes: "Obecna strona działa na WordPressie. Treści i zdjęcia przenosimy.",
    },
  },
];
