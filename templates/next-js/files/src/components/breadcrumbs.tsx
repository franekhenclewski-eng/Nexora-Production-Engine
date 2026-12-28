import { breadcrumbs } from "../design/classes.ts";
import type { BreadcrumbsProps } from "../design/props.ts";
import { Link } from "./link.tsx";
import type { Native } from "./native.ts";

export function Breadcrumbs({ label, items, current, ...rest }: Native<"nav", BreadcrumbsProps>) {
  if (items.length === 0) return null;
  return (
    <nav {...rest} aria-label={label}>
      <ol role="list" className={breadcrumbs.items}>
        {/* The address is no key: two entries may lead to the same page. */}
        {items.map((item, index) => <li key={index} className={breadcrumbs.item}><Link href={item.href}>{item.label}</Link></li>)}
        <li className={breadcrumbs.item}><span aria-current="page" className={breadcrumbs.current}>{current}</span></li>
      </ol>
    </nav>
  );
}
