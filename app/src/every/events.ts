// What can happen in a factory, for somebody who chooses what they are told. The list is that of api/contract.ts, which is not
// for a browser, so it stands here once more, in words. A test holds the two together.

export const EVENTS: Record<string, string> = {
  "goal.created": "A goal began", "goal.changed": "A goal changed", "goal.done": "A goal is done", "goal.canceled": "A goal was stopped",
  "task.changed": "A task went on", "task.merged": "A task is in the project", "attempt.started": "An agent began with a task", "attempt.ended": "An agent ended its work on a task", "agent.changed": "An agent does something else", "message.posted": "Somebody said something", "message.changed": "A message was changed or deleted", "turn.changed": "An agent reads or answers a message", "exchange.changed": "Agents talk something over", "wish.changed": "A wish from a talk moved on",
  "question.asked": "An agent asks something", "question.answered": "A question was answered", "decision.made": "Something was decided", "finding.reported": "An agent found a fault", "validation.ended": "A finished goal was checked",
  "change.waits": "A change waits for a yes", "change.commented": "Somebody remarked on a change", "change.merged": "A change is in the project",
  "release.ready": "A release is ready", "release.failed": "A release did not work", "release.live": "A release went live", "release.rolled_back": "A release went back to the one before",
  "place.fault": "Something that is live has a fault", "place.well": "Something that is live works again", "copy.failed": "A copy did not work", "domain.ready": "An address works",
  "ask.made": "A program asks for a yes", "ask.settled": "A yes or a no was given", "job.changed": "Long work went on", "chat.answered": "A conversation has an answer", "improvement.changed": "An improvement moved on", "improvement.asks": "An improvement asks whether it may begin", "work.held": "The work was paused", "work.resumed": "The work goes on again",
  "limit.reached": "A limit is reached", "trouble.began": "Something is wrong with the factory", "trouble.ended": "The factory is well again", "program.joined": "An outside agent came in", "program.stopped": "An outside agent was shut out", log: "A line for the log",
}
