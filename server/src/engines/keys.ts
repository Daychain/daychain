// The keys that one engine needs, looked up at the moment in which they are used. Which ones follows from the approved factory alone: those of the
// providers its models come from, and those the product needs to be tried out. The vault is asked first. What it does not have can still come from
// where it was kept until now: the folder that systemd gives to a service, or the environment of the service.

import { secretsIn } from "../../../engine/src/host"
import type { ResolvedFactory } from "../../../factory/src/contract"
import type { Asking, Refused, Use, User, Vault } from "../../../vault/contract"

export type Keys = {
  values: Record<string, string>
  /** What is asked for and not there, with a sentence that says why. */
  missing: { name: string; says: string }[]
}
export type KeyRing = { of(factory: { id: string; approved: ResolvedFactory }, project: string): Promise<Keys> }

/** Who needs what in this project. A provider that no model of the project uses is not in it. */
export function needed(factory: ResolvedFactory, project: string): { name: string; by: User }[] {
  const found = factory.projects.find(({ id }) => id === project)
  if (!found) return []
  const { profile } = found, used = new Set(Object.values(profile.roles).flat().flatMap(pick => (pick.provider ? [pick.provider] : [])))
  return [
    ...[...used].flatMap(name => { const key = profile.providers[name]?.key; return key ? [{ name: key, by: { kind: "provider" as const, name } }] : [] }),
    ...profile.recipe.secrets.map(name => ({ name, by: { kind: "computer" as const, project } })),
  ]
}

export function keyRing({ vault, env = process.env, hide }: { vault: () => Pick<Vault, "door"> | null; env?: Record<string, string | undefined>; hide(value: string): void }): KeyRing {
  const before = secretsIn(env)
  return {
    async of({ id, approved }, project) {
      const values: Record<string, string> = {}, missing: Keys["missing"] = [], safe = vault()
      for (const { name, by } of needed(approved, project)) {
        if (Object.hasOwn(values, name) || missing.some(item => item.name === name)) continue
        const asking: Asking = { factory: id, project, secret: name, by, role: null, task: null, attempt: null, person: null }
        let why = `Nobody has given ${name} yet.`, value: string | null = null
        if (safe) try { value = await safe.door.hand(asking) } catch (error) {
          const refused = error as Partial<Refused> & Error
          // Only what the vault does not have may come from somewhere else. What it refuses stays refused, also when nobody agreed to this use.
          if (refused.why === undefined) throw error
          if (refused.why !== "missing") { missing.push({ name, says: refused.says ?? refused.message }); continue }
          why = refused.says ?? why
        }
        value ??= before(name)
        if (value === null) { missing.push({ name, says: why }); continue }
        // From now on it is taken out of every line, whoever writes one.
        hide(value)
        values[name] = value
      }
      return { values, missing }
    },
  }
}

export type { Use }
