// The help: a question in your own words, short answers with the way there, and the pages of docs/ to read without leaving the
// app. What is typed here goes nowhere.

import { IconBook, IconFlag, IconKeyboard, IconMap, IconSearch, IconSparkles } from "@tabler/icons-react"
import { useEffect, useMemo, useState } from "react"
import { ACTIONS, actionOf, can, contextOf, perform } from "../actions"
import { useFactory } from "../here"
import { toForeman } from "../messages/ways"
import { usePick } from "../remember"
import { goPage } from "../rooms"
import { splitTab, tabId, type ScreenProps, typeOf } from "../tabs"
import { Button, Buttons } from "../ui/Button"
import { Empty } from "../ui/Empty"
import { Field } from "../ui/Field"
import { Icon, type TablerIcon } from "../ui/Icon"
import { KeyHint } from "../ui/KeyHint"
import { Loading } from "../ui/Loading"
import { Markdown } from "../ui/Markdown"
import { Page, PageHead, Section } from "../ui/Page"
import { Row, RowList } from "../ui/Row"
import { TroubleCard } from "../ui/Trouble"
import { ANSWERS, type Answer } from "./answers"
import { AllKeys } from "./AllKeys"
import { forReading, isPage, PAGE_IDS, PAGES, PLAIN, readPages, type PageId } from "./pages"
import { indexOf, partsOf, search, sentenceFor, type Part } from "./search"
import "../styles/report.css"

const NO_TASK = (): boolean => false
/** The page of all keys, beside the pages of docs/. */
export const KEYS = "keys"
/** "messages", or "messages.rooms" for one part of it. */
const argOf = (page: string, part = ""): string => (part ? `${page}.${part}` : page)

type Read = { is: "loading" } | { is: "there"; parts: Part<PageId>[] } | { is: "failed"; why: string }
/** Every part of every page. */
function useParts(): [Read, () => void] {
  const [read, setRead] = useState<Read>({ is: "loading" })
  const [times, setTimes] = useState(0)
  useEffect(() => {
    let gone = false
    setRead((before) => (before.is === "there" ? before : { is: "loading" }))
    readPages().then(
      (all) => gone || setRead({ is: "there", parts: PAGE_IDS.flatMap((id) => forReading(partsOf(id, all[id]))) }),
      (why: unknown) => gone || setRead({ is: "failed", why: why instanceof Error ? why.message : "They could not be read." }),
    )
    return () => {
      gone = true
    }
  }, [times])
  return [read, () => setTimes((count) => count + 1)]
}

/** Whether there is a way to it in this factory, and for this person. */
function wayOf({ go }: Answer): { name: string; run: () => void } | null {
  if ("page" in go) return typeOf(splitTab(go.page).kind) ? { name: go.name, run: () => goPage(contextOf().factory, go.page) } : null
  const action = ACTIONS.find(({ id }) => id === go.action)
  return action && can(action, contextOf()) ? { name: go.name ?? action.name, run: () => perform(action, contextOf()) } : null
}
/** An answer whose place is not in this app would send somebody looking for nothing. */
const isTrueHere = ({ go }: Answer): boolean => ("page" in go ? !!typeOf(splitTab(go.page).kind) : ACTIONS.some(({ id }) => id === go.action))

function Asked({ of, open, onTurn, onMore }: { of: Answer; open: boolean; onTurn: () => void; onMore: (page: PageId, part: string) => void }) {
  const way = open ? wayOf(of) : null
  return (
    <li className="help-asked" data-open={open || undefined}>
      <button type="button" className="row row-full" data-row aria-expanded={open} onClick={onTurn}>
        <span className="row-words">
          <span className="row-title">{of.asks}</span>
        </span>
      </button>
      {open ? (
        <div className="help-answer">
          <p>{of.says}</p>
          <Buttons>
            {way ? <Button onPress={way.run}>{way.name}</Button> : null}
            {of.more ? (
              <Button kind="bare" onPress={() => onMore(of.more!.page, of.more!.part)}>
                Read more
              </Button>
            ) : null}
          </Buttons>
        </div>
      ) : null}
    </li>
  )
}

