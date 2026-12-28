import { type NextRequest, NextResponse } from "next/server";
import { readOptionalEnv } from "./env.ts";
import { mayBeShown, TRIAL } from "./structure/access.ts";
import { placesOf, requestedAddress } from "./structure/addresses.ts";
import { structure } from "./structure/pages.ts";

/** The addresses of pages that have a folder of their own in src/app/ and are not in src/structure/pages.ts, such as "/prices/". */
const otherPages: readonly string[] = [];

const places = new Map(placesOf(structure).map((place) => [place.address, place]));

/**
 * Gives an address that no page has the status 404, and a page that is closed 403; what the visitor then sees comes from
 * src/app/on-request/. A page there cannot do both itself. It is the status alone that comes from here: whether a page may be shown is
 * asked again where it is made.
 */
export function proxy({ nextUrl }: NextRequest): NextResponse {
  const address = requestedAddress(nextUrl.pathname);
  const place = places.get(address);
  if (place) return NextResponse.next(mayBeShown(place.page, readOptionalEnv(TRIAL.variable)) ? undefined : { status: 403 });
  return NextResponse.next(otherPages.includes(address) ? undefined : { status: 404 });
}

/** Not what Next.js itself serves, and no address with a dot, which is that of a file. */
export const config = { matcher: ["/((?!_next/)[^.]*)"] };
