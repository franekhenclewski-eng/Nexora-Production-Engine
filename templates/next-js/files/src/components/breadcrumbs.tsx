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
        {items.map(({ href, label: text, lang, dir }, index) => <li key={index} className={breadcrumbs.item}><Link href={href} lang={lang}><bdi dir={dir}>{text}</bdi></Link></li>)}
        <li className={breadcrumbs.item}><span aria-current="page" lang={current.lang} className={breadcrumbs.current}><bdi dir={current.dir}>{current.label}</bdi></span></li>
      </ol>
    </nav>
  );
}
