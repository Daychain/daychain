// The keeper, but it ends itself the way a power cut would, at one exact point of
// an order: DIE_AT=copy:made. Only the tests on the server start this one.

import { keeperProgram } from "../../src/keeper/program"

const die = process.env.DIE_AT
await keeperProgram(process.argv.slice(2), point => { if (point === die) process.kill(process.pid, "SIGKILL") })
