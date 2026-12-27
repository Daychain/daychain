import { inWords } from "../words"
import { Button } from "../ui/Button"
import { Fold } from "../ui/Facts"
import type { Since } from "./since"

type Props = {
  since: Since | null
  /** What the person sent back and does not find in it word for word. Null: nothing was sent back. */
  missing: readonly string[] | null
  onPutIn: (words: string) => void
  /** Whether the list can be changed now. */
  may: boolean
}

/** "Two points are new, one reads differently and one is gone." Empty when it is the same list. */
export function saidSince({ fresh, was, gone }: Since): string {
  const parts = [
    fresh.size ? `${fresh.size === 1 ? "one point is" : `${inWords(fresh.size)} points are`} new` : "",
    was.size ? `${inWords(was.size)} ${was.size === 1 ? "reads" : "read"} differently` : "",
    gone.length ? `${inWords(gone.length)} ${gone.length === 1 ? "is" : "are"} gone` : "",
  ].filter(Boolean)
  if (!parts.length) return ""
  const all = (parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : parts[0]!).toLowerCase()
  return `${all.slice(0, 1).toUpperCase()}${all.slice(1)}.`
}

/** What is different from the list before, for who read that one already. */
export function News({ since, missing, onPutIn, may }: Props) {
  const says = since ? saidSince(since) : ""
  if (!says && !missing) return null
  return (
    <div className="ask-news" role="status">
      <p>
        <b>This list was written again.</b> {says || "The points are the same as before."} {missing?.length === 0 ? "What you changed stands in it word for word." : ""}
      </p>
      {missing?.length ? (
        <>
          <p>{missing.length === 1 ? "This of yours does not stand in it as you wrote it. Look whether it is meant by another point." : "These of yours do not stand in it as you wrote them. Look whether they are meant by other points."}</p>
          <ul className="agree-missing">
            {missing.map((words) => (
              <li key={words}>
                <span>“{words}”</span>
                {may ? <Button onPress={() => onPutIn(words)}>Put it in</Button> : null}
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {since?.gone.length ? (
        <Fold name={since.gone.length === 1 ? "The point that is gone" : "The points that are gone"}>
          <ul className="agree-missing">
            {since.gone.map((title) => (
              <li key={title}>
                <span>{title}</span>
                {may ? <Button onPress={() => onPutIn(title)}>Put it back</Button> : null}
              </li>
            ))}
          </ul>
        </Fold>
      ) : null}
    </div>
  )
}
