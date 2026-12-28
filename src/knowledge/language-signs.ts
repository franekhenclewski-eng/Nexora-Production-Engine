/**
 * Which languages the words of a text may be in: by their script, by letters that only some languages write, by frequent words
 * and by a few endings. The result is evidence, no verdict: who asks weighs it, and in doubt nothing is decided. A leaf module.
 */
import { normalizeText } from "./text.js";

const list = (words: string): string[] => words.split(" ");

// --- scripts --------------------------------------------------------------------------------------------------------------

/** Scripts by their languages; a script of one language proves it. */
const SCRIPTS: readonly (readonly [RegExp, readonly string[]])[] = (
  [
    ["Cyrillic", "uk ru be bg sr mk kk ky mn tg"],
    ["Arabic", "ar fa ur ps ckb ug"],
    ["Hebrew", "he"],
    ["Greek", "el"],
    ["Georgian", "ka"],
    ["Armenian", "hy"],
    ["Hangul", "ko"],
    ["Hiragana", "ja"],
    ["Katakana", "ja"],
    ["Han", "zh ja"],
    ["Devanagari", "hi mr ne"],
    ["Bengali", "bn as"],
    ["Gurmukhi", "pa"],
    ["Gujarati", "gu"],
    ["Oriya", "or"],
    ["Tamil", "ta"],
    ["Telugu", "te"],
    ["Kannada", "kn"],
    ["Malayalam", "ml"],
    ["Sinhala", "si"],
    ["Thai", "th"],
    ["Lao", "lo"],
    ["Khmer", "km"],
    ["Myanmar", "my"],
    ["Ethiopic", "am ti"],
  ] as const
).map(([script, languages]) => [new RegExp(`\\p{Script=${script}}`, "u"), list(languages)]);

// --- letters --------------------------------------------------------------------------------------------------------------

/** Letters that only some languages write. A word with several of them is in a language that has them all. */
const LETTERS: ReadonlyMap<string, readonly string[]> = new Map(
  (
    [
      ["łśźń", "pl"],
      ["ż", "pl mt"],
      ["ąę", "pl lt"],
      ["ć", "pl hr bs sr"],
      ["ó", "pl es pt cs sk hu is ga ca gl"],
      ["ß", "de"],
      ["ä", "de sv fi et sk"],
      ["ö", "de sv fi et hu tr is"],
      ["ü", "de et hu tr es ca"],
      ["ñ", "es gl"],
      ["ã", "pt"],
      ["õ", "pt et"],
      ["ç", "fr pt tr ca sq"],
      ["èù", "fr it ca"],
      ["ê", "fr pt"],
      ["à", "fr it ca pt"],
      ["ò", "it ca"],
      ["ì", "it"],
      ["î", "fr ro"],
      ["â", "fr pt ro tr"],
      ["ô", "fr pt sk"],
      ["ûœ", "fr"],
      ["ë", "nl sq fr"],
      ["ï", "fr nl ca"],
      ["áíú", "es pt cs sk hu is ga ca gl"],
      ["ý", "cs sk is"],
      ["řěů", "cs"],
      ["ďťň", "cs sk"],
      ["ľĺŕ", "sk"],
      ["čšž", "cs sk hr sr bs sl lt lv et"],
      ["đ", "hr sr bs vi"],
      ["å", "sv da no"],
      ["øæ", "da no"],
      ["őű", "hu"],
      ["ğı", "tr"],
      ["ş", "tr"],
      ["șțăţ", "ro"],
      ["ėįų", "lt"],
      ["ū", "lt lv"],
      ["āēīģķļņ", "lv"],
      ["þð", "is"],
      ["ơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ", "vi"],
      // Cyrillic
      ["їєґ", "uk"],
      ["і", "uk be kk"],
      ["ў", "be"],
      ["ыэ", "ru be kk ky mn"],
      ["ё", "ru be ky mn tg"],
      ["ъ", "bg ru"],
      ["щ", "uk ru bg kk"],
      ["ђћ", "sr"],
      ["јљњџ", "sr mk"],
      ["ѓќѕ", "mk"],
      ["әғқұ", "kk"],
      ["өү", "kk ky mn"],
      ["ӣӯҷҳ", "tg"],
      // Arabic script; the two forms of kaf and yeh have code points of their own.
      ["ةإأ", "ar"],
      ["كي", "ar"],
      ["پچژگ", "fa ur ps ckb ug"],
      ["ٹڈڑےں", "ur"],
      ["ک", "fa ur ps ckb"],
      ["ی", "fa ur ps ckb"],
      ["ښځڅډړ", "ps"],
      ["ৰৱ", "as"],
      ["ێۆڵ", "ckb"],
    ] as const
  ).flatMap(([letters, languages]) => [...letters].map((letter): [string, string[]] => [letter, list(languages)])),
);
/** Written in loan words of nearly every language ("café"), so it speaks for its languages and never against another one. */
const LOAN_LETTER = "é";
const LOAN_LETTER_LANGUAGES = list("fr es pt cs sk hu is it ca nl ga gl");

