"use client";

import NextLink from "next/link";
import { usePathname } from "next/navigation";
import { useRef } from "react";
import { header } from "../design/classes.ts";
import type { HeaderProps } from "../design/props.ts";

export function Header({ name, home, current, navigation }: HeaderProps) {
  const path = usePathname();
  const menu = useRef<HTMLDetailsElement>(null);
  return (
    <header className={header.root}>
      {navigation && <a href="#main" className={header.skip}>{navigation.skip}</a>}
      <div className={header.bar}>
        <NextLink href={home} className={header.name}><bdi>{name}</bdi></NextLink>
        {navigation && (
          <nav aria-label={navigation.label} className={header.navigation}>
            {/* This header stays while the pages change: made anew, and so closed, on every page, and closed by each of its links,
                because one can lead to another part or choice of the same page. */}
            <details key={path} ref={menu} className={header.menu}>
              <summary className={header.button}>{navigation.menu}</summary>
            </details>
            <ul role="list" className={header.items}>
              {navigation.items.map(({ href, label }, index) => (
                // Not the address: two entries may have the same one.
                <li key={index}>
                  <NextLink href={href} onClick={() => menu.current?.removeAttribute("open")} aria-current={href === current ? "page" : undefined} className={header.item}>{label}</NextLink>
                </li>
              ))}
            </ul>
          </nav>
        )}
      </div>
    </header>
  );
}
