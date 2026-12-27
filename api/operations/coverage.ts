// What there is in Daychain without an operation, each with its reason. api/test/coverage.test.ts compares the routes of the service, the
// calls of the app, the commands, and the reading and actions of the engine's socket with the catalogue and with this list.

import type { Today } from "./define"

export const apart: Partial<Record<Today, string>> = {
  "cli guide": "It prints a text that comes with the program. No factory is asked.",
  "cli licences": "It prints the licences of what is in the program, which come inside it. No factory is asked.",
  "cli completion": "It prints a text for the shell. No factory is asked.",
  "cli path:add": "It puts a link to the program on this computer into the path. No factory has to do with it.",
  "cli path:remove": "It takes that link back.",
  "engine names.set": "The service hands the engine the names that it gave out. Nobody asks for that.",
}
