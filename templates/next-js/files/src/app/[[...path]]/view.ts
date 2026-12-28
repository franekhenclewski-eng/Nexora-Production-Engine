import { notFound } from "next/navigation";
import { addressFrom, isMadeOnRequest, placesOf } from "../../structure/addresses.ts";
import { structure } from "../../structure/pages.ts";
import { type PageView, viewOf } from "../../structure/view.ts";

/** Every page of src/structure/pages.ts that is the same for everybody, built in advance. */
export const places = placesOf(structure).filter(({ page }) => !isMadeOnRequest(structure, page));

export async function viewAt(params: Promise<{ path?: string[] }>): Promise<PageView> {
  const { path = [] } = await params;
  const place = places.find(({ address }) => address === addressFrom(path));
  return place ? viewOf(structure, place) : notFound();
}
