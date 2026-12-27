import { type Ref, useImperativeHandle, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { type Control, showFirstValue } from "../design/field.ts";

const never = () => () => {};
/** The text in a field of the page as the server sent it, before React takes the page over; undefined for a field made later. */
function useTextBefore(id: string): string | undefined {
  const takesOver = useSyncExternalStore(never, () => false, () => true);
  const [before] = useState(() => {
    // Neither on the server.
    if (!takesOver || typeof document === "undefined") return undefined;
    const control = document.getElementById(id);
    return control instanceof HTMLTextAreaElement ? control.value : undefined;
  });
  return before;
}

/**
 * React takes the first value of a field for one that a visitor has typed, and shows no later one. With this ref the field does.
 * And React writes the first value into a <textarea> once more when it takes the page over: what stood there comes back.
 */
export function useFirstValue<Element extends Control>(id: string, ref: Ref<Element> | undefined): Ref<Element> {
  const own = useRef<Element>(null);
  const shown = useRef<string | boolean>(undefined);
  const typed = useTextBefore(id);
  useImperativeHandle(ref, () => own.current as Element, []);
  useLayoutEffect(() => {
    if (own.current && typed !== undefined) own.current.value = typed;
  }, [typed]);
  useLayoutEffect(() => {
    if (own.current) shown.current = showFirstValue(own.current, shown.current);
  });
  return own;
}
