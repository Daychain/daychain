import { useEffect, useState } from "react"
import { call, type Calls, type Info, type Rules, type Why } from "../../../shell/ui/calls"
import { printed } from "../keys"
import { native, saveAs } from "../native"
import { look } from "../native-link"
import { useStore } from "../store"
import { say } from "../ui"

const KINDS: { kind: Why; name: string; does: string }[] = [
  { kind: "needs_you", name: "Something needs you", does: "A question that only you can answer, or something that waits for your yes." },
  { kind: "finished", name: "Something is finished", does: "A goal is done, or something went live." },
  { kind: "stuck", name: "Something is stuck", does: "Something does not work until you do something about it." },
  { kind: "answered", name: "Somebody answered you", does: "You asked, and left before the answer came. This does not wait for the 20 minutes." },
]
const KEYS = ["ctrl+alt+d", "ctrl+alt+space", "mod+alt+d"]
const shown = (key: string) => printed(key.split("+").map((part) => part[0]!.toUpperCase() + part.slice(1)).join("+"), true)

function Switch({ name, does, on, off, change }: { name: string; does: string; on: boolean; off?: boolean; change: (on: boolean) => void }) {
  return (
    <label className="setting">
      <span className="setting-words">
        <span>{name}</span>
        <span className="settings-meta">{does}</span>
      </span>
      <input type="checkbox" className="check" checked={on} disabled={off} onChange={(event) => change(event.target.checked)} />
    </label>
  )
}

const run = async <T,>(what: Promise<T>): Promise<T | null> => {
  try {
    return await what
  } catch (why) {
    say(why instanceof Error ? why.message : "The app did not do this.")
    return null
  }
}

/** When this Mac calls you: which of the four kinds, at which hours, and whether macOS lets it. The same in every window. */
function Calling({ rules }: { rules: Rules }) {
  const [allowed, setAllowed] = useState<Calls["notice_permission"]["answer"] | null>(null)
  useEffect(() => {
    // A person can change it in the settings of macOS meanwhile.
    const ask = () => void call("notice_permission", { ask: false }).then(setAllowed, () => setAllowed("none"))
    ask()
    window.addEventListener("focus", ask)
    return () => window.removeEventListener("focus", ask)
  }, [])
  const change = async (next: Rules) => {
    await run(call("notice_rules", next))
    await look()
  }
  const without = (kind: Why) => rules.off.filter((each) => each.kind !== kind || each.factory !== null)
  const { quiet } = rules
  return (
    <>
      <p className="settings-meta">
        {allowed === "allowed"
          ? "This Mac calls you while the app is not in front, at most once in 20 minutes."
          : allowed === "refused"
            ? "macOS does not let the app call you."
            : allowed === "none"
              ? "Started like this the app has no messages of macOS."
              : allowed === "not_asked"
                ? "This Mac does not call you yet. Until you let it, only the number on the icon in the Dock shows what waits for you."
                : null}
      </p>
      {allowed === "not_asked" ? (
        <button type="button" className="button" onClick={() => void run(call("notice_permission", { ask: true })).then((answer) => answer && setAllowed(answer))}>
          Let this Mac call me
        </button>
      ) : allowed === "refused" || allowed === "allowed" ? (
        <button type="button" className="button" onClick={() => void run(call("settings_open", { at: "notices" }))}>
          Open the settings of macOS
        </button>
      ) : null}
      {KINDS.map(({ kind, name, does }) => (
        <Switch key={kind} name={name} does={does} on={!rules.off.some((each) => each.kind === kind && each.factory === null)} change={(on) => void change({ ...rules, off: on ? without(kind) : [...without(kind), { factory: null, kind }] })} />
      ))}
      <Switch name="With a sound" does="The sound that macOS has for messages." on={rules.sound} change={(sound) => void change({ ...rules, sound })} />
      <Switch name="Quiet hours" does="Nothing is shown in between. At the end comes one message about all of it." on={!!quiet} change={(on) => void change({ ...rules, quiet: on ? { from: "22:00", to: "07:30" } : null })} />
      {quiet ? (
        <div className="setting">
          {(["from", "to"] as const).map((end) => (
            <label key={end} className="gate-field">
              <span className="gate-label">{end === "from" ? "From" : "Until"}</span>
              <input className="field" type="time" value={quiet[end]} onChange={(event) => event.target.value && void change({ ...rules, quiet: { ...quiet, [end]: event.target.value } })} />
            </label>
          ))}
        </div>
      ) : null}
    </>
  )
}

