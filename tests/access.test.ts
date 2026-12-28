/**
 * Who may see the site and whether search engines may list it (Stage II Part III, P8, the plan): which wordings close something,
 * which are only asked about and which are not concerned, and what a whole plan makes of them. What a generated project
 * does with a page that is not public: project-structure.test.ts.
 */
import { describe, expect, it } from "vitest";
import { accessOf, chatOf, leftOutOfSearch } from "../src/analysis/access-wording.js";
import { readAccess, withoutPassword } from "../src/analysis/access.js";
import { normalizeFeatures } from "../src/analysis/features.js";
import type { ProjectBrief } from "../src/brief/schema.js";
import { buildPlan, readPlan, renderPlanMarkdown } from "../src/index.js";
import { verifyPlan } from "../src/plan/verify.js";
import type { PageAccess, ProjectPlan } from "../src/types.js";
import { worked } from "./worked.js";

const brief = (features: string[], more: Partial<Omit<ProjectBrief, "project">> & { project?: Partial<ProjectBrief["project"]> } = {}): ProjectBrief => ({
  goals: { primaryOutcome: "People find what they need" },
  audience: { primary: "Everybody who is concerned" },
  ...more,
  project: { name: "Studio", purpose: "Company website", ...more.project },
  features,
});
/** The plan as a reader of its JSON has it, which the engine reads and verifies. */
const planOf = (...of: Parameters<typeof brief>): ProjectPlan => {
  const plan = JSON.parse(JSON.stringify(buildPlan(brief(...of)))) as ProjectPlan;
  expect(verifyPlan(plan)).toEqual({ ok: true, plan });
  return plan;
};
const reading = (wording: string) => readAccess(brief([wording]), normalizeFeatures([wording]));
const accessOfPages = (plan: ProjectPlan): Record<string, PageAccess> => Object.fromEntries(plan.site.pages.map(({ id, access }) => [id, access]));
/** The wording as the title of its page. */
const titled = (wording: string): string => {
  const [feature] = normalizeFeatures([wording]);
  return feature === undefined ? "" : withoutPassword(feature, wording);
};
const gap = (plan: ProjectPlan, id = "site-access") => plan.gaps.find((one) => one.id === id);
const has = (plan: ProjectPlan, dependency: string): boolean => plan.dependencies.some(({ id }) => id === dependency);

