// The key that a service needs: whether it is in the vault, and the way to put it in.

import { useFactory } from "../here"
import { goPage } from "../rooms"
import { useAround } from "../settings/around"
import { Button } from "../ui/Button"
import { StateMark } from "../ui/StateMark"
import { putting, secret as opened } from "./asked"
import { IS, titleOf, type Secret } from "./secrets"
import { useAll } from "./use"
import { useMayPut } from "./PutKey"

type KeyNow = { name: string; /** Null: nobody has put it in. */ entry: Secret | null; is: "ready" | "missing" | "wrong" | "unknown" }

/** Somebody has to put one in. A locked vault is another matter, and is said there. */
export const isStuck = ({ is, entry }: KeyNow): boolean => (is === "missing" || is === "wrong") && entry?.state !== "closed"

/** How the keys of these names are. "unknown" while the vault could not be asked, so that nothing is claimed about them. */
export function useKeys(names: readonly string[]): KeyNow[] {
  const { project } = useAround()
  const { list } = useAll("secrets.list", project ? { project: project.id } : {}, project?.id)
  return names.map((name) => {
    if (!list.data) return { name, entry: null, is: "unknown" }
    const all = list.data.items.filter((each) => each.name === name)
    // One of the factory and one of the whole computer can have the same name. The one that can be used counts.
    const entry = all.find(({ state }) => state === "ready") ?? all.find(({ state }) => state !== "missing") ?? all[0] ?? null
    return { name, entry, is: !entry || entry.state === "missing" ? "missing" : entry.state === "ready" ? "ready" : "wrong" }
  })
}

type Props = { of: KeyNow; /** What it is for: the name of the service. */ title: string; hosts: readonly string[]; steps?: string }

export function KeyFor({ of: { name, entry, is }, title, hosts }: Props) {
  const factory = useFactory()
  const mayPut = useMayPut()
  if (is === "unknown") return <>With a key out of the vault. Agents never see it.</>
  const to = entry?.hosts?.length ? entry.hosts : hosts
  const kind = entry?.kind === "password" || entry?.kind === "client" ? entry.kind : "key"
  const put = (): void => putting.set({ do: is === "missing" ? "add" : "replace", name, about: entry ? titleOf(entry) : title, hosts: to, kind, fixed: true })
  return (
    <span className="connect-key">
      <StateMark of={is === "ready" ? "done" : entry ? IS[entry.state].mark : "stuck"} quiet />
      <span>
        {is === "ready" ? "It is in the vault. Agents never see it." : entry && is === "wrong" ? `${IS[entry.state].says}.` : "It needs a key, and nobody has put one in yet."}{" "}
        {is === "ready" ? (
          <Button
            kind="link"
            onPress={() => {
              goPage(factory, "vault")
              opened.set(entry!.id)
            }}
          >
            Look at the key
          </Button>
        ) : mayPut && entry?.state !== "closed" && entry?.kind !== "sign_in" ? (
          <Button kind="link" onPress={put}>
            {is === "missing" ? "Put the key in…" : "Put in a new one…"}
          </Button>
        ) : mayPut ? null : (
          "An owner of the factory can do that."
        )}
      </span>
    </span>
  )
}
