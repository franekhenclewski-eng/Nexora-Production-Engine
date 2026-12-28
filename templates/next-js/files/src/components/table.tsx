import { table } from "../design/classes.ts";
import type { TableProps } from "../design/props.ts";
import { tableParts } from "../design/table.ts";
import { Link } from "./link.tsx";
import type { Native } from "./native.ts";

export function Table({ caption, columns, rows, empty, ...rest }: Native<"div", TableProps>) {
  const parts = tableParts({ caption, columns, rows, empty });
  if (rows.length === 0) return null;
  return (
    // The keyboard can reach the box, because its content may have to be scrolled, and not every browser offers that by itself.
    <div {...rest} role="region" aria-label={caption} tabIndex={0} className={table.root[parts.size]}>
      <table className={table.grid}>
        <caption className={table.caption}>
          <span className={table.title}>{caption}</span>
        </caption>
        <thead>
          <tr>
            {/* No label is a key: two columns may have the same one, and so may two rows. */}
            {parts.columns.map(({ label, look }, index) => <th key={index} scope="col" className={table.head[look]}>{label}</th>)}
          </tr>
        </thead>
        <tbody>
          {parts.rows.map((cells, index) => (
            <tr key={index} className={table.row}>
              {cells.map(({ text, href, isEmpty, isName, look }, place) => {
                const Tag = isName ? "th" : "td";
                return (
                  <Tag key={place} scope={isName ? "row" : undefined} className={table[isName ? "name" : "cell"][look]}>
                    {isEmpty ? <span className={table.empty}>{text}</span> : href ? <Link href={href}>{text}</Link> : text}
                  </Tag>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
