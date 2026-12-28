import { Breadcrumbs } from "../components/breadcrumbs.tsx";
import { Cluster } from "../components/cluster.tsx";
import { Heading } from "../components/heading.tsx";
import { Link } from "../components/link.tsx";
import { Notice } from "../components/notice.tsx";
import { Section } from "../components/section.tsx";
import { Stack } from "../components/stack.tsx";
import { Text } from "../components/text.tsx";
import type { ClosedView, NotFoundView, PageView, View } from "../structure/view.ts";

/** What stands between the header and the footer of a page, one section for each of its blocks. */
export function Content({ view }: { view: View }) {
  return view.type === "page" ? <Page {...view} /> : <Message {...view} />;
}

function Page({ trail, heading, below, blocks, wordsLang, wordsDir }: PageView) {
  return (
    <>
      <Section>
        <Stack>
          {trail && <Breadcrumbs {...trail} />}
          <Heading level={1} lang={heading.lang}><bdi>{heading.text}</bdi></Heading>
          {below.length > 0 && (
            <Stack as="ul" gap="tight">
              {below.map(({ href, label, current }) => (
                <li key={href}><Link href={href} lang={label.lang} aria-current={current}><bdi>{label.text}</bdi></Link></li>
              ))}
            </Stack>
          )}
        </Stack>
      </Section>
      {blocks.map(({ id, title, state, notice, form, needs }) => (
        <Section key={id} id={id} data-needs={needs}>
          <Stack>
            {title && <Heading level={2} lang={title.lang}><bdi>{title.text}</bdi></Heading>}
            <Notice data-unfinished={state} data-form={form}><p lang={wordsLang} dir={wordsDir}>{notice}</p></Notice>
          </Stack>
        </Section>
      ))}
    </>
  );
}

/** The page for an unknown address, or in place of one that is closed. */
function Message({ parts }: NotFoundView | ClosedView) {
  return parts.map(({ lang, dir, title, text, starts }, index) => (
    <Section key={lang} lang={lang} dir={dir}>
      <Stack>
        <Heading level={index === 0 ? 1 : 2}>{title}</Heading>
        <Text>{text}</Text>
        {starts.length > 0 && (
          <Cluster as="ul">
            {starts.map((start) => (
              <li key={start.locale}><Link href={start.href} hrefLang={start.locale} lang={start.lang} dir={start.dir}>{start.label}</Link></li>
            ))}
          </Cluster>
        )}
      </Stack>
    </Section>
  ));
}
