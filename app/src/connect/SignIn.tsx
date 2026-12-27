// Signing in at a service. Nobody types a password here: that happens at the service itself, in the browser. This page shows
// where to go and which name has to stand there, and then looks whether it worked.

import { IconExternalLink } from "@tabler/icons-react"
import { useState } from "react"
import { useNow } from "../format"
import { useAround } from "../settings/around"
import { Wrong } from "../start/Shape"
import { Button, Buttons } from "../ui/Button"
import { When } from "../ui/When"
import { After } from "./After"
import { useDo, useLooking } from "./use"

type Props = {
  /** Its id, or the address of its server. */
  at: string
  name: string
  /** Looks again whether it works now. */
  onBack: () => void
}

/** Only a protected address is opened. It comes from the service on the other side, and a link can be anything. */
const safe = (url: string): URL | null => (URL.canParse(url) && new URL(url).protocol === "https:" ? new URL(url) : null)

export function SignIn({ at, name, onBack }: Props) {
  const { project } = useAround()
  const sign = useDo("secrets.sign_in", project?.id)
  const now = useNow()
  const [way, setWay] = useState<{ url: string; code: string | null; ends: number } | null>(null)
  const waits = way !== null && way.ends > now
  useLooking(waits, ["connectors.change", "secrets.change"])
  if (!sign.drawn) return <p className="connect-says">Somebody has to sign in there. An owner of the factory can do that.</p>
  const begin = async (how: "browser" | "code"): Promise<void> => {
    const end = await sign.send({ ...(project ? { project: project.id } : {}), connector: at, way: how }, { says: "the sign-in" })
    if (end.is === "done") setWay(end.data)
  }
  const page = way && safe(way.url)
  return (
    <div className="connect-step">
      {way === null || !waits ? (
        <>
          <p>{way === null ? `${name} wants somebody to sign in. You do that at ${name} itself, in your browser. Agents never see the sign-in.` : "The time for this sign-in is over. Begin it again."}</p>
          <Buttons>
            <Button busy={sign.busy} off={sign.off} onPress={() => void begin("browser")}>
              Sign in at {name}…
            </Button>
            <Button kind="bare" busy={sign.busy} off={sign.off} onPress={() => void begin("code")}>
              On another device, with a code
            </Button>
          </Buttons>
        </>
      ) : page ? (
        <>
          <p>
            You sign in at <b>{page.host}</b>. Look whether your browser shows exactly this name before you type anything.
          </p>
          {way.code ? (
            <p className="connect-code">
              <span>Type this code there</span>
              <strong>{way.code}</strong>
            </p>
          ) : null}
          <Buttons>
            <a className="button" href={page.href} target="_blank" rel="noopener noreferrer">
              <IconExternalLink size="0.9375rem" stroke={1.75} aria-hidden />
              <span>Open {page.host}</span>
            </a>
            <Button onPress={onBack}>I have signed in</Button>
          </Buttons>
          <p className="connect-says">
            It can be used until <When at={way.ends} withTime />.
          </p>
        </>
      ) : (
        <Wrong what={`The address that ${name} gave for signing in is not a protected one, so it is not opened.`} now="Nothing was signed in." />
      )}
      <After of={sign} still="Nobody is signed in yet." />
    </div>
  )
}