// --- words ----------------------------------------------------------------------------------------------------------------

/**
 * Frequent words, normalized (see normalizeText): short ones that hold a sentence together and some that a brief of a website
 * has. A word that several languages share stands in each list, so that it proves none of them. Names of functions that every
 * language borrows ("blog", "online", "newsletter", "team") stand in none. The last lines of English are words that other lists
 * brought ("door" is Dutch for "through"): whoever adds one that is English as well adds it there, too.
 */
const WORDS: Readonly<Record<string, string>> = {
  en:
    // These end as Polish words do.
    "bestow undertow kowtow minnow winnow shadowy willowy billowy pillowy meadowy marshmallowy yellowy tallowy " +
    "the and with our your from for of to in is are by on at we us about more who how what that this their new all not without every only or as can will be " +
    "have has when where which they them it its an do so me per van par ex den due plus man fur also other than then there was were into after before " +
    "between through website websites company companies customers customer clients visitors people enquiries services pages bookings appointment photos " +
    "prices opening hours site small local simple buy sell read write learn find get make work works orders sign up need want would should courses lessons " +
    "doctors patients students families members guests buyers homeowners owners reviews gift gifts increase am pro pre no a " +
    "schedule teachers teacher lesson sales sale cart checkout basket catalog catalogue beers beer tours shoppers readers donation donations " +
    "donors volunteers adults kids parents contacts association builder builders brewery church bakery lawyer lawyers dentist gardener " +
    "photographer plumber electrician hairdresser accountant wedding weddings enquiry visits subscribers mothers sermons stories dental " +
    "tourists projects products " +
    "client version door doors over boutique male ale ales co met see till mums pod pods pour commander vice pre sense tone est son sons " +
    "patisserie nov portal reservations inscriptions inscription assurance formation pains gateaux broker " +
    "fewer calls existing rooms bedrooms quote quotes invoice invoices files landlords tenants couples travellers travelers drivers commuters pensioners residents " +
    "locals villagers parishioners pupils officers employers employees workers carers solicitors accountants electricians plumbers joiners supplier suppliers " +
    "repairs repair cleaning painting roofing flooring gardening grooming groomer matching planner timetable results cooking recipes meals cakes wines ales tastings " +
    "exhibitions applications admissions vacancies careers fees fares rides trips holiday holidays cottages rentals property properties insurance " +
    "parish charity charities worship nursery furniture clothing clothes shoes jewellery flowers florist pottery " +
    "tutors tutoring therapist therapists haircuts birthday funeral funerals tyres vehicles bathroom bathrooms kitchens " +
    "everyone everything because while during until any many few each every around behind near inside outside walks travel office wine hire schools teenagers law firm firms agency agencies clinic notary women gallery",
  pl:
    "i w z ze na do o po od przy oraz dla jest lub sie przez ktory ktora ktore nasz nasza nasze naszych nasi nie tak jak sa byc za pod nad przed co czy " +
    "tylko wiecej nowa nowy nowe strona strony strone stronie firma firmy firme klient klienci klientow klientami uslugi uslug sklep sprzedaz zamowienia " +
    "zamowien oferta oferty ofert mozliwosc polska polsce polski naszej naszego ich jej jego ma maja mozna chcemy potrzebujemy osoby osob rodzice " +
    "mieszkancy goscie kontaktowy zdjec zdjecia cennik cennika bez wszystkie male mala sprzedawac nas we u ani lecz ale aby zeby a gdzie kiedy kazdy kazda " +
    "moje moj moja jako rowniez takze tez to by kancelaria rodziny rodzin pokoje " +
    "warsztat samochodowy elektryk hydraulik cukiernia piekarnia kwiaciarnia fryzjer ogrodnik tapicer stolarz biuro rachunkowe ksiegowosc prawnik adwokat " +
    "dentysta przychodnia gabinet szkola przedszkole fundacja stowarzyszenie kosciol parafia telefony domy koszyk platnosc platnosci " +
    "zamowienie wizyty wizyt zapisy uczniowie uczniow dzieci pacjenci kobiety turysci czytelnicy regulamin realizacje fotograf slub sluby " +
    "ceny wersja jezyk portal broker planner firm",
  de:
    "der die das und mit von fur fuer zur zum uber ueber unsere unser unserer unseren unserem wir ihre ihr ihren sie ist sind ein eine einer einen eines " +
    "auf bei aus nach oder nicht auch mehr neue neuen neuer als wie im in am an den dem des durch wird werden kein keine ohne nur alle kunden webseite " +
    "internetseite seite unternehmen anfragen firma man will familien gaste preise termine aktuelles leistungen website " +
    "baeckerei backerei praxis zahnarzt friseur gartner handwerker kanzlei rechtsanwalt verein schule hochzeit hochzeiten warenkorb " +
    "bezahlung zahlung preisliste termin gutschein speisekarte stellenangebote karriere buchung anmeldung eltern kinder mitglieder " +
    "nachrichten patienten fotograf sprachen sprache version galerie portal messe quartier dienst broker angebot angebote besucher privatkunden dienstleistungen projekte was so",
  fr:
    "le la les des du de et pour avec une un sur dans nos notre votre vos est sont plus par au aux a ou qui que nous vous leur leurs sans ce cette ces en on " +
    "ne pas tous toutes nouveau nouvelle client clients entreprise boutique services patients courses photos local simple " +
    "site photographe boulangerie patisserie coiffeur plombier avocat ecole mariage maries panier paiement commande commander compte " +
    "actualites adhesion association adherents ventes familles enfants galerie devis tarifs accueil ligne vetements contacts parents " +
    "catalogue horaires version langues reservations inscriptions " +
    "moins appels portail espace couples connexion facture factures dons benevole benevoles assurance assurances particulier particuliers commandes livraison touriste " +
    "touristes touristique chambre chambres entreprises inscription calendrier hommes femmes achat achats acheter vendre voyages recette recettes lecteurs traiteur " +
    "jardin jardinier fleurs fleuriste bijoux chaussures meubles maison maisons immobilier immobiliere agence agences notaire comptable traducteur traduction " +
    "traductions musee billets billetterie visites paroisse messe messes eglise mairie quartier ville eleves etudiants formation formations emploi emplois " +
    "artisanal artisanale pains gateaux fromages vins coiffure soins horaire bienvenue plusieurs chaque voiture voitures conducteurs proprietaires reparation " +
    "reparations dentaire medecin medecins veterinaire animaux primaire musique adhesions sportive tout toute elle offertes mes ses office",
  es:
    "el la los las de del y para con una un por en nuestra nuestro nuestros nuestras sus su es a son mas que nuevo nueva sin se al como o tienda cliente " +
    "clientes empresa pagina sitio nosotros reservas oferta local simple " +
    "ropa carrito pago cuenta citas ventas familias fotografo panaderia peluqueria abogado abogados escuela bodas boda electricista " +
    "fontanero jardinero pedido pedidos precios envios noticias socios clinica dental turistas idiomas version portal servicios contacto presupuesto presupuestos precio consultas llamadas solicitudes oficinas consultas aulas turisticas parejas huespedes viajeros empresas productos no " +
    "casas turismo restaurante contactos horarios ofertas obras consulta equipo habitaciones habitacion alojamiento alquiler opiniones trabajos novios invitados alumnos tarifas matriculas clases padres abogados coches muebles",
  pt:
    "o a os as de do da dos das para com uma um por em no na nos nas nossa nosso nossos nossas mais que novo nova sem se ao ou loja cliente clientes empresa " +
    "pagina sobre oferta local " +
    "site padaria fotografo cabeleireiro advogado escola casamento carrinho pagamento conta encomendas precos noticias vendas roupa telefone " +
    "bairro familias clinica dental turistas idiomas portal servicos contacto orcamentos empresas " +
    "reservas casas turismo restaurante contactos contato horarios ofertas obras consulta consultas oficinas pedidos quartos quarto cardapio ementa casais noivos socios envios pago pedido tarifas matriculas casamentos alojamento atividades hospedes pousada diretas estrangeiros turisticas moveis carros saude orcamento agendamento agendamentos entrega receitas produtos equipa equipe depoimentos localizacao alunos aulas pais trabalhos imoveis festas convidados marcacoes marcacao",
  it:
    "il lo la a i gli le di del della dei delle degli per con una un in nel nella nostra nostro nostri nostre sono piu che nuovo nuova senza si al alla da o sito negozio cliente clienti azienda chi siamo " +
    "panificio fotografo parrucchiere avvocato scuola matrimonio matrimoni carrello pagamento ordini prezzi notizie vendite vendita famiglie " +
    "turismo bambini clinica ristorante idraulico elettricista abbigliamento turisti lingue conto servizi contatti contatto preventivi preventivo sposi coppie uffici ospiti pazienti prodotti richieste due",
  nl:
    "het een en van voor met onze ons op aan bij uit naar of niet ook meer nieuwe wij de in is te zijn door over klant klanten bedrijf webwinkel geen alle " +
    "uw per zonder afspraak website clienten " +
    "winkelwagen kapsalon betaling afrekenen betalen bakkerij kapper fotograaf loodgieter advocaat tandarts praktijk verkoop gezinnen kinderen " +
    "prijslijst prijzen nieuws kleding bestellen bestelling tuinman aannemer winkel rijschool patienten talen " +
    "reizen reizigers lezers koken recepten nieuwsbrief boeking boekingen toeristen kamers werkplaats afspraken autobezitters tarief tarieven " +
    "reservering reserveringen bestellingen producten vrouwen mannen aanmelding aanmeldingen ouders basisschool jongeren leerlingen kerk giften leden dienst " +
    "diensten stichting donaties vrijwilligers doneren vertaler vertaling vertalingen offerte offertes bedrijven boekhouder ondernemers gids rondleiding " +
    "rondleidingen recensies kaartjes bezoekers tentoonstelling tentoonstellingen buurt taarten tuin tuinen wandelaars fietsen fietsers fietsenwinkel " +
    "reparatie reparaties huiseigenaren opleiding opleidingen cursus cursussen verzekering verzekeringen bloemen bloemenwinkel boeketten bezorging deur deuren " +
    "kozijn kozijnen woning woningen huis huizen huur verhuur makelaar zorg huisarts dieren dierenarts honden eten wijn vragen contactformulier openingstijden particulier broker planner " +
    "welkom verkopen kopen vakantie deze maar waar hij wij zij hun ons moet wordt worden elke aanbod aanvraag aanvragen kantoren gasten contactgegevens particulieren projecten",
  sv:
    "och for med av till pa den det en ett vi var vara om fran inte mer ny nya nytt kunder foretag oss i er eller utan alla hemsida by " +
    "bageri fotograf frisor kundvagn betalning priser bokning skola familjer tandlakare patienten",
  da:
    "og for med af til pa den det en et vi vores om fra ikke mere ny nye kunder virksomhed os i er eller uden alle hjemmeside by at have " +
    "bageri fotograf frisor indkøbskurv betaling bestilling skole priser familier tandlæge",
  no:
    "og for med av til pa den det en et vi var vare om fra ikke mer ny nye nytt kunder bedrift bedrifter oss i er eller uten alle nettside hjemmeside by " +
    "bakeri fotograf frisor handlekurv betaling bestilling skole priser familier tannlege",
  fi:
    "ja on ei se myos seka tai kanssa meidan meista uusi uudet asiakas asiakkaat asiakkaille yritys yrityksen verkkosivut verkkokauppa sivusto yhteystiedot " +
    "ravintola leipomo ostoskori maksu hinnasto varaus koulu perheet",
  et: "ja on ei see meie meist ning voi uus uued kliendid klientidele ettevote koduleht veebileht pood",
  lv: "un par ar no uz musu mums vai ir jauna jauns bez klientiem klienti uznemums uznemuma majaslapa veikals",
  lt: "ir su musu mus arba yra apie nauja naujas be klientams klientai imone imones svetaine parduotuve i",
  cs:
    "a pro na ve se je jsou nase nas nasi nebo o z do po od webove stranky stranka zakaznici zakazniky firma firmy nabidka vice nova novy bez jak kde to by " +
    "v restaurace rezervace fotograf kosik platba obchod skola cenik svatba svatby turiste kontakty telefony domy verze objednavky galerie " +
    "jazyky leden sluzby poptavky poptavka portal klientu kancelare klienti ceny zapisy mala male ubytovani pokoje hoste rodice zaci",
  sk:
    "a pre na vo sa je su nase nas nasa alebo o z do po od webova stranka stranky zakaznici zakaznikov firma firmy ponuka viac nova novy bez ako kde to by " +
    "v restauracia rezervacia fotograf kosik platba obchod skola cennik svadba svadby kontakty telefony domy verzia objednavky jazyky sluzby dopyty portal klientov klienti ceny mala male kancelaria advokatska rezervacie ubytovanie izby hostia rodicia ziaci recenzie svadobny",
  hu:
    "es egy az a nem hogy vagy is mi uj honlap weboldal ugyfelek ugyfeleink ceg szamara nekunk rolunk kapcsolat minden tobb webaruhaz " +
    "etterem vendegek etlap asztalfoglalas kosar fizetes pekseg fogorvos iskola arak hirek csaladok fotograf nyelvek",
  ro:
    "si a cu de la pentru o un in pe din este sunt noastra nostru sau mai fara nou noua clienti client site firma despre noi magazin are " +
    "brutarie plata preturi programari scoala nunta familii comenzi fotograf oferta contacte clinica limbi",
  hr:
    "i za na u sa od je su ili nasa nas nase nasi o do po bez stranica stranice tvrtka kupci kupce vise novi nova koji nama trgovina " +
    "pekara fotograf cijene kosarica placanje skola ponuda cjenik jezici usluge upiti firme klijenti narudzbe rezervacije sobe gosti roditelji ucenici recenzije",
  sr:
    "i za na u sa od je su ili nasa nas nase nasi o do po bez sajt stranica firma kupci kupce vise novi nova koji o nama prodavnica " +
    "pekara fotograf cene korpa placanje skola ponuda cenovnik jezici usluge upiti firme klijenti porudzbine rezervacije sobe gosti roditelji ucenici recenzije zakazivanje",
  sl:
    "in za na z je so ali nasa nas nase o do po od brez spletna stran podjetje stranke vec nov nova ki kje trgovina " +
    "v pekarna fotograf cene kosarica placilo sola ponudba cenik jeziki",
  tr:
    "ve icin bir ile bu da de sitesi musteri musteriler yeni daha olan hakkimizda iletisim urunler magaza " +
    "firin restoran sepet odeme randevu okul fiyatlar siparis aileler diller",
  id: "dan untuk yang dengan di dari kami atau adalah situs pelanggan tentang ke pada lebih baru",
  ca: "i a per amb el la els les de del una un nostra nostre nostres mes que sense o botiga clients empresa sobre nosaltres oferta local simple preus habitacions activitats serveis",
  gl: "o a os as de do da dos das para unha un por en no na nos nas mais que sen se ao ou dun dunha paxina noso nosa nosos nosas prezo prezos servizo servizos equipo mulleres concello avogado avogados sobre contacto reservas clientes empresa produtos vendas",
  af: "die en van vir met ons op by uit na of nie ook meer nuwe webwerf pryse toeriste gastehuis bespreking besprekings gesinne bakkery kamers",
  sq: "dhe per me ne nje te tone jone klientet faqja dyqan rreth nesh",
  is: "og fyrir vid um okkar eda ekki nytt vefur vefsida vidskiptavinir hafa samband",
  ga: "agus le na an ar do suiomh custaimeiri faoi is",
  cy: "ac ar gyfer yn ein neu gwefan cwsmeriaid amdanom ni i o",
  uk:
    "та або для що це ми наш наша наші про від як і й не з із до на за у в є клієнти клієнтів послуги нас більше новий нова сайт контакти магазин " +
    "стоматологія готель пекарня лікар лікарі ціни кошик оплата номери запис записи дзвінки туристи жінки одяг замовлення доставка школа " +
    "ресторан мови версія",
  ru:
    "и или для что это мы наш наша наши о об от как не с со до на за у в клиенты клиентов услуги нас больше новый новая сайт контакты магазин " +
    "стоматология гостиница пекарня врач врачи цены корзина оплата салон красоты номера заказы заказов одежда одежды женщины туристы семья " +
    "дети доставка школа ресторан запись записи языки версия",
  be: "і або для што гэта мы наш наша пра ад як не з да на за у ў кліенты паслугі нас больш новы сайт кантакты",
  bg:
    "и или за че това ние наш нашата нашите от като не с със до на у в клиенти клиентите услуги нас повече нов нова сайт контакти магазин се да е са " +
    "цени стаи количка плащане поръчки училище ресторант пекарна езици",
  sr_cyrl: "и или за да ово ми наш наша наши о од као не са до на у клијенти услуге нас више нови нова сајт контакт продавница је су",
  mk:
    "и или за дека ова ние наш наша од како не со до на во клиенти услуги нас повеќе нов нова сајт контакт е се " +
    "номери",
  ar: "و في من على عن إلى مع أو هذا هذه نحن لنا هو هي التي الذي كل بنا",
  fa: "و در از به با برای را این که است ما یا تماس درباره",
  ur: "اور میں سے کے کی کا کو ہے ہمارے ہم یا پر لئے لیے",
  hi: "और के की का में से को है हमारे हम या पर लिए बारे",
  mr: "आणि च्या आहे आमच्या आमच्याबद्दल आम्ही किंवा साठी मध्ये बद्दल",
  ne: "र को मा छ हाम्रो हामी वा लागि बारेमा",
};

