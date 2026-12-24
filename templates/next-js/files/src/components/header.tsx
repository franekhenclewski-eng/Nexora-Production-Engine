import NextLink from "next/link";
import { header } from "../design/classes.ts";
import type { HeaderProps } from "../design/props.ts";

export function Header({ name, home, current, navigation }: HeaderProps) {
  return (
    <header className={header.root}>
      {navigation && <a href="#main" className={header.skip}>{navigation.skip}</a>}
      <div className={header.bar}>
        <NextLink href={home} className={header.name}><bdi>{name}</bdi></NextLink>
        {navigation && (
          <nav aria-label={navigation.label} className={header.navigation}>
            <details className={header.menu}>
              <summary className={header.button}>{navigation.menu}</summary>
            </details>
            <ul role="list" className={header.items}>
              {navigation.items.map(({ href, label }) => (
                <li key={href}>
                  <NextLink href={href} aria-current={href === current ? "page" : undefined} className={header.item}>{label}</NextLink>
                </li>
              ))}
            </ul>
          </nav>
        )}
      </div>
    </header>
  );
}
