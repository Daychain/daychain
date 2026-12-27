import { clock, exactTime, isoTime } from "../format"

/** The time of something in a talk. The day stands above it already. */
export const Clock = ({ at }: { at: number }) => (
  <time className="when" dateTime={isoTime(at)} title={exactTime(at)}>
    {clock(at)}
  </time>
)
