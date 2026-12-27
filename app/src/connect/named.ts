// The names of the connections and projects, so that a line says "Linear" and not what the files call it.

import { useAround } from "../settings/around"
import { useAll } from "./use"

export function useNamed(): (id: string) => string | undefined {
  const { project, projects } = useAround()
  const { list } = useAll("connectors.list", project ? { project: project.id } : {}, project?.id)
  return (id) => list.data?.items.find((each) => each.id === id)?.name ?? projects.find((each) => each.id === id)?.name
}
