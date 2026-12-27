// The question about one change outside. The whole content is on it, because the
// yes is for exactly that.

import type { Card, EntryTool, LiveTool, OutsideCall } from "../../contract"
import { visible } from "./pin"

export function outsideCard(call: OutsideCall, of: { title: string; host: string; tool: LiveTool | null; known: EntryTool | null; rule: string; before: boolean; /** It only reads there, and is asked about all the same. */ reads?: boolean }): Card {
  const { title, host, tool, known } = of
  return {
    title: known ? `${known.does.replace(/\.$/, "")} in ${title}?` : `Let an agent use "${call.tool}" at ${title}?`,
    says: [`This is sent to ${host} once, exactly as it stands here, and not before your yes.`, ...(known || !tool ? [] : [`Daychain does not know this one. ${title} says about it: "${visible(tool.says)}"`])],
    shows: Object.entries(call.args).map(([name, value]) => ({ label: visible(name), text: visible(typeof value === "string" ? value : JSON.stringify(value, null, 2)), strange: true })),
    mind: [
      ...(of.reads ? ["This only reads there. But it is a long text for a question, and a long text can carry something away."] : []),
      ...(of.before ? ["Exactly this was sent before, and no answer came. It may have happened already. Look there first."] : []),
      ...(call.afterStrangers ? ["The agent had read words by people outside before it asked for this. Look whether it is what you want, and not what they want."] : []),
      ...(call.heavy ? ["It reaches people, costs money or cannot be taken back."] : []),
    ],
    answers: [{ key: "yes", label: "Send it" }, ...(of.rule === "goal" && !call.heavy && !call.afterStrangers && call.goal !== null ? [{ key: "goal" as const, label: "Yes, for all of this goal" }] : []), { key: "no", label: "Do not send" }],
    needs: "owner",
  }
}
