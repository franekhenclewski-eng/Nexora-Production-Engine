/**
 * Everyday English words of a brief: trades, goals, visitors and pages. They only tell a short brief in plain English from one that has
 * an English purpose and is otherwise in a language whose words the tables lack (languageSigns does not read them). So none stands here
 * that briefs in other languages borrow ("leads", "reviews", "jobs") or spell alike ("transport", "hotels"). A leaf module.
 */
const list = (words: string): string[] => words.split(" ");

/** In the singular; the plural in -s, -es or -ies is read as well. */
const NOUNS = list(
  // trades and places
  "accountancy accounting bookkeeping bookkeeper payroll allotment society church chapel parish mosque synagogue temple swimming law solicitor barrister attorney lawyer letting landlord lodge guesthouse guest inn cottage farm farmer farmhouse barn " +
    "dairy butcher baker bakery grocer greengrocer fishmonger florist tailor cobbler shoemaker jeweller jewelry silversmith blacksmith carpenter carpentry joinery woodwork woodworker metalwork welder welding bricklayer plasterer tiler roofer painter decorator glazier scaffolder surveyor " +
    "builder building landscaper landscaping groundworks handyman locksmith mechanic bodywork tyre towing driving driver cab coach lorry truck bike bicycle motorbike motorcycle boat sailing rowing fishing angling hunting shooting riding livery saddle cattery veterinary dog cat puppy " +
    "childminder childcare nursery playgroup school university teacher teaching headteacher pupil learner tutoring scholarship library librarian playhouse choir singer singing drummer guitar violin songwriter dancing dance magician " +
    "wrestling climbing hiking hiker walking walker running runner cycling cyclist cricket footballer bowls archery skating skiing diving " +
    "hairdresser hairdressing beautician nail chiropractor osteopath physiotherapist physiotherapy midwife nurse nursing surgeon surgery dentist dentistry optician pharmacist chemist caregiver hospice bereavement counsellor counselling therapist " +
    "charity foodbank homeless refugee volunteer volunteering fundraiser fundraising donor giving trustee councillor council borough county town neighbourhood neighbour community residents housing mayor government fellowship " +
    "brewery brewer brewing winery vineyard wine beer distillery tea roastery takeaway caterer cookery cooking kitchen " +
    "shopkeeper retailer wholesale wholesaler warehouse supplier manufacturer manufacturing engineer machinery foundry printer upholstery upholsterer carpet flooring wallpaper bedding bathroom shower heating plumbing plumber chimney sweep window gutter greenhouse garden gardening gardener lawn tree hedge flower plant " +
    "cleaner cleaning laundry ironing removal mover rubbish recycling pest " +
    "photographer photography filmmaker videographer painting drawing potter pottery ceramic weaver weaving knitting sewing quilt yarn wool craftsman writer writing author publisher publishing bookshop bookstore newspaper journalism broadcaster " +
    "funeral undertaker cemetery wedding bride groom bridesmaid christening birthday anniversary holiday vacation getaway landmark castle cathedral harbour island beach lake mountain countryside " +
    "contractor subcontractor landowner merchant stockist grower breeder keeper beekeeper hive honey jar cheese bread loaf egg meat butchery poultry sheep cattle crop harvest compost soil timber plank slate brick clay steel yard loft ceiling stair cupboard shelf drawer cabinet " +
    "box basket bottle leaf branch stump hill river bridge railway airport journey voyage flight luggage pedestrian parcel envelope stamp letterhead signage ribbon needle sleeve skirt shirt jumper glove scarf sock swimwear nightwear " +
    "ward clinician pregnancy birth disability impairment allergy headache anxiety addiction recovery treatment remedy weight strength breathing " +
    "classroom playground bursary degree graduate undergraduate thesis lecture textbook spelling maths " +
    "lawsuit claim probate divorce custody offence witness evidence tenancy lease leasehold freehold eviction repair refurbishment makeover " +
    "invoice receipt ledger asset bankruptcy payslip wage salary shareholder stakeholder supply procurement shipment haulage forklift forecast spreadsheet changelog outage password " +
    "fixture referee trophy medal handicap saddlery paddock kayak canoe paddle campfire helmet fish catch angler boatyard sail captain " +
    "gig setlist lyric songbook puppet sketch canvas sculpture carving engraving " +
    "bell churchyard hymn vicar priest rabbi imam pilgrimage blessing baptism christian worshipper almshouse befriender " +
    "raffle pledge bequest " +
    "recruitment staffing insurer mortgage lender lending loan savings investor investment wealth auction auctioneer pawnbroker adviser advisor advice strategist researcher scientist laboratory",
);
const OTHERS = list(
  // what anything may be called or be like
  "early earlier late later short shorter longer full fuller empty high low heavy heavier slow cold dry clean dirty safe safer hard soft strong weak rich poor black white green blue yellow brown grey north south east west northern southern eastern western summer autumn spring monday tuesday wednesday thursday friday saturday sunday " +
    "january february march june july october december england scotland wales ireland london british scottish welsh irish english one three four five six seven eight twenty thirty forty fifty sixty hundred hundreds thousands dozens thing things place places kind kinds piece pieces sides ground grounds sample samples package packages builds " +
    "language languages quality survey surveys suit suits alteration alterations fitting fittings leather paper papers squad squads summers remote restoration battery batteries permits benefits subject subjects busy worried keen real true main extra whole enough almost always never often again today tomorrow tonight morning evening evenings night nights noon " +
    "body heart head arms leg legs shoulder shoulders neck brain blood air fire earth sky sun moon rain snow wind weather bird birds sheepdog fox wolf bear world worlds peace freedom rights truth hope dream dreams happy happier happiness sad angry love joy laugh laughter smile smiles " +
    "word words chapters headline headlines voice voices sound sounds noise picture pictures photograph photographs screens key keys tyres engines wheel wheels brakes spare spares refurbished restored broken fix fixed fixing repairing mend mending install installing fit fitted " +
    // goals
  "new more higher fewer better faster easier quicker stronger bigger greater wider lower increase increased improve improved grow growing growth raise raising reach reaching attract winning won fill filling get getting gain gaining keep keeping retain build boost bring find finding found showcase showcasing share sharing spread tell explain inform educate encourage " +
    "sell selling buy buying hire hiring recruit join joining sign signing register registering enrol enroll enrolment enrolments enrollment enrollments attend attendance awareness visibility credibility loyalty understanding income revenue turnover profit profits earnings savings spend spending cost costs demand demands request requests enquiry enquiries inquiry inquiries footfall " +
    "phone telephone letters messages bookings booked ordered repeat returning regulars subscriptions subscribers memberships registrations referrals viewings visits visit " +
    // visitors
    "people women woman boy girl kids children child toddler toddlers babies teenager teenagers youth youngsters young old older elderly adult adults newlyweds mum mums dad dads mother father fathers mothers grandparents carers households household homeowner homeowners homebuyers tenant tenants owner owners " +
    "seller sellers buyer buyers shopper shoppers trader traders employer employers employee employees worker workers colleague colleagues founders holders leader members member newcomers newcomer beginner enthusiasts enthusiast lovers hobbyists seekers seeker commuters commuter travellers traveller travelers tourists sightseers visitors attendees audience audiences crowd readers reader listeners listener viewers viewer followers believers worshippers congregation pilgrims veterans sufferers disabled " +
    // pages and what stands on them
    "about welcome times hours days week weeks month months monthly weekly daily year years yearly terms seasons dates diary calendar timetable timetables schedule schedules levels grades grade lessons lesson syllabus curriculum homework exams results " +
    "rules rule guidelines guidance waiting list lists fees price prices pricing charges quote quotes estimate estimates payment payments returns refunds refund delivery deliveries shipping postage collection brands sizes colours colour colors materials " +
    "insights arrivals outcomes findings frequently asked reference checklist summary background biography biographies founded established news stories story history heritage beliefs belief faith prayer prayers sermon sermons worship bible groups ministries outreach youthwork values aims aim goals goal our who trustees governors committee policies policy safeguarding safety accessibility complaints " +
    "work works recent latest previous current upcoming future before after study studies examples example testimonials testimonial praise awards award accreditation accreditations qualifications qualification skills skill expertise specialities speciality specialisms approach process steps step how why what where when which answers answer helpful resources resource documentation downloads forms form leaflet leaflets handbook guidebook tips advice newsletters " +
    "directions maps address getting here there opening closing closed rooms room beds bedrooms breakfast dinner supper meals meal dishes dish starters mains allergens allergies recipes recipe ingredients gifts gift vouchers voucher hampers hamper " +
    "integrations integration security uptime customers customer free trials careers career vacancies vacancy opportunities opportunity apply applications application interview apprenticeships apprenticeship " +
    "firms business businesses companies offices shopfront property properties house houses buildings rent renting rental rentals letting lettings valuation valuations viewing search " +
    "mid sized small large big tiny nearby overseas abroad worldwide nationwide cities towns neighbourhoods streets street road roads corner markets stall stalls fairs fayre exhibition exhibitions rehearsals rehearsal auditions audition outing outings walks rides ride equipment clothing clothes shoes boots jewellery toy book " +
    "sponsorship friends friend with without through across around between among against and the from your their them they this that these those every each other others own same both make making made take taking give given use using used need needs want wants like looking look saw know known learn learning reading written watch watching listen listening play playing plays think thinking caring cared living lives death birth health healthy healthcare wellbeing illness injury injuries knee teeth tooth skin hair eye eyes ear ears feet foot handmade homemade bespoke affordable cheap cheaper trusted friendly reliable qualified experienced independent",
);
const WORDS: ReadonlySet<string> = new Set([
  ...NOUNS.flatMap((word) => [word, /(?:s|x|z|ch|sh)$/.test(word) ? `${word}es` : /[^aeiou]y$/.test(word) ? `${word.slice(0, -1)}ies` : `${word}s`]),
  ...OTHERS,
]);
/** Shapes that no other language of the engine has, over normalized text. */
const SHAPE = /^wh[aeiou]|(?:ght|tch|ngth)(?:s|es|er|ers|ing|y|ies)?$|(?:ness|nesses|ship|ships|hood|less|ful|ably|ingly)$|[a-z]{3}ying$/;
/** Whether a normalized word is one of plain English that no other language is likely to have. */
export const isCommonEnglish = (word: string): boolean => WORDS.has(word) || SHAPE.test(word);
/** English words that websites in every language borrow, so they prove nothing about the language of a brief. */
const BORROWED: ReadonlySet<string> = new Set("reviews review news jobs pricing features leads newsletter events event workshops workshop feedback support tickets ticket meetings sales startups startup freelancer freelancers highlights brunch burgers shop dashboard dashboards signups".split(" "));
export const isBorrowedEnglish = (word: string): boolean => BORROWED.has(word);
