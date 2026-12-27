import { useRead } from "../calls"
import type { Actor } from "../goal/Who"

/** Whoever sits here, as the record names people. Null while the factory has not said so. */
export function useMe(): Actor | null {
  const me = useRead("me.get", {}).data?.person
  return me ? { kind: "person", id: me.id, name: me.name } : null
}