const SITE_GUESTS = [
  ...["Strona nie może być widoczna dla obcych", "Cała strona nie może być dostępna dla osób postronnych"],
  ...["Strona na hasło", "Password protected", "Password-protected site", "Cała strona chroniona hasłem", "Only guests with the password can see the site"],
  ...["Dostęp do strony po podaniu hasła", "Strona weselna tylko dla gości", "Private, only for the family", "Tylko dla rodziny"],
  ...["Only people with the link can see it", "Strona widoczna tylko dla osób z linkiem", "Strona ma być prywatna", "Make the website private"],
  ...["Nikt obcy nie może wejść na stronę", "No access without a password", "Strona nie może być publiczna", "The site is private"],
  ...["Password protected wedding website", "Nobody else can see the site", "We do not want the site to be public", "Nie chcemy, żeby strona była publiczna"],
  ...["Site locked with a password", "Hasło dla gości weselnych", "Invitation only website", "Strona tylko z zaproszeniem", "Strona na hasło, bez reklam"],
  ...["No shop, password-protected site"],
  ...["The site should only be seen by our family", "Proszę zabezpieczyć stronę hasłem.", "The site will be private.", "Only visible to people we invite"],
  ...["Invite only", "Entry to the site with the code from the invitation", "Wejście na stronę z kodem z zaproszenia", "All pages password protected"],
  ...["All pages behind a password", "Wszystkie podstrony na hasło", "The site needs a password", "The site must have a password"],
  ...["Members only, no accounts", "Only for employees, but no login", "No login, but only for our guests", "Not accessible to the public"],
  ...["Zamknięty serwis dla mieszkańców osiedla Pod Lipami", "Private website for our book club", "Prywatna strona rodziny Kowalskich"],
  ...["We don't need a shop, password protected site"],
  ...["No login, but a password for guests", "Bez logowania, hasło dla gości", "Without registration, password from the invitation"],
  ...["One password for all guests", "Jedno hasło dla wszystkich gości", "Hasło dla każdego gościa", "Strona pod hasłem", "Cała strona pod hasłem"],
  ...["Goście logują się hasłem z zaproszenia", "Dostęp po haśle", "Website locked until guests enter the password", "Strona zamknięta do momentu podania hasła"],
  ...["Site closed until the password is entered", "Hidden site locked until guests enter the password", "Ukryta strona zamknięta do czasu podania hasła", "Site closed to everybody until the password is entered"],
  ...["Strona pod hasłem dla rodziców", "Strona pod hasłem."],
  // One password, in other words.
  ...["No registration, just a password for guests", "Bez kont, jedno hasło dla rodziny", "Locked until guests enter the password", "By invitation only", "No accounts, one password for the family"],
];
const SITE_ACCOUNTS = [
  ...["Access only for invited investors", "Tylko dla pracowników", "Only for employees", "Employees only", "Members only", "Intranet dla pracowników"],
  ...["Company intranet", "Dostęp tylko z sieci szpitala", "Only reachable from our network", "Wewnętrzny portal firmy"],
  ...["Widoczna tylko dla mieszkańców wspólnoty", "Serwis dostępny wyłącznie dla członków izby", "Extranet for suppliers"],
  ...["Strona tylko dla członków klubu tenisowego", "Extranet", "Only logged in users can see the site", "Strona dostępna tylko po zalogowaniu"],
  ...["Internal website for staff", "Tylko dla zarejestrowanych użytkowników", "Only for employees, no newsletter", "Tylko dla pracowników, bez bloga"],
  ...["The whole website should require a login", "Users must log in to view the site", "Users have to log in to see anything"],
  ...["Visitors need to log in before they see anything", "Website behind a login", "Everything behind a login", "Login-only website"],
  ...["Strona wymaga logowania", "Cała strona po zalogowaniu", "Cała strona za logowaniem", "Dostęp do strony wymaga logowania"],
  ...["The website must only be accessible to residents of our building", "Dostęp tylko dla osób upoważnionych", "Authorised users only"],
  ...["Internal use only", "Only for authorised persons", "Tylko dla absolwentów", "Alumni only", "Tylko dla właścicieli mieszkań"],
  ...["Cała strona dla pracowników, z zewnątrz niedostępna", "Wszystkie podstrony tylko dla członków", "Everything except the home page is for members only"],
  ...["Public home page, the rest only for members", "Whole site for members only except the contact page", "The whole site must be behind a login."],
  ...["Strona musi być dostępna tylko dla pracowników.", "The website should only be visible to our members."],
  ...["Strona nie jest dla wszystkich, tylko dla klubowiczów.", "Website that only our members can use"],
  ...["Portal for our investors, access only by invitation", "Platforma dla pracowników firmy, dostęp po zalogowaniu", "Access for members only"],
  ...["Only for members of the club", "Website only for members of our golf club"],
  ...["Trzeba się zalogować, żeby zobaczyć stronę", "Strona publiczna, reszta tylko dla członków", "Intranet: news, documents, rotas"],
  ...["Intranet z ofertami pracy", "Do strony dostęp mają tylko pracownicy"],
  // Whose people they are, and a school that is no school for its parents only: the site is meant.
  ...["Only for club members", "Club members only", "Only for school staff", "Everything except the home page is for club members only"],
  // The site itself is called private, closed or a portal, or it is what is open to some people only.
  ...["Private website of the club, members only", "Closed website of the association for members only", "Portal klubu tylko dla członków"],
  ...["Serwis stowarzyszenia tylko dla członków", "Platforma szkoły tylko dla uczniów", "Portal of the association for members only"],
  ...["Strona internetowa klubu tylko dla członków", "Website of our club available only for members", "Website of the association open only to members"],
  ...["Strona klubu tylko dla zalogowanych"],
  ...["Strona szkoły tylko dla rodziców i nauczycieli", "Whole website for club members only", "Cała strona klubu tylko dla członków"],
  // A club that the purpose names: only words of entering, and nothing of a site, leave it open.
  ...["Website of a private members-only club", "Website of a club for members only", "Strona klubu, wstęp tylko dla członków", "Strona biura dostępnego tylko dla klientów"],
  ...["Website of the club for members only", "Portal of a members-only club", "Portal klubu, wstęp tylko dla członków", "Portal klubu tylko dla członków, nie dla wszystkich"],
  // Users, subscribers and whoever is registered or authorised are the people of a site, and tickets are no entry.
  ...["Entry for registered users only", "Wstęp tylko dla zarejestrowanych użytkowników", "Wejście tylko dla zarejestrowanych", "Entry for registered members only", "Entry for authorised users only"],
  ...["Entry only for subscribers", "Wejście tylko dla abonentów", "Wejście tylko dla uprawnionych użytkowników", "Club for subscribers only", "Wejściówki tylko dla członków"],
  ...["Portal of the club for members only, not for everybody", "Portal of the club for members only, no public pages", "Portal of our school for members only, no public pages"],
  ...["Private site of the club for members only. Nothing is public", "Not a public site: portal of the club for members only.", "Portal of the club for members only"],
];
const PART_GUESTS = [
  ...["Galerie klientów chronione hasłem", "Password-protected client galleries", "Galeria zdjęć dostępna tylko dla rodziców"],
  ...["Photo gallery only for wedding guests", "Dokumenty na hasło dla rodziców", "Hidden wholesale price list", "Ukryta galeria z sesji"],
  ...["Private album for grandparents", "Photos for the family, not public", "Zdjęcia niepubliczne, na kod", "PIN-protected guest book"],
  ...["Zdjęcia z wesela tylko dla gości", "Password protected page for dealers", "Bez hasła nikt nie zobaczy zdjęć z wesela", "Private client galleries"],
  ...["Strefa rodzica na hasło", "Zdjęcia dzieci tylko dla rodziców", "Unlisted page for the press", "Access code for the gallery", "Free documents with the password from the invitation"],
  ...["Cennik nie może być publiczny", "Dokumenty nie mogą być publiczne", "Aktualności nie mogą być publiczne", "Ceny nie mogą być publiczne"],
  ...["The blog is private", "Blog jest prywatny", "Our price list is private", "The documents are private"],
  ...["Photos of the children must not be seen by strangers", "Do not let strangers see the photos", "Hide prices from the public"],
  ...["Zdjęcia dzieci nie mogą być widoczne dla obcych", "Zdjęcia dzieci mają nie być widoczne dla obcych", "Dokumenty nie mogą być dostępne dla osób postronnych"],
  ...["Zdjęcia dzieci nie mogą być publikowane dla osób z zewnątrz", "Dokumenty nie mogą być dostępne dla wszystkich"],
  ...["Lista gości nie może być widoczna dla obcych", "Zdjęcia dzieci, które nie mogą być widoczne dla obcych", "Zdjęcia dzieci, które nie są dostępne dla obcych", "Zdjęcia, które nie są widoczne dla obcych", "Galeria z wycieczki, nie może być widoczna dla obcych"],
  ...["Lista mieszkańców na hasło", "Lista pracowników oddziału na hasło", "Film ze ślubu dla rodziny na hasło", "Fotografie dzieci z grupy na hasło"],
  ...["Lista dzieci zapisanych na zajęcia nie może być widoczna dla obcych", "Zdjęcia dzieci z wizyty w zoo nie mogą być widoczne dla obcych", "Zdjęcia dzieci ze sklepiku szkolnego nie mogą być widoczne dla obcych"],
  ...["Wyniki badań, które nie są dostępne dla osób postronnych", "Zdjęcia córki, które nie są dostępne dla obcych", "Album ze chrztu, który nie jest dostępny dla obcych"],
  ...["Zdjęcia dzieci, ale nie mogą być widoczne dla obcych", "Zdjęcia dzieci, absolutnie nie mogą być widoczne dla obcych", "Zdjęcia, które absolutnie nie mogą być widoczne dla obcych"],
  ...["Pliki do pobrania dla rodziców na hasło", "Zdjęcia z sesji ślubnej na hasło", "Materiały dla studiów podyplomowych na hasło"],
  ...["Gallery with access codes for each client", "Client gallery with PIN", "Gallery protected by a pin", "Do not make the photos public"],
  ...["Galeria pod hasłem", "Dokumenty pod hasłem dla rodziców", "Galeria zamknięta do momentu podania hasła"],
  ...["Private album of the family", "Hidden gallery of the wedding", "Private price list with a password", "Private family page"],
  // A thing of the site, whatever house its name holds.
  ...["Zdjęcia z przedszkola tylko dla rodziców", "School gallery only for parents", "Galeria szkoły tylko dla rodziców", "Photos from the school play only for parents"],
  ...["Wstęp do galerii tylko dla rodziców", "Kalendarz szkoły tylko dla rodziców", "Videos from the school concert for parents only"],
  // Hidden or private, with the people, the event or the site that it is about.
  ...["Private section for members", "Prywatna sekcja dla zarządu z protokołami", "Ukryte zdjęcia dzieci", "Hidden gallery of our daughter"],
  ...["Hidden section of the website for the board", "Ukryta galeria klasy 3b", "Private section for parents", "Private section with minutes"],
  ...["Private price list for wholesalers", "Prywatny cennik dla stałych klientów", "Hidden photos of the children", "Ukryty album naszej córki"],
  ...["Ukryta sekcja strony dla znajomych", "Hidden page of our committee", "Ukryta galeria weselna", "Hidden pages of our website", "Hidden gallery of Anna and Tom"],
  // Hidden or locked until somebody types the code, in one clause.
  ...["Galeria dostępna po haśle Kalina", "Free gallery behind the password", "Private gallery, access code from the invitation"],
  // The same with the house right beside its thing, in whatever order and with whatever mark between them.
  ...["Photos: school play, parents only", "Photos (school trip) for parents only", "Photos school trip only for parents", "Video: school play for parents only"],
  ...["Films, school trips, for parents only", "Szkoła – filmy z akademii tylko dla rodziców", "Szkoła: wideo z jasełek tylko dla rodziców"],
  ...["Szkoła – foto z wycieczek tylko dla rodziców", "Klub: filmy z treningów dzieci tylko dla rodziców", "Klub: film z obozu dla dzieci tylko dla rodziców"],
  ...["Szkolne filmy z klubu malucha tylko dla rodziców", "Klubowe filmy ze szkoły tylko dla rodziców", "Stowarzyszenie – fotografie podopiecznych tylko dla rodzin"],
  ...["Hospital: photos of the ward party for families only", "Album of the photo school for parents only"],
  // A group, a registry or a thing of the site with a password is a door, also where something is free.
  ...["Offers for wholesalers with the password Rosemary", "Offers for partners: archive with the password Rosemary", "Gift registry with the password Rosemary"],
  ...["Gifts for the couple with the password Rosemary", "Free resources for teachers with the password Teach", "Free tools for clients with the password Clients"],
  ...["Free sheet music for the choir with the password Choir", "Free wedding memories with the password Rosemary"],
  ...["Photos from our day off with the password Rosemary"],
  // A code from a message closes what is to be read, and no function.
  ...["Shop locked until the visitor enters the password", "Galeria po haśle"],
  // Two words for it: the thing between them is what is closed, and not the whole site.
  ...["Hidden gallery locked until guests enter the password", "Locked gallery hidden until guests enter the password", "Hidden photos locked until parents enter the password"],
  ...["Hidden price list locked until the dealer enters the password", "Ukryta galeria zamknięta do czasu podania hasła", "Ukryte zdjęcia dzieci zamknięte do czasu podania hasła"],
  ...["Ukryty cennik niewidoczny do momentu podania hasła", "Zdjęcia ukryte dla wszystkich do czasu podania hasła"],
  ...["Tablica ogłoszeń po haśle", "Tablica ogłoszeń pod hasłem", "Baza wiedzy po haśle", "Galeria pod hasłem, dla rodziców"],
  ...["Course materials password protected", "The gallery should not be password protected, only the documents should be password protected"],
  // A price beside the photos, the documents or the list opens none of them.
  ...["Zdjęcia dzieci na hasło Kalina, odbitki taniej", "Photos of the class with the password Rose, prints 10% off", "Nursery photos for parents with the password Rose, cheaper prints"],
  ...["Results for patients with the password Rose, visits cheaper", "Recordings for members with the password Rose, T-shirts cheaper", "Sesja z dziećmi za pół ceny, zdjęcia na hasło Kalina"],
  ...["Free delivery and gallery for parents with the password Rose", "Darmowa dostawa i cennik hurtowy na hasło Kalina", "Free delivery plus photo archive with the password Rose"],
  ...["Free lunches: list of children with the password Rose", "Zdjęcia na hasło Kalina, konsultacja gratis"],
  ...["Zdjęcia dzieci z przedszkola Motylek na hasło", "Darmowe obiady – lista dzieci na hasło Kalina", "Wyniki badań na hasło Kalina, konsultacja gratis", "Dokumenty wspólnoty mieszkaniowej na hasło"],
  // What is free, a sample or cheaper for a named group may stand on a page for it.
  ...["Free meal plans for patients with the password Rose", "Free sample contracts for clients with the password Rose", "Free consultations for patients with the password Rose"],
  ...["Free samples for dealers with the password Rose", "Lower prices for partners with the password Rose", "Wholesale prices 10% off for dealers with the password Rose"],
  ...["Free delivery and lookbook for dealers with the password Rose"],
  // The words of a password name no gate and no course.
  ...["Zdjęcia dzieci za hasłem „czerwone drzwi”", "Zdjęcia dzieci na hasło „wielka brama”", 'Photos of the class behind the password "red door"', "Zdjęcia dzieci na hasło „złoty kurs”"],
  // One class or one group, and a thing for a group whose password may as well be a motto.
  // The visitor comes to see it, whoever sent it.
  // An offer beside the password: it may be the photos, so it is closed and asked about.
  ...["Zdjęcia -20% na hasło LATO", "Free photo shoot with the password SUMMER", "Free delivery of photo prints with the password PRINT", "Free entry with the password NIGHT"],
  ...["First visit half price with the password START", "Free coffee and cake with the password CAKE", "Free coffee with the password COFFEE", "10% off with the password SUMMER"],
  ...["Delivery only to areas with pin code 110001", "Photos of the children only for parents", "Free souvenir photos of the class with the password Wings"],
  ...["Souvenir photos of the nursery free with the password Wings", "Free souvenir photos from the kindergarten nativity play with the password Star", "Free souvenir photos of the children for parents with the password Star"],
  ...["Free photo sessions of the nursery children with the password Bear", "Free photo session of baby Tom with the password Stork", "Free video session of the school play with the password Bear"],
  ...["Film session from the christening free with the password Bear", "Free delivery of medical records with the password Rose", "Free delivery of test results with the password Stork"],
  ...["Free delivery of the pupils' marks with the password Rose", "Free delivery of the board minutes with the password Bear", "Darmowa dostawa dokumentów dla klientów na hasło Zdrowie"],
  ...["Free tea with the password Bear and phone numbers of parents", "Free tea with the password Bear and the addresses of the children", "Free lunches for the children with the password Bear and their allergies"],
  ...["10% off with the password Rose and diaries of the children", "Images of the pupils half price with the password Bear", "Portraits of the children cheaper with the password Bear"],
  ...["Pics of the children cheaper with the password Bear", "Snapshots of the pupils half price with the password Bear", "Class diary cheaper with the password Bear"],
  ...["Live stream of the funeral half price with the password Bear", "Baby scans half price with the password Bear", "School yearbook cheaper with the password Bear"],
  ...["Free souvenir photos of the class with the password Wings24", "Free delivery of medical records with the password Stork24", "Portraits of the children cheaper with the password Stork24"],
  ...["Free tea with the password Bear24 and phone numbers of parents", "Galeria tylko dla rodziców, czat dla wszystkich", "Gallery for parents only, chat for everybody"],
  ...["Zdjęcia dzieci po zalogowaniu, czat bez logowania", "Live chat, photos of the children for parents only", "Zdjęcia za hasłem (Zakopane)", "Zdjęcia za hasłem Zakopane 2024"],
  ...["Galeria za hasłem - Zakopane", "Passport photos cheaper with the password FOTO25", "Zdjęcia do dokumentów 20% taniej na hasło FOTO25", "Albumy ślubne taniej na hasło LOVE25"],
  ...["Wedding albums 10% off with the password LOVE25", "Trial class free with the password YOGA25", "Free gym day with the password GYM25", "Yoga class 20% off with the password YOGA25"],
];
const PART_ACCOUNTS = [
  ...["Cennik hurtowy tylko dla dealerów", "Price list visible only to dealers", "Protokoły tylko dla członków", "Minutes for members only", "Strefa pracownika"],
  ...["Staff area with rotas", "Uchwały widoczne tylko dla członków wspólnoty", "Materials only for registered students"],
  ...["Nagrania tylko dla abonentów i klubowiczów", "Client-only galleries", "Only our volunteers should see the rota"],
  ...["Members only area with minutes and documents", "Strefa klienta tylko dla zalogowanych", "Cennik widoczny po zalogowaniu", "Login required to view prices"],
  ...["Dokumenty tylko dla mieszkańców", "Partner-only documentation", "Technical data sheets for registered dealers only", "Data room for investors"],
  ...["Wyniki badań tylko dla pacjentów", "Exam results only for students"],
  ...["Ceny hurtowe po zalogowaniu", "Ceny widzą tylko zalogowani", "Prices hidden until login", "Parents log in to see photos"],
  ...["Prices only shown to registered dealers", "Cennik widzą tylko partnerzy", "Only the board can read the minutes"],
  ...["Protokoły zarządu niedostępne dla osób postronnych", "Each couple sees only their own gallery", "Klient widzi tylko swoje dokumenty"],
  ...["Prices for dealers only", "Only members are shown prices", "Do not show prices until login", "Price list only for dealers, the rest is public"],
  ...["Private prices only for members"],
  ...["Documents only for office staff", "Protokoły stowarzyszenia tylko dla członków", "Club documents for members only", "Minutes of the association for members only"],
  ...["Hospital documents only for staff", "Sekcja klubu tylko dla członków", "Wyniki zawodów klubu tylko dla członków", "Club shop only for members"],
  // What only a site does, and a chat, which otherwise stands on every page.
  // A house with its thing beside it, and a login: nobody is logged in to a building.
  ...["Stowarzyszenie: filmy ze spotkań tylko dla członków", "Klub – fotografie z obozu tylko dla członków", "Photos: association trip, for members only"],
  ...["Photos (club camp) for members only", "Klub fotograficzny: galeria tylko dla członków"],
  ...["Dziennik szkoły tylko dla zalogowanych rodziców", "School homework only for logged in pupils", "Zadania domowe szkoły tylko dla zalogowanych uczniów"],
  ...["Oceny ze szkoły tylko dla zalogowanych", "Exercises of the school for logged in pupils only", "Statut stowarzyszenia tylko dla zalogowanych członków"],
  ...["Duty roster of the office only for logged-in staff", "Składki klubu tylko dla zalogowanych członków"],
  ...["Live chat for logged in users only, not for guests"],
  ...["Wszystko publiczne oprócz cennika tylko dla dealerów", "Documents only for members, updated monthly", "Only staff can edit and view the documents"],
  // A thing of the site beside the house of the client, and a function that is limited itself.
  ...["Portal klubu z galerią tylko dla członków", "Strona klubu, dokumenty tylko dla członków", "Website of the choir, recordings for members only"],
  ...["Voting for residents only, results public", "Czat z lekarzem tylko dla pacjentów"],
  // A thing or a function for some people, beside something that is for everybody.
  ...["Forum dla wszystkich, spotkania tylko dla członków", "Forum tylko dla członków, nie dla wszystkich", "Forum for members only, not open to all", "Forum for members only, the rules are open to all"],
  ...["Forum tylko dla członków, regulamin dla wszystkich", "Chat for logged in members only, not for everyone", "Forum dla rodziców, pisanie po zalogowaniu", "Forum dyskusyjne, odpowiadanie wymaga logowania"],
  ...["Forum for parents, writing after logging in", "Quiz dla uczniów, punkty widoczne po zalogowaniu", "Forum, avatars for logged in members only", "Forum, odznaki tylko dla zalogowanych"],
  ...["Quiz, badges for logged in users only", "Chat for everybody, documents for members only", "Czat dla wszystkich, dokumenty tylko dla członków"],
];
/** The house of a film club, or a thing of the site: in doubt it is closed. */
const HOUSES_CALLED_SO = ["Klub filmowy tylko dla członków", "Film club for members only", "Film club library for members only", "Klub fotograficzny tylko dla członków"];
/** Private as the opposite of public health care, or as a kind of client; hidden as a word of a guide. They are harmless and closed all the same, until P25 looks at the wording. */
const MAY_BE_NAMES = [
  ...["Private prices", "Cennik prywatny", "Private section", "Sekcja prywatna i NFZ", "Private client page", "Private client section", "Private customers prices"],
  ...["Ukryte strony Krakowa", "Hidden gallery of street art", "Tajne strony historii", "Secret pages of the city", "Hidden pages of the town"],
];
const DOUBTFUL = [
  ...["Parking tylko dla gości hotelu", "Pool only for hotel guests", "Rabaty tylko dla klubowiczów", "Discounts only for members", "Portal mieszkańca"],
  ...["Zamknięta grupa rodziców", "Confidential case studies", "Dziennik szkolny tylko dla rodziców", "Wdrożenia intranetów", "Intranet solutions"],
  ...["Strefa spa tylko dla gości hotelu", "Lounge area only for members", "Baza wiedzy dla pracowników", "Dostęp po podaniu kodu", "Entry with a code"],
  ...["Hasło na stronie, żeby nikt obcy nie oglądał zdjęć"],
  ...["Website for the parents of group Butterflies only", "Restricted access", "Site with restricted access", "Strona z ograniczonym dostępem"],
  ...["Dostęp ograniczony", "Portal dla pracowników", "Portal inwestora", "Investor portal", "B2B portal for dealers", "Strefa dla dealerów"],
  ...["Strefa inwestora", "Strefa zamknięta", "Client area", "Members' area", "Protected area for shareholders", "Secure document sharing with clients"],
  ...["Restricted content for subscribers", "Our intranet product for clinics", "Intranet demo for prospects", "Intranet and extranet development services"],
  ...["Intranet module as a product", "Intranet stays as it is", "Intranet zostaje bez zmian", "Case study: intranet for a bank"],
  ...["Offer: website, intranet, app", "Oferta: strony, sklepy, intranet", "Wdrażamy portale pracownicze", "Mamy już intranet", "Already have an intranet"],
  ...["Password protected until 1 June", "Newsletter for members only", "Site behind a password until we open", "Strona na hasło do otwarcia"],
  ...["While we build it, the site is password protected.", "During construction the website should be password protected, then public."],
  ...["Until we open in May the site should be password protected.", "The preview of the website should be behind a password."],
  ...["Intranet with a test version", "Password protected also before launch and after", "Poradnik: strona na hasło w WordPressie"],
  ...["Course: password protection for beginners", "Blog article: password protected Excel files", "Password protected PDF tutorial"],
  ...["Hosting offer: websites with a password", "Konkurs z hasłem", "Krzyżówki z hasłem", "Escape room with a pin code", "Closed section of the trail"],
  ...["Kids menu only for families", "Private website of an author", "Prywatna strona pisarza", "Open all days except Sundays, parking only for guests"],
  ...["Medicine for internal use only", "Website of a holiday resort only for families", "Not everyone should see the site", "Strona nie dla każdego"],
  // The house, and not the site, may be the one that is not for everybody.
  ...["Wstęp tylko dla członków", "Entry by invitation only", "Entrance only for members", "Wejście tylko dla członków", "Klub tylko dla członków", "Members-only club"],
  ...["Website of a members-only golf club", "Strona klubu tenisowego tylko dla członków", "Private club for members only"],
  ...["Entrance to the school only for parents", "Wstęp do klubu tylko dla członków", "Club parking only for members"],
  // A chat in private may be a talk between two people.
  // Registered nurses may be users or not, and a gift for a group with a password may be a page for it.
  ...["Live chat for registered nurses", "Chat for registered charities", "Serwis rowerowy klubu tylko dla członków"],
  ...["Prezenty dla nowożeńców na hasło Kalina", "Oferta dla partnerów na hasło Kalina", "Darmowe scenariusze dla nauczycieli na hasło Szkola"],
  ...["Bezpłatne wzory umów dla członków na hasło Umowy", "Bezpłatne wykłady na hasło Wyklad", "Składki klubu tylko dla członków"],
  // A slogan and a password are one word in Polish.
  ...["Strona pod hasłem Razem"],
  ...["Szkolenia tylko dla lekarzy", "Only for dog owners", "Intranet for schools", "Website with login"],
  // Something of the house is for members only, and neither the site nor what is on it.
  ...["Portal klubu, turnieje tylko dla członków", "Strona internetowa klubu tenisowego z kortami tylko dla członków.", "Strona internetowa szpitala, parking tylko dla pracowników."],
  ...["Portal of the golf club: the course is for members only.", "Publiczna strona internetowa klubu, siłownia tylko dla członków.", "Strona internetowa klubu dla wszystkich, siłownia tylko dla członków."],
  ...["Strona internetowa szkoły, stołówka tylko dla uczniów.", "Strona internetowa klubu, zapisy online na treningi tylko dla członków"],
  // A function for everybody, and something beside it that is not.
  ...["Quiz dla wszystkich, ranking tylko dla uczniów", "Ankieta, upominek tylko dla klientów", "Voting on projects, party for residents only", "Głosowanie na projekt, kawa tylko dla uczestników"],
  ...["Czat na stronie, porady telefoniczne tylko dla klientów", "Live chat with our staff only during office hours", "Kalkulator rat, konsultacje tylko dla klientów"],
  ...["Czat, historia rozmów po zalogowaniu"],
  // A motto or a password, and no group that it is for.
  ...["Zdjęcia dzieci pod hasłem „Kalina”", "Galeria pod hasłem „zielona brama”", "Zdjęcia pod hasłem „Zima w mieście”"],
  // Nothing closes these, neither a function nor a code nor a discount: they are asked about.
  ...["Site hidden until you type the code", "Strona zamknięta do czasu wpisania kodu", "Strona zamknięta do czasu zalogowania", "Portal klubu tenisowego tylko dla członków"],
  ...["Strona klubu tenisowego widoczna tylko dla członków", "Galeria zabezpieczona kodem", "Gallery closed until the PIN is entered", "Never show the photos of the children on the site to strangers"],
  ...["Photos hidden until the visitor enters the code", "Dokumenty niewidoczne do czasu wpisania kodu", "Zdjęcia pod hasłem Kalina dla rodziców", "Dokumenty pod hasłem Kalina dla członków zarządu"],
  ...["Zdjęć dzieci nie może widzieć nikt obcy", "Do not show photos of children to strangers", "Price list locked until the code from the invitation is entered", "Zdjęcia z wesela 100% prywatne na hasło Kalina"],
  ...["Booking form hidden until the client enters the code from the invitation", "Sesja zdjęciowa gratis dla rodziców na hasło Mama", "Galeria tylko dla klasy 3b"],
  ...["Photos for our group only", "Order of prints from the gallery locked until the client enters the code from the invitation", "Chat hidden until the visitor enters the password"],
  ...["Rodzice widzą tylko zdjęcia swojego dziecka", "Rodzice mają widzieć tylko zdjęcia swojego dziecka", "Parents see only photos of their own child", "Parents see only the photos of their child"],
  ...["Live chat for clients after login", "Czat dla członków po zalogowaniu", "Czat dla zalogowanych klientów", "Live chat after login", "Live chat for signed-in users"],
  ...["Live chat for registered users", "Czat dla zarejestrowanych klientów", "Chat for all registered users", "Czat dla wszystkich zalogowanych", "Live chat after login, not before"],
  ...["Voting for members only", "Głosowanie tylko dla członków", "Quiz for members only", "Poll for members only", "Message board for residents only", "Quiz, tylko dla uczniów"],
  ...["Ankieta tylko dla klientów", "Live chat with staff, for clients only", "Live chat with members only", "Live chat for registered patients and new patients", "Sesje zdjęciowe taniej na hasło LATO"],
  ...["Darmowa lekcja próbna na hasło START", "Darmowy wstęp do muzeum na hasło NOC", "Tańsze bilety na hasło TEATR", "Kawa gratis dla gości na hasło KAWA", "Pierwsza wizyta gratis na hasło START"],
  ...["Wstęp wolny na hasło NOC", "Dostawa w cenie na hasło DOM", "Album ze zdjęciami 20% taniej na hasło ALBUM", "Na hasło MAMA deser gratis", "Website of a private members-only club in London"],
  ...["Website for a gym for members only", "Wiki na hasło", "Portrety dzieci taniej na hasło Miś", "Kamera w sali przedszkola 10% taniej na hasło Miś", "Sesja zdjęciowa przedszkolaków gratis na hasło Miś"],
  ...["Darmowa kawa na hasło Róża i telefony rodziców", "Darmowa dostawa kartotek pacjentów na hasło Róża", "Live chat for customers only during opening hours", "Live chat for customers, only during opening hours"],
  ...["Czat dla klientów tylko w godzinach pracy biura", "Czat dla klientów tylko w dni robocze", "Chat for clients only on weekdays", "Czat dla pacjentów tylko po polsku"],
  ...["Chat dla rodziców tylko w godzinach pracy szkoły", "Quiz dla uczniów tylko po angielsku", "Kalkulator dla klientów tylko w euro", "Ankieta dla klientów, tylko trzy pytania"],
  ...["Głosowanie dla mieszkańców tylko raz w roku", "Chat staffed by employees only", "Chat answered by our staff only", "Film pod hasłem Razem", "Nagranie pod hasłem Wolność"],
  ...["Ogłoszenie pod hasłem Praca", "Escape room Hasło Enigma", "Film Hasło Wolność", "Spektakl Hasło Wolność", "Gra terenowa Hasło Wolność", "Karnet dla studentów 20% taniej na hasło STUDENT25"],
  // "Na hasło" further away from what is sold with it, or from one thing alone, is asked about.
  ...["Zdjęcie z Mikołajem na hasło MIKOŁAJ", "Zdjęcia z sesji ślubnej na hasło LATO, 10% taniej", "Gratis pamiątkowe zdjęcie na hasło FOTO"],
  ...["Sesje zdjęciowe na hasło LATO", "Sesja zdjęciowa na hasło LATO, 10% taniej", "Wydruk zdjęć na hasło FOTO, tańsza dostawa", "Lista propozycji na hasło miasta", "Artykuły na hasło „rower”"],
  ...["Tablica ogłoszeń na hasło", "Lista z możliwością edycji na hasło", "Upominek i zdjęcie na hasło LATO", "Zdjęcia portretowe w naszym studiu na hasło LATO"],
  // A motto stands behind a colon or a comma as well.
  ...["Strona pod hasłem: razem dla klimatu", "Portal pod hasłem: zdrowie dla wszystkich", "Strona pod hasłem, które nas łączy", "Wystawa zdjęć pod hasłem: Zima w mieście", "Zdjęcia z marszu pod hasłem: wolność"],
  ...["Album pod hasłem: Polska na rowerze", "Materiały pod hasłem: Bezpieczny internet", "Blog pod hasłem: gotuj z nami", "Album pod hasłem, które wybrali uczniowie"],
  // A sentence about privacy closes no function, and a hall that outsiders may not use closes no page about it.
  ...["Kalendarz rezerwacji nie może być widoczny dla obcych", "Zapisy na zajęcia, lista dzieci nie może być widoczna dla obcych", "Dane z formularza nie mogą być widoczne dla osób postronnych"],
  ...["Formularz kontaktowy, wiadomości nie mogą być widoczne dla obcych", "Newsletter, lista adresów nie może być dostępna dla osób postronnych", "Quiz, wyniki nie mogą być widoczne dla wszystkich"],
  ...["Sklep internetowy, dane klientów nie mogą być dostępne dla osób postronnych", "Sklep internetowy, zdjęcia klientów nie mogą być widoczne dla obcych", "Wyszukiwarka zdjęć, które nie są widoczne dla obcych"],
  ...["Galeria sali, która nie jest dostępna dla osób z zewnątrz", "Aktualności o basenie, który nie jest dostępny dla osób z zewnątrz"],
  ...["Aktualności o basenie dla mieszkańców, który nie jest dostępny dla osób z zewnątrz", "Galeria i zapisy nie mogą być widoczne dla obcych", "Lista rezerwacji nie może być widoczna dla obcych"],
  ...["Galeria zdjęć dzieci nie może być widoczna dla obcych, zapisy na zajęcia"],
  ...["Zdjęcia dzieci mają być ukryte przed obcymi", "Lista członków ukryta przed obcymi", "Member list hidden from strangers", "Exam results not for the public", "Wyniki egzaminów nie dla osób postronnych"],
  ...["Lista gości nie może być pokazywana obcym", "Wyniki badań nie mogą być udostępniane nikomu obcemu", "Wyniki egzaminów mają nie być pokazywane osobom z zewnątrz"],
  ...["Fotografie dzieci nie powinny być dostępne dla wszystkich, newsletter", "Wyniki badań nie powinny być dostępne dla każdego, rezerwacja wizyt"],
  // A shop beside something with a password stays a shop, and an advertisement has a slogan.
  ...["Sklep internetowy, film instruktażowy na hasło", "Sklep internetowy i lista klientów na hasło", "Sklep internetowy, pliki dla klientów hurtowych na hasło", "Sklep z grafikami, fotografie z wesela na hasło"],
  ...["Film reklamowy na hasło Zima", "Film promocyjny na hasło"],
  // What visitors do, a game and a menu are closed by no added rule.
  ...["Hidden order form unavailable until you type the password", "Locked contact form hidden until the password is entered", "Closed booking calendar locked until the client enters the password"],
  ...["Ukryty formularz zamówienia zablokowany do czasu podania hasła", "Hidden Easter egg game locked until the player types the password", "Hidden menu locked until the password is given"],
  ...["Zamknięte forum niedostępne do czasu podania hasła", "Contact form and gallery locked until guests enter the password"],
  // A chat for some people beside another function or the site.
  ...["Booking and live chat for clients only", "Rezerwacja online i czat tylko dla klientów", "Online ordering and chat for customers only", "Zamówienia online i czat tylko dla klientów"],
  ...["Kontakt i czat tylko dla członków", "Newsletter and chat for members only", "Site search and chat for members only", "Map and chat for members only", "Live chat and booking for clients only"],
  ...["Czat i rezerwacja online tylko dla klientów", "Chat and online ordering for customers only", "Czat i kontakt tylko dla członków", "Chat and newsletter for members only", "Chat and site search for members only"],
  ...["Chat and map for members only", "Chat with booking for clients only", "Czat z rezerwacją tylko dla klientów", "Czat z ankietą tylko dla klientów", "Chat with map for members only", "Website and live chat for clients only"],
  ...["Zestaw kosmetyków gratis na hasło URODA25", "Karnet 20% taniej na hasło SILA25"],
];
const NOT_LISTED = [
  ...["Strona niewidoczna dla wyszukiwarek", "Not to be found by search engines", "Hidden from Google", "Nie ma być widoczna w Google", "Nie indeksować"],
  ...["noindex", "Please keep it out of Google", "Strona ukryta przed wyszukiwarkami", "The site should not appear in search results of Google"],
  ...["Bez indeksowania", "Do not index", "Nie chcemy być w Google", "Block search engines", "Nie pokazywać strony w wyszukiwarkach"],
  ...["Strona nie ma być w Google", "Strona nie ma być w Google ani w innych wyszukiwarkach", "Proszę, żeby strony nie było w Google", "Strona nie powinna być w Google"],
  ...["Nobody should find the site on Google", "The site is not to come up in Google", "Nikt nie powinien znaleźć strony w Google", "Never in Google"],
  ...["No one should be able to find us on Google", "Strona ma nie być w Google", "Strona ma być niewidoczna w Google", "Proszę, żeby strona była niewidoczna w Google"],
  ...["Hide the site from search engines", "Keep the website off Google", "Zablokować indeksowanie", "Nie chcemy, żeby strona była w Google"],
];
const NOT_CONCERNED = [
  ...["Private kindergarten", "Polityka prywatności", "Private messages", "Password reset", "Resetowanie hasła", "Password manager for companies"],
  ...["Prywatna klinika", "Prywatne wizyty", "Prywatna praktyka", "Private lessons", "Private dining room", "Private banking", "Informacje dla gości hotelu"],
  ...["Information for parents", "Oferta dla pracowników budowlanych", "Members of our team", "Dla członków i sympatyków", "Tylko dla dorosłych"],
  ...["Courses only for women", "Not only for members", "Nie tylko dla członków", "Bez hasła", "No password needed"],
  ...["Test version behind a password before launch", "Wersja testowa na hasło przed publikacją", "Rabat na hasło Wiosna", "Nasze hasło: jakość"],
  ...["Hidden gems of the region", "Prywatna galeria sztuki", "Limited edition prints", "Reserved parking", "Only local ingredients", "Internal medicine"],
  ...["Medycyna wewnętrzna", "Drzwi wewnętrzne", "Closed on Mondays", "Sekretariat szkoły", "Private events", "Imprezy zamknięte", "Member login"],
  ...["Logowanie i konto kursanta", "Widoczność w Google", "Visible in Google", "Wyszukiwarka", "Site search", "Wyszukiwarka produktów"],
  ...["We are not found on Google", "Nie jesteśmy widoczni w Google", "Bez wyszukiwarki", "No search", "Search engine optimisation", "Nie tylko Google"],
  ...["Search with an index of authors", "Indeks nazwisk", "No intranet", "Online shop, no members area", "Contact form, no intranet"],
  ...["Strona prywatnej kliniki", "Private school website", "Galeria zamknięta w poniedziałki", "Only local produce for our guests"],
  ...["Accessible for disabled visitors", "Obecna strona nie jest widoczna dla wszystkich klientów", "Strona nie jest dostępna dla wszystkich niewidomych", "Strona dostępna dla niepełnosprawnych", "Dostępna dla wszystkich klientów", "Rabat na kod dla klientów"],
  ...["Self check-in with a PIN code", "Wi-Fi password for guests", "Kod dostępu do drzwi", "Not open on public holidays", "Google Analytics"],
  ...["Nie używać Google Analytics", "No Google Maps", "Our current site does not appear in Google", "Obecna strona nie jest widoczna w Google"],
  ...["Link do intranetu", "Link to our trade portal", "Private hospital", "Prywatne przedszkole Tęcza", "Sauna prywatna na wyłączność"],
  ...["Information for members", "For investors", "Internal combustion engines", "Zamknięte osiedle", "Hidden object game", "Security systems with PIN codes"],
  ...["Zamki na kod", "Good position in Google", "Pozycjonowanie w Google", "Free delivery only for orders over 200", "Only cash payments"],
  ...["Reserved seating for families", "Tylko naturalne składniki dla naszych klientów", "Hall for closed company parties", "Bez pozycjonowania w Google"],
  ...["The website must not be password protected", "The site should not be password protected", "Strona nie może być na hasło"],
  ...["Strona nie ma być na hasło", "Strona nie powinna być chroniona hasłem", "The site is not for members only", "Strona nie jest tylko dla członków"],
  ...["Strona nie ma być tylko dla członków klubu", "To nie jest intranet", "Everything is public, nothing password protected"],
  ...["Nothing should be password protected", "The website is not for members only.", "Strona nie jest tylko dla klubowiczów."],
  ...["Do not disable indexing", "Please do not block indexing", "Nie wyłączać indeksowania"],
  ...["Please do not disable indexing.", "Editing the website only for staff."],
  ...["On the site only our employees should be shown.", "Internal page anchors", "Internal page template", "Site does not require a login"],
  ...["Strona nie wymaga logowania", "You don't have to log in to see the documents", "Job board, login not needed", "Dokumenty w językach obcych"],
  ...["Map with pins for our shops", "Gallery with a QR code", "No hidden prices", "Portal zarządzania flotą", "Integration with the supplier portal"],
  ...["Only staff can edit the news", "Photos are private property", "Whole site in English only"],
  ...["Log in to view your orders"],
  ...["No login and no password", "Bez logowania i hasła", "No login, no password for guests", "No login, Wi-Fi password for guests", "Konkurs pod hasłem Wiosna", "Kampania pod hasłem Razem"],
  ...["Our site does not come up in Google", "Strony nie ma w Google"],
  ...["Nobody finds us on Google", "Nikt nas nie znajduje w Google", "Payments without Google Pay", "No Google reviews"],
  // A code that confirms, collects or pays something hides nothing.
  ...["Booking is not confirmed until the client enters the code from the SMS", "Paczka czeka w punkcie do czasu podania kodu odbioru"],
  ...["Płatność czeka do momentu wpisania kodu BLIK", "Koszt dostawy do momentu podania kodu pocztowego"],
  ...["Tickets are reserved until the visitor gives the code from the e-mail", "Full price is shown until you enter the promo code"],
  // A code that is sent to whoever asks for it, before something that everybody does.
  ...["Shop checkout is unavailable until the customer enters the SMS code", "Booking form is blocked until the client enters the code from the e-mail"],
  ...["Booking form is closed until the client enters the code from the SMS", "Formularz rezerwacji zablokowany do czasu wpisania kodu z SMS-a"],
  ...["Kalendarz wizyt zablokowany do czasu wpisania kodu z SMS", "Contact form locked until the visitor types the code from the picture"],
  ...["Formularz kontaktowy zablokowany do czasu wpisania kodu z obrazka", "Formularz zapisu niedostępny do czasu podania kodu z e-maila"],
  ...["Czat zablokowany do czasu wpisania kodu z SMS", "Chat locked until the visitor types the code from the picture", "Upload of photos is blocked until the visitor types the code from the picture"],
  ...["Formularz przesyłania dokumentów zablokowany do czasu wpisania kodu z SMS", "Zamówienie odbitek ze zdjęć zablokowane do czasu wpisania kodu z SMS", "Przesyłanie plików zablokowane do czasu podania kodu z SMS"],
  ...["Ordering prints of the photos is locked until the client enters the code from the SMS", "Sending documents is blocked until the client enters the code from the e-mail"],
  // A chat that is for all others as well.
  ...["Live chat for registered and unregistered users", "Czat dla zarejestrowanych i niezarejestrowanych użytkowników", "Live chat for registered and guest users"],
  ...["Live chat, also for registered users", "Czat dla klientów, także zalogowanych", "Chat for logged in users and everyone else"],
  // An offer, a postal code and a pin on a map.
  ...["Map with a pin 1200 m from the station"],
  ...["Live chat", "Czat bez logowania", "Live chat, login not needed"],
  // A complaint about the search of the site itself.
  ...["Customers cannot find products in our search engine, we need a better product search", "Product search - nobody can find anything through the search engine we have"],
  ...["Wyszukiwarka produktów, bo klienci nie znajdują ich w Google", "Do not show sold cars in our search engine"],
  // What no rule reads: a page of the health service, a talk in private, a code that comes with a message.
  ...["Site closed until the visitor enters the code from the e-mail", "Results unavailable until the patient enters the code from the SMS", "Photos hidden until the visitor enters the code from the e-mail"],
  ...["Zdjęcia przesłane przez rodziców ukryte do czasu wpisania kodu z SMS", "Upload of photos and gallery hidden until the visitor enters the code from the SMS", "Private chat for parents"],
  ...["Prywatny czat dla rodziców", "Closed chat for parents", "Phone number hidden until you enter the code from the picture", "Hasło dla wszystkich", "Live chat before and after login"],
  ...["Czat przed zalogowaniem i po zalogowaniu", "NHS prices", "Cennik NFZ", "NHS section", "Private patients page", "Private treatment prices", "Page for private clients"],
];
/** The refusal of a refusal: the site is to be found, which is no page and no search on it. */
const STAYS_LISTED = [
  ...["Strona widoczna w Google, nie blokować", "Nie chcemy, żeby strona była niewidoczna w Google", "We don't want the site to be hidden from Google", "We do not want the site to be hidden from Google"],
  ...["Nie chcemy, żeby strona była niewidoczna w wyszukiwarkach", "Do not block search engines", "Site must not be blocked for search engines", "Website not blocked for Google"],
  ...["Strona nie może być zablokowana dla wyszukiwarek", "Do not block Google.", "Strona nie może być zablokowana dla Google."],
];
/** How it is today, or a wish in words that may as well say so: the site stays listed, and it is asked about. */
const MAYBE_LISTED = [
  ...["Nasza strona jest niewidoczna w Google", "Our website is invisible on Google", "The website is hidden in Google", "Nasza strona jest zablokowana w Google"],
  ...["Nasza firma jest niewidoczna w wyszukiwarkach", "The site is blocked by Google", "Our site has been removed and is hidden from Google", "Strona została zablokowana przez Google"],
  ...["The site cannot be found on Google", "Nikt nie może nas znaleźć w Google", "Nobody finds the site on Google", "Our website is invisible on Google, please help"],
  ...["We are not visible on Google, please", "Customers do not find the shop when they search on Google"],
];

