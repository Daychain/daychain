import type { ReactNode, Ref } from "react"
import { Icon, type TablerIcon } from "./Icon"
import { KeyHint } from "./KeyHint"
import { Tip } from "./Tip"

/**
 * `answer` sends what a person decided. It is the only button in the accent colour.
 * `main` is the one thing to do on a page that asks nothing: at most one on a page.
 * `plain` is every other button, `bare` one that should not draw the eye, `link` a word inside text.
 */
export type ButtonKind = "answer" | "main" | "plain" | "bare" | "link"

const CLASS: Record<ButtonKind, string> = { answer: "button button-answer", main: "button button-primary", plain: "button", bare: "button button-ghost", link: "text-button" }

type Props = {
  kind?: ButtonKind
  icon?: TablerIcon
  /** Says what happens: "Put it live tonight at 20:00", never "OK". */
  children: ReactNode
  onPress?: () => void
  /**
   * Why it cannot be pressed now, in a sentence. The button stays where it is, can be reached with the keyboard and says
   * the reason. A thing that this factory cannot do at all gets no button.
   */
  off?: string
  /** On its way. It cannot be pressed twice. */
  busy?: boolean
  /** For a button that stays pressed. */
  pressed?: boolean
  /** The action that does the same, for its key. It shows for who turned on the keys beside things. */
  action?: string
  /** More about it, when the pointer rests on it. */
  tip?: string
  submit?: boolean
  /** The focus goes here when a window opens. */
  first?: boolean
  ref?: Ref<HTMLButtonElement>
}

export function Button({ kind = "plain", icon, children, onPress, off, busy = false, pressed, action, tip, submit = false, first, ref }: Props) {
  const stopped = off !== undefined || busy
  return (
    <Tip says={off || tip}>
      <button
        ref={ref}
        type={submit ? "submit" : "button"}
        className={CLASS[kind]}
        // Not `disabled`: then nobody with a keyboard could find out why.
        aria-disabled={stopped || undefined}
        aria-busy={busy || undefined}
        aria-pressed={pressed}
        data-first={first ? "" : undefined}
        onClick={(event) => (stopped ? event.preventDefault() : onPress?.())}
      >
        {icon ? <Icon of={icon} size={15} /> : null}
        <span>{children}</span>
        {action && kind !== "link" ? <KeyHint action={action} /> : null}
      </button>
    </Tip>
  )
}

type IconButtonProps = Pick<Props, "onPress" | "off" | "pressed" | "action" | "ref"> & {
  icon: TablerIcon
  /** Its name. It is read out, and shows when the pointer rests on it. */
  label: string
}

/** A button that is only a sign. It always has a name. */
export function IconButton({ icon, label, onPress, off, pressed, action, ref }: IconButtonProps) {
  return (
    <Tip says={off ?? label} named={off === undefined} hint={action && off === undefined ? <KeyHint action={action} /> : null}>
      <button
        ref={ref}
        type="button"
        className="icon-button"
        aria-label={label}
        aria-disabled={off !== undefined || undefined}
        aria-pressed={pressed}
        onClick={() => off === undefined && onPress?.()}
      >
        <Icon of={icon} />
      </button>
    </Tip>
  )
}

/** Buttons under something. The one that decides stands first, `aside` stands at the other end. */
export function Buttons({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="buttons">
      {children}
      {aside ? <span className="buttons-aside">{aside}</span> : null}
    </div>
  )
}
