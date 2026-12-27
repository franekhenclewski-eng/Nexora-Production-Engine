import { type Ref, useImperativeHandle, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { type Control, showFirstValue } from "../design/field.ts";

const never = () => () => {};
/** What a visitor typed before the code of the page arrived. */
const typedEarly = new WeakMap<object, string>();
/**
 * React can come to a page more than once: a field that it has written its first value into is left out, and so is one without a
 * first value, which React leaves alone.
 */
function noteTyped(): void {
  if (typeof document === "undefined") return;
  for (const area of document.querySelectorAll("textarea")) if (![area.value, ""].includes(area.defaultValue)) typedEarly.set(area, area.value);
}

/**
 * React takes the first value of a field for one that a visitor has typed, and shows no later one. With this ref the field does.
 * And React writes the first value into a <textarea> once more when it takes the page over: what stood there comes back.
 */
export function useFirstValue<Element extends Control>(ref: Ref<Element> | undefined): Ref<Element> {
  const own = useRef<Element>(null);
  const shown = useRef<string | boolean>(undefined);
  const isNew = useRef(true);
  const takesOver = useSyncExternalStore(never, () => false, () => true);
  // While React renders, because it writes before any effect runs.
  useState(() => takesOver && noteTyped());
  useImperativeHandle(ref, () => own.current as Element, []);
  useLayoutEffect(() => {
    const typed = own.current && typedEarly.get(own.current);
    // An effect also runs again when a <Suspense> or <Activity> around the field shows it again.
    if (own.current && isNew.current && typeof typed === "string") own.current.value = typed;
    isNew.current = false;
  }, []);
  useLayoutEffect(() => {
    if (own.current) shown.current = showFirstValue(own.current, shown.current);
  });
  return own;
}
