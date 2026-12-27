import { SiteDocument } from "../../layouts/site-document.tsx";
import { defaultLocale } from "../../locales.ts";

export const metadata = { title: "x" };

export default function Layout({ children }) {
  return <SiteDocument locale={defaultLocale}>{children}</SiteDocument>;
}