function Answers({ of, first, onMore }: { of: readonly Answer[]; first?: string; onMore: (page: PageId, part: string) => void }) {
  const [open, setOpen] = useState<string | null>(null)
  // The best answer to a question stands open, until somebody opens another one.
  useEffect(() => setOpen(first ?? null), [first])
  return (
    <ul className="rows help-list" aria-label="Answers">
      {of.map((each) => (
        <Asked key={each.id} of={each} open={open === each.id} onTurn={() => setOpen(open === each.id ? null : each.id)} onMore={onMore} />
      ))}
    </ul>
  )
}

const DOINGS: { action: string; icon: TablerIcon }[] = [
  { action: "tour", icon: IconMap },
  { action: "news", icon: IconSparkles },
  { action: "report", icon: IconFlag },
]
/** How many questions stand there before somebody asks for all. */
const FIRST = 8

function Front({ onOpen }: { onOpen: (page: string, part?: string) => void }) {
  const [all, setAll] = usePick("help/all", false)
  const answers = ANSWERS.filter(isTrueHere)
  return (
    <>
      <Section title="Often asked" act={answers.length > FIRST ? <Button kind="link" onPress={() => setAll(!all)}>{all ? "Fewer" : `All ${answers.length}`}</Button> : undefined}>
        <Answers of={all ? answers : answers.slice(0, FIRST)} onMore={onOpen} />
      </Section>
      <Section title="Look around">
        <RowList label="Look around">
          {DOINGS.map(({ action: id, icon }) => {
            const action = actionOf(id)
            return <Row key={id} lead={<Icon of={icon} />} title={action.name} says={action.does} onOpen={() => perform(action, contextOf())} />
          })}
          <Row lead={<Icon of={IconKeyboard} />} title="Every key" says="What each key does, on one page." onOpen={() => onOpen(KEYS)} />
        </RowList>
      </Section>
      <Section title="To read">
        <RowList label="To read">
          {PAGE_IDS.map((id) => (
            <Row key={id} lead={<Icon of={IconBook} />} title={PAGES[id].title} says={PAGES[id].says} onOpen={() => onOpen(id)} />
          ))}
        </RowList>
      </Section>
    </>
  )
}

function Results({ words, read, onAgain, onOpen }: { words: string; read: Read; onAgain: () => void; onOpen: (page: string, part?: string) => void }) {
  const factory = useFactory()
  const answersIndex = useMemo(() => indexOf(ANSWERS.filter(isTrueHere), ({ asks, says, find }) => ({ title: `${asks} ${find}`, text: says })), [])
  const actionsIndex = useMemo(() => indexOf(ACTIONS.filter(({ run, on }) => run && on === "app"), ({ name, does, find = "" }) => ({ title: `${name} ${find}`, text: does })), [])
  const partsIndex = useMemo(() => indexOf(read.is === "there" ? read.parts.filter(({ level, text }) => level > 1 && text) : [], ({ page, title, text }) => ({ title, text, weight: PLAIN.includes(page) ? 2 : 1 })), [read])
  const answers = search(words, answersIndex, 4).map(({ it }) => it)
  const parts = search(words, partsIndex, answers.length ? 5 : 8).map(({ it }) => it)
  const context = contextOf()
  const doings = search(words, actionsIndex, 12).map(({ it }) => it).filter((action) => can(action, context)).slice(0, 5)
  const project = factory.bench.store.get().ws
  if (!answers.length && !parts.length && !doings.length && read.is === "there")
    return (
      <Empty
        title="Nothing here has these words"
        act={
          <>
            {project && factory.may("member") ? <Button onPress={() => toForeman(factory, project, words)}>Ask Quin instead…</Button> : null}
            <Button kind="bare" onPress={() => perform(actionOf("report"), contextOf())}>
              Say what you miss…
            </Button>
          </>
        }
      >
        Try it with one or two other words. Quin can also answer, and knows your project.
      </Empty>
    )
  return (
    <>
      {answers.length ? (
        <Section title="Answers">
          <Answers of={answers} first={answers[0]!.id} onMore={onOpen} />
        </Section>
      ) : null}
      {doings.length ? (
        <Section title="You can do it here">
          <RowList label="You can do it here">
            {doings.map((action) => (
              <Row key={action.id} title={action.name} says={action.does} end={<KeyHint action={action.id} />} onOpen={() => perform(action, contextOf())} />
            ))}
          </RowList>
        </Section>
      ) : null}
      {read.is === "failed" ? (
        <NotRead why={read.why} onAgain={onAgain} />
      ) : read.is === "loading" ? (
        <Loading shape="list" what="What there is to read" />
      ) : parts.length ? (
        <div className="help-parts">
          <Section title="To read">
            <RowList label="Parts of the pages">
              {parts.map((part) => (
                <Row key={`${part.page}.${part.id}`} title={titleOf(part)} says={sentenceFor(words, part.text)} end={PAGES[part.page].title} onOpen={() => onOpen(part.page, part.id)} />
              ))}
            </RowList>
          </Section>
        </div>
      ) : null}
    </>
  )
}

