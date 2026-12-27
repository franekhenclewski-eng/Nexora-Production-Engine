import type { FigureProps, Picture } from "./props.ts";

/**
 * All attributes of a picture. One without an address, a text or a size stops the build: on the page nobody would notice that it is
 * missing, except for a visitor who cannot see the picture.
 */
export function pictureAttributes({ src, alt, width, height, decorative }: Picture, eager = false) {
  // An address can come from a CMS, and then nothing but this holds it to its type.
  if (!src?.trim()) throw new Error(`The picture with the text "${alt ?? ""}" needs its address, as "src".`);
  const name = src.length > 100 ? `${src.slice(0, 100)}…` : src;
  if (decorative ? alt : !alt?.trim()) throw new Error(`The picture ${name} needs either a text that says what it shows, as "alt", or "decorative: true".`);
  if (!(width > 0 && height > 0)) throw new Error(`The picture ${name} needs its width and height in pixels.`);
  // "loading" stands first: a script that writes the element would otherwise ask for the picture before it says to wait.
  return { loading: eager ? "eager" : "lazy", src, alt: alt ?? "", width, height } as const;
}

/**
 * The note for a picture that the page does not have yet, or nothing where a Figure has an image or content. One that has none of
 * the three stops the build, too: it would be an empty box. Without an id nobody could find what is missing, and without a text the
 * note would be empty.
 */
export function missingPicture({ image, missing, caption }: Pick<FigureProps, "image" | "missing" | "caption">, hasContent: boolean) {
  if (image || (hasContent && !missing)) return undefined;
  if (!missing) throw new Error(`The Figure with the caption "${caption ?? ""}" has no picture. Give it one as "image" or as its content, or keep its place with "missing".`);
  const { id, text } = missing;
  if (!id?.trim() || !text?.trim()) throw new Error(`The missing picture "${id ?? ""}" needs an id and a text that says what has to be shown.`);
  return { id, text };
}