/** What keeps search engines away from a page of the site only: it never takes the whole site out of them. */
const PARTLY_LISTED = [
  ...["Search results page noindex", "Search pages should be noindex", "Wyniki wyszukiwania noindex", "Site search, results not indexed"],
  ...["Do not index the site search", "Login page not in Google", "Wyszukiwarka noindex", "Strona logowania noindex"],
];
/** Sentences of the notes or of the purpose: a plain wish for the whole site closes it, and an unsure one that names the site is asked about. */
const SAID_OF_THE_SITE: [string, PageAccess | null][] = [
  ["Strona musi być dostępna tylko dla pracowników.", "accounts"],
  ["The website should only be visible to our members.", "accounts"],
  ["The website must only be accessible to residents of our building.", "accounts"],
  ["The site should only be seen by our family.", "guests"],
  ["Strona nie jest dla wszystkich, tylko dla klubowiczów.", "accounts"],
  ["Proszę zabezpieczyć stronę hasłem.", "guests"],
  ["The site will be private.", "guests"],
  ["The whole site must be behind a login.", "accounts"],
  ["Website that only our members can use", "accounts"],
  ["Portal for our investors, access only by invitation", "accounts"],
  ["Zamknięty serwis dla mieszkańców osiedla Pod Lipami", "guests"],
  ["Platforma dla pracowników firmy, dostęp po zalogowaniu", "accounts"],
  ["Internal use only.", null],
  ["Website for the parents of group Butterflies only", null],
  ["While we build it, the site is password protected.", null],
  ["During construction the website should be password protected, then public.", null],
  ["Until we open in May the site should be password protected.", null],
  ["The preview of the website should be behind a password.", null],
];

