// Pages about something that has a page of its own elsewhere in the app, or will have: what can be set about it stands here,
// and the way to the thing itself above it. The way is drawn as soon as that page is there.

import { useFactory } from "../here"
import { goPage } from "../rooms"
import { typeOf } from "../tabs"
import { Button } from "../ui/Button"
import { PageHead } from "../ui/Page"
import { Entries } from "./Entries"
import { placeOf, type PlaceId } from "./places"

type Props = {
  page: PlaceId
  /** The page of the app that shows the thing itself. */
  kind: string
  says: string
  title?: string
  first?: readonly string[]
}
export function Other({ page, kind, says, title = "What can be set", first }: Props) {
  const factory = useFactory()
  const place = placeOf(page)!
  const there = typeOf(kind)?.page
  return (
    <>
      <PageHead title={place.title} says={says} act={there ? <Button onPress={() => goPage(factory, kind)}>{`Open ${place.title}`}</Button> : undefined} />
      {/* What has its own page is set there, one by one, so "nothing" would be wrong here. */}
      <Entries page={page} title={title} first={first} none={there ? `Each one is set on its own, on the page ${place.title}.` : undefined} />
    </>
  )
}

export const Connections = () => <Other page="connections" kind="connections" says="Other services that your team may look things up in, or change something in. You set for each one what is allowed." />
export const Vault = () => <Other page="vault" kind="vault" says="Keys and passwords for other services. An agent never sees one, and nobody can read it back: not even you." />
export const Automations = () => <Other page="automations" kind="automations" says="Work that starts by itself, at a time or when something happens." first={["improvements.way"]} />
export const GitHub = () => <Other page="github" kind="github" says="Improvements can stand on GitHub too, for people who follow the project there. It is off until somebody turns it on." />
