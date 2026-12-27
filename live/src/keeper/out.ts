// The one door out of a closed network, for the places that may reach something.
// It passes a connection on to an approved name on port 443 and never looks into
// it. Who asks is known from the network that the connection comes from.

import { createServer, type Server, type Socket } from "node:net"
import { type Network, serveOutgoing } from "../../../engine/src/computer/egress"
import type { PlaceId } from "../../contract"
import { indexOf, netOf, OUT_PORT } from "./net"

export function createOut(network?: Network) {
  const doors = new Map<PlaceId, { server: Server; net: number; hosts: Set<string>; open: Set<Socket> }>()
  return {
    async serve(place: PlaceId, net: number, hosts: string[]): Promise<void> {
      const known = doors.get(place)
      if (known?.net === net) { known.hosts.clear(); for (const host of hosts) known.hosts.add(host); return }
      if (!hosts.length) return
      const allowed = new Set(hosts), open = new Set<Socket>()
      const server = createServer(socket => {
        socket.on("error", () => {})
        // A product of another place can send something to this address too. It is not its door.
        if (indexOf(socket.remoteAddress ?? "") !== net) return void socket.destroy()
        open.add(socket)
        socket.on("close", () => open.delete(socket))
        void serveOutgoing(socket, allowed, network)
      })
      await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(OUT_PORT, netOf(net).gateway, resolve) })
      doors.set(place, { server, net, hosts: allowed, open })
    },
    end(place: PlaceId): void {
      const door = doors.get(place)
      door?.server.close()
      for (const socket of door?.open ?? []) socket.destroy()
      doors.delete(place)
    },
  }
}