describe("the wordings", () => {
  it.each(SITE_GUESTS)("%s: the whole site behind one password", (wording) => {
    expect(reading(wording).access).toMatchObject({ site: "guests", indexing: "refused", doubtful: [] });
  });
  it.each(SITE_ACCOUNTS)("%s: the whole site behind accounts", (wording) => {
    expect(reading(wording).access).toMatchObject({ site: "accounts", indexing: "refused", doubtful: [] });
  });
  it.each(PART_GUESTS)("%s: a part behind one password", (wording) => {
    expect(reading(wording).access).toMatchObject({ site: null, parts: new Map([[wording, "guests"]]), indexing: "allowed" });
  });
  it.each(PART_ACCOUNTS)("%s: a part behind accounts", (wording) => {
    expect(reading(wording).access).toMatchObject({ site: null, parts: new Map([[wording, "accounts"]]), indexing: "allowed" });
  });
  it.each<[string, PageAccess]>([...MAY_BE_NAMES.map((wording): [string, PageAccess] => [wording, "guests"]), ...HOUSES_CALLED_SO.map((wording): [string, PageAccess] => [wording, "accounts"])])(
    "%s: may only be a name, and its page is closed and asked about (%s)",
    (wording, door) => {
      const plan = planOf([wording, "Team"]);
      expect(plan.site.pages.filter(({ id, access }) => access === door && id !== "account")).toHaveLength(1);
      expect(gap(plan)?.question).toContain(`Who may see "${wording}": is one password enough, or does each person sign in, and is everything else open to everybody?`);
    },
  );
  it.each([
    "Sklep internetowy, dane klientów nie mogą być dostępne dla osób postronnych",
    "Kalendarz rezerwacji, dane gości nie są widoczne dla osób postronnych",
    "Dane z formularza kontaktowego nie mogą być widoczne dla osób postronnych",
  ])("%s: every page stays open", (wording) => {
    expect(Object.values(accessOfPages(planOf([wording]))).filter((access) => access !== "public")).toEqual([]);
  });

  it.each(DOUBTFUL)("%s: closes nothing and is asked about", (wording) => {
    expect(reading(wording).access).toMatchObject({ site: null, parts: new Map(), indexing: "allowed", read: [], doubtful: [`"${wording}"`] });
  });
  it.each(NOT_LISTED)("%s: keeps search engines away and closes nothing", (wording) => {
    const { access, features } = reading(wording);
    expect(access).toMatchObject({ site: null, parts: new Map(), indexing: "refused", read: [], doubtful: [], unlisted: [] });
    expect(features).toEqual([{ source: wording, capabilities: [], standardPage: true, custom: false }]);
  });
  it.each(NOT_CONCERNED)("%s: is about something else", (wording) => {
    const features = normalizeFeatures([wording]);
    const read = readAccess(brief([wording]), features);
    expect(read.access).toMatchObject({ site: null, parts: new Map(), indexing: "allowed", read: [], doubtful: [], partlyListed: [], unlisted: [] });
    expect(read.features).toEqual(features);
  });

  it.each(STAYS_LISTED)("%s: leaves the site listed and is no page", (wording) => {
    expect(reading(wording).access).toMatchObject({ site: null, parts: new Map(), indexing: "allowed", read: [], doubtful: [], partlyListed: [], maybeListed: [] });
    const plan = planOf([wording, "News"]);
    expect(Object.keys(accessOfPages(plan))).toEqual(Object.keys(accessOfPages(planOf(["News"]))));
    expect(plan.profile).toMatchObject({ indexing: "allowed", capabilities: planOf(["News"]).profile.capabilities });
    expect(renderPlanMarkdown(plan)).toContain(`| ${wording} | — | search engines may list the site |`);
  });

  it.each(MAYBE_LISTED)("%s: may be how it is today, so the site stays listed and it is asked about", (wording) => {
    expect(reading(wording).access).toMatchObject({ site: null, indexing: "allowed", read: [], unlisted: [], partlyListed: [], maybeListed: [`"${wording}"`] });
    const inNotes = readAccess(brief(["News"], { notes: `${wording}.` }), normalizeFeatures(["News"]));
    expect(inNotes.access).toMatchObject({ indexing: "allowed", maybeListed: ["line 1 of the notes"] });
  });

  it.each(PARTLY_LISTED)("%s: is about one page, so the site stays listed and it is asked about", (wording) => {
    expect(reading(wording).access).toMatchObject({ site: null, indexing: "allowed", read: [], partlyListed: [`"${wording}"`] });
  });

  it("takes as long as the text is", () => {
    const time = (length: number): number => {
      const texts = ["only for ", "strona nie ma byc ", "private ", "not public ", "nobody except ", "hidden from google ", "strona nie jest ", "must log in to ", "only our members ", "not be a site ", "everything except ", "do not let us ", "nikt nie ma ", "nobody should ", "until guests ", "private client ", "club for members ", "strona pod haslem ", "not show the ", "for our club ", "hidden pages of ", "ukryte strony ", "private section for ", "until the client enters the code ", "hidden until ", "map with a ", "chat for ", "our search engine ", "with the password ", "free delivery of ", "taniej na haslo ", "portal of the ", "chat for registered ", "pod haslem razem ", "zdjecia pod haslem dla ", "wyniki na ", "quiz , only for ", "live chat after login , ", "upload of photos ", "portal of the club , ", "tylko dla ", "haslo dla wszystkich ", "dostep na ", "zdjecia ukryte do czasu ", "password from the ", "no login , a password for ", "gallery on on on "].map((unit) => unit.repeat(length / unit.length));
      const start = worked();
      for (const text of texts) leftOutOfSearch(accessOf(text) === undefined ? text : `${text} `);
      return worked() - start;
    };
    time(2_000);
    // Four times the text: about four times the time, where a pattern that goes back would take sixteen times or more.
    expect(time(32_000)).toBeLessThan(12 * Math.max(time(8_000), 20));
  });
  it("so does taking out the value of a password", () => {
    const time = (length: number): number => {
      const start = worked();
      for (const unit of ["hasło ", "hasło do galerii ", "password for the ", "hasło: ", "hasło (", 'password "a ', "hasło Kalina ", "hasło 1a", "hasło do do ", "password A", "the shared password a ", "hasłem brzmi ", "hasło jest ", "pod hasłem Razem ", "za hasłem: Kalina ", "Kod ", "with the code Rose ", "„zima ", "Galeria Kod Sukcesu ", "Galeria na hasło a1 ", "password 11 11 "]) {
        titled(`Gallery behind a password ${unit.repeat(length / unit.length)}`);
      }
      return worked() - start;
    };
    time(2_000);
    expect(time(32_000)).toBeLessThan(12 * Math.max(time(8_000), 20));
  });
});

