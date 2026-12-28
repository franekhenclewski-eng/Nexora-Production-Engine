"use client";

import NextLink from "next/link";
import { usePathname } from "next/navigation";
import { useRef } from "react";
import { header } from "../design/classes.ts";
import type { HeaderProps } from "../design/props.ts";
import { Cluster } from "./cluster.tsx";

export function Header({ name, home, logo, navigation, action, languages }: HeaderProps) {
  const path = usePathname();
  const menu = useRef<HTMLDetailsElement>(null);
  const close = () => menu.current?.removeAttribute("open");
  return (
    <header className={header.root}>
      {navigation && <a href="#main" lang={navigation.lang} className={header.skip}><bdi dir={navigation.dir}>{navigation.skip}</bdi></a>}
      <div className={header.bar}>
        <NextLink href={home} className={header.name}>
          {/* The file is shown as it is: next/image would refuse an SVG, which most logos are. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {logo ? <img src={logo.src} width={logo.width} height={logo.height} alt={name} className={header.logo} /> : <bdi>{name}</bdi>}
        </NextLink>
        {(navigation || action || languages) && (
          <div className={header.rest}>
            {navigation && (
              <nav aria-label={navigation.label} lang={navigation.lang} className={header.navigation}>
                {/* This header stays while the pages change: made anew, and so closed, on every page, and closed by each of its links,
                    because one can lead to another part or choice of the same page. */}
                <details key={path} ref={menu} className={header.menu}>
                  <summary className={header.button}><bdi dir={navigation.dir}>{navigation.menu}</bdi></summary>
                </details>
                <ul role="list" className={header.items}>
                  {navigation.items.map(({ href, label, lang, dir, current }, index) => (
                    // Not the address: two entries may have the same one.
                    <li key={index}>
                      <NextLink href={href} lang={lang} onClick={close} aria-current={current} className={header.item}><bdi dir={dir}>{label}</bdi></NextLink>
                    </li>
                  ))}
                </ul>
              </nav>
            )}
            {(action || languages) && (
              <div className={header.aside}>
                {languages && (
                  <nav aria-label={languages.label} lang={languages.lang} className={header.languages}>
                    <Cluster as="ul">
                      {languages.items.map(({ href, label, lang, dir, hreflang, current }, index) => (
                        // A plain link: another language is another document, and is loaded whole.
                        <li key={index}>
                          <a href={href} hrefLang={hreflang} lang={lang} onClick={close} aria-current={current ? "page" : undefined} className={header.language}><bdi dir={dir}>{label}</bdi></a>
                        </li>
                      ))}
                    </Cluster>
                  </nav>
                )}
                {action && <NextLink href={action.href} lang={action.lang} onClick={close} className={header.action}><bdi dir={action.dir}>{action.label}</bdi></NextLink>}
              </div>
            )}
          </div>
        )}
      </div>
    </header>
  );
}