/** "4. You write to a colleague" without its number: here the parts stand in another order. */
const titleOf = ({ title }: Part): string => title.replace(/^\d+(?:\.\d+)*\.? /, "")

const NotRead = ({ why, onAgain }: { why: string; onAgain: () => void }) => (
  <TroubleCard inside title="The pages could not be read" works="The short answers, and everything else in the app." we="They come from the same place as the app itself. They are fetched again when you say so." you={why} onRetry={onAgain} />
)

function Reading({ page, part, read, onAgain, onOpen }: { page: PageId; part: string; read: Read; onAgain: () => void; onOpen: (page: string, part?: string) => void }) {
  if (read.is === "failed") return <NotRead why={read.why} onAgain={onAgain} />
  if (read.is === "loading") return <Loading shape="page" what={PAGES[page].title} />
  const all = read.parts.filter((each) => each.page === page)
  const at = all.findIndex(({ id }) => id === part)
  const here = all[at] ?? all[0]!
  // What stands inside a part belongs to it: 4 with all of its smaller parts.
  const inside = at > 0 ? all.slice(at + 1).slice(0, Math.max(0, all.slice(at + 1).findIndex(({ level }) => level <= here.level) + 1 || Infinity)).filter(({ level }) => level > here.level) : []
  const text = [here.text, ...inside.map((each) => `${"#".repeat(each.level)} ${each.title}\n\n${each.text}`)].join("\n\n")
  const others = all.filter(({ level }) => level === 2)
  return (
    <>
      <PageHead title={at > 0 ? titleOf(here) : PAGES[page].title} says={at > 0 ? `From “${PAGES[page].title}”.` : PAGES[page].says} />
      <p className="report-quiet help-note">These pages were written for whoever wants to know it exactly. They also tell of things that are still being built.</p>
      <div className="help-text">
        <Markdown text={text} hasTask={NO_TASK} />
      </div>
      <Section title={at > 0 ? "The other parts" : "Its parts"}>
        <RowList label="Parts of this page">
          {others.map((each) => (
            <Row key={each.id} title={titleOf(each)} selected={each === here} onOpen={() => onOpen(page, each.id)} />
          ))}
        </RowList>
      </Section>
    </>
  )
}

export function Help({ arg }: ScreenProps) {
  const factory = useFactory()
  const [words, setWords] = usePick("help/words", "")
  const [read, again] = useParts()
  const dot = arg.indexOf(".")
  const [page, part] = dot < 0 ? [arg, ""] : [arg.slice(0, dot), arg.slice(dot + 1)]
  const open = (to: string, its = ""): void => goPage(factory, tabId("help", argOf(to, its)))
  const inside = page === KEYS || isPage(page)

  // Another page begins at its top.
  useEffect(() => void document.querySelector(".help-top")?.scrollIntoView?.({ block: "nearest" }), [arg])

  return (
    <Page>
      <span className="help-top" />
      {inside ? (
        <div className="help-back">
          <Button kind="link" onPress={() => goPage(factory, "help")}>
            {words.trim() ? `Back to “${words.trim()}”` : "All of the help"}
          </Button>
        </div>
      ) : null}
      {page === KEYS ? (
        <AllKeys />
      ) : isPage(page) ? (
        <Reading page={page} part={part} read={read} onAgain={again} onOpen={open} />
      ) : (
        <>
          <PageHead title="Help" says="Ask in your own words. The answers are in the app, and what you type here goes nowhere." />
          <Field label="What do you want to know?" bare icon={IconSearch} example="What do you want to know?" type="search" value={words} onChange={setWords} first />
          {words.trim() ? <Results words={words} read={read} onAgain={again} onOpen={open} /> : <Front onOpen={open} />}
        </>
      )}
    </Page>
  )
}