describe("the value of a password in a wording", () => {
  it.each([
    ["Galeria po podaniu hasła Kalina", "Galeria po podaniu hasła"],
    ["Galeria dostępna po haśle Kalina", "Galeria dostępna po haśle"],
    ["Documents with a shared password Rosemary", "Documents with a shared password"],
    ["Gallery behind the family password Rosemary", "Gallery behind the family password"],
    ["Gallery behind the password rosemary", "Gallery behind the password"],
    ["Dokumenty po podaniu hasła kalina", "Dokumenty po podaniu hasła"],
    ["Galeria na hasło Kalina", "Galeria na hasło"],
    ["Galeria dostępna z hasłem kalina", "Galeria dostępna z hasłem"],
    ["Documents with one common password sunflower for members", "Documents with one common password for members"],
    ["Gift registry with the password Rosemary", "Gift registry with the password"],
    ["Seating plan behind the password Rosemary", "Seating plan behind the password"],
    ["Zdjęcia ze ślubu na hasło kalina tylko dla gości", "Zdjęcia ze ślubu na hasło tylko dla gości"],
    ["Zdjęcia dzieci na hasło tęcza", "Zdjęcia dzieci na hasło"],
    ["Strona ślubna z hasłem Miłość", "Strona ślubna z hasłem"],
    ["Private wedding photos, password Amelia", "Private wedding photos, password"],
    ["Members area with the password Falcon", "Members area with the password"],
    ["Galeria na hasło Motyl i lista gości", "Galeria na hasło i lista gości"],
    ["Zdjęcia za hasłem Zakopane 2024", "Zdjęcia za hasłem"],
    ["Documents behind a password Rosemary", "Documents behind a password"],
    // In quotation marks or with digits it is certain, wherever it stands.
    ["Zdjęcia dzieci za hasłem „czerwone drzwi”", "Zdjęcia dzieci za hasłem"],
    ['Gallery with the password "garden gate" for parents', "Gallery with the password for parents"],
    ["Galeria chroniona hasłem „zielona brama”", "Galeria chroniona hasłem"],
    ["Nagrania dla chóru na hasło „Pieśń”", "Nagrania dla chóru na hasło"],
    ["Za hasłem „Zielona brama”", "Za hasłem"],
    ["Zdjęcia na hasło KALINA24", "Zdjęcia na hasło"],
    ["Chronione hasłem Kalina2024", "Chronione hasłem"],
    ["Hasło do galerii: 4821 9930", "Hasło do galerii"],
    ["Galeria na kod K7L dla rodziny", "Galeria na kod dla rodziny"],
    ["Voucher na hasło Róża24", "Voucher na hasło"],
  ])("%s: goes", (wording, bare) => {
    expect(titled(wording)).toBe(bare);
  });
  it.each([
    ...["Chronione hasłem zdjęcia z wycieczek", "Chronione hasłem protokoły rady rodziców", "Zdjęcia na hasło klasy 3b", "Zdjęcia na hasło grupy Motylki", "Zdjęcia na hasło dla rodziny Kowalskich"],
    ...["Behind a password: minutes and accounts of the club", "Galeria z hasłem: zdjęcia z kościoła, wesela i poprawin", "Kod dostępu do dokumentów", "Kod dostępu do galerii"],
    ...["Documents, password known to residents only", "Dokumenty na hasło Rady Rodziców", "Documents with password (Minutes)", "Protected by password wholesale price list", "Galeria na hasło: Kasia i Tomek"],
    // Nothing is named before the door, so what follows it is the thing; how the password is, or whose.
    ...["Za hasłem: Regulamin", "Behind a password: Seating plan", "Access with a password: Floor plans", "Protected by a password: Sermons", "Na hasło: Oceny uczniów"],
    ...["Na hasło: Jadłospis przedszkola", "Za hasłem Harmonogram", "Za hasłem: Kosztorys", "Za hasłem: Śpiewnik", "Za hasłem: Nekrologi", "Chronione hasłem Projekty"],
    ...["Chronione hasłem: Realizacje", "Chronione hasłem Statuty", "Zabezpieczone hasłem: Oceny", "Behind password Speeches", "Chronione hasłem Wizualizacje"],
    ...["Chronione hasłem Kosztorysy", "Private gallery, dress code Boho", "Password protected Sermons", "Private access with the password Rosemary", "Dostęp na hasło Kalina"],
    ...["Strefa rodzica na hasło: Oceny uczniów", "For parents, behind a password: Lunch menus", "Dla rodziców na hasło: Jadłospisy", "Dokumenty na hasło: Regulamin"],
    ...["Galeria na hasło rodzinne", "Dokumenty na hasło zarządu", "Dokumenty na hasło redakcji", "Galeria na hasło dla gości", "Files with password protection"],
    ...["Gallery, the password is sent by e-mail", "Gallery, the password is changed monthly", "Gallery with the shared password for guests", "Hasło do galerii jest wspólne"],
    ...["Gallery with password for each client", "Galeria z hasłem dla każdej pary", "Galeria, hasło jest na zaproszeniu", "Gallery, the password is on the invitation"],
    ...["Gallery, the password is different for each couple", "Wyniki badań za hasłem pacjenta", "Results behind the password of the patient", "Galeria na hasło wspólne dla klasy", "Klub na hasło: Regaty", "Wedding site with password Rose Garden"],
    ...["Za hasłem: Plan lekcji klasy 3b", "Behind a password: Budget 2026", "Password: 8+ characters", "Access by PIN 1500 PLN", "Password recovery", "Gallery with password for the guests of Anna"],
    // The usual documents, events and trips, and small letters behind "a password".
    ...["Documents behind a password invoices", "Dokumenty za hasłem faktury", "Dokumenty za hasłem regulaminy", "Files with password contracts", "Materials with a password lecture notes", "Gallery with password weddings"],
    ...["Nagrania z hasłem koncerty chóru", "Zdjęcia za hasłem wycieczka", "Zdjęcia za hasłem Kraków i okolice", "Documents with a password sermons"],
    // Behind a colon or in brackets it may be the thing as well.
    ...["Dokumenty za hasłem: Kalina", "Materiały za hasłem: Biologia", "Materiały za hasłem: Biologia, Chemia i Fizyka", "Materials with a password: Geography", "Dokumenty na hasło: Protokoły i uchwały"],
    ...["Galeria (hasło Kalina)", "Documents behind a password (Rosemary)", "Zdjęcia za hasłem (Zakopane)", "Galeria za hasłem - Zakopane", "Gallery with password for guests: Rosemary"],
    // A motto, and names with a code or a password in them.
    ...["Album pod hasłem Polska na rowerze", "Strona pod hasłem Razem dla klimatu", "Materiały pod hasłem Zdrowie na talerzu", "Zdjęcia pod hasłem „Zima w mieście”", "Zdjęcia z obozu pod hasłem Woda"],
    ...["Zdjęcia z festynu pod hasłem Razem tylko dla rodziców", "Zdjęcia z konferencji pod hasłem Nowe Media", "Zdjęcia pod hasłem Kalina dla rodziców", "Film pod hasłem Razem", "Nagranie pod hasłem Wolność"],
    ...["Galeria z konkursu Kod Sukcesu tylko dla uczestników", "Zdjęcia z gry Kod Enigmy tylko dla uczestników", "Photos of the coding camp Code Future for parents only"],
    ...["Children of the Code Week photos only for parents", "Galeria filmu Kod Leonarda tylko dla członków", "Escape room Hasło Enigma", "Film Hasło Wolność", "Galeria, kod pocztowy Kraków"],
    // A plain word on a page that is open: nobody knows whether it is a password.
    ...["Rabat na hasło Wiosna", "Harmonogram na hasło Kalina", "Galeria, hasło to Kalina", "Gallery, password rosemary", "Hasło brzmi Zielona Brama", "Hasło to Kalina", "Voucher na hasło Wiosna"],
  ])("%s: names no value for certain, so all of it stays", (wording) => {
    expect(titled(wording)).toBe(wording);
  });
  it.each([["Documents behind the password Rosemary", /rosemary/i], ["Zdjęcia dzieci za hasłem „czerwone drzwi”", /czerwone/i], ["Offers for wholesalers with the password Rosemary", /rosemary/i]] as const)(
    "%s: the word stands in no title and no address, and the question says that the name was shortened",
    (wording, word) => {
      const plan = planOf([wording, "Team"]);
      expect(JSON.stringify(plan.site)).not.toMatch(word);
      expect(gap(plan)).toMatchObject({
        question: expect.stringContaining(`Does "${wording}" give away the password itself, or is that word a part of the name?`),
        assumption: expect.stringContaining(`the name of the page for "${wording}" was shortened: no title and no address shows it.`),
      });
    },
  );
  it.each([
    ...["Free gallery behind the password Rose77", "Darmowe materiały na hasło Kalina77", "Free access with the password Kalina77", "Offer for dealers with the password Dealer24"],
    ...["Offers for partners: archive with the password Rose77", "Free resources for teachers with the password Teach77", "Free sheet music for the choir with the password Choir77"],
    ...["Bezpłatne wzory umów dla członków na hasło Umowy77", "Bezpłatne wykłady na hasło Wyklad24", "Gift registry with the password Rose77"],
    ...["Free course materials with the password Kalina77", "Zdjęcia dzieci na hasło Kalina24, odbitki taniej", "Results for patients with the password Rose24, visits cheaper"],
    ...["Darmowa dostawa i cennik hurtowy na hasło Kalina24", "Dostawa gratis i galeria na hasło Kalina24", "Lower prices for partners with the password Partner24"],
    ...["Free lesson plans for teachers with the password Teach24", "Darmowy kurs online dla członków na hasło Nauka24", "Kurs taniej na hasło WIOSNA25, nagrania na hasło Kalina77"],
    ...["Zdjęcia z wesela 100% prywatne na hasło Kalina77"],
  ])("%s: a password that no rule refuses beside an offer stands in no title and no address", (wording) => {
    const value = /\p{L}{4,}\d{2}/u.exec(wording.replace(/WIOSNA25/, ""))?.[0].toLowerCase() ?? "";
    expect(value).not.toBe("");
    expect(JSON.stringify(planOf([wording, "Team"]).site).toLowerCase()).not.toContain(value);
  });
  it("nothing is said of a shorter name where the whole name stands", () => {
    expect(gap(planOf(["Materiały za hasłem: Biologia", "Team"]))?.assumption).not.toContain("shortened");
  });
});

