import { IconPhotoOff } from "@tabler/icons-react"
import { useState, type ReactNode } from "react"
import { Icon } from "./Icon"
import "../styles/picture.css"

export type PictureProps = {
  /** An address of the service itself, for a file whose kind was checked there. Null when there is none. */
  src: string | null
  /** What can be seen in it. */
  alt: string
  /** A phone stands upright, a window lies. */
  shape?: "phone" | "window"
  /** Opens it large. */
  onOpen?: () => void
  /** Under it: what this shows, or from when it is. */
  says?: ReactNode
}

/** A picture of the product in a frame that keeps its place, also before the picture is there and when it cannot be shown. */
export function Picture({ src, alt, shape = "phone", onOpen, says }: PictureProps) {
  // Kept with its address, so what became of one picture never counts for the next.
  const [end, setEnd] = useState<{ src: string; there: boolean } | null>(null)
  const now = end && end.src === src ? end : null
  const failed = src === null || now?.there === false
  const inside = failed ? (
    <span className="picture-none">
      <Icon of={IconPhotoOff} />
      <span>{src === null ? "There is no picture of it" : "The picture could not be shown"}</span>
    </span>
  ) : (
    <img src={src} alt={alt} draggable={false} onLoad={() => setEnd({ src, there: true })} onError={() => setEnd({ src, there: false })} data-there={now?.there || undefined} />
  )
  return (
    <figure className={`picture picture-${shape}`}>
      {onOpen && !failed ? (
        <button type="button" className="picture-frame" aria-label={`Show large: ${alt}`} onClick={onOpen}>
          {inside}
        </button>
      ) : (
        <div className="picture-frame">{inside}</div>
      )}
      {says ? <figcaption>{says}</figcaption> : null}
    </figure>
  )
}

/** Up to three pictures beside each other. On a small window they can be moved sideways. */
export function Pictures({ label, of }: { label: string; of: readonly PictureProps[] }) {
  return (
    <div className="pictures" role="group" aria-label={label}>
      {of.slice(0, 3).map((picture, i) => (
        <Picture key={picture.src ?? i} {...picture} />
      ))}
    </div>
  )
}
