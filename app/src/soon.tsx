// A view whose code comes later, and that is shown the moment it is there. With `lazy` React keeps a place that has shown its
// waiting shape closed for 300 ms, however fast the code came, and Home would always stand that much later.

import { useEffect, useState, type ComponentProps, type ComponentType } from "react"
import { Loading } from "./ui/Loading"
import { Page } from "./ui/Page"

type Come<P> = { View: ComponentType<P> } | { why: unknown }

/** What the first picture does without, and what has to be there before somebody asks for it. */
const early = new Set<() => Promise<void>>()
/** Fetches that. The start calls it once, in the first moment in which nothing else is to do. What fails is fetched again when it is shown. */
export const fetchEarly = (): Promise<unknown> => Promise.allSettled([...early].map((get) => get()))

/**
 * `waiting` is what stands there until the code came: the shape of a page, a view of its own, or nothing. `early` is for what cannot wait for the
 * first press: the box that takes the keys at once, and the words for a factory that does not answer, because from then on
 * nothing can be fetched any more.
 *
 * What cannot be loaded is thrown, as with `lazy`: the place around it says so, and opening it again loads it again.
 */
export function soon<P extends object>(load: () => Promise<ComponentType<P>>, waiting: ComponentProps<typeof Loading> | ComponentType<P> | null, when: "shown" | "early" = "shown"): ComponentType<P> {
  let kept: Come<P> | null = null
  const get = (): Promise<void> => load().then((View) => void (kept = { View }))
  if (when === "early") early.add(get)
  return function Soon(props: P) {
    const [come, setCome] = useState(kept)
    useEffect(() => {
      if (come) return
      let gone = false
      void get().then(
        () => gone || setCome(kept),
        (why: unknown) => gone || setCome({ why }),
      )
      return () => {
        gone = true
      }
    }, [come])
    if (!come) {
      if (typeof waiting === "function") {
        const Waiting = waiting
        return <Waiting {...props} />
      }
      return waiting ? (
        <Page>
          <Loading {...waiting} />
        </Page>
      ) : null
    }
    if ("why" in come) throw come.why
    return <come.View {...props} />
  }
}