/** What can be said about a problem. It is shown whole before it goes anywhere, and it goes nowhere by itself. */
function Problem() {
  const [facts, setFacts] = useState("")
  if (!facts) {
    return (
      <div className="setting">
        <span className="setting-words">
          <span>Something went wrong?</span>
          <span className="settings-meta">What the app wrote down about itself. Nothing of your projects is in it, and nothing is sent.</span>
        </span>
        <button
          type="button"
          className="button"
          onClick={() =>
            void run(call("problem_facts", {})).then((all) => all && setFacts([`Daychain ${all.version}, ${all.system}, ${all.processor}`, "", ...all.lines].join("\n")))
          }
        >
          Show it
        </button>
      </div>
    )
  }
  return (
    <div className="device-box" role="group" aria-label="What the app wrote down">
      <textarea className="field mono" readOnly rows={10} aria-label="What the app wrote down" value={facts} />
      <div className="device-actions">
        <button type="button" className="button" onClick={() => void run(saveAs("Daychain problem.txt", facts)).then((name) => name && say(`Kept as ${name}`))}>
          Keep it as a file
        </button>
        <button type="button" className="button button-ghost" onClick={() => setFacts("")}>
          Close
        </button>
      </div>
    </div>
  )
}

function Updates() {
  const [says, setSays] = useState("")
  return (
    <div className="setting">
      <span className="setting-words">
        <span>New versions</span>
        <span className="settings-meta" role="status">
          {says || "Asks only when you press."}
        </span>
      </span>
      <button type="button" className="button" onClick={() => void run(call("update_check", {})).then((all) => all && setSays(all.state === "newer" ? `Version ${all.version} is there. ${all.notes}` : all.state === "newest" ? "You have the newest one." : "There is no address for new versions yet."))}>
        Look for one
      </button>
    </div>
  )
}

function About({ info }: { info: Info }) {
  const { choices } = info
  const set = (choice: Calls["choice_set"]["form"]) => void run(call("choice_set", choice)).then(() => look())
  return (
    <>
      <h4 className="settings-label">When it calls you</h4>
      <Calling rules={info.notices} />
      <h4 className="settings-label">The app</h4>
      {choices.login === "none" ? null : <Switch name="Start when I sign in" does={choices.login === "to_allow" ? "macOS wants to hear it in its own settings first." : "Without a window. The sign in the menu bar is there."} on={choices.login !== "off"} change={(to) => set({ name: "login", to })} />}
      {choices.login === "to_allow" ? (
        <button type="button" className="button" onClick={() => void run(call("settings_open", { at: "login" }))}>
          Open the settings of macOS
        </button>
      ) : null}
      <Switch name="A sign in the menu bar" does="What waits for you as a number, and how each factory is." on={choices.menu_bar} change={(to) => set({ name: "menu_bar", to })} />
      <div className="setting">
        <span className="setting-words">
          <span id="mac-key">One key from every program</span>
          <span className="settings-meta">Shows the app, and hides it again.</span>
        </span>
        <div className="segmented" role="radiogroup" aria-labelledby="mac-key">
          {[null, ...KEYS, ...(choices.key && !KEYS.includes(choices.key) ? [choices.key] : [])].map((key) => (
            <button key={key ?? "none"} type="button" role="radio" aria-checked={choices.key === key} className="segment" onClick={() => set({ name: "key", to: key })}>
              {key ? shown(key) : "None"}
            </button>
          ))}
        </div>
      </div>
      {info.updates ? <Updates /> : null}
      <Problem />
      <p className="settings-meta">
        Daychain {info.version}, {info.system}
      </p>
    </>
  )
}

/** What only the app on a Mac has. A browser never shows this page. */
export default function MacSettings() {
  const info = useStore(native, (state) => state.info)
  useEffect(() => void look(), [])
  return info ? <About info={info} /> : null
}