describe("what else the brief says", () => {
  const read = (features: string[], more: Parameters<typeof brief>[1] = {}) => readAccess(brief(features, more), normalizeFeatures(features)).access;

  it("the purpose and the notes close the whole site only by a plain wish for it", () => {
    expect(read(["News"], { project: { purpose: "Intranet for our 80 employees." } }).site).toBe("accounts");
    expect(read(["News"], { notes: "Please call after four.\nCała strona ma być na hasło." })).toMatchObject({ site: "guests", read: ["line 2 of the notes"] });
    expect(read(["News"], { notes: "Strona nie ma być widoczna w Google." })).toMatchObject({ site: null, indexing: "refused" });
  });
  it.each(SAID_OF_THE_SITE)("%s: closes the site or is asked about, in the notes and in the purpose", (sentence, site) => {
    for (const more of [{ notes: sentence }, { project: { purpose: sentence } }]) {
      const access = read(["News"], more);
      expect(access.site).toBe(site);
      expect([access.read.length, access.doubtful.length]).toEqual(site === null ? [0, 1] : [1, 0]);
    }
  });
  it.each(["Editing the website only for staff.", "On the site only our employees should be shown.", "The website must not be password protected.", "Strona nie jest tylko dla klubowiczów.", "Do not block Google.", "Strona nie może być zablokowana dla Google."])(
    "%s: a door or a lock that is refused, or somebody who edits, closes nothing in the notes either",
    (notes) => {
      expect(read(["News"], { notes })).toMatchObject({ site: null, indexing: "allowed", read: [], doubtful: [] });
    },
  );
  it.each(["Employees only, not public", "Only our employees", "Tylko zaproszeni goście"])("an audience of some people only is asked about and closes nothing: %s", (primary) => {
    expect(read(["News"], { audience: { primary } })).toMatchObject({ site: null, indexing: "allowed", doubtful: [`"${primary}"`] });
  });
  it("so is a goal that says it, but not beside a closed site or in an ordinary brief", () => {
    const goals = { primaryOutcome: "Only invited guests can see the site" };
    expect(read(["News"], { goals })).toMatchObject({ site: null, doubtful: ['"Only invited guests can see the site"'] });
    expect(read(["Password protected"], { goals })).toMatchObject({ site: "guests", doubtful: [] });
    expect(read(["News"], { audience: { primary: "Parents of small children and guests of the hotel" } }).doubtful).toEqual([]);
  });
  it("the account of a portal is asked about by itself, also where the purpose names the portal", () => {
    expect(read(["Member login"], { project: { purpose: "Member portal where members log in and track their progress." } }).doubtful).toEqual([]);
    expect(read(["News"], { project: { purpose: "Portal dla pracowników" } }).doubtful).toEqual(['"Portal dla pracowników"']);
  });
  it.each(["We work with private clinics.", "The current site is password protected.", "Our old site was hidden from Google.", "Parking only for guests.", "Later we want an intranet for the staff."])("%s: notes that close nothing and ask nothing", (notes) => {
    expect(read(["News"], { notes })).toMatchObject({ site: null, indexing: "allowed", read: [], doubtful: [] });
  });
  it.each(["Zdjęć dzieci nie może widzieć nikt obcy.", "Do not show photos of children to strangers.", "Rodzice mają widzieć tylko zdjęcia swojego dziecka.", "Secure gallery with codes", "No login, but a password for guests.", "Jedno hasło dla wszystkich gości."])(
    "%s: a thing on the site is asked about in the notes, without the word site",
    (notes) => {
      expect(read(["Galeria"], { notes })).toMatchObject({ site: null, doubtful: ["line 1 of the notes"] });
    },
  );
  it.each(["Website of a private members-only club", "Website of a club for members only", "Strona klubu, wstęp tylko dla członków", "Strona biura dostępnego tylko dla klientów"])("%s: a purpose that names the site closes it, and it is asked about", (purpose) => {
    const plan = planOf(["Events", "Menu", "Contact form"], { project: { purpose } });
    expect(plan.profile).toMatchObject({ access: "accounts", indexing: "refused" });
    expect(gap(plan)?.question).toContain(`Who may see the site ("${purpose}")`);
  });
  it.each(["Wstęp tylko dla członków", "Klub tylko dla członków", "Entry by invitation only", "Entrance only for members", "Members-only club"])("%s: speaks of who enters the house, so the site stays open and it is asked about", (wording) => {
    for (const [plan, name] of [[planOf([wording, "Menu"]), `"${wording}"`], [planOf(["Menu"], { notes: `${wording}.` }), "line 1 of the notes"]] as const) {
      expect([accessOfPages(plan)["home"], accessOfPages(plan)["menu"], plan.profile.indexing]).toEqual(["public", "public", "allowed"]);
      expect(gap(plan)?.question).toBe(`Is ${name} meant for some people only, and if so, how do they get in?`);
    }
  });
  it.each(["Wstęp na stronę tylko dla członków", "Wstęp tylko dla zalogowanych", "Members only", "Only for club members", "Entry to the gallery only for parents", "Klub tylko dla członków, dokumenty"])("%s: names more than the way in, so it closes something", (wording) => {
    expect(planOf([wording, "Menu"]).profile.access).not.toBe("public");
  });
  it("a part, or the client's house, is only asked about there, and a line of the notes is never quoted", () => {
    expect(read(["News"], { notes: "The club is for members only." })).toMatchObject({ site: null, doubtful: ["line 1 of the notes"] });
    expect(read(["News"], { notes: "Zdjęcia dzieci tylko dla rodziców." })).toMatchObject({ site: null, doubtful: ["line 1 of the notes"] });
    const plan = planOf(["News"], { notes: "The photos are for the family only, the code is Example-2026." });
    expect(gap(plan)?.question).toContain("line 1 of the notes");
    expect(JSON.stringify(plan.gaps)).not.toContain("Example-2026");
  });
  it("accounts win over one password for the whole site", () => {
    expect(read(["Strona na hasło", "Members only", "Dokumenty na hasło dla rodziców"])).toMatchObject({ site: "accounts", parts: new Map([["Dokumenty na hasło dla rodziców", "accounts"]]) });
  });
  it("what limits a refusal closes nothing", () => {
    for (const wording of ["Bez kont dla klientów, tylko dla pracowników", "We don't want an app, only for doctors"]) expect(read([wording])).toMatchObject({ site: null, parts: new Map() });
  });
  it("a wish for the start page is asked about, because it lists more than one thing", () => {
    expect(read(["Homepage with news and a gallery only for members"])).toMatchObject({ site: null, parts: new Map(), doubtful: ['"Homepage with news and a gallery only for members"'] });
  });
  it("only a part kept out of the search engines is asked about", () => {
    const plan = planOf(["O nas", "Cennik niewidoczny w Google"]);
    expect([plan.profile.indexing, plan.stack.runtime]).toEqual(["allowed", "static"]);
    expect(gap(plan)?.question).toContain('Are search engines to leave out only what "Cennik niewidoczny w Google" names');
  });
});

describe("what is said of the search engines", () => {
  it("a complaint that nobody finds the site is asked about in the notes and in the purpose, and the site stays listed", () => {
    for (const more of [{ notes: "Nasza strona jest niewidoczna w Google." }, { project: { purpose: "Strona dla stolarza. Firma jest niewidoczna w Google" } }]) {
      const plan = planOf(["Oferta", "Kontakt"], more);
      expect(plan.profile.indexing).toBe("allowed");
      expect(gap(plan)?.question).toMatch(/^Does (?:line 1 of the notes|"Firma jest niewidoczna w Google") say how it is today, or are search engines to leave out the site or a part of it\?$/);
      expect(gap(plan)?.assumption).toContain("Search engines may list the site");
    }
  });
  it("such a complaint among the features is no page either", () => {
    const plan = planOf(["Oferta", "Nasza strona jest niewidoczna w Google"]);
    expect(Object.keys(accessOfPages(plan))).toEqual(["home", "offer"]);
    expect(renderPlanMarkdown(plan)).toContain("| Nasza strona jest niewidoczna w Google | — | asked about: may search engines list the site |");
  });
  it("a wish beside a complaint settles it", () => {
    expect(gap(planOf(["Oferta", "Nie indeksować"], { notes: "Our website is invisible on Google." }))).toBeUndefined();
  });
  it("a plain wish in the notes takes the whole site out", () => {
    for (const notes of ["Strona nie ma być w Google.", "Proszę, żeby strony nie było w Google.", "Nobody should find the site on Google.", "The site is not to come up in Google."]) {
      const plan = planOf(["Galeria", "RSVP"], { notes });
      expect(plan.profile.indexing).toBe("refused");
      expect(gap(plan)).toBeUndefined();
    }
  });
});

describe("a plan with a closed site", () => {
  it("an intranet by its purpose alone", () => {
    const plan = planOf(["News", "Documents to download", "Staff directory"], { project: { purpose: "Intranet for our 80 employees." } });
    expect(plan.profile).toMatchObject({ access: "accounts", indexing: "refused" });
    expect(plan.profile.capabilities).toContain("user-accounts");
    expect(plan.stack.runtime).toBe("server");
    expect(accessOfPages(plan)).toEqual({ home: "accounts", news: "accounts", "news-entry": "accounts", downloads: "accounts", "staff-directory": "accounts", "sign-in": "public", account: "accounts", privacy: "public" });
    expect([has(plan, "auth-provider"), has(plan, "guest-password")]).toEqual([true, false]);
    expect(gap(plan)).toMatchObject({ field: "features", severity: "important" });
    expect(gap(plan)?.question).toBe('Who may see the site ("Intranet for our 80 employees."): does each person sign in with an account of their own, and who opens and closes these accounts?');
    expect(gap(plan, "accounts-unplanned")).toBeUndefined();
    expect(gap(plan, "account-access")).toBeDefined();
  });

  it("an intranet by a feature is no page of its own", () => {
    const plan = planOf(["Intranet dla pracowników", "Aktualności"]);
    expect(plan.profile).toMatchObject({ access: "accounts", indexing: "refused" });
    expect(Object.keys(accessOfPages(plan))).toEqual(["home", "news", "news-entry", "sign-in", "account", "privacy"]);
  });

  it("a wedding with one password, on a site of one page", () => {
    const plan = planOf(["Photo gallery", "Gift list", "Only guests with the password can see the site"], { project: { type: "landing-page" } });
    expect(plan.profile).toMatchObject({ access: "guests", indexing: "refused" });
    expect(plan.profile.capabilities).not.toContain("user-accounts");
    expect(plan.stack.runtime).toBe("server");
    expect(plan.stack.rationale.join(" ")).toContain("A password for guests has to be checked on a server");
    expect(plan.stack.rationale.join(" ")).not.toContain("Payments need server endpoints");
    expect(accessOfPages(plan)).toEqual({ home: "guests", "sign-in": "public" });
    expect(plan.site.pages[1]?.blocks).toEqual([
      { id: "guest-password", kind: "sign-in", topic: "guest-password", titles: [{ locale: "en", title: "Password for guests" }], capability: null, sources: [{ from: "feature", feature: 2 }], form: null, needs: ["guest-password"] },
    ]);
    expect(plan.dependencies.find(({ id }) => id === "guest-password")).toMatchObject({ kind: "credential", cost: "free", requiresUser: true, neededBy: "core-development", policyRef: "NEXORA-OP-1 §6", providerId: null });
    expect(gap(plan)?.question).toBe('Who may see the site ("Only guests with the password can see the site"): is one password for everybody enough, who gives it to them, and may it stay the same for good?');
    expect(gap(plan, "accounts-unplanned")).toBeUndefined();
    expect(JSON.stringify(plan.workflows)).not.toContain("Standard pages: \"Gift list\", \"Only guests");
  });

  it("payments and a password together give both reasons for the server", () => {
    const plan = planOf(["Donations by card", "Password protected"], { project: { type: "marketing-site" } });
    const rationale = plan.stack.rationale.join(" ");
    expect([rationale.includes("Payments need server endpoints"), rationale.includes("A password for guests has to be checked on a server")]).toEqual([true, true]);
  });

  it("without accounts, where the brief rules them out", () => {
    const plan = planOf(["News", "Only for employees", "No user accounts"]);
    expect(plan.profile.access).toBe("guests");
    expect(plan.profile.capabilities).not.toContain("user-accounts");
    expect(has(plan, "guest-password")).toBe(true);
  });

  it("a wish that closes the site is not called refused as well", () => {
    const plan = planOf(["No accounts, one password for the family", "Photo gallery"]);
    expect(gap(plan)?.question).toContain("No accounts, one password for the family");
    expect(gap(plan, "refused-features")).toBeUndefined();
  });
  it("on a host for static files beside payments names both reasons", () => {
    const plan = planOf(["Online payments with Stripe", "The whole site is protected by a password for guests"], { constraints: { hosting: "GitHub Pages" } });
    expect(gap(plan, "hosting-conflict")?.question).toContain("payments, the password for guests");
  });

  it("on a host for static files is a conflict", () => {
    const plan = planOf(["About us", "Password protected"], { constraints: { hosting: "GitHub Pages" } });
    expect(gap(plan, "hosting-conflict")?.question).toContain("the password for guests");
  });

  it("a secret link or a network alone is asked about", () => {
    expect(gap(planOf(["Only people with the link can see it"]))?.question).toContain("A secret link alone protects nothing that is confidential: is a password meant as well?");
    expect(gap(planOf(["Dostęp tylko z sieci szpitala"]))?.question).toContain("The network of the office alone protects nothing that is confidential: is a password meant as well?");
  });
});

describe("a plan whose brief says it in an unusual way", () => {
  it.each(["Everything except the home page is for members only", "Public home page, the rest only for members", "Whole site for members only except the contact page"])("%s: all is closed, and it asks what stays open", (wording) => {
    const plan = planOf([wording, "News", "Documents to download", "Contact form"]);
    expect(accessOfPages(plan)).toEqual({ home: "accounts", news: "accounts", "news-entry": "accounts", downloads: "accounts", contact: "accounts", "sign-in": "public", account: "accounts", privacy: "public" });
    expect(gap(plan)?.question).toContain(`Which pages does "${wording}" leave open to everybody?`);
    expect(gap(plan)?.assumption).toContain(`What "${wording}" leaves open is closed as well until the client has named these pages.`);
  });

  it.each([[["Members only, no accounts"]], [["Members only", "No accounts"]], [["Only for employees, but no login"]], [["No login, but only for our guests"]], [["We don't want a login, members only"]]])("%j: one password in place of the accounts that it refuses", (wishes) => {
    const plan = planOf([...wishes, "News"]);
    expect(accessOfPages(plan)).toEqual({ home: "guests", news: "guests", "news-entry": "guests", "sign-in": "public" });
    expect(plan.profile.capabilities).not.toContain("user-accounts");
    expect(gap(plan, "capability-conflict")).toBeUndefined();
  });
  it("a wish that names an account keeps it beside such a refusal, which is a conflict to ask about", () => {
    const plan = planOf(["Members only area with a login", "No accounts", "News"]);
    expect(plan.profile.access).toBe("accounts");
    expect(gap(plan, "capability-conflict")).toBeDefined();
  });

  it("a thing for members only is asked about beside the account that is planned for it", () => {
    const plan = planOf(["Newsletter for members only", "News"]);
    expect(accessOfPages(plan)).toMatchObject({ home: "public", news: "public", account: "accounts" });
    expect(gap(plan)?.question).toBe('Is "Newsletter for members only" meant for some people only, and if so, how do they get in?');
    expect(gap(plan)?.assumption).toContain('An account is planned for "Newsletter for members only", but it closes only its own page: everything else is open to everybody.');
  });

  it("a door before the launch says that the published site is open", () => {
    const plan = planOf(["Site behind a password until we open", "News"]);
    expect(plan.profile).toMatchObject({ access: "public", indexing: "allowed" });
    expect(gap(plan)?.question).toBe('Is "Site behind a password until we open" meant only for the time before the launch?');
    expect(gap(plan)?.assumption).toContain('The published site is open to everybody for "Site behind a password until we open"');
  });

  it("two refusals of the search engines in one wording are asked about, because they may mean the opposite", () => {
    const plan = planOf(["Nie ma być widoczna w Google, noindex", "News"]);
    expect(plan.profile.indexing).toBe("refused");
    expect(gap(plan)).toMatchObject({
      question: 'Are search engines really to leave out the whole site, as "Nie ma być widoczna w Google, noindex" is read?',
      assumption: 'Search engines leave out the whole site for "Nie ma być widoczna w Google, noindex" until the client has answered.',
    });
  });
});

