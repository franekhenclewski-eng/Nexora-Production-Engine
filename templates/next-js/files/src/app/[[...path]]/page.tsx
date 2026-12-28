import { Content } from "../../blocks/content.tsx";
import { viewAt } from "./view.ts";

export default async function Page({ params }: PageProps<"/[[...path]]">) {
  return <Content view={await viewAt(params)} />;
}
