# Projects to begin from

`daychain new <name>` puts one of these into a new folder, with a factory next to it. Each is small, works at once, and uses only what Node brings along, so nothing has to be installed.

| Starter | What it is | See it |
|---|---|---|
| `web` | One page, served by a small server | `npm start`, then http://localhost:3000 |
| `api` | Notes over HTTP, kept in a file | `npm start`, then `curl localhost:3000/notes` |
| `cli` | A to-do list for the terminal | `npm start -- add "Water the plants"` |

`<name>.runner.yaml` is the computer that the factory builds and tests the project in.
