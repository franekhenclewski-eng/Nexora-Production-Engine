import { readOptionalEnv } from "../../../env.ts";
import { TRIAL } from "../../../structure/access.ts";
import { addressFrom, isMadeOnRequest, placesOf } from "../../../structure/addresses.ts";
import { structure } from "../../../structure/pages.ts";
import { notFoundView, type View, viewFor } from "../../../structure/view.ts";

/** For the head, the frame and the content of a page, also when a link of the site asks for them without a new document. */
export async function viewAt(params: Promise<{ path?: string[] }>): Promise<View> {
  const { path = [] } = await params;
  // An encoded slash separates nothing (addresses.ts), and Next.js has decoded it.
  const address = addressFrom(path.map((part) => part.replaceAll("/", "%2F")));
  const place = placesOf(structure).find((one) => one.address === address && isMadeOnRequest(structure, one.page));
  return place ? viewFor(structure, place, readOptionalEnv(TRIAL.variable)) : notFoundView(structure, address);
}
