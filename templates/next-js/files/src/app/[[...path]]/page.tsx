import { Heading } from "../../components/heading.tsx";
import { Section } from "../../components/section.tsx";
import { name } from "../../site.ts";

export default function StartPage() {
  return (
    <Section>
      <Heading level={1}><bdi>{name}</bdi></Heading>
    </Section>
  );
}
