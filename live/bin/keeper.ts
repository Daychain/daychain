#!/usr/bin/env bun
// The keeper. systemd starts it, see docs/live.md, section 9.
//   keeper.ts --home /var/lib/daychain-live --run /run/daychain-live --front-admin /run/daychain-front/admin.sock --factory acme
//   keeper.ts line --door /run/daychain-live/doors/acme/door.sock

import { keeperProgram } from "../src/keeper/program"

await keeperProgram(process.argv.slice(2))
