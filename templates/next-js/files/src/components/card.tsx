import NextLink from "next/link";
import type { ReactNode } from "react";
import { card, heading } from "../design/classes.ts";
import type { CardProps } from "../design/props.ts";
import type { Native } from "./native.ts";

export function Card({ title, level, href, size = "normal", media, children, ...rest }: Native<"article", CardProps & { media?: ReactNode }>) {
  const Tag = `h${level}` as const;
  return (
    <article {...rest} className={card.root[size]}>
      {media}
      <div className={card.body[size]}>
        <Tag className={size === "compact" ? card.compactTitle : heading[4]}>{href ? <NextLink href={href} className={card.link}>{title}</NextLink> : title}</Tag>
        {children}
      </div>
    </article>
  );
}
