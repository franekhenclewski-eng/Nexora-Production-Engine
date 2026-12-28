import { textDirection } from "../locales.ts";

/** The words of the frame of every page; those of the content are not here. */
export interface Words {
  /** The names of the navigations and of the language switch, for a screen reader. */
  mainNavigation: string;
  footerNavigation: string;
  languages: string;
  trail: string;
  /** On the button that opens the navigation on a small screen. */
  menu: string;
  /** On the link that leads past the navigation. */
  skip: string;
  notFoundTitle: string;
  notFoundText: string;
  toStart: string;
  /** For a page that is not for everybody, as long as nothing lets those in whom it is for. */
  closedTitle: string;
  closedText: string;
  /** For a request that fails. */
  failedTitle: string;
  failedText: string;
  /** The id of the page or of the block follows it in brackets. */
  missingTitle: string;
  missingText: string;
  notBuilt: string;
  emptyList: string;
}

const dictionaries = {
  en: {
    mainNavigation: "Main navigation",
    footerNavigation: "All pages",
    languages: "Languages",
    trail: "You are here",
    menu: "Menu",
    skip: "Skip to content",
    notFoundTitle: "Page not found",
    notFoundText: "There is no page at this address. It may have been moved, or the address has a typing mistake.",
    toStart: "Go to the start page",
    closedTitle: "This page is not open yet",
    closedText: "It is meant for some people only. At the moment nobody can open it.",
    failedTitle: "Something went wrong",
    failedText: "This page cannot be shown at the moment. Please try again later.",
    missingTitle: "Title missing",
    missingText: "This text is still missing.",
    notBuilt: "This part of the page does not work yet.",
    emptyList: "There is nothing here yet.",
  },
  pl: {
    mainNavigation: "Główna nawigacja",
    footerNavigation: "Wszystkie strony",
    languages: "Języki",
    trail: "Jesteś tutaj",
    menu: "Menu",
    skip: "Przejdź do treści",
    notFoundTitle: "Nie znaleziono strony",
    notFoundText: "Pod tym adresem nie ma strony. Mogła zostać przeniesiona albo w adresie jest literówka.",
    toStart: "Przejdź do strony głównej",
    closedTitle: "Ta strona nie jest jeszcze otwarta",
    closedText: "Jest przeznaczona tylko dla wybranych osób. Na razie nikt nie może jej otworzyć.",
    failedTitle: "Coś poszło nie tak",
    failedText: "Tej strony nie można teraz wyświetlić. Spróbuj ponownie później.",
    missingTitle: "Brak tytułu",
    missingText: "Brakuje jeszcze tego tekstu.",
    notBuilt: "Ta część strony jeszcze nie działa.",
    emptyList: "Nic tu jeszcze nie ma.",
  },
  de: {
    mainNavigation: "Hauptnavigation",
    footerNavigation: "Alle Seiten",
    languages: "Sprachen",
    trail: "Sie sind hier",
    menu: "Menü",
    skip: "Zum Inhalt springen",
    notFoundTitle: "Seite nicht gefunden",
    notFoundText: "Unter dieser Adresse gibt es keine Seite. Vielleicht wurde sie verschoben, oder die Adresse enthält einen Tippfehler.",
    toStart: "Zur Startseite",
    closedTitle: "Diese Seite ist noch nicht geöffnet",
    closedText: "Sie ist nur für bestimmte Personen gedacht. Im Moment kann sie niemand öffnen.",
    failedTitle: "Etwas ist schiefgelaufen",
    failedText: "Diese Seite kann gerade nicht angezeigt werden. Bitte versuchen Sie es später noch einmal.",
    missingTitle: "Titel fehlt",
    missingText: "Dieser Text fehlt noch.",
    notBuilt: "Dieser Teil der Seite funktioniert noch nicht.",
    emptyList: "Hier gibt es noch nichts.",
  },
} satisfies Record<string, Words>;

/** The languages that have words of their own. */
export const wordLanguages: readonly string[] = Object.keys(dictionaries);

/**
 * The words for a language, by its first part ("de" for "de-AT"); the English ones for every language without its own. `lang` and
 * `dir` are those of the words: an element that shows them on a page in another language needs both.
 */
export function wordsFor(locale: string): { lang: string; dir: "ltr" | "rtl"; words: Words } {
  const { language } = new Intl.Locale(locale);
  const own = Object.hasOwn(dictionaries, language);
  const lang = own ? locale : "en";
  return { lang, dir: textDirection(lang), words: dictionaries[own ? (language as keyof typeof dictionaries) : "en"] };
}