/** Words that only their marks tell from one of another language: "mais" and "equipe" are Portuguese, and "vinos" is Spanish. */
const MARKED: ReadonlyMap<string, readonly string[]> = new Map(
  Object.entries({ gl: "máis viño viños veciño veciños", fr: "équipe équipes" }).flatMap(([language, words]) => list(words).map((word) => [word, [language]])),
);

/** How likely a brief is in a language, the likeliest first: it decides between two that have exactly the same signs. */
const LIKELY = list("pl en de fr es it uk ru pt nl cs sk hu ro tr el sv da no fi bg hr sr sl lt lv et ar he fa hi ur bn zh ja ko vi th id ka hy sq mk");
const PLACE: ReadonlyMap<string, number> = new Map(LIKELY.map((language, at) => [language, at]));
/** The place of a language in that order; one that is not in it comes after all that are. */
export const likelihood = (language: string): number => PLACE.get(language) ?? LIKELY.length;
/** A language that hardly any brief is in. Its neighbours have most of its signs, so it needs one that no likelier language has. */
export const isRare = (language: string): boolean => !PLACE.has(language);

/** Whether the tables hold words of a language, and not only its script or letters. */
export const hasWords = (language: string): boolean => Object.hasOwn(WORDS, language);

const LANGUAGES_OF_WORD: ReadonlyMap<string, readonly string[]> = (() => {
  const languages = new Map<string, string[]>();
  for (const [key, words] of Object.entries(WORDS)) {
    const [language = key] = key.split("_");
    for (const word of new Set(list(words).map(normalizeText))) {
      const known = languages.get(word) ?? [];
      if (!known.includes(language)) languages.set(word, [...known, language]);
    }
  }
  return languages;
})();

