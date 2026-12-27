import { type Ref, useImperativeHandle, useLayoutEffect, useRef } from "react";
import { type Control, showFirstValue } from "../design/field.ts";

/** React takes the first value of a field for one that a visitor has typed, and shows no later one. With this ref the field does. */
export function useFirstValue<Element extends Control>(ref: Ref<Element> | undefined): Ref<Element> {
  const own = useRef<Element>(null);
  const before = useRef<string | boolean>(undefined);
  useImperativeHandle(ref, () => own.current as Element);
  useLayoutEffect(() => {
    if (own.current) before.current = showFirstValue(own.current, before.current);
  });
  return own;
}
