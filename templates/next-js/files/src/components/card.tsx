import NextLink from "next/link";
import type { ReactNode } from "react";
import { card, heading } from "../design/classes.ts";
import type { CardProps } from "../design/props.ts";
import type { Native } from "./native.ts";

export function Card({ title, level, href, media, children, ...rest }: Native<"article", CardProps & { media?: ReactNode }>) {
  const Tag = `h${level}` as const;
  return (
    <article {...rest} className={card.root}>
      {media}
      <div className={card.body}>
        <Tag className={heading[4]}>{href ? <NextLink href={href} className={card.link}>{title}</NextLink> : title}</Tag>
        {children}
      </div>
    </article>
  );
}
