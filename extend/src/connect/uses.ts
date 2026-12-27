// Every rule for the vault that follows from an approved factory: which key, for
// whom, and to which hosts. Nothing else gives a key away.

import type { ResolvedConnector, ResolvedFactory, Use } from "../../contract"

/** The connectors in it are what the resolver makes of `mcpServers`. Until it does, there are none. */
export function uses(factory: ResolvedFactory): Use[] {
  const connectors = (factory as { connectors?: ResolvedConnector[] }).connectors ?? []
  return [
    ...connectors.flatMap(({ name, key, hosts, tools, pin }): Use[] => {
      const roles = [...new Set(Object.values(tools).flatMap(tool => tool.roles))].sort()
      return key && pin && roles.length ? [{ secret: key.secret, by: { kind: "connector", name }, how: key.how, hosts, put: key.put, roles, as: key.as }] : []
    }),
    // A model program talks to its provider itself, so it has the key.
    ...Object.entries(factory.providers).flatMap(([name, { key, url }]): Use[] => (key ? [{ secret: key, by: { kind: "provider", name }, how: "handed", hosts: url ? [new URL(url).hostname] : [], put: null, roles: null, as: "factory" }] : [])),
    // The product under test gets test values, by name.
    ...factory.projects.flatMap(({ id, profile: { recipe } }): Use[] => recipe.secrets.map(secret => ({ secret, by: { kind: "computer", project: id }, how: "handed", hosts: recipe.allowHosts, put: null, roles: null, as: "factory" }))),
  ]
}
