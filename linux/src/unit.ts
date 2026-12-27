// The service files, inside the program, and where systemd looks for them. They are the same for every factory on a server.

import askedPath from "../unit/daychain-asked@.path" with { type: "text" }
import asked from "../unit/daychain-asked@.service" with { type: "text" }
import settle from "../unit/daychain-settle@.service" with { type: "text" }
import service from "../unit/daychaind@.service" with { type: "text" }
import vaultKey from "../unit/vault-key.conf" with { type: "text" }

export const serviceFiles = [
  { path: "/etc/systemd/system/daychaind@.service", text: service },
  { path: "/etc/systemd/system/daychain-settle@.service", text: settle },
  { path: "/etc/systemd/system/daychain-asked@.path", text: askedPath },
  { path: "/etc/systemd/system/daychain-asked@.service", text: asked },
] as const

/** What starts with the machine for one factory. The first one brings `looksFor` along. */
export const startsWithMachine = (short: string): string[] => [`daychaind@${short}.service`, `daychain-settle@${short}.service`]
/** Sees that the factory asks its server for something. */
export const looksFor = (short: string): string => `daychain-asked@${short}.path`

/** Only for a factory whose setup made the key that it names: without that key the service would not start. So it is no part of the service file. */
export const keyDropIn: string = vaultKey