/** Loan words that end like English ones and stand in briefs of every language. */
const LOANS = new Set(
  list("booking catering coaching marketing landing parking hosting streaming branding camping leasing monitoring shopping training trening fitness wellness business networking consulting outsourcing gaming bowling jogging ranking samsung"),
);
/** Words that a brief in any language may have: they speak for none, and against none. */
const INTERNATIONAL = new Set(
  list(
    "blog online newsletter team contact menu photo video app login shop chat forum podcast portfolio agenda hotel restaurant bar studio museum club festival event events " +
      "internet email mail web webshop webinar info media social instagram facebook google youtube linkedin tiktok",
  ),
);
/** Endings and beginnings of longer words that few languages have, over normalized text. A Polish text is often typed without its marks. */
const SHAPES: readonly (readonly [RegExp, readonly string[]])[] = (
  [
    [/[iknst]ow$|w(?:ych|ymi|ego|ej|ka|ki|ke|ek|ac|anie|ania|any|ana|ane)$|[kg]iego$|[csn]ji$|cj[ae]$|cyjn[aey]$|[a-z]{3}ow[aey]$|osci?$|arni[ae]$|iec$/, "pl"],
    [/arni$/, "pl sl"],
    [/^(?:zamowi|sklep|rezerwac|platnosc|wizytow|zdjec|formularz|mieszka|ogloszen|wydarz|cennik|aktualnosc|artykul|pracown|kancelari|restauracj|informacj|wypiek|zapyta)/, "pl"],
    [/^uslug/, "pl hr sr"],
    [/[^aeiou]nej$/, "pl sk"],
    [/(?:ness|ship|less|ably|ingly|ought?|ights?|(?<!n)ings)$/, "en"],
    // "Opleiding" is Dutch.
    [/(?:ers|ies|(?<!n)ing)$/, "en nl"],
    [/(?:ung|ungen|keit|keiten|heiten|schaft|schaften|liche[nrs]?|ische[nrs]?)$/, "de"],
    [/(?:cion|ciones|idad|idades|miento|mientos)$/, "es"],
    [/(?:coes|idade|idades)$/, "pt"],
    [/(?:zione|zioni)$/, "it"],
  ] as const
).map(([shape, languages]) => [shape, list(languages)]);
/** Letters of a word before its shape says anything. */
const LEAST_SHAPE = 6;

