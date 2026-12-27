// What stands on a page of this part when no project has such a list: it is still read, it could not be read, the factory is
// older than the app, or there is no project yet. Each is another thing to do, so none of them stands for another.

import { useFactory } from "../here"
import { useSeen } from "../home/places"
import { Unread } from "../people/Unread"
import { Empty } from "../ui/Empty"
import { Loading } from "../ui/Loading"

/** `what`: "The improvements". `then`: what stands here after the first project. */
export function Nowhere({ what, then, shape = "page" }: { what: string; then: string; shape?: "page" | "list" }) {
  const { seen } = useSeen()
  const factory = useFactory()
  const status = seen.find((each) => each.factory === factory)?.status
  if (!status || status.is === "loading") return <Loading shape={shape} what={what} />
  if (status.is === "failed") return <Unread title={`${what} could not be loaded`} why={status.why} holds="Everything else. Reports that come in are kept." />
  if (status.data?.projects.length) return <Empty title="This factory cannot do this yet">It is older than this app. After an update it stands here.</Empty>
  return <Empty title="First the factory needs a project">{then}</Empty>
}
