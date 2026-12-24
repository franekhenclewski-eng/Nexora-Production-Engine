import { readFileSync } from "node:fs";
import styles from "../../planted/module.module.css";

const color = "red";

export default function Page() {
  const markup = ["good", "mistakes"].map((name) => readFileSync(`src/planted/${name}.html`, "utf8")).join("");
  return (
    <>
      <div dangerouslySetInnerHTML={{ __html: markup }} />
      <i className={styles.planted} />
      <i className="scoped" />
      <i className={`text-${color}-500`} />
      <i style={{ marginTop: 24 }} />
      <style>{".scoped { padding-top: 25px }"}</style>
    </>
  );
}