/** Towns whose own spelling stands in a text of any language ("bakery in Kraków"); inflected ("w Krakowie") they do tell one. */
const PLACES = new Set(
  list(
    "kraków łódź wrocław poznań gdańsk częstochowa toruń białystok rzeszów zabrze gliwice tychy rybnik płock elbląg wałbrzych włocławek tarnów chorzów kalisz świdnica żywiec małopolska śląsk " +
      "münchen köln düsseldorf nürnberg zürich lübeck würzburg tübingen graz österreich málaga córdoba cádiz español perú méxico bogotá são malmö göteborg århus tromsø reykjavík český plzeň brno košice győr besançon orléans nîmes québec genève",
  ),
);

/** One word that tells something: the languages it may be in; none when it is in a script or language the tables do not hold. */
export interface LanguageSign {
  word: string;
  languages: readonly string[];
  /** Starts with a capital inside a text, or is a town: the language of a name says little about that of the text. */
  name: boolean;
  /** Only the end, the beginning or a loan letter of the word speaks for its languages, so it proves none of them. */
  shape: boolean;
}

const both = (first: readonly string[] | undefined, second: readonly string[]): readonly string[] => (first === undefined ? second : first.filter((language) => second.includes(language)));

const LOAN_WORD = /^(?:café|résumé|fiancée?|soirée|matinée|entrée|protégée?|cliché|canapé|éclair|séance|coupé|exposé|communiqué|frappé|attaché|appliqué)s?$|^(?:décor|décolleté|lamé|née|purée|rosé|sauté|flambé|macramé)$/;
/** Whether a word says nothing against a language that its signs do not name: a loan word ("café"). Any other one with that letter is of a language that writes it ("résidents"). */
export const isLoan = (word: string): boolean => LOAN_WORD.test(word);

