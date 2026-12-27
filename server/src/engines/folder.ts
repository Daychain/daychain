// The name of the folder in which one engine keeps its record. A file of its own, because whoever makes a copy has to know whose record it is and needs
// nothing else of the engines: linux/src/backup/elsewhere.ts.

import { createHash } from "node:crypto"
import { basename, join } from "node:path"

/** The same folder that engine/bin/engine.ts takes by itself, so that whoever starts it by hand gets the same record and not a second one. */
export const engineFolder = (home: string, factory: string, project: string): string =>
  join(home, "engines", `${basename(project).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 24) || "project"}-${createHash("sha256").update(`${factory} ${project}`).digest("hex").slice(0, 8)}`)
