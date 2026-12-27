import { rows } from "../design/classes.ts";
import type { RowsProps } from "../design/props.ts";
import type { Native } from "./native.ts";

export function Rows({ items, ...rest }: Native<"dl", RowsProps>) {
  if (items.length === 0) return null;
  return (
    <dl {...rest} className={rows.root}>
      {items.map(({ label, value, note }, index) => (
        // Not the label: two rows may have the same one.
        <div key={index} className={rows.row}>
          <dt className={rows.label}>{label}</dt>
          <dd>{value}</dd>
          {note && <dd className={rows.note}>{note}</dd>}
        </div>
      ))}
    </dl>
  );
}
