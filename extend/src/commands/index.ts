// One set of functions for whoever works with a factory: the command line, the app and
// the interface for outside agents. `ways` says which operation of api/operations each
// one does, so that nobody has to write one a second time or leaves one out.

export * from "./add"
export { type Agree, asksOf, cardDigest, CommandFault, type Done, type Said, seen } from "./common"
export * from "./connect"
export * from "./grow"
export * from "./settings"
export * as forms from "./forms"
export { type AddWords as KeyWords, keyAdd, keyChange, keyCheck, keyList, keyPrepare, keyRemove, keyReplace, keySet, keyUsed, type Read } from "../../../vault/src/commands"

/** Operation of api/operations/ to the function for it. */
export const ways = {
  "connectors.find": "connectFind", "connectors.look": "connectLook", "connectors.add": "connectAdd", "connectors.list": "connectList", "connectors.test": "connectTest", "connectors.allow": "connectAllow", "connectors.change": "connectSwitch", "connectors.calls": "connectCalls", "connectors.remove": "connectRemove", "connectors.get": "connectGet",
  "plugins.find": "pluginFind", "plugins.look": "pluginLook", "plugins.install": "pluginAdd", "plugins.list": "pluginList", "plugins.update": "pluginUpdate", "plugins.remove": "pluginRemove", "plugins.switch": "pluginSwitch",
  "wishes.list": "growList", "wishes.add": "growAdd", "wishes.build": "growBuild", "wishes.settle": "growSettle", "wishes.undo": "growUndo", "wishes.usage": "growUsage",
  "secrets.list": "keyList", "secrets.used": "keyUsed", "secrets.prepare": "keyPrepare", "secrets.set": "keySet", "secrets.change": "keyChange", "secrets.sign_in": "connectSignIn", "secrets.test": "keyCheck", "secrets.remove": "keyRemove",
  "settings.list": "settingsList", "settings.get": "settingsGet", "settings.set": "settingsSet", "settings.reset": "settingsSet", "settings.check": "settingsCheck",
} as const

/** Operations of the same groups that nothing here does yet, and why. There is none now. */
export const missingWays: Record<string, string> = {}
