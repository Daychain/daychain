// Version and copies: what is new in Daychain itself, changing over and going back, and the copies of everything that make
// both safe. It is about the whole factory, so only an owner has it.

import { useReadSoon } from "../change/soon"
import { useRead } from "../calls"
import { Pane } from "../goal/Pane"
import { useFactory, useMay } from "../here"
import { THIS, isNear, whereIs } from "../start/where"
import type { ScreenProps } from "../tabs"
import { Empty } from "../ui/Empty"
import { Loading } from "../ui/Loading"
import { PageHead } from "../ui/Page"
import { Moving } from "./Moving"
import { useNewer } from "./update"
import { Newer, NewerFoot } from "./Newer"
import { Safety } from "./Safety"
import "../styles/settings.css"
import "../styles/start.css"
import "./styles/product.css"

const NOTHING = {} as const

export function Versions({ tabId }: ScreenProps) {
  const owner = useMay("owner")
  if (owner === null) return <Pane keep={tabId}><Loading shape="page" what="The version" /></Pane>
  if (!owner) return <Pane keep={tabId}><Empty title="An owner looks after this">Which version of Daychain this factory runs, and the copies of everything, are in the hands of its owners.</Empty></Pane>
  return <Known tabId={tabId} />
}

function Known({ tabId }: { tabId: string }) {
  const factory = useFactory()
  const about = useRead("factory.about", NOTHING)
  const settings = useReadSoon("factory.settings", NOTHING)
  const newer = useNewer(settings?.data?.updatesFrom)
  const have = newer.now?.have ?? about.data?.version ?? ""
  return (
    <Pane keep={tabId} foot={<NewerFoot of={newer} />}>
      <PageHead title={`Daychain ${newer.offer && !newer.keeps ? newer.offer.newest : have}`.trim()} says={newer.offer && !newer.keeps ? `It is ready for you. You have version ${have}.` : `The version on ${isNear(factory) ? THIS : whereIs(factory)}, and copies of everything.`} />
      <Newer of={newer} settings={settings?.data ?? null} />
      <Safety settings={settings?.data ?? null} />
      <Moving />
    </Pane>
  )
}
