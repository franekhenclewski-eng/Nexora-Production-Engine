import type { Metadata } from "next";
import { Content } from "../blocks/content.tsx";
import { metadataOf } from "../layouts/metadata.ts";
import { SiteDocument } from "../layouts/site-document.tsx";
import { structure } from "../structure/pages.ts";
import { notFoundView } from "../structure/view.ts";

const view = notFoundView(structure, null);

export const metadata: Metadata = metadataOf(view);

/**
 * Answers every address that no page has; on a site with a server only one with a dot, such as that of a missing file. It does not
 * know the address, and so not its language. No layout stands above it, so it brings its own document.
 */
export default function NotFound() {
  return (
    <SiteDocument view={view}>
      <Content view={view} />
    </SiteDocument>
  );
}
