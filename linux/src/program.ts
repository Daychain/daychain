// The one program of a server: that of cli/, with the bridge, the administrator's commands and what these start again as processes of their own.
// Each part is loaded only when it is asked for, because the bridge starts at every connection.

import { FACTORY_NAME, places } from "./contract"

const [word = "", ...args] = process.argv.slice(2)

switch (word) {
  case "bridge": {
    const { bridge } = await import("./bridge")
    process.exitCode = await bridge(args)
    break
  }
  case "server:settle": {
    const { exchangeOn, settleCommand } = await import("./update"), { machine } = await import("./commands/machine")
    const [option, short = ""] = args
    if (option !== "--factory" || !FACTORY_NAME.test(short)) { console.error("The server starts this by itself. It takes --factory and the short name of a factory."); process.exitCode = 2 }
    else process.exitCode = await settleCommand(exchangeOn(machine(), places(short)))
    break
  }
  case "server:data": {
    const { work } = await import("./backup/work")
    process.exitCode = await work(args)
    break
  }
  case "server:asked": {
    const { exchangeOn } = await import("./update"), { machine } = await import("./commands/machine"), { askedCommand } = await import("./asked/command"), { RELEASE_KEY } = await import("./program/release-key")
    const [option, short = ""] = args, server = machine()
    if (option !== "--factory" || !FACTORY_NAME.test(short)) { console.error("The server starts this by itself. It takes --factory and the short name of a factory."); process.exitCode = 2 }
    else process.exitCode = await askedCommand({ ...exchangeOn(server, places(short)), server, key: RELEASE_KEY, say: text => console.log(text) })
    break
  }
  case "server:asks": {
    const { side } = await import("./asked/side")
    process.exitCode = await side(args)
    break
  }
  case "inside": {
    const { inside } = await import("./program/inside")
    process.exitCode = await inside(args)
    break
  }
  // The service, its engines and every command are the same as on any other computer. An administrator has nine more.
  default: await (await import("../../cli/src/program")).program(async () => (await import("./commands")).commands)
}
