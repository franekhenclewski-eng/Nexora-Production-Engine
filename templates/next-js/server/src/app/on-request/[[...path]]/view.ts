import { addressFrom, isMadeOnRequest, placesOf } from "../../../structure/addresses.ts";
import { structure } from "../../../structure/pages.ts";
import { notFoundView, type View, viewOf } from "../../../structure/view.ts";

export async function viewAt(params: Promise<{ path?: string[] }>): Promise<View> {
  const { path = [] } = await params;
  // An encoded slash separates nothing (addresses.ts), and Next.js has decoded it.
  const address = addressFrom(path.map((part) => part.replaceAll("/", "%2F")));
  const place = placesOf(structure).find((one) => one.address === address && isMadeOnRequest(structure, one.page));
  return place ? viewOf(structure, place) : notFoundView(structure, address);
}
