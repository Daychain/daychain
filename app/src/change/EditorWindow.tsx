import { useState } from "react"
import { usePick } from "../remember"
import { Button } from "../ui/Button"
import { Choices } from "../ui/Choices"
import { Field } from "../ui/Field"
import { Window } from "../ui/Window"
import { SAY } from "../words"
import { EDITORS, isDesk, isFolder, type Desk, type Editor } from "./editor"

/** Which editor this person uses, and where this project lies on this computer. Kept on this device. */
export const useEditor = (project: string) => usePick<Desk | null>(`${project}/editor`, null, isDesk)

/** Asked once for each project, the first time that a file is opened. */
export function EditorWindow({ open, desk, onClose, onDone }: { open: boolean; desk: Desk | null; onClose: () => void; onDone: (desk: Desk) => void }) {
  const [editor, setEditor] = useState<Editor>(desk?.editor ?? "vscode")
  const [folder, setFolder] = useState(desk?.folder ?? "")
  const [tried, setTried] = useState(false)
  const done = () => {
    setTried(true)
    if (isFolder(folder)) onDone({ editor, folder: folder.trim() })
  }
  return (
    <Window
      open={open}
      onClose={onClose}
      title="Open files in your editor"
      foot={
        <div className="buttons">
          <Button kind="main" onPress={done}>
            Open it there
          </Button>
          <Button kind="bare" onPress={onClose}>
            {SAY.neverMind}
          </Button>
        </div>
      }
    >
      <div className="review-editor">
        <Choices label="Your editor" of={(Object.keys(EDITORS) as Editor[]).map((id) => ({ id, title: EDITORS[id].name }))} value={editor} onChoose={(id) => setEditor(id as Editor)} />
        <Field
          label="Where the project is on this computer"
          value={folder}
          onChange={setFolder}
          example="/Users/anna/shop"
          onEnter={done}
          says="The folder with your own copy of the project. Only this device keeps it. You can change it under “More”."
          wrong={tried && !isFolder(folder) ? "Write the whole path, from the top of the disk: it begins with “/”, or with a letter and a colon on Windows." : undefined}
        />
      </div>
    </Window>
  )
}
