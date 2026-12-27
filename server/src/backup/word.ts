// The recovery word: what opens the keys of a copy on another machine. The vault's own key is in no copy. With a word that an owner has made it is, but
// locked, so whoever finds a copy still cannot read a key, and an owner who has lost the machine can. The word is shown once and kept nowhere.

import { renameSync, statSync, utimesSync } from "node:fs"
import { join } from "node:path"
import type { Handlers } from "../../../api/contract"
import { isOf, lock, lockedIn, newWord, unlock, WORD_FILE } from "../../../linux/src/backup/word"
import type { KeyPlace } from "../../../vault/contract"
import { bytesOf, open, seal, writeWhole } from "../../../vault/src/sealed"
import type { ServiceLog } from "../log"
import { no } from "../no"

type Options = { folder: string; key(): KeyPlace; log: ServiceLog; keysChanged(): Promise<void> }
type Here = Pick<Options, "folder" | "key">

/** none: there is no vault. closed: the key that is here does not open it, as after a copy of another computer was put back. unknown: what keeps the key does not answer. */
export type Keys = "none" | "open" | "closed" | "unknown"
export const CLOSED = "The keys in it are closed on this computer. The recovery word opens them: daychain backups:open-keys. Whoever has no word puts each key in again."
/** Can be asked often: the key is only read again when the vault is another file than before. */
export function keysHere({ folder, key }: Here): () => Promise<Keys> {
  const file = join(folder, "vault.sealed"), mark = (): string => { const is = statSync(file, { throwIfNoEntry: false }); return is ? `${is.ino} ${is.size} ${is.mtimeMs}` : "" }
  let seen = "", last: Keys = "none"
  return async () => {
    const now = mark()
    if (now === seen) return last
    const vault = bytesOf(file)
    try { const mine = vault && await key().read(); last = !vault ? "none" : mine && open(vault, mine) ? "open" : "closed" } catch { return "unknown" }
    seen = now
    return last
  }
}
/**
 * Before a copy: a word that was made for an earlier key of the vault opens nothing in it any more, and the copy would promise that it does. So it goes
 * out of the way. As long as the vault itself does not open here, the word may be the only thing that ever will, and stays.
 */
export async function fitWord({ folder, key, log }: Here & Pick<Options, "log">): Promise<void> {
  const file = join(folder, WORD_FILE)
  try {
    const locked = lockedIn(file), vault = locked && bytesOf(join(folder, "vault.sealed")), now = vault && await key().read()
    if (!locked || !vault || !now || isOf(locked, now) || !open(vault, now)) return
  } catch (error) { return log.add("warning", "copies", `Whether the recovery word still opens the keys could not be seen: ${(error as Error).message}`) }
  renameSync(file, `${file}.before-${Date.now()}`)
  log.add("warning", "copies", "The recovery word was made for keys that were locked in another way, so it opens none of the new copies. An owner makes a new one with: daychain backups:set-word")
}

export function wordHandlers({ folder, key, log, keysChanged }: Options): Handlers {
  const file = join(folder, WORD_FILE), sealed = join(folder, "vault.sealed")
  return {
    "backups.set_word": {
      async run() {
        const now = await key().read() ?? no("not-now", "There is no vault yet, so there are no keys to open. Store a key first.")
        const word = newWord()
        writeWhole(file, Buffer.from(lock(now, word)))
        log.add("info", "copies", "An owner had a new recovery word made. Copies from now on can be opened with it on another computer.")
        return { word, says: "Write it on paper, or keep it in a password manager, and not only on this computer. It is shown only now. It opens the copies that are made from now on. Older copies keep the word they were made with." }
      },
    },
    "backups.open_keys": {
      async run({ word }) {
        const locked = lockedIn(file) ?? no("not-found", "There is nothing here that a recovery word opens. No word was made before this copy.")
        const vault = bytesOf(sealed) ?? no("not-found", "There is no vault here, so there is nothing to open.")
        const place = key(), now = await place.read()
        if (now && isOf(locked, now)) return no("settled", "The keys are open already.")
        const right = unlock(locked, word) ?? no("wrong", "That is not the word that belongs to this copy. It has six groups of four letters and digits.", { at: "word" })
        // Before it takes the place of another key it has to open what lies here.
        const content = open(vault, right) ?? no("refused", "The word is right, but the keys here were locked with another key since. The word made later opens them, if there is one.")
        // A key that systemd gives stays. What is in the vault is locked with that one instead, and the word with it, so it opens later copies too.
        if (place.kind === "systemd" && now) {
          writeWhole(sealed, seal(content, now))
          writeWhole(file, Buffer.from(lock(now, word)))
        } else {
          try { await place.write(right, now ?? undefined) } catch (error) { return no("refused", (error as Error).message) }
          // The vault looks at its key again when its file is a newer one.
          utimesSync(sealed, new Date(), new Date())
        }
        await keysChanged()
        log.add("info", "copies", "The keys of the copy were opened with the recovery word.")
        return { open: true }
      },
    },
  }
}
