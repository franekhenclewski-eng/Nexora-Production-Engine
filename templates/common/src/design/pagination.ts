import type { PaginationProps } from "./props.ts";

/**
 * The pages that are shown, with undefined for each gap. A gap never stands for one page alone, which would take no more room. A place
 * that the list does not have stops the build, also in a list too short for a navigation; an empty list still has its first page.
 */
export function shownPages({ pages, current, label }: Pick<PaginationProps, "pages" | "current" | "label">) {
  if (!pages[current - 1] && !(pages.length === 0 && current === 1)) throw new Error(`The navigation "${label}" has ${pages.length} pages, and none in place ${current}: answer such an address as not found.`);
  const isShown = (place: number): boolean => place === 1 || place === pages.length || Math.abs(place - current) <= 1;
  return pages.flatMap((page, index) => {
    const place = index + 1;
    if (isShown(place) || (isShown(place - 1) && isShown(place + 1))) return [{ ...page, isCurrent: place === current }];
    return isShown(place - 1) ? [undefined] : [];
  });
}
