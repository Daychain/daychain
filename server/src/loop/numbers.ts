// Every number that was chosen and not measured, in one place, so that it can be changed when somebody has measured it. docs/product.md, sections 7 and 11.

const MINUTE = 60_000, HOUR = 60 * MINUTE
export const DAY = 24 * HOUR

/** Points of the order. */
export const POINTS = {
  severity: 30,
  /** For each doubling of how often it was seen, up to `often`. All that comes from outside gives at most `oftenOutside`. */
  doubling: 10, often: 40, oftenOutside: 10,
  broken: 20,
  member: 20, outsider: 10,
  cameBack: 30,
  own: 10,
  /** A fault that was seen now, falling to nothing. */
  fresh: 20, freshFor: 14 * DAY,
  /** A wish that waits, rising from nothing. */
  waiting: 20, waitingFor: 28 * DAY,
} as const

export const WATCH_MS = 14 * DAY
/** How the team works is compared over four weeks on each side. */
export const COMPARE_MS = 28 * DAY
/** After so long without enough cases nobody can say whether it helped. */
export const COMPARE_MOST_MS = 84 * DAY
export const CASES = 10
/** A number has to change by at least a quarter. Things are reported when they are at their worst, so some change is only chance. */
export const CHANGED = 0.75

export const QUIET_MS = 90 * DAY
export const REPORTS_KEPT_MS = 365 * DAY
export const DELIVERIES_KEPT_MS = 30 * DAY
/** New keys from one source in one project in a day. Each program that reports for somebody, and each address for other services, counts for itself. */
export const NEW_A_DAY = 200
export const NEW_A_DAY_LENT = 50
/** For an address where nothing is signed. Its key stands in a form or in a page, where anybody can take it. */
export const NEW_A_DAY_UNSIGNED = 50
export const OPEN_MOST = 600
/** So many of them may come from outside, and so many only from programs. The rest is kept for the people here and for what the factory sees. */
export const OPEN_OUTSIDE = 400
/** Of those, what is not signed fills no more than this. So there is always room for the tracker and for services that sign. */
export const OPEN_UNSIGNED = 300
export const OPEN_LENT = 100

export const TITLE = 200
export const TEXT = 2_000
/** The most that is read of one report. What is longer is no report. A stranger can send as many as they like, so of theirs less is read before it is cleaned. */
export const READ = 256_000
export const READ_OUTSIDE = 4 * TEXT
/** From outside nothing is worse than this. */
export const OUTSIDE_WORST = 1
/** How bad something is as long as nobody here has said it. What came from outside gets nothing for it. */
export const ASSUMED = 1

/** Two are shown as perhaps the same when so much of the shorter title is in the other one, and so many are shown at most. */
export const LIKE_SHARE = 0.6
export const LIKE_MOST = 50

/** Starting by itself. */
export const STARTS_A_DAY = 3
export const PART_OF_GOAL = 1 / 2
export const PART_OF_DAY = 1 / 4
/** So many that did not help, and it stops. For one improvement, and for the project when they follow each other. */
export const FAILED_MOST = 2
export const LEAST_BAD = 1
/** After "not now" the same one is not asked about for so long, and nothing at all for this long. */
export const LATER_MS = 7 * DAY
export const REST_MS = DAY
/** After the engine said no, it is not asked about the same one for so long. */
export const REFUSED_MS = 6 * HOUR
/** A start that the engine did not answer for so long is taken back. By then nobody remembers that they wanted it. */
export const UNANSWERED_MS = DAY
/** When a repair has stood still for so long, a person is told once that nothing else begins before it. */
export const STILL_MS = DAY
/** What was put away by itself in this time is told in a line above the list. */
export const PUT_AWAY_MS = 7 * DAY

/** How often it looks by itself, and how often it tidies up. */
export const TICK_MS = 15_000
/** Whether a repair is on the main branch, and its number, are asked for so often. */
export const LOOK_MS = 10 * 60_000
/** How often an engine is asked for refusals that come again and again. It reads four weeks of its record for that. */
export const REFUSALS_MS = 6 * HOUR
/** The same trouble is said again after so long. */
export const SAID_MS = HOUR
export const TIDY_MS = HOUR

// ── Addresses for other services ─────────────────────────────────────────────

export const INLETS_MOST = 20
/** What one address takes in a minute. */
export const INLET_A_MINUTE = 60
/** What is signed has to be read before anybody knows whether it is right. So there is an end to that as well, far above what the service itself may send. */
export const INLET_READ_A_MINUTE = 600
export const INLET_BYTES = 1_000_000
/** So many lines of what came in are kept for each. */
export const INLET_KEPT = 200
/** Without a number of its own, the same words within this time are one message that was sent twice. */
export const INLET_SAME_MS = 10 * MINUTE
/** A signature counts for so long. It is what Standard Webhooks proposes. */
export const INLET_SIGNED_MS = 5 * MINUTE

// ── The window on GitHub ─────────────────────────────────────────────────────

/** How often it looks whether something is due, and how often it reads. Most answers are "nothing new", which cost GitHub and us nothing. Messages make it faster. */
export const GITHUB_TICK_MS = 30_000
export const READ_EVERY_MS = 5 * MINUTE
/** Messages can come in crowds. */
export const READ_SOONEST_MS = 10_000
/** So many parts of a hundred in one go, so that a large repository does not keep others waiting. */
export const PARTS_A_PASS = 20
/** Issues that nothing was heard of are looked at once a day, because one that is moved or deleted just stops being in the list. */
export const LOOKS_A_PASS = 5
/** So many of those that found no room come in at one look, the newest first, as long as there is room. When there is none it is tried again after an hour. */
export const WAITING_A_PASS = 50
export const WAITING_AGAIN_MS = HOUR
/** So many parts are read with the newest first, before all open ones are read from the oldest on. */
export const NEWEST_PARTS = 5
/** Parts of a list, the largest first. A part that is too large for one answer is asked for again in smaller ones. */
export const PAGE_SIZES = [100, 25, 5, 1] as const
export const PAGES_MOST = 50
/** After a failure it waits longer and longer, up to this. A key that was refused stays refused until somebody does something. */
export const WAIT_MOST_MS = HOUR
export const KEY_WAIT_MS = 6 * HOUR
/** A line that breaks now and then is nobody's concern. */
export const FAILS_TOLD = 5
/** GitHub's own limits are over within an hour. So a wish for more than this is taken for a mistake, and it is tried once more then. From the second on a person is told. */
export const RATE_MOST_MS = 4 * HOUR
export const RATE_TOLD_MS = 2 * HOUR
/** All kinds of texts together. GitHub itself allows 500 in an hour and shuts out programs that come near. */
export const WRITES_AN_HOUR = 30
export const ISSUES_A_DAY = 3
/** So many in one go, a second apart, as GitHub asks for. */
export const WRITES_A_PASS = 5
export const APART_MS = 1_000
/**
 * How long something without an answer is left alone before it is looked for. GitHub gives up on a request after ten seconds, and the engine stops
 * waiting after thirty. Whoever looks earlier can find nothing, write again, and have it twice.
 */
export const LOOK_AFTER_MS = MINUTE
/** The list on GitHub can lag behind a little, so it is read again from this long before the last change. */
export const LAG_MS = MINUTE
