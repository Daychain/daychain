// Requests that somebody uses again and again, with blanks to fill in. Using one starts nothing: its words go into the field
// for a wish, and it is the person who sends it.

import { IconPlus, IconTemplate } from "@tabler/icons-react"
import { isThere, useAll, useDo } from "../connect/use"
import { useAround } from "../settings/around"
import { Button, Buttons } from "../ui/Button"
import { Icon } from "../ui/Icon"
import { Section } from "../ui/Page"
import { Row, RowList } from "../ui/Row"
import { form, NEW_REQUEST } from "./asked"
import { Few } from "./Few"

/** The words with their blanks as a person reads them: "{{project}}" is "[project]". */
export const asRead = (text: string): string => text.replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (_, blank: string) => `[${blank.replaceAll("_", " ")}]`)

export function Requests() {
  const { project } = useAround()
  const { can, list } = useAll("library.list", {}, project?.id)
  const save = useDo("library.save", project?.id)
  if (!isThere(can)) return null
  return (
    <Section title="Requests you keep" says="Words that you use again and again. Leave a blank for what is different each time.">
      <Few got={list} what="The requests you keep" works="They are kept, and nothing is lost.">
        {({ items }) =>
          items.length ? (
            <RowList label="Requests you keep">
              {items.map(({ id, title, text, from }) => (
                <Row
                  key={id}
                  lead={<Icon of={IconTemplate} />}
                  title={title}
                  says={asRead(text)}
                  onOpen={() => form.set({ is: "use", id })}
                  act={
                    save.drawn && (from === "factory" || from === "person") ? (
                      <Button kind="bare" off={save.off} onPress={() => form.set({ is: "request", id, title, text })}>
                        Change<span className="sr-only"> “{title}”</span>
                      </Button>
                    ) : undefined
                  }
                />
              ))}
            </RowList>
          ) : (
            <p className="how-says">Nothing is kept yet. For example: “Tell me what was finished for [project] since [day]”.</p>
          )
        }
      </Few>
      {save.drawn ? (
        <Buttons>
          <Button icon={IconPlus} off={save.off} onPress={() => form.set(NEW_REQUEST)}>
            Keep one
          </Button>
        </Buttons>
      ) : null}
    </Section>
  )
}
