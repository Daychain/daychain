import { StateMark } from "../ui/StateMark"

type Props = {
  /** Where it goes, or went: "Under issue #41", "A new issue". */
  where: string
  title: string
  text: string
}

const HIDDEN = /^<!--.*-->$/

/**
 * One text for GitHub, letter for letter. It is text here too: what it does there, such as making a word bold, it does not do
 * here, because somebody says yes to these letters.
 */
export function Text({ where, title, text }: Props) {
  return (
    <figure className="improve-out">
      <figcaption>{where}</figcaption>
      {title ? (
        <p dir="auto">
          <b>{title}</b>
        </p>
      ) : null}
      <pre dir="auto">{text}</pre>
    </figure>
  )
}

/** Said once under all of them, when one has such a line. */
export function Marks({ of }: { of: readonly string[] }) {
  if (!of.some((text) => text.split("\n").some((line) => HIDDEN.test(line.trim())))) return null
  return <p className="improve-marks">What stands between “&lt;!--” and “--&gt;” is a mark. GitHub does not show it, and the factory finds its own text by it.</p>
}

/** Who can read a text there. It is said above every text that somebody is asked about. */
export function WhoReads({ name, open }: { name: string; open: boolean }) {
  return (
    <p className="improve-reads">
      <StateMark of={open ? "stuck" : "out"} quiet />
      <span>
        <b>{open ? "Everybody can read it." : "Not everybody can read it."}</b> {open ? `${name} is open to the whole world.` : `Only who may see ${name} can read it.`}
      </span>
    </p>
  )
}
