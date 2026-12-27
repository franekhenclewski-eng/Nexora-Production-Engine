import NextLink from "next/link";
import { pagination } from "../design/classes.ts";
import { shownPages } from "../design/pagination.ts";
import type { PaginationProps } from "../design/props.ts";
import { Link } from "./link.tsx";
import type { Native } from "./native.ts";

export function Pagination({ label, pages, current, previous, next, ...rest }: Native<"nav", PaginationProps>) {
  const shown = shownPages({ pages, current, label });
  if (shown.length <= 1) return null;
  const [before, behind] = [pages[current - 2], pages[current]];
  return (
    <nav {...rest} aria-label={label} className={pagination.root}>
      <ul role="list" className={pagination.pages}>
        {shown.map((page, index) =>
          page ? (
            <li key={index}><NextLink href={page.href} aria-current={page.isCurrent ? "page" : undefined} className={pagination.page}>{page.label}</NextLink></li>
          ) : (
            <li key={index} aria-hidden="true" className={pagination.gap}>…</li>
          ),
        )}
      </ul>
      <div className={pagination.steps}>
        {before && <Link href={before.href} rel="prev" look="secondary">{previous}</Link>}
        {behind && <Link href={behind.href} rel="next" look="secondary">{next}</Link>}
      </div>
    </nav>
  );
}
