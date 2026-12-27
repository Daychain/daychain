// The pages of the settings, in the order of docs/product.md, 5.13. Which settings stand on a page follows from
// extend/settings.ts and nothing else: this only says how its pages are called here, and which pages show something that is
// no setting, such as the record.

import {
  IconAdjustmentsHorizontal,
  IconBell,
  IconBrandGithub,
  IconClock,
  IconCoin,
  IconCpu,
  IconExternalLink,
  IconFlag,
  IconFolder,
  IconHistory,
  IconKey,
  IconKeyboard,
  IconPlug,
  IconRobot,
  IconServer,
  IconShieldCheck,
  IconSun,
  IconUser,
  IconUsers,
} from "@tabler/icons-react"
import type { Page, Setting } from "../../../extend/settings"
import type { TablerIcon } from "../ui/Icon"
import { TITLES, type PlaceId } from "./titles"

export type { PlaceId }

export type Place = {
  id: PlaceId
  title: string
  Icon: TablerIcon
  group: "" | "factory" | "people" | "app" | "computer"
  /** Which page of the map stands here. Several pages show no setting of the map. */
  of?: Page
  /** Other words that people look for it by. */
  words: string
}

const ALL: readonly Omit<Place, "title">[] = [
  { id: "quick", Icon: IconAdjustmentsHorizontal, group: "", words: "start first most used common overview" },
  { id: "money", Icon: IconCoin, group: "factory", of: "money", words: "cost costs budget spend spending price money bill dollars usage limit" },
  { id: "models", Icon: IconCpu, group: "factory", of: "models", words: "claude gpt codex provider llm sign in account subscription plan" },
  { id: "team", Icon: IconUsers, group: "factory", of: "team", words: "agents workers colleagues names skills tone instructions" },
  { id: "protection", Icon: IconShieldCheck, group: "factory", of: "protection", words: "approval permission safety security rules ask" },
  { id: "project", Icon: IconFolder, group: "factory", of: "project", words: "folder repository checks tests setup container image" },
  { id: "connections", Icon: IconPlug, group: "factory", of: "tools", words: "connector plugin mcp slack linear skill library service tool" },
  { id: "vault", Icon: IconKey, group: "factory", of: "keys", words: "key secret password 1password token api" },
  { id: "automations", Icon: IconClock, group: "factory", of: "automations", words: "schedule cron nightly by itself trigger improvements" },
  { id: "github", Icon: IconBrandGithub, group: "factory", words: "issues sync pull request" },
  { id: "people", Icon: IconUser, group: "people", of: "people", words: "invite team user role owner member viewer phone device" },
  { id: "guests", Icon: IconRobot, group: "people", words: "claude code codex mcp api agent external program" },
  { id: "look", Icon: IconSun, group: "app", of: "look", words: "theme dark light font size contrast colour appearance hide file export import take along" },
  { id: "alerts", Icon: IconBell, group: "app", of: "alerts", words: "notification notify message mail sound" },
  { id: "keyboard", Icon: IconKeyboard, group: "app", words: "shortcut shortcuts keys hotkey" },
  { id: "machine", Icon: IconServer, group: "computer", of: "machine", words: "update version backup copy restore memory port doctor log broken wrong repair" },
  { id: "leaves", Icon: IconExternalLink, group: "computer", words: "privacy data telemetry network outside internet address" },
  { id: "record", Icon: IconHistory, group: "computer", words: "audit log history who did what export" },
  { id: "organization", Icon: IconFlag, group: "computer", of: "organization", words: "company sso retention policy rules shared import enforced" },
]
export const PLACES: readonly Place[] = ALL.map((each) => ({ ...each, title: TITLES[each.id] }))

export const placeOf = (id: string): Place | undefined => PLACES.find((each) => each.id === id)

/** The page on which a setting stands. The switches for issues have a page of their own. */
export const pageOfSetting = ({ key, page }: Pick<Setting, "key" | "page">): PlaceId => (key === "issues" ? "github" : PLACES.find(({ of }) => of === page)!.id)
