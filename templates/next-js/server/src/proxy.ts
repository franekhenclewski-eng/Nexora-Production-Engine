import { type NextRequest, NextResponse } from "next/server";
import { placesOf, requestedAddress } from "./structure/addresses.ts";
import { structure } from "./structure/pages.ts";

/** The addresses of pages that have a folder of their own in src/app/ and are not in src/structure/pages.ts, such as "/prices/". */
const otherPages: readonly string[] = [];

const addresses = new Set([...placesOf(structure).map(({ address }) => address), ...otherPages]);

/**
 * Gives an address that no page has the status 404; what the visitor then sees comes from src/app/on-request/. A page there cannot
 * do both itself. This protects nothing: a page that is not for everybody checks that itself.
 */
export function proxy({ nextUrl }: NextRequest): NextResponse {
  return NextResponse.next(addresses.has(requestedAddress(nextUrl.pathname)) ? undefined : { status: 404 });
}

/** Not what Next.js itself serves, and no address with a dot, which is that of a file. */
export const config = { matcher: ["/((?!_next/)[^.]*)"] };
