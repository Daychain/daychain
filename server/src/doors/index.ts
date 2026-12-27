// The two private sockets of a factory. The door is for the app and the bridge, and answers the same calls as the port, with stricter rules: only the
// protocol that the app and the factory agreed on, and only the name localhost. The other one is the administrator's, and exists on a server only.
//
// On a server both lie in /run/daychain/<name>, a folder that systemd makes at each start and takes away at the end. Its rights and those of the door let
// in the logins that belong to the factory. On a Mac the door lies in the state folder and is for this user alone.

import type { OpenDoors } from "../parts"
import { adminCalls } from "./admin"
import { openSocket, type Socket } from "./sockets"

export { identityHandlers, openIdentity } from "./identity"
export { openUploads } from "./uploads"

export const openDoors: OpenDoors = async o => {
  const { door, admin } = o.settings.now(), open: Socket[] = []
  const close = async (): Promise<void> => { for (const socket of open.splice(0)) await socket.close() }
  try {
    if (door !== null) {
      open.push(await openSocket(door, admin === null ? 0o600 : 0o660, (request, server) => o.fetch(request, { requestIP: () => null, timeout: (request, seconds) => server.timeout(request, seconds), door: true })))
      o.log.add("info", "door", `The door is open at ${door}.`)
    }
    if (admin !== null) open.push(await openSocket(admin, 0o600, adminCalls(o)))
  } catch (error) {
    await close()
    throw error
  }
  return { door, admin, close }
}
