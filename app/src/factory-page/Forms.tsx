// The windows in which something new is written: a skill, a request to keep, and a new colleague. And the one in which the
// blanks of a request are filled in.

import { useStore } from "../store"
import { form, type Form } from "./asked"
import { Hire } from "./Hire"
import { KeepRequest, UseRequest } from "./RequestForm"
import { WriteSkill } from "./WriteSkill"

const close = (): void => form.set(null)

export function Forms() {
  const open = useStore(form, (it) => it)
  if (!open) return null
  return <One of={open} />
}
function One({ of }: { of: Form }) {
  switch (of.is) {
    case "skill":
      return <WriteSkill key={of.key ?? ""} of={of} onClose={close} />
    case "request":
      return <KeepRequest key={of.id ?? ""} of={of} onClose={close} />
    case "use":
      return <UseRequest key={of.id} id={of.id} onClose={close} />
    case "hire":
      return <Hire onClose={close} />
  }
}
