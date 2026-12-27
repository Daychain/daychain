import { lazy, Suspense, useEffect, useLayoutEffect } from "react"
import { panesChanged, watchFocus } from "./focus"
import { FactoryContext, factories } from "./here"
import { native } from "./native"
import { Offers, QuestionSheet } from "./shell/Question"
import { FactoryMenu } from "./shell/FactoryMenu"
import { Shell, SignIn } from "./shell/Shell"
import { useStore } from "./store"
import { current, useUi, useViewport, watchAddress } from "./ui"
import { ErrorBoundary } from "./ui/ErrorBoundary"

const FindBar = lazy(() => import("./shell/FindBar"))

export function App() {
  const all = useStore(factories, (list) => list)
  useUi((state) => state.factory)
  const factory = current()
  const token = useStore(factory.login, (login) => login.token)

  const finding = useStore(native, (state) => state.finding)
  const viewport = useViewport()

  // The style files read it from the page: larger text makes a window narrow before its pixels do.
  useLayoutEffect(() => void (document.documentElement.dataset.view = viewport), [viewport])
  useEffect(() => watchAddress(), [])
  useEffect(() => watchFocus(), [])
  // Every factory this device may enter is connected at once: one that is not on screen still says when it needs you.
  useEffect(() => {
    const start = (each: (typeof all)[number]) => {
      const { token, offered } = each.login.get()
      if (token || offered) void each.boot()
    }
    all.forEach(start)
    const stops = all.flatMap((each) => [each.login.subscribe(() => start(each)), each.bench.store.subscribe(panesChanged)])
    return () => stops.forEach((stop) => stop())
  }, [all])

  return (
    // The key makes each factory a screen of its own: nothing of one is ever drawn with the data of another.
    <FactoryContext.Provider value={factory} key={factory.id}>
      {/* A factory that cannot be drawn costs its own screen. The others are one press away. */}
      <ErrorBoundary name={factory.seat.get().name} instead={<FactoryMenu />}>
        {token || all.length > 1 ? <Shell /> : <SignIn />}
      </ErrorBoundary>
      <QuestionSheet />
      <Offers />
      <Suspense>{finding ? <FindBar /> : null}</Suspense>
    </FactoryContext.Provider>
  )
}
