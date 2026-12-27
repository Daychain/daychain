// What people ask, with a short answer and the way there. An answer whose place this factory has not is not shown, and a test
// holds that each place and each page behind an answer is there.

import type { PageId } from "./pages"

export type Answer = {
  id: string
  asks: string
  says: string
  /** Other words for it. */
  find: string
  /** An action of the app, or a page of the settings with the words for its button. */
  go: { action: string; name?: string } | { page: string; name: string }
  /** Where more of it stands: a page of the docs, and one of its parts. */
  more?: { page: PageId; part: string }
}

export const ANSWERS: readonly Answer[] = [
  { id: "wish", asks: "How do I get something made?", says: "Say on Home what you want, in your own words. Quin makes points of it that can be tried, and nothing is built before you agreed to them.", find: "start begin wish goal new idea build feature order begin", go: { action: "goal.new" }, more: { page: "product", part: "5-4-a-wish" } },
  { id: "todo", asks: "What do I have to do?", says: "Only what waits for you on Home. Everything else goes on, and “For you” also shows what was decided without you.", find: "waits question answer decide task mine for you", go: { action: "go.foryou", name: "Open “For you”" }, more: { page: "product", part: "5-2-for-you" } },
  { id: "proof", asks: "How do I know that it really works?", says: "Open the goal and look at its result. Every point says whether it was tried and what was seen. What nobody could try says so too.", find: "proof proven tested quality sure trust done finished", go: { action: "go.work", name: "Show all work" }, more: { page: "the-daychain-way", part: "1-done-means-proven-protection" } },
  { id: "different", asks: "It works, but I want it different. What now?", says: "Open the goal, press “Try it”, point at the place and say what you expected. The team makes it so and tries it again.", find: "wrong not right change fix repair point try", go: { action: "go.work", name: "Show all work" }, more: { page: "product", part: "5-5-try-it-and-something-is-not-right" } },
  { id: "stop", asks: "How do I stop everything?", says: "Pause the factory. Whoever is at work finishes the step, and nothing new starts until you let it go on.", find: "stop pause halt emergency wait hold", go: { action: "pause.all" } },
  { id: "limit", asks: "How much may it use?", says: "You set how much a day, a goal and a task may use. At a limit the work stops, and goes on when you raise it or a new day begins.", find: "money cost price limit budget spend expensive bill dollar", go: { page: "setting:money", name: "Open the limits" }, more: { page: "the-daychain-way", part: "12-nothing-is-free" } },
  { id: "talk", asks: "How do I talk with one colleague?", says: "Open the colleague under Team and write to them. Whoever is at work reads it at the next step, answers, and goes on.", find: "write message chat ask agent colleague quin talk", go: { action: "go.colleagues", name: "Open the team" }, more: { page: "messages", part: "4-you-write-to-a-colleague" } },
  { id: "invite", asks: "How does somebody else get in?", says: "Invite them. They get a way in that works once, and you say whether they may look, work with it, or decide.", find: "invite person people member team share access role colleague friend", go: { action: "people.invite" }, more: { page: "desktop-client", part: "7-people-and-devices" } },
  { id: "phone", asks: "Can I use it on my phone?", says: "Yes. Connect the phone once, and it shows the same factory: what waits for you, your goals and your messages.", find: "phone mobile iphone android device tablet", go: { action: "people.phone" }, more: { page: "product", part: "the-phone" } },
  { id: "key", asks: "Where does a password or a key go?", says: "Into the vault, and never into a message. You type it in a window of its own, and no agent gets to see it.", find: "password secret key token api vault credential sign in", go: { action: "go.vault", name: "Open the vault" }, more: { page: "extend", part: "1-the-vault" } },
  { id: "live", asks: "How does it get to my customers?", says: "When something is ready you see what is new for them, what was proven and what could go wrong, and nothing goes out before your yes. Live also says when this factory cannot do it by itself yet.", find: "live deploy publish release customers website online", go: { action: "go.live", name: "Open Live" }, more: { page: "live", part: "2-what-you-see-and-decide" } },
  { id: "github", asks: "How does it work with GitHub?", says: "Connect the repository. Issues from there come in as improvements, and you decide what is written there.", find: "github issues repository tracker git", go: { action: "go.github", name: "Open GitHub" }, more: { page: "github", part: "connect-a-repository" } },
  { id: "agents", asks: "Can Claude Code or Codex work with it?", says: "Yes, as an outside agent with a name and limits of its own. You see what each one did, and end it with one press.", find: "claude code codex cursor mcp outside agent other api command line", go: { action: "guests.connect" }, more: { page: "api", part: "an-outside-agent-is-a-named-member" } },
  { id: "beside", asks: "How do I see two things at once?", says: "Split the pane, drag a tab to a side, or press “Arrange” at the top. Each goal remembers how you left it.", find: "split pane arrange layout side window tab beside", go: { action: "pane.right" }, more: { page: "product", part: "panes" } },
  { id: "keys", asks: "Can I change the keys?", says: "Yes, every one. If another action has that key already you are told, and can put everything back.", find: "keyboard shortcut hotkey keys change", go: { page: "setting:keyboard", name: "Open the keyboard" }, more: { page: "product", part: "keys" } },
  { id: "factories", asks: "Can I have more than one factory?", says: "Yes, on this computer or on others. The app shows all of them, and Home puts together what waits for you in each.", find: "second several other computer server remote company team", go: { action: "go.factories", name: "Open the factories" }, more: { page: "desktop-client", part: "3-ways-to-connect" } },
  { id: "away", asks: "It does not answer. Is something lost?", says: "What you see then is the last that was heard, and what you typed stays in its field. The app tries again by itself.", find: "offline down away connection lost error answer broken", go: { action: "go.trouble", name: "See what is wrong" }, more: { page: "desktop-client", part: "4-states-in-words" } },
  { id: "leaves", asks: "What leaves this computer?", says: "One page lists what goes out and to whom, and what is not allowed stays closed.", find: "privacy private data leaves cloud security safe secret send", go: { page: "setting:leaves", name: "See what leaves" }, more: { page: "extend", part: "1-the-vault" } },
]