/** The languages that a word (lower case) may be in, and whether its shape alone says so; undefined when it tells nothing. */
function languagesOf(word: string): Pick<LanguageSign, "languages" | "shape"> | undefined {
  const script = SCRIPTS.find(([pattern]) => pattern.test(word))?.[1];
  let letters: readonly string[] | undefined = script;
  for (const letter of word) {
    const languages = LETTERS.get(letter);
    if (languages !== undefined) letters = both(letters, languages);
  }
  const plain = normalizeText(word);
  const listed = MARKED.get(word) ?? LANGUAGES_OF_WORD.get(plain);
  const known = listed ?? (plain.length >= LEAST_SHAPE && !LOANS.has(plain) ? SHAPES.find(([shape]) => shape.test(plain))?.[1] : undefined);
  if (known !== undefined) {
    // English and Polish have such a word without the mark only: "résidents" is none of "residents".
    const agreed = both(letters ?? (word.includes(LOAN_LETTER) && !isLoan(word) ? LOAN_LETTER_LANGUAGES : undefined), known);
    if (agreed.length > 0) return { languages: agreed, shape: listed === undefined && letters === undefined };
  }
  if (letters !== undefined) return { languages: letters, shape: false };
  if (word.includes(LOAN_LETTER)) return { languages: LOAN_LETTER_LANGUAGES, shape: true };
  return /[^\P{L}a-z]/u.test(plain) ? { languages: [], shape: false } : undefined;
}