describe("a plan with a closed part", () => {
  it.each(["marketing-site", "landing-page"] as const)("the clients' galleries never share a page with the public one (%s)", (type) => {
    const plan = planOf(["Photo gallery", "Galerie klientów chronione hasłem", "Contact form"], { project: { type } });
    expect(plan.profile).toMatchObject({ access: "guests", indexing: "allowed" });
    expect(accessOfPages(plan)).toEqual({ home: "public", ...(type === "landing-page" ? {} : { gallery: "public", contact: "public" }), "galerie-klientow-chronione-haslem": "guests", "sign-in": "public", privacy: "public" });
    const galleries = plan.site.pages.flatMap(({ access, blocks }) => blocks.filter(({ kind }) => kind === "gallery").map(({ sources }) => [access, sources]));
    expect(galleries).toEqual([["public", [{ from: "feature", feature: 0 }]], ["guests", [{ from: "feature", feature: 1 }]]]);
    expect(gap(plan)?.assumption).toBe("Only what is quoted is closed (one password); the rest of the site is open to everybody and may be found by search engines.");
  });

  it("a members' area with minutes has a page for them beside the account", () => {
    const plan = planOf(["About us", "Members only area with minutes and documents", "Events"]);
    expect(plan.profile.access).toBe("accounts");
    expect(accessOfPages(plan)).toMatchObject({ home: "public", about: "public", events: "public", account: "accounts", "sign-in": "public" });
    expect(plan.site.pages.filter(({ access }) => access === "accounts").map(({ id }) => id)).toHaveLength(2);
  });

  it("an area without anything named in it has the account page alone", () => {
    const plan = planOf(["About us", "Strefa pracownika"]);
    expect(plan.site.pages.filter(({ access }) => access === "accounts").map(({ id }) => id)).toEqual(["account"]);
  });

  it("a price list for dealers", () => {
    const plan = planOf(["Oferta", "Cennik hurtowy tylko dla dealerów", "Kontakt"]);
    expect(accessOfPages(plan)).toMatchObject({ offer: "public", contact: "public", "cennik-hurtowy-tylko-dla-dealerow": "accounts" });
    expect(gap(plan)?.assumption).toContain("(an account for each person)");
    expect(gap(plan, "accounts-unplanned")).toBeUndefined();
  });

  it("a list and its entries, and a shop with its basket", () => {
    expect(accessOfPages(planOf(["Blog", "News only for members"]))).toMatchObject({ blog: "public", "blog-entry": "public", "news-only-for-members": "accounts", "news-only-for-members-entry": "accounts" });
    expect(accessOfPages(planOf(["About us", "Online shop only for dealers"]))).toMatchObject({ about: "public", cart: "accounts", checkout: "accounts", "sign-in": "public" });
  });

  it.each(["marketing-site", "landing-page"] as const)("a sentence about the gallery closes the one that is there (%s)", (type) => {
    for (const features of [["Photo gallery", "The gallery must not be public"], ["The gallery must not be public", "Photo gallery"], ["Galeria zdjęć", "Galeria ma być na hasło"]]) {
      const plan = planOf(features, { project: { type } });
      expect(plan.site.pages.filter(({ blocks }) => blocks.some(({ kind }) => kind === "gallery")).map(({ id, access }) => [id, access])).toEqual([["gallery", "guests"]]);
    }
  });

  // A gallery on the start page and on its own page became two blocks with one id, which verifyPlan refuses.
  it.each([
    ["gallery", ["Home page with gallery", "Gallery", "The gallery must not be public"]],
    ["gallery", ["Gallery", "Home page with gallery", "The gallery must not be public"]],
    ["gallery", ["Strona główna z galerią", "Galeria", "Galeria nie może być publiczna"]],
    ["gallery", ["Home page with gallery", "Gallery of weddings", "The gallery must not be public"]],
    ["downloads", ["Home page with documents to download", "Documents to download", "The documents to download must not be public"]],
  ])("the %s on the start page joins the closed one of its own page: %j", (kind, features) => {
    const holding = planOf(features).site.pages.filter(({ blocks }) => blocks.some((one) => one.kind === kind));
    expect(holding.length).toBeGreaterThan(0);
    expect(holding.map(({ access }) => access)).toEqual(holding.map(() => "guests"));
  });

  it("the same words once open and once closed are two pages", () => {
    const pages = Object.values(accessOfPages(planOf(["Photos of our work", "Photos of our work, not public"])));
    expect(pages.filter((access) => access === "guests")).toHaveLength(1);
  });

  it.each(["Password protected forum", "Forum na hasło", "Forum chronione hasłem", "Password protected photo voting", "Order portal protected by a password", "Order portal for guests only"])("%s: a function behind a door is still one to build", (wording) => {
    const plan = planOf([wording, "Team"]);
    expect(plan.features[0]).toMatchObject({ custom: true, standardPage: false });
    expect(plan.site.pages.find(({ blocks }) => blocks.some(({ kind }) => kind === "custom"))?.access).toBe("guests");
    expect(plan.workflows.some(({ id }) => id.startsWith("custom-feature-"))).toBe(true);
    expect(gap(plan, "custom-features")).toBeDefined();
  });
  it.each(["Dokumenty na hasło dla rodziców", "Password protected page for dealers", "Protokoły chronione hasłem", "Password protected price list"])("%s: what is only read behind the door is a page", (wording) => {
    expect(planOf([wording, "Team"]).features[0]).toMatchObject({ custom: false });
  });
  it.each([
    ["Gallery behind the password Rosemary", "Rosemary", "gallery-behind-the-password"],
    ["Gallery with access code KLX", "KLX", "gallery-with-access-code"],
    ["Documents protected with the password „Rose, for York”", "york", "documents-protected-with-the-password"],
    ["Private gallery, password Kalina", "Kalina", "private-gallery-password"],
    ["Galeria na kod K7 dla rodziny", "K7", "galeria-na-kod-dla-rodziny"],
    ["Dokumenty chronione hasłem Kalina, tylko dla rodziców", "Kalina", "dokumenty-chronione-haslem-tylko-dla"],
  ])("%s: the value of the key stands in no address, title or id", (wording, value, id) => {
    const { site } = planOf([wording, "RSVP"]);
    expect(JSON.stringify(site).toLowerCase()).not.toContain(value.toLowerCase());
    expect(accessOfPages(planOf([wording, "RSVP"]))).toMatchObject({ [id]: "guests" });
  });
  it("two things that only the value of their key tells apart stay two pages, whatever their order", () => {
    const wishes = ["Gallery with access code KLX", "Gallery with access code QRT"];
    const paths = (features: string[]) => planOf(features).site.pages.filter(({ access }) => access === "guests").flatMap(({ id, sources }) => sources.map((source) => `${id} ${source.from === "feature" ? features[source.feature] : ""}`)).sort();
    expect(paths(wishes)).toHaveLength(2);
    expect(new Set(paths(wishes).map((line) => line.split(" ")[0])).size).toBe(2);
    expect(paths(wishes.toReversed())).toEqual(paths(wishes));
    expect(paths(wishes).join().toLowerCase()).not.toMatch(/code-(?:klx|qrt)/);
  });
  it("two things behind passwords keep the names that tell them apart", () => {
    const ids = (features: string[]) => planOf(features).site.pages.filter(({ access }) => access === "guests").map(({ id }) => id);
    expect(ids(["Zdjęcia na hasło klasy 3b", "Zdjęcia na hasło klasy 4a"])).toEqual(["zdjecia-na-haslo-klasy-3b", "zdjecia-na-haslo-klasy-4a"]);
    expect(ids(["Chronione hasłem Wizualizacje", "Chronione hasłem Kosztorysy"])).toEqual(["chronione-haslem-wizualizacje", "chronione-haslem-kosztorysy"]);
    expect(ids(["Kod dostępu do dokumentów", "Kod dostępu do galerii"])).toEqual(["kod-dostepu-do-dokumentow", "kod-dostepu-do-galerii"]);
    expect(ids(["Chronione hasłem zdjęcia z wycieczek", "Chronione hasłem protokoły rady rodziców"])).toEqual(["chronione-haslem-zdjecia-z-wycieczek", "chronione-haslem-protokoly-rady-rodzicow"]);
  });
  it.each<[string, PageAccess]>([
    ...["Forum for members only", "Forum tylko dla członków", "Forum, avatars for logged in members only"].map((wording): [string, PageAccess] => [wording, "accounts"]),
    ...["Forum dla rodziców, pisanie po zalogowaniu", "Forum for parents, writing after logging in", "Forum dyskusyjne, odpowiadanie wymaga logowania"].map((wording): [string, PageAccess] => [wording, "accounts"]),
    ...["Order portal for members only"].map((wording): [string, PageAccess] => [wording, "accounts"]),
    // No rule closes these: they are built on an open page, and the client is asked.
    ...["Voting for members only", "Members-only voting", "Quiz for members only", "No newsletter, voting for members only"].map((wording): [string, PageAccess] => [wording, "public"]),
    ...["Quiz for everybody, prizes for members only", "Voting open to all, lunch for members only"].map((wording): [string, PageAccess] => [wording, "public"]),
    ...["Forum for residents, posting after login", "Głosowanie po zalogowaniu", "Panel zamówień po zalogowaniu"].map((wording): [string, PageAccess] => [wording, "public"]),
  ])("%s: the function is built beside the account of its people (%s)", (wording, access) => {
    const plan = planOf([wording, "Team"]);
    expect(plan.features[0]).toMatchObject({ capabilities: [], custom: true });
    expect(plan.profile).toMatchObject({ type: "web-application", capabilities: ["user-accounts"] });
    expect(plan.site.pages.filter(({ blocks }) => blocks.some(({ kind }) => kind === "custom")).map((page) => page.access)).toEqual([access]);
    expect(accessOfPages(plan)).toMatchObject({ account: "accounts", "sign-in": "public" });
    expect(gap(plan, "custom-features")?.question).toContain(wording);
  });
  it.each(["Portal zamówień na hasło", "Order portal for dealers only", "Głosowanie tylko dla członków", "Quiz dla wszystkich, ranking tylko dla uczniów", "Kalkulator dla klientów tylko w euro"])("%s: the function is built on an open page, and what may be limited is asked about", (wording) => {
    const plan = planOf([wording, "Team"]);
    expect(plan.features[0]).toMatchObject({ custom: true });
    expect(plan.site.pages.filter(({ blocks }) => blocks.some(({ kind }) => kind === "custom")).map(({ access }) => access)).toEqual(["public"]);
    expect(gap(plan)?.question).toContain(wording);
  });
  it.each([
    ...["Tablica ogłoszeń po haśle", "Tablica ogłoszeń pod hasłem", "Baza wiedzy po haśle", "Members directory locked until the password is entered", "File sharing hidden until guests enter the password"],
    ...["Document signing locked until the password is entered", "Results tracker locked until the password is entered", "Recipe planner with photos locked until the password is entered", "Protokoły pod hasłem"],
    ...["Photos of the children hidden until guests enter the password, message board not public"],
  ])("%s: what 180c98d builds as a function stays one behind the added door", (wording) => {
    const plan = planOf([wording, "Team"]);
    expect(plan.features[0]).toMatchObject({ custom: true, standardPage: false });
    expect(plan.site.pages.filter(({ blocks }) => blocks.some(({ kind }) => kind === "custom")).map(({ access }) => access)).toEqual(["guests"]);
    expect(gap(plan, "custom-features")?.question).toContain(wording);
    expect(gap(plan)?.question).toContain(`Who may see "${wording}"`);
  });
  it.each([
    ...["Wholesale order portal behind login", "Portal zamówień dla zalogowanych", "Portal zamówień dla dealerów, logowanie wymagane", "Portal zamówień, wymaga logowania", "Forum dla zarejestrowanych użytkowników"],
    ...["Forum, wymagane logowanie", "Voting for logged in members", "Voting requires login", "Głosowanie dla zalogowanych mieszkańców", "Forum for residents, posting after login"],
    // The same in English, and a vote and a board in other words.
    ...["Order portal for dealers, login required", "Order portal, sign in required", "Order portal with login", "Order portal, login for dealers", "Order portal with accounts for dealers", "Order portal, ordering after login"],
    ...["Discussion board for members only", "Poll for members only", "Ballot for members only", "No newsletter, message board for members only"],
    ...["Voting for members only", "Quiz for members only", "Quiz for everybody, prizes for members only", "No newsletter, voting for members only", "Calculator for members only, no accounts", "Voting for members only, no accounts"],
  ])("%s: the function has an open page beside the account, and the question says so", (wording) => {
    const plan = planOf([wording, "Team"]);
    expect(plan.features[0]).toMatchObject({ custom: true });
    expect(plan.site.pages.filter(({ blocks }) => blocks.some(({ kind }) => kind === "custom")).map(({ access }) => access)).toEqual(["public"]);
    expect(accessOfPages(plan)).toMatchObject({ account: "accounts" });
    expect(gap(plan)).toMatchObject({
      question: `Is "${wording}" meant for some people only, and if so, how do they get in?`,
      assumption: `An account is planned for "${wording}", but the page of the function itself is open to everybody. Nothing confidential is put there until the client has answered.`,
    });
    expect(gap(plan, "account-access")?.question).toContain(`User accounts are planned for "${wording}"`);
    expect(gap(plan, "capability-conflict")).toBeUndefined();
  });
  it.each(["Tablica dyskusyjna tylko dla członków", "Sondaż tylko dla członków", "Głosowanie tylko dla członków", "Portal zamówień tylko z logowaniem"])("%s: the same functions in Polish are built and asked about", (wording) => {
    const plan = planOf([wording, "Team"]);
    expect(plan.features[0]).toMatchObject({ custom: true });
    expect(gap(plan)?.question).toContain(wording);
  });
  it.each([
    ...["Booking and live chat for clients only", "Rezerwacja online i czat tylko dla klientów", "Online ordering and chat for customers only", "Zamówienia online i czat tylko dla klientów", "Kontakt i czat tylko dla członków"],
    ...["Newsletter and chat for members only", "Site search and chat for members only", "Map and chat for members only", "Live chat and booking for clients only", "Chat with booking for clients only"],
    ...["Hidden order form unavailable until you type the password", "Closed booking calendar locked until the client enters the password"],
  ])("%s: what visitors do stays open", (wording) => {
    const { pages, everywhere } = planOf([wording, "Team"]).site;
    expect(pages.filter(({ id, access }) => access !== "public" && id !== "account")).toEqual([]);
    expect(everywhere.some(({ kind }) => kind === "live-chat")).toBe(/chat|czat/i.test(wording));
  });
  it.each(["Voting results for members only", "Wyniki głosowania tylko dla członków"])("%s: what members only read is a page", (wording) => {
    expect(planOf([wording, "Team"]).features[0]).toMatchObject({ custom: false });
  });
  it.each([
    ...["Live chat for registered and unregistered users", "Live chat, also for registered users", "Czat dla klientów, także zalogowanych", "Live chat before and after login", "Czat po zalogowaniu i bez logowania", "Czat bez logowania"],
    // A code that everybody gets keeps nobody out.
    ...["Czat zablokowany do czasu wpisania kodu z SMS", "Chat locked until the visitor types the code from the picture"],
  ])("%s: a chat for everybody stands on every page, and nothing is asked", (wording) => {
    const plan = planOf([wording, "News"]);
    expect(plan.site.everywhere.map(({ kind }) => kind)).toContain("live-chat");
    expect(gap(plan)).toBeUndefined();
  });
  const whereChats = (features: string[], wording: string): string[] => {
    const at = features.indexOf(wording);
    const isIts = ({ kind, sources }: { kind: string; sources: { from: string; feature?: number }[] }): boolean => kind === "live-chat" && sources.some(({ feature }) => feature === at);
    const { pages, everywhere } = planOf(features).site;
    return [...everywhere.filter(isIts).map(() => "everywhere"), ...pages.filter(({ blocks }) => blocks.some(isIts)).map(({ access }) => access)];
  };
  it.each([
    ...["Live chat for logged in clients only", "Live chat for clients only", "Czat tylko dla członków", "Czat z lekarzem tylko dla pacjentów", "Chat for logged in members only, not for everyone", "Live chat for logged in users only, not for guests"].map((wording) => [[wording, "News"], wording] as const),
    [["Live chat", "Live chat for logged in clients only"], "Live chat for logged in clients only"] as const,
    [["Live chat", "The live chat is only for logged in clients"], "The live chat is only for logged in clients"] as const,
  ])("%j: a chat that is limited itself stands on the page of its people and on no other", (features, wording) => {
    expect(chatOf(wording)).toBe("closed");
    expect(whereChats([...features], wording)).toEqual(["accounts"]);
  });
  it.each([
    // The time, the days, a language, or who answers.
    ...["Live chat with our staff only during office hours", "Live chat for customers only during opening hours", "Live chat for customers, only during opening hours", "Czat dla klientów tylko w godzinach pracy biura"],
    ...["Czat dla klientów tylko w dni robocze", "Chat for clients only on weekdays", "Czat dla pacjentów tylko po polsku", "Chat dla rodziców tylko w godzinach pracy szkoły", "Chat staffed by employees only", "Chat answered by our staff only"],
    // Something beside the chat, and a login.
    ...["Live chat, conversation history after login", "Czat na stronie, porady telefoniczne tylko dla klientów", "Live chat for clients after login", "Czat dla członków po zalogowaniu", "Live chat for signed-in users", "Live chat for registered nurses"],
    ...["Live chat with staff, for clients only", "Live chat with members only", "Live chat after login, not before", "Chat for all registered users", "Czat dla wszystkich zalogowanych", "Chat hidden until the visitor enters the password"],
  ])("%s: the chat stands on every page while it is asked about", (wording) => {
    expect(whereChats([wording, "News"], wording)).toEqual(["everywhere"]);
    expect(gap(planOf([wording, "News"]))?.question).toContain(`Is "${wording}" meant for some people only, and if so, how do they get in?`);
  });
  it.each(["Galeria tylko dla rodziców, czat dla wszystkich", "Gallery for parents only, chat for everybody", "Chat for everybody, documents for members only", "Zdjęcia dzieci po zalogowaniu, czat bez logowania", "Live chat, photos of the children for parents only", "Password protected live chat"])(
    "%s: what is closed has its page, and the chat stays on every page and is asked about",
    (wording) => {
      const plan = planOf([wording, "News"]);
      expect(plan.site.everywhere.map(({ kind }) => kind)).toContain("live-chat");
      expect(plan.site.pages.filter(({ id, access }) => access !== "public" && id !== "account")).toHaveLength(1);
      expect(gap(plan)).toMatchObject({
        question: expect.stringContaining(`Is the chat of "${wording}" for the same people only, or for everybody?`),
        assumption: expect.stringContaining(`The chat of "${wording}" stands on every page and is open to everybody until the client has answered.`),
      });
    },
  );
  it.each(["Portal klubu, turnieje tylko dla członków", "Strona internetowa szkoły, stołówka tylko dla uczniów.", "Strona internetowa klubu, zapisy online na treningi tylko dla członków"])("%s: the site stays open, as a feature and as the purpose", (wording) => {
    for (const plan of [planOf([wording, "Team"]), planOf(["Team"], { project: { purpose: wording } })]) {
      expect(plan.profile.access).toBe("public");
      expect(accessOfPages(plan)["home"]).toBe("public");
      expect(gap(plan)?.question).toContain(wording.replace(/\.$/, ""));
    }
  });
  it("a bespoke function stays one", () => {
    const plan = planOf(["Kalkulator na hasło dla klientów", "O nas"]);
    expect(plan.features[0]).toMatchObject({ custom: true });
    expect(plan.site.pages.find(({ blocks }) => blocks.some(({ kind }) => kind === "custom"))?.access).toBe("guests");
  });

  it("a stricter door inside a closed site, and both ways in on one page", () => {
    const plan = planOf(["Strona na hasło", "Protokoły tylko dla członków"]);
    expect(accessOfPages(plan)).toMatchObject({ home: "guests", "protokoly-tylko-dla-czlonkow": "accounts" });
    expect(plan.site.pages.find(({ id }) => id === "sign-in")?.blocks.map(({ capability }) => capability)).toEqual(["user-accounts", null]);
    expect(gap(plan)?.assumption).toContain('Behind it, "Protokoły tylko dla członków" also needs an account for each person.');
  });

  it("what is doubtful is planned open and asked about, also beside what is closed", () => {
    const plan = planOf(["Parking tylko dla gości hotelu", "Dokumenty na hasło dla rodziców"]);
    expect(accessOfPages(plan)["parking-tylko-dla-gosci-hotelu"]).toBe("public");
    expect(gap(plan)?.question).toBe(
      'Who may see "Dokumenty na hasło dla rodziców": is one password enough, or does each person sign in, and is everything else open to everybody? Is "Parking tylko dla gości hotelu" meant for some people only, and if so, how do they get in?',
    );
    expect(gap(plan)?.assumption).toContain('Nothing is closed for "Parking tylko dla gości hotelu": it is planned as every other page. Nothing confidential is put there until the client has answered.');
  });
});

