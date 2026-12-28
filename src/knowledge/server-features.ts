/** The words of functions that need a server with data, whatever the capabilities say: src/analysis/gaps.ts asks about them, and src/analysis/access.ts keeps them behind a door. */
import type { Capability } from "./vocabulary.js";
import { containsTerm, removeTerms } from "./text.js";

/** Where visitors meet or vote: no capability brings it, whichever stands beside it ("Contact form and a forum"). */
const MEETING_TERMS = ["forum*", "message board*", "discussion board*", "tablic* dyskusyjn*", "voting", "poll", "polls", "ballot*", "glosowan*", "sondaz*"];
/** Wording of a feature that keeps data of many visitors, sends them news of it or shows it live: no static page does. */
const SERVER_FEATURE_TERMS = [
  ...MEETING_TERMS,
  ...["dashboard*", "admin panel*", "api", "real time*", "role based*", "audit log*", "saved search*", "user generated*"],
  ...["upload*", "posting", "post ad*", "post job*", "post listing*", "post offer*", "post comment*", "post question*", "post a", "post their", "post your"],
  ...["add a", "add an", "add their", "add your", "list their", "alert*", "notification*", "private messag*", "direct messag*"],
  ...["comments", "commenting", "realtime"],
  ...["kokpit*", "panel klient*", "panel uzytkownik*", "panel pracodawc*", "panel administr*", "panel zarzadz*", "czasie rzeczywistym"],
  ...["wgrywan*", "wgrani*", "wgraj*", "przesylan* plik*", "przeslani* plik*", "przeslij plik*", "dodaj", "dodawan*", "dodani*", "publikowan* ogloszen*", "powiadom*"],
  ...["od czytelnik*", "od mieszkanc*", "od uzytkownik*", "komentarz*", "komentowan*", "prywatn* wiadomosc*", "wiadomosc* prywatn*", "dziennik* zdarzen*", "zapisane wyszukiwan*"],
];

/**
 * The same words in what the client writes, such as the documentation of an API or a comment on a law, and in what it
 * sells or does elsewhere ("Dashboard cameras", "Fire alert service", "Posting workers abroad"). Only wordings that visitors
 * hardly mean: a question too many costs less than a static site for "Job alert service" or "Comments by our members".
 */
const NO_SERVER_FEATURE = [
  ...["api doc*", "api reference*", "api guide*", "dokumentacj* api", "dokumentacj* rest api"],
  ...["customer comments", "client comments", "expert comments", "comments from customers", "komentarz* klient*", "komentarz* ekspert*"],
  ...["bible comments", "comments on the law", "comments on the act", "comments on the gospel", "comments by the coach*", "comments by the editor*"],
  ...["ewangel*", "biblii", "czytan*", "ustaw*", "kodeks*", "orzecz*", "wyrok*"].map((text) => `komentarz* do ${text}`),
  ...["api development", "api integration service*", "programowan* api", "tworzen* api", "dashboard camera*", "dashboard repair*", "dashboard design*", "dashboard installation*", "car dashboard*", "installation of dashboard*", "kokpit* samochod*"],
  ...["fire alert*", "alert system* installation*", "installation of alert system*", "posting worker*", "posting of worker*", "real time pcr", "dodawan* rusztowan*", "upload speed*"],
  ...["voting location*", "voting station*", "voting result*", "wyniki glosowan*", "poll result*", "ballot result*", "ballot box*", "wyniki sondaz*", "forum romanum", "role based training*"],
];

/** Capabilities that show content only. Of the others a form or a newsletter sends notifications, and a CMS has a panel. */
export const SHOWING_CAPABILITIES: readonly Capability[] = ["blog", "gallery", "maps", "file-downloads", "search"];

/** Whether a wording asks for such a function. `anyWord` is false beside a capability that brings notifications or a panel itself: only a place where visitors meet or vote counts there. */
export const namesServerFeature = (wording: string, anyWord = true): boolean => containsTerm(removeTerms(wording, NO_SERVER_FEATURE), anyWord ? SERVER_FEATURE_TERMS : MEETING_TERMS);
