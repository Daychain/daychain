// An offer on one screen, in our own words. What strangers wrote is only in
// `shows`, marked as theirs, or in quotation marks.

import type { Card, Offer, Part } from "../contract"
import { count, few, quote } from "./text"

const FORMS: Record<Offer["format"], string> = {
  daychain: "shared parts for Daychain", "agent-plugin": "a plugin in the common form (Agent Plugins)", "claude-plugin": "a plugin for Claude Code or a program that uses its form", "codex-plugin": "a plugin for Codex", skills: "a collection of skills", server: "a server of a service", "server-list": "a list of servers", package: "a package for developers", "deepseek-plugin": "a plugin for DeepSeek Harness", unknown: "nothing that Daychain knows",
}
const of = <K extends Part["kind"]>(offer: Offer, kind: K): Extract<Part, { kind: K }>[] => offer.parts.filter((part): part is Extract<Part, { kind: K }> => part.kind === kind)
const names = (parts: { name: string }[]): string => few(parts.map(part => part.name), 12)

export function offerCard(offer: Offer): Card {
  const { source, licence, differences } = offer, at = `${source.source}${source.path ? `, folder ${source.path}` : ""}${source.commit ? `, at commit ${source.commit.slice(0, 12)}` : ""}`
  const skills = of(offer, "skill"), connectors = of(offer, "connector"), workers = of(offer, "worker"), shared = of(offer, "shared")
  if (differences) return {
    title: `Take over what is new in ${quote(offer.title)}?`,
    says: [`From ${at}.`, ...differences.map(item => (item.what === "gone" ? item.says[0]! : `${item.tool}: ${item.says[0]!}`)), "Without a yes everything stays as it is."],
    shows: [
      ...differences.filter(item => item.what !== "gone").map(item => ({ label: `What is different in ${item.tool}`, text: item.says.slice(1).join("\n"), strange: true })),
      // A difference shows single lines. What agents will read is the whole.
      ...skills.flatMap(part => part.files.map(file => ({ label: `${part.name}/${file.path}, as it will be`, text: file.text, strange: true }))),
    ], mind: offer.mind,
    answers: offer.parts.length ? [{ key: "yes", label: "Take it over" }, { key: "no", label: "Leave it" }] : [{ key: "no", label: "Close" }], needs: "owner",
  }
  const says = [
    `This is ${FORMS[offer.format]}, from ${at}.`,
    ...(skills.length ? [`You get ${count(skills.length, "skill")}: ${names(skills)}. Agents who make things may read ${skills.length === 1 ? "it" : "them"}. Whoever judges the work gets none of it.`] : []),
    ...(connectors.length ? [`${connectors.length === 1 ? "It has a server" : "It has servers"} that can become a connector: ${names(connectors)}. You try each one first and choose what agents may do with it.`] : []),
    ...(workers.length ? [`${count(workers.length, "text")} for workers can be added as a draft: ${names(workers)}. Nobody uses it until you give it a step.`] : []),
    ...(shared.length ? [`It offers ${names(shared)}. After that you are asked for everything that gets a say in your factory.`] : []),
    ...(offer.holds.length ? [`It lists ${count(offer.holds.length, "plugin")}: ${names(offer.holds)}. Choose one to look at it.`] : []),
    ...(offer.parts.length || offer.holds.length ? [] : ["There is nothing in it that a factory can use."]),
    ...(offer.reaches.length ? [`If you add a server, questions of your agents go to ${few(offer.reaches)}.`] : []),
    ...offer.secrets.map(item => `${item.what} is needed, called ${item.name}. ${item.exists ? "One with this name is in your vault." : "You put it into the vault yourself."}`),
    ...offer.runs.map(item => `Runs the program ${item.image} in a container of its own.`),
  ]
  const changed = offer.parts.filter(part => "changed" in part && part.changed.length)
  return {
    title: offer.parts.length ? `Add ${quote(offer.title)} by ${quote(offer.by)}?` : `${quote(offer.title)} by ${quote(offer.by)}`, says,
    shows: [
      ...offer.parts.map(part => ({ label: `${part.kind} ${part.name}`, text: part.says, strange: part.kind !== "connector" })),
      ...(changed.length ? [{ label: "What was translated", text: changed.map(part => `${part.name}: ${"changed" in part ? part.changed.join(" ") : ""}`).join("\n"), strange: false }] : []),
      ...(offer.left.length ? [{ label: "What is left out, and why", text: offer.left.map(item => `${item.what}: ${item.why}.`).join("\n"), strange: false }] : []),
    ],
    mind: [...offer.mind, ...(licence.name && !offer.mind.some(line => line.startsWith(licence.name!)) ? [`Licence ${licence.name}. ${licence.says}`] : []), ...(skills.length + workers.length ? ["Nobody has checked whether these texts help or do harm. An agent may do what they say, inside its sealed computer."] : [])],
    answers: offer.parts.length ? [{ key: "yes", label: "Add" }, { key: "no", label: "Do not add" }] : [{ key: "no", label: "Close" }], needs: "owner",
  }
}
