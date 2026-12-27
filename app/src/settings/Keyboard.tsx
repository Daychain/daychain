import { KeySettings } from "../shell/Keys"
import { PageHead } from "../ui/Page"

/** Every action with its keys, from the one list of actions. */
export function Keyboard() {
  return (
    <>
      <PageHead title="Keyboard" says="Everything has a name, and what you use often has a key. In a browser some keys belong to the browser." />
      <div className="set-keys">
        <KeySettings />
      </div>
    </>
  )
}
