import { SiteDocument } from "../../layouts/site-document.tsx";
import { structure } from "../../structure/pages.ts";
import { frameOf } from "../../structure/view.ts";

export const metadata = { title: "x" };

export default function Layout({ children }) {
  return <SiteDocument view={frameOf(structure, "/planted/", "x")}>{children}</SiteDocument>;
}