/** Where a new sentence or part begins, so that a capital there makes no name. */
const PART = /[.!?:;()\n\u2013\u2014]| - /;
/** The words of a text, part by part. The pronoun "I" is no Polish "i", a capital inside a word makes a brand ("WhatsApp"), and two capitals are a code ("PL-EN"). */
const wordsOf = (text: string): string[][] =>
  text.normalize("NFC").split(PART).map((part) => (part.match(/[\p{L}\p{M}]+/gu) ?? []).filter((word) => word !== "I" && !/\p{Ll}\p{Lu}|^[A-Z]{2}$/u.test(word)));
const isSentence = (parts: readonly (readonly string[])[]): boolean => parts.some((part) => part.some((word) => /^\p{Ll}\p{L}/u.test(word)));
/** Letters of a word before it is missed in the tables. */
const LEAST_UNKNOWN = 4;
/**
 * The words of a text that no table and no shape knows, each once, without names, abbreviations and what every language borrows. They
 * speak for no language, and yet they say that the brief may be in one whose words the tables lack.
 */
export function unknownWords(text: string): string[] {
  const parts = wordsOf(text);
  const sentence = isSentence(parts);
  const unknown = parts.flatMap((part) =>
    part.filter((written, at) => {
      const plain = normalizeText(written);
      return plain.length >= LEAST_UNKNOWN && !/^\p{Lu}+$/u.test(written) && !(sentence && at > 0 && /^\p{Lu}/u.test(written)) && !LOANS.has(plain) && !INTERNATIONAL.has(plain) && languagesOf(written.toLowerCase()) === undefined;
    }),
  );
  return [...new Set(unknown.map((word) => word.toLowerCase()))];
}

/** The words of a text that tell its language, each once. */
export function languageSigns(text: string): LanguageSign[] {
  const signs = new Map<string, LanguageSign>();
  const parts = wordsOf(text);
  const sentence = isSentence(parts);
  for (const part of parts) {
    for (const [at, written] of part.entries()) {
      const word = written.toLowerCase();
      const read = languagesOf(word);
      if (read === undefined) continue;
      const name = PLACES.has(word) || (sentence && at > 0 && /^\p{Lu}/u.test(written));
      if (signs.get(word)?.name !== false) signs.set(word, { word, ...read, name });
    }
  }
  return [...signs.values()];
}
