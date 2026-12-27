// Read by the type check only. The words of the catalogue are those of the service and of the engine. When one of them gets another state,
// this file does not compile until the catalogue has it too.

import type { Checkpoint, Contract, EngineAction, Finding, Goal, MemoryDoc, Outcome, Question } from "../../engine/src/contract"
import type { Assertion, Evidence, Verdict } from "../../engine/src/computer/contract"
import type { Automation } from "../../engine/src/loop/automations"
import type { Change, Said, State, Try } from "../../server/src/loop"
import type { Agent, AttemptOutcome, ChatMessage, MessageKind, ProposalKind, Role, TaskStatus } from "../../server/src/protocol"
import type { DECIDED_BY, ErrorCode as ClientError, HoldReason } from "../../shell/connect/contract/client-contract"
import type { ErrorCode, Input, Output } from "../contract"

type Has<Whole, Part> = [Part] extends [Whole] ? true : false
type Same<A, B> = Has<A, B> extends true ? Has<B, A> : false
type Item<T> = T extends (infer I)[] ? I : never

type Task = Output<"tasks.get">["task"]
export const same: [
  Same<Task["status"], TaskStatus>,
  Same<Output<"goals.get">["goal"]["state"], Goal["state"]>,
  Has<Output<"attempts.get">["attempt"]["outcome"], AttemptOutcome>,
  Has<"refused" | Output<"attempts.get">["attempt"]["outcome"], Outcome>,
  Same<Output<"agents.get">["agent"]["state"], Agent["state"]>,
  Has<Item<Output<"messages.list">["items"]>["kind"], MessageKind>,
  Same<Output<"questions.get">["class"], keyof typeof DECIDED_BY>,
  Has<"open" | "answered" | "withdrawn", Question["state"]>,
  Same<Item<Output<"findings.list">["items"]>["severity"], Finding["severity"]>,
  Same<Item<Output<"findings.list">["items"]>["state"], Finding["state"]>,
  Has<{ goal: string; version: number; digest: string }, Pick<Contract, "goal" | "version" | "digest">>,
  Same<Item<Output<"contracts.get">["assertions"]>["surface"], Assertion["surface"]>,
  Same<Item<Output<"proof.list">["items"]>["kind"], Evidence["kind"]>,
  Same<Item<Item<Output<"validations.list">["items"]>["verdicts"]>["result"], Verdict["result"]>,
  Same<Item<Input<"work.resume">["lifts"]>, HoldReason>,
  Same<Input<"autonomy.set">["step"], Checkpoint>,
  Same<Output<"me.get">["person"]["role"], Role>,
  Same<Output<"memory.get">["note"]["status"], MemoryDoc["status"]>,
  Same<Item<Output<"improvements.list">["items"]>["state"], State>,
  Same<Item<Output<"signals.list">["items"]>["source"], Said["source"]>,
  Same<Item<Output<"improvements.get">["goals"]>["state"], Try["state"]>,
  Has<Item<Output<"improvements.get">["events"]>["what"], Change["what"]>,
  Same<Item<Output<"automations.list">["items"]>["state"], Automation["state"]>,
  Same<Item<Output<"chats.get">["items"]>["state"], ChatMessage["state"]>,
  Has<ErrorCode, ClientError>,
  Has<ProposalKind, "pause" | "resume" | "idea" | "direct">,
  Has<EngineAction["kind"], "goal.create" | "question.answer">,
] = [true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true, true]
