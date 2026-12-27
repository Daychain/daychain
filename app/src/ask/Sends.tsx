import type { Question } from "./classes"

type Card = NonNullable<Question["card"]>

/**
 * What a yes sends to a service outside, word for word. It stands open above the answers and never behind a press: nobody
 * says yes to something that he could not read. Words of somebody else are marked as theirs, and are only ever text.
 */
export function Sends({ of }: { of: Card }) {
  return (
    <div className="ask-sends">
      {of.says.length ? (
        <ul className="ask-does">
          {of.says.map((line, i) => (
            <li key={i}>{line}</li>
          ))}
        </ul>
      ) : null}
      {of.shows.length ? (
        <dl>
          {of.shows.map(({ label, text, strange }, i) => (
            <div key={i}>
              <dt>
                {label}
                {strange ? <span>Words of somebody else</span> : null}
              </dt>
              <dd>{text}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      {of.mind.map((line, i) => (
        <p key={i} className="ask-mind">
          {line}
        </p>
      ))}
    </div>
  )
}
