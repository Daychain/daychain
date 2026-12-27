// What a search found: rows that can be changed right there, and the pages that are about it.

import { useMemo, useState } from "react"
import { Button } from "../ui/Button"
import { Icon } from "../ui/Icon"
import { PageHead } from "../ui/Page"
import { Row as ListRow, RowList } from "../ui/Row"
import { useKeysOf } from "./around"
import { ExtraRow } from "./Extra"
import { find } from "./search"
import { Lines } from "./Line"
import type { Place } from "./places"
import { Row } from "./Row"

/** So many at once. Whoever types one letter does not look for the last of them. */
const PART = 25

export function Found({ words, onGo }: { words: string; onGo: (page: string) => void }) {
  const found = useMemo(() => find(words), [words])
  const keysOf = useKeysOf()
  const [shown, setShown] = useState(PART)
  const { hits, pages, more } = found
  const count = hits.length
  const none = !count && !pages.length && !more.length
  return (
    <>
      <PageHead title={none ? `Nothing found for “${words}”` : `Found for “${words}”`} says={none ? "Try another word, for example “money”, “tests” or “dark”." : undefined} />
      <p className="sr-only" role="status">
        {none ? "Nothing found" : `${count} ${count === 1 ? "setting" : "settings"} and ${pages.length + more.length} ${pages.length + more.length === 1 ? "page" : "pages"} found`}
      </p>
      <Pages of={pages} onGo={onGo} />
      {count ? (
        <Lines label="Settings that were found">
          {hits.slice(0, shown).map((hit) =>
            hit.kind === "setting" ? <Row key={hit.entry.key} entry={hit.entry} keys={keysOf(hit.entry.key)} onPlace={onGo} /> : <ExtraRow key={hit.extra.id} id={hit.extra.id} onPlace={onGo} />,
          )}
        </Lines>
      ) : null}
      {count > shown ? (
        <Button kind="bare" onPress={() => setShown(shown + PART)}>
          {`Show ${Math.min(PART, count - shown)} more`}
        </Button>
      ) : null}
      <Pages of={more} onGo={onGo} />
    </>
  )
}

function Pages({ of, onGo }: { of: readonly Place[]; onGo: (page: string) => void }) {
  if (!of.length) return null
  return (
    <div className="set-pages">
      <RowList label="Pages that were found">
        {of.map(({ id, title, Icon: Sign }) => (
          <ListRow key={id} lead={<Icon of={Sign} />} title={title} says="The whole page" onOpen={() => onGo(id)} />
        ))}
      </RowList>
    </div>
  )
}
