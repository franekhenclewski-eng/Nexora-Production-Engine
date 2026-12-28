import { addressFrom, isMadeOnRequest, placesOf } from "../../../structure/addresses.ts";
import { structure } from "../../../structure/pages.ts";
import { notFoundView, type View, viewOf } from "../../../structure/view.ts";

export async function viewAt(params: Promise<{ path: string[] }>): Promise<View> {
  const address = addressFrom((await params).path);
  const place = placesOf(structure).find((one) => one.address === address && isMadeOnRequest(structure, one.page));
  return place ? viewOf(structure, place) : notFoundView(structure, address);
}
