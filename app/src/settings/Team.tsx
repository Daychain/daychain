import { Other } from "./Others"

/** Who is in the team and what each one is told. A name beside a title chooses whose. */
export const Team = () => <Other page="team" kind="colleagues" says="Who is in the team, and what each one is told." title="What can be changed" first={["name", "description", "manner", "workers/<worker>/names", "workers/<worker>/instructions"]} />
