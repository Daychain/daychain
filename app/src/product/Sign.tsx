// The mark beside Live in the column: only when customers notice that something is wrong. It is a part of the first page, so
// it is small, and asks nothing of a factory that has no places yet.

import { useEffect } from "react"
import { useCalls, type ChangeName, type ListName, type Name } from "../calls"
import { isName } from "../calls/line"
import { useAble, useManyLists, usePlaces } from "../goals"
import { useFactory } from "../here"
import { StateMark } from "../ui/StateMark"
import { isBroken } from "./bad"
import type { LivePlace } from "./words"
import "./styles/sign.css"

const NAME = "places.list"
export const Sign = () => (isName(NAME) ? <Mark /> : null)

function Mark() {
  const factory = useFactory()
  const able = useAble(usePlaces(factory), NAME as Name)
  const { hear, reads } = useCalls()
  // Of a place nothing in `calls/fresh.ts` hears yet, and here it has to show at once.
  useEffect(() => hear(({ type }) => /^(place|release)\./.test(type) && reads.changed(NAME as ChangeName, {})), [hear, reads])
  const lists = useManyLists(NAME as unknown as ListName, able.map(({ project }) => ({ factory, input: { project: project.id, limit: 200 } as never })))
  const broken = lists.some((list) => (list.data?.items as unknown as readonly LivePlace[] | undefined)?.some(isBroken))
  return broken ? (
    <span className="product-sign">
      <StateMark of="wrong" quiet />
    </span>
  ) : null
}
