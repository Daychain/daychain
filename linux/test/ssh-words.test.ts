import { expect, test } from "bun:test"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { sshCall } from "../src/contract"

/** What a person may have in their own settings, for reasons of their own. None of it may count for the app. */
const OWN = {
  StrictHostKeyChecking: "no", UserKnownHostsFile: "/tmp/mine", GlobalKnownHostsFile: "/tmp/theirs", KnownHostsCommand: "/bin/echo %H", NoHostAuthenticationForLocalhost: "yes", UpdateHostKeys: "yes", VerifyHostKeyDNS: "yes",
  BatchMode: "no", ForwardAgent: "yes", AddKeysToAgent: "yes", GSSAPIDelegateCredentials: "yes", ForwardX11: "yes", Tunnel: "yes", PermitLocalCommand: "yes", RemoteCommand: "echo mine", SessionType: "none",
  ControlMaster: "auto", ControlPath: "/tmp/shared", ForkAfterAuthentication: "yes", StdinNull: "yes", LogLevel: "QUIET", ServerAliveInterval: "0", LocalForward: "4999 localhost:5999",
}

test("ssh takes the app's words before anything that a person has in their own settings", () => {
  const folder = mkdtempSync(join(tmpdir(), "dx-ssh-")), known = join(folder, "Application Support", "50% servers"), config = join(folder, "config")
  try {
    writeFileSync(config, `Host *\n${Object.entries(OWN).map(([name, value]) => `  ${name} ${value}\n`).join("")}`)
    // -G prints what ssh would do and connects to nobody. With -F it reads no other settings.
    const ran = Bun.spawnSync(["/usr/bin/ssh", "-F", config, "-G", ...sshCall(known, { user: "anna", host: "127.0.0.1", port: 2222 }, "acme")])
    expect(ran.stderr.toString()).toBe("")
    const said = ran.stdout.toString().toLowerCase(), does = new Map(said.split("\n").map(line => [line.split(" ", 1)[0]!, line.slice(line.indexOf(" ") + 1)]))
    expect(Object.fromEntries(["stricthostkeychecking", "userknownhostsfile", "globalknownhostsfile", "nohostauthenticationforlocalhost", "updatehostkeys", "verifyhostkeydns", "batchmode", "forwardagent", "addkeystoagent", "forwardx11", "tunnel", "permitlocalcommand", "sessiontype", "controlmaster", "forkafterauthentication", "stdinnull", "loglevel", "clearallforwardings"].map(name => [name, does.get(name)]))).toEqual({
      stricthostkeychecking: "true", userknownhostsfile: known.toLowerCase(), globalknownhostsfile: "/dev/null", nohostauthenticationforlocalhost: "no", updatehostkeys: "false", verifyhostkeydns: "false", batchmode: "yes", forwardagent: "no", addkeystoagent: "false", forwardx11: "no", tunnel: "false",
      permitlocalcommand: "no", sessiontype: "default", controlmaster: "false", forkafterauthentication: "no", stdinnull: "no", loglevel: "error", clearallforwardings: "yes",
    })
    for (const gone of ["knownhostscommand", "remotecommand", "controlpath", "localforward"]) expect([gone, does.get(gone)]).toEqual([gone, undefined])
  } finally { rmSync(folder, { recursive: true, force: true }) }
})
