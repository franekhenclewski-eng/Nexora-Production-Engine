import { Children } from "react";
import { figure } from "../design/classes.ts";
import { missingPicture, pictureAttributes } from "../design/picture.ts";
import type { FigureProps } from "../design/props.ts";
import type { Native } from "./native.ts";

export function Figure({ caption, shape = "wide", image, eager, missing, children, ...rest }: Native<"figure", FigureProps>) {
  // What a condition such as {photo && <img … />} leaves behind is no picture: React shows nothing for it.
  const hasContent = Children.toArray(children).some((child) => typeof child !== "string" || child.trim() !== "");
  const note = missingPicture({ image, missing, caption }, hasContent);
  return (
    <figure {...rest} className={figure.root}>
      {note ? (
        <div className={figure.missing[shape]} data-missing-asset={note.id}>{note.text}</div>
      ) : (
        <div className={figure[shape]}>{image ? <img {...pictureAttributes(image, eager)} /> : children}</div>
      )}
      {caption && <figcaption className={figure.caption}>{caption}</figcaption>}
    </figure>
  );
}
