// The Open Factory Spec that this Daychain reads, and the check against its schemas.

import automation from "../spec/0.2.0/schemas/automation.schema.json"
import suite from "../spec/0.2.0/schemas/benchmark-suite.schema.json"
import task from "../spec/0.2.0/schemas/benchmark-task.schema.json"
import common from "../spec/0.2.0/schemas/common.schema.json"
import exported from "../spec/0.2.0/schemas/component-exports.schema.json"
import factory from "../spec/0.2.0/schemas/factory.schema.json"
import imported from "../spec/0.2.0/schemas/import.schema.json"
import runner from "../spec/0.2.0/schemas/runner.schema.json"
import scorer from "../spec/0.2.0/schemas/scorer.schema.json"
import settings from "../spec/0.2.0/schemas/settings.schema.json"
import webhook from "../spec/0.2.0/schemas/webhook.schema.json"
import worker from "../spec/0.2.0/schemas/worker.schema.json"
import { extras } from "./extras"
import { createChecker } from "./schema"

export const spec = "0.2.0"

export const check = createChecker({
  "automation.schema.json": automation, "benchmark-suite.schema.json": suite, "benchmark-task.schema.json": task, "common.schema.json": common,
  "component-exports.schema.json": exported, "factory.schema.json": factory, "import.schema.json": imported, "runner.schema.json": runner,
  "scorer.schema.json": scorer, "settings.schema.json": settings, "webhook.schema.json": webhook, "worker.schema.json": worker,
  daychain: extras,
})