describe("a site that search engines leave out", () => {
  it.each(["Strona niewidoczna dla wyszukiwarek", "Not to be found by search engines"])("%s", (wording) => {
    const plan = planOf(["About us", wording]);
    expect(plan.profile).toMatchObject({ access: "public", indexing: "refused", capabilities: [] });
    expect(plan.stack.runtime).toBe("static");
    expect(accessOfPages(plan)).toEqual({ home: "public", about: "public" });
    expect(plan.site.pages[0]?.sources).toContainEqual({ from: "feature", feature: 1 });
    expect(gap(plan)).toBeUndefined();
    const seo = plan.workflows.find(({ id }) => id === "seo-accessibility");
    expect(seo?.notes.join(" ")).toContain("leave out the sitemap");
    expect(JSON.stringify(plan.workflows)).not.toContain(wording);
  });
  it("a closed site gets one instruction about the sitemap, also in several languages", () => {
    const notesOf = (features: string[], locales = ["en"]): string => planOf(features, { project: { locales } }).workflows.find(({ id }) => id === "seo-accessibility")?.notes.join(" ") ?? "";
    for (const locales of [["en"], ["en", "pl"]]) {
      expect(notesOf(["News", "Members only"], locales)).toContain("leave out the sitemap");
      expect(notesOf(["News", "Members only"], locales)).not.toMatch(/stand in the sitemap|per-locale sitemaps/);
      expect(notesOf(["News", "Members only"], locales)).toContain("no structured data");
      expect(notesOf(["News", "Minutes for members only"], locales)).toContain("only public pages stand in the sitemap");
    }
    expect(notesOf(["News"], ["en", "pl"])).toContain("per-locale sitemaps");
    expect(notesOf(["News", "Members only"], ["en", "pl"])).toContain("hreflang");
  });
  it("keeps the search of the site itself", () => {
    expect(planOf(["Site search", "Not to be found by search engines"]).profile.capabilities).toEqual(["search"]);
  });
});

describe("a plan that contradicts itself about who may see it", () => {
  const closed = planOf(["Blog", "Password protected"]);
  const problems = (change: (plan: ProjectPlan) => void): string => {
    const plan = structuredClone(closed);
    change(plan);
    const read = readPlan(plan);
    return read.ok ? "" : read.problems.join("\n");
  };
  const page = (plan: ProjectPlan, id: string) => {
    const found = plan.site.pages.find((one) => one.id === id);
    if (found === undefined) throw new Error(`no page "${id}"`);
    return found;
  };

  it("is itself in agreement", () => {
    expect(problems(() => undefined)).toBe("");
  });
  it.each<[string, (plan: ProjectPlan) => void, string]>([
    ["the profile", (plan) => void (plan.profile.access = "accounts"), 'the strictest access is "accounts", but that of the pages is "guests"'],
    ["the runtime", (plan) => void (plan.stack.runtime = "static"), "only a server can keep somebody out"],
    ["a closed way in", (plan) => void (page(plan, "sign-in").access = "guests"), "no public page lets people in"],
    ["a way in without its block", (plan) => page(plan, "sign-in").blocks.forEach((block) => (block.kind = "text")), "no public page lets people in"],
    ["the search engines", (plan) => void (plan.profile.indexing = "allowed"), "the start page is not open to everybody, but search engines may list the site"],
    ["a chat of a closed part on every page", (plan) => {
      plan.features.push({ source: "Live chat for logged in clients only", capabilities: ["live-chat"], standardPage: false, custom: false });
      plan.profile.capabilities.push("live-chat");
      plan.site.everywhere.push({ id: "live-chat", kind: "live-chat", topic: null, titles: [], capability: "live-chat", sources: [{ from: "feature", feature: 2 }], form: null, needs: [] });
    }, 'block "live-chat" stands on every page, but the brief asks for it only behind a door'],
    ["an entry", (plan) => void (page(plan, "blog-entry").access = "public"), 'page "blog-entry" is open to "public", but its list to "guests"'],
  ])("%s", (_, change, problem) => {
    expect(problems(change)).toContain(problem);
  });
  it("a legal text behind the password", () => {
    const plan = planOf(["Contact form", "Password protected"]);
    page(plan, "privacy").access = "guests";
    const read = readPlan(plan);
    expect(read.ok ? "" : read.problems.join("\n")).toContain('page "privacy" is a legal text, which everybody has to be able to read');
  });
  it("is refused by verifyPlan when somebody opens it by hand", () => {
    const plan = structuredClone(closed);
    for (const one of plan.site.pages) one.access = "public";
    plan.profile.access = "public";
    expect(readPlan(plan).ok).toBe(true);
    expect(verifyPlan(plan).ok).toBe(false);
  });
});

describe("the report", () => {
  it("says to whom each page is open, and what search engines do", () => {
    const report = renderPlanMarkdown(planOf(["Photo gallery", "Galerie klientów chronione hasłem"]));
    expect(report).toContain("| Page | Type | Navigation | Open to | Addresses | Built for | Holds |");
    expect(report).toMatch(/\(`galerie-klientow-chronione-haslem`\) \| content \| menu \| guests with the password \|/);
    expect(report).toMatch(/\(`gallery`\) \| content \| menu \| everybody \|/);
    expect(report).toContain("- Search engines: the pages that are not open to everybody are not listed.");
  });
  it("names the wishes that are no page", () => {
    const closed = renderPlanMarkdown(planOf(["News", "Password protected"]));
    expect(closed).toContain("| Password protected | — | decides who may see the pages |");
    expect(closed).toContain("- Search engines: the site is not to be listed (`noindex`, no sitemap).");
    expect(renderPlanMarkdown(planOf(["News", "Members only"]))).toContain("| people with an account |");
    expect(renderPlanMarkdown(planOf(["News", "Not to be found by search engines"]))).toContain("| Not to be found by search engines | — | not listed by search engines |");
  });
  it("of a public site stays as it is", () => {
    const report = renderPlanMarkdown(planOf(["News", "Contact form"]));
    expect(report).toContain("| Page | Type | Navigation | Addresses | Built for | Holds |");
    expect(report).not.toContain("Search engines:");
  });
});
