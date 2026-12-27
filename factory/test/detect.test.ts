// One small project per language and package manager. Only files are read, so
// these need none of the languages.

import { afterAll, expect, test } from "bun:test"
import { symlinkSync } from "node:fs"
import { join } from "node:path"
import type { Said } from "../src/contract"
import { look } from "../src/detect"
import { wordsOf } from "../src/text"
import { clean, folder, good } from "./disk"

afterAll(clean)

type Expected = { made?: string | null; from?: string | null; image?: string; setup?: string[]; checks?: Record<string, string>; start?: string | null; port?: number; hosts?: string[]; gate?: string | null; notes?: RegExp[] }
const line = (words: string[]): string => (words[0] === "sh" ? words[2]! : words.join(" "))

async function see(files: Record<string, string>, said?: Said): Promise<Required<Omit<Expected, "notes">> & { notes: string[] }> {
  const found = good(await look(folder(files), said)), { recipe } = found
  return {
    made: found.made, from: found.from, gate: found.gate, notes: found.notes, image: recipe?.image ?? "", setup: recipe?.setup.map(line) ?? [], hosts: recipe?.allowHosts ?? [],
    checks: Object.fromEntries(Object.entries(recipe?.checks ?? {}).map(([name, words]) => [name, line(words)])),
    start: recipe?.services[0] ? line(recipe.services[0].command) : null, port: recipe?.services[0]?.port ?? 0,
  }
}
const pkg = (value: object): string => JSON.stringify(value)

const projects: [name: string, files: Record<string, string>, expected: Expected][] = [
  ["Node with npm and Vite", { "package.json": pkg({ scripts: { test: "vitest run", lint: "eslint .", dev: "vite", build: "vite build" }, devDependencies: { vite: "7", vitest: "3" } }), "package-lock.json": "{}" },
    { made: "Node with npm", image: "node:26.15.0-bookworm-slim", setup: ["npm ci"], checks: { test: "npm test", lint: "npm run lint", build: "npm run build" }, start: "npm run dev", port: 5173, hosts: ["registry.npmjs.org"], gate: "test", notes: [] }],
  ["a port in the Vite settings", { "package.json": pkg({ scripts: { dev: "vite" }, devDependencies: { vite: "7" } }), "vite.config.ts": "export default { server: { port: 4000 } }" },
    { start: "npm run dev", port: 4000, gate: null, notes: [/No way to test/] }],
  ["Express with a port in the code", { "package.json": pkg({ scripts: { start: "node server.js", test: "node --test" }, dependencies: { express: "5" }, engines: { node: "^20" } }), "server.js": "app.listen(process.env.PORT || 8088)" },
    { image: "node:20-bookworm-slim", setup: ["npm install"], start: "npm run start", port: 8088 }],
  ["a tool for the terminal does not pretend to be a website", { "package.json": pkg({ scripts: { start: "node cli.js", test: "echo \"Error: no test specified\" && exit 1" } }), ".nvmrc": "lts/jod" },
    { image: "node:22-bookworm-slim", setup: [], checks: {}, gate: null, start: null, notes: [/"start" may start the product/, /No way to test/] }],
  ["tests that keep watching", { "package.json": pkg({ scripts: { test: "jest --watch" }, devDependencies: { jest: "30" } }) }, { checks: { test: "npm test -- --watch=false" }, notes: [/keeps watching/, /how the product starts/] }],
  ["tests without a script", { "package.json": pkg({ devDependencies: { vitest: "3" } }) }, { checks: { test: "npx vitest run" } }],
  ["pnpm with workspaces", {
    "package.json": pkg({ packageManager: "pnpm@10.2.0+sha512.abc", scripts: {} }), "pnpm-lock.yaml": "", "pnpm-workspace.yaml": "packages: ['apps/*', 'packages/*', '!packages/old']",
    "apps/web/package.json": pkg({ name: "@acme/web", scripts: { dev: "next dev -p 3100", test: "vitest run" }, dependencies: { next: "16" } }), "packages/ui/package.json": pkg({ name: "ui", scripts: { typecheck: "tsc" } }), "packages/old/package.json": pkg({ name: "old", scripts: { lint: "x" } }),
  }, { made: "Node with pnpm", setup: ["npx --yes pnpm@10.2.0 install --frozen-lockfile"], checks: { test: "npx --yes pnpm@10.2.0 --recursive --if-present run test", typecheck: "npx --yes pnpm@10.2.0 --recursive --if-present run typecheck" }, start: "npx --yes pnpm@10.2.0 --filter @acme/web run dev", port: 3100 }],
  ["several apps", { "package.json": pkg({ workspaces: ["apps/*"], scripts: { test: "turbo test" } }), "apps/a/package.json": pkg({ name: "a", scripts: { dev: "next" }, dependencies: { next: "1" } }), "apps/b/package.json": pkg({ name: "b", scripts: { dev: "astro dev" }, dependencies: { astro: "1" } }) },
    { start: null, notes: [/apps\/a, apps\/b/] }],
  ["old Yarn", { "package.json": pkg({ scripts: { test: "jest" }, dependencies: { a: "1" } }), "yarn.lock": "" }, { made: "Node with Yarn", setup: ["npx --yes yarn@1 install --frozen-lockfile"], checks: { test: "npx --yes yarn@1 run test" }, hosts: ["registry.npmjs.org", "registry.yarnpkg.com"] }],
  ["new Yarn", { "package.json": pkg({ scripts: { test: "jest" }, dependencies: { a: "1" } }), "yarn.lock": "", ".yarnrc.yml": "", ".yarn/releases/yarn-4.9.0.cjs": "" }, { setup: ["node .yarn/releases/yarn-4.9.0.cjs install --immutable"], checks: { test: "node .yarn/releases/yarn-4.9.0.cjs run test" } }],
  ["Bun", { "package.json": pkg({ scripts: { dev: "bun --hot src/index.ts" }, devDependencies: { "@types/bun": "1" } }), "bun.lock": "", "src/index.ts": "Bun.serve({ port: 3456 })", "src/a.test.ts": "" }, { made: "Bun", image: "oven/bun:1", setup: ["bun install --frozen-lockfile"], checks: { test: "bun test" }, start: "bun run dev", port: 3456 }],
  ["Deno", { "deno.jsonc": '{ // the tasks\n "tasks": { "dev": "deno serve --port 9000 main.ts" } }', "main.ts": "", "main_test.ts": "" }, { made: "Deno", checks: { test: "deno test", lint: "deno lint" }, start: "deno task dev", port: 9000 }],

  ["Python with pip and pytest", { "pyproject.toml": '[build-system]\nrequires = ["hatchling"]\n[project]\nname = "a"\ndependencies = ["pytest"]\n' }, { made: "Python with pip", image: "python:3.12-slim", setup: ["pip install --user . pytest"], checks: { test: "python -m pytest" }, hosts: ["pypi.org", "files.pythonhosted.org"] }],
  ["Python with uv and FastAPI", { "pyproject.toml": '[project]\nname = "a"\nrequires-python = ">=3.13,<4"\ndependencies = ["fastapi", "uvicorn"]\n[dependency-groups]\ndev = ["pytest", "ruff"]\n[tool.mypy]\nstrict = true\n', "uv.lock": "", "src/shop/main.py": "app = FastAPI()\n", "tests/test_a.py": "" },
    { made: "Python with uv", image: "python:3.13-slim", setup: ["pip install --user uv", "python -m uv sync --frozen"], checks: { test: "python -m uv run python -m pytest", lint: "python -m uv run python -m ruff check .", typecheck: "python -m uv run python -m mypy ." }, start: "python -m uv run python -m uvicorn --app-dir src shop.main:app --port 8000", port: 8000 }],
  ["Django with requirements", { "requirements.txt": "Django==5\n", "manage.py": "", "shop/tests.py": "", ".python-version": "3.11.4" }, { image: "python:3.11-slim", setup: ["pip install --user -r requirements.txt"], checks: { test: "python manage.py test" }, start: "python manage.py runserver 8000", port: 8000 }],
  ["Flask with Poetry", { "pyproject.toml": '[tool.poetry]\nname = "a"\n[tool.poetry.dependencies]\npython = "^3.10"\nflask = "*"\n', "poetry.lock": "", "app.py": "app = Flask(__name__)\n", "tests/test_a.py": "import unittest\n" }, { made: "Python with poetry", checks: { test: "python -m poetry run python -m unittest discover -s tests" }, start: "python -m poetry run python -m flask --app app run --port 5000", port: 5000 }],

  ["Go", { "go.mod": "module a\n\ngo 1.24.2\n", "main.go": 'http.ListenAndServe(":8090", nil)', "a_test.go": "" }, { made: "Go", image: "golang:1.24-bookworm", setup: ["go mod download"], checks: { test: "go test ./...", lint: "go vet ./...", build: "go build ./..." }, start: "go run .", port: 8090 }],
  ["Go with several modules", { "go.work": "go 1.25\nuse (\n ./api\n ./lib\n)\n", "api/go.mod": "module api", "lib/go.mod": "module lib", "lib/a_test.go": "" }, { image: "golang:1.25-bookworm", checks: { test: "go test ./api/... ./lib/...", lint: "go vet ./api/... ./lib/...", build: "go build ./api/... ./lib/..." }, start: null }],
  ["Rust", { "Cargo.toml": '[workspace]\nmembers = ["api"]\n', "api/Cargo.toml": '[dependencies]\naxum = "0.8"\n', "api/src/main.rs": 'TcpListener::bind("0.0.0.0:3000")' }, { made: "Rust with Cargo", image: "rust:1.100.1-bookworm", checks: { build: "cargo build --workspace", test: "cargo test --workspace" }, start: "cargo run", port: 3000 }],
  ["Ruby on Rails", { Gemfile: 'ruby "3.3.6"\ngem "rails"\ngem "rubocop"\n', "config/application.rb": "", "test/models/a_test.rb": "", "package.json": "{}" }, { made: "Ruby with Bundler", from: "Gemfile", image: "ruby:3.3.6-bookworm", setup: ["bundle install"], checks: { test: "bundle exec rails test", lint: "bundle exec rubocop" }, start: "bundle exec rails server --port 3000", port: 3000 }],
  ["Ruby with RSpec", { Gemfile: "gemspec\n", "a.gemspec": 's.add_development_dependency "rspec"', ".ruby-version": "ruby-3.2.1" }, { image: "ruby:3.2.1-bookworm", checks: { test: "bundle exec rspec" }, start: null }],
  ["Laravel", { "composer.json": pkg({ require: { php: "^8.3" }, "require-dev": { "laravel/pint": "1", "phpunit/phpunit": "11" } }), artisan: "", ".env.example": "", "app/A.php": "", "package.json": pkg({ scripts: { dev: "vite" } }) }, { made: "PHP with Composer", image: "composer:2", setup: ["composer install --no-interaction", "test -f .env || cp .env.example .env", "php artisan key:generate"], checks: { test: "php artisan test", lint: "php vendor/bin/pint --test" }, start: "php artisan serve --port=8000", port: 8000, notes: [/PHP \^8\.3, Composer/] }],
  ["PHP without a framework", { "composer.json": pkg({ "require-dev": { "phpunit/phpunit": "11" } }), "src/A.php": "" }, { checks: { test: "php vendor/bin/phpunit" }, start: null }],
  ["Java with Maven and Spring", { "pom.xml": "<properties><java.version>17</java.version></properties><artifactId>spring-boot-maven-plugin</artifactId>", mvnw: "", "src/main/java/A.java": "", "src/test/java/ATest.java": "", "src/main/resources/application.yml": "spring:\n  name: a\nserver:\n  port: 9090\n" }, { made: "Java with Maven", image: "eclipse-temurin:17-jdk", checks: { test: "./mvnw --batch-mode test", build: "./mvnw --batch-mode package -DskipTests" }, start: "./mvnw --batch-mode spring-boot:run", port: 9090 }],
  ["Kotlin with Gradle", { "settings.gradle.kts": "", "build.gradle.kts": 'plugins { kotlin("jvm") }\nkotlin { jvmToolchain(21) }', "src/main/kotlin/A.kt": "", "src/test/kotlin/ATest.kt": "" }, { made: "Kotlin with Gradle", image: "gradle:jdk21", setup: ["gradle dependencies"], checks: { test: "gradle test", build: "gradle assemble" }, start: null }],
  ["Android", { "settings.gradle": "", "app/build.gradle": "plugins { id 'com.android.application' }", "app/src/main/A.kt": "" }, { made: "Kotlin with Gradle", image: "", notes: [/Android SDK/] }],
  [".NET", { "Shop.sln": "", "src/Web/Web.csproj": '<Project Sdk="Microsoft.NET.Sdk.Web"><TargetFramework>net9.0</TargetFramework></Project>', "src/Web/Properties/launchSettings.json": '{"applicationUrl": "https://localhost:7001;http://localhost:5123"}', "tests/Web.Tests/Web.Tests.csproj": '<Project Sdk="Microsoft.NET.Sdk"><PackageReference Include="xunit" /></Project>', "src/Web/A.cs": "" }, { made: ".NET with NuGet", image: "mcr.microsoft.com/dotnet/sdk:9.0", setup: ["dotnet restore"], checks: { build: "dotnet build --no-restore", test: "dotnet test --no-restore" }, start: "dotnet run --project src/Web", port: 5123 }],
  ["Elixir with Phoenix", { "mix.exs": 'elixir: "~> 1.17", deps: [{:phoenix, "~> 1.8"}]', "test/a_test.exs": "", ".formatter.exs": "", "config/dev.exs": "http: [port: 4100]" }, { made: "Elixir with Mix", image: "elixir:1.17", checks: { test: "mix test", lint: "mix format --check-formatted", build: "mix compile" }, start: "mix phx.server", port: 4100 }],
  ["Swift with Vapor", { "Package.swift": '.package(url: "https://github.com/vapor/vapor.git", from: "4.0.0")', "Sources/App/main.swift": "", "Tests/AppTests/A.swift": "" }, { made: "Swift with Swift Package Manager", image: "swift:6.2", checks: { build: "swift build", test: "swift test" }, start: "swift run", port: 8080, hosts: ["github.com"] }],
  ["an Xcode project", { "App.xcodeproj/project.pbxproj": "", "App/A.swift": "" }, { image: "", notes: [/only be built on a Mac/] }],

  ["one project in a folder", { "README.md": "x", "backend/go.mod": "module a\ngo 1.26\n", "backend/a_test.go": "", "my web/package.json": pkg({ scripts: { test: "x" } }) }, { from: "backend/go.mod", checks: { test: "cd backend && go test ./...", lint: "cd backend && go vet ./...", build: "cd backend && go build ./..." }, notes: [/backend, my web/, /how the product starts/] }],
  ["tests behind a Makefile", { "package.json": "{}", Makefile: "build:\n\tx\ntest: build\n\ty\n" }, { checks: { test: "make test" }, gate: "test" }],
  ["databases", { "go.mod": "module a\n", "compose.yaml": "services:\n  db: { image: 'docker.io/library/postgres:17' }\n  cache: { image: redis }\n  app: { build: . }\n" }, { gate: "build", notes: [/no tests were found/i, /how the product starts/, /postgres, redis/] }],
  ["nothing it knows", { "main.zig": "" }, { made: null, from: null, image: "", gate: null, notes: [/does not know/] }],
  ["another language further down", { "package.json": pkg({ scripts: { test: "x", start: "y" } }), "pnpm-workspace.yaml": 'packages: ["apps/*"]\n', "apps/web/package.json": "{}", "apps/web/a.ts": "", "apps/api/go.mod": "module a\n", "apps/api/a.go": "", "docs/requirements.txt": "x" }, { made: "Node with npm", notes: [/^There is also Go \(apps\/api\/go\.mod\) here\. .*nothing checks the rest yet/, /port/] }],
  ["broken files", { "package.json": "{ not json" }, { made: "Node with npm", gate: null, notes: [/^package\.json cannot be read, because there is a mistake in it/, /No way to test or build/, /how the product starts/] }],
  ["a file with notes in it", { "deno.jsonc": '{ // Our tasks\n  "tasks": { "test": "deno test" } }', "a.ts": "" }, { made: "Deno", checks: { test: "deno task test", lint: "deno lint" } }],
]

test.each(projects)("%s", async (_name, files, { notes, ...expected }) => {
  const seen = await see(files)
  expect(seen).toMatchObject(expected)
  if (expected.checks) expect(seen.checks).toEqual(expected.checks)
  if (notes) {
    expect(seen.notes).toHaveLength(notes.length)
    for (const note of notes) expect(seen.notes.some(text => note.test(text))).toBe(true)
  }
})

test("what the person says wins", async () => {
  expect(await see({ "main.zig": "" }, { image: "acme/zig:1", check: "zig build test", start: "zig build run && true", port: 7000 })).toMatchObject({ image: "acme/zig:1", checks: { test: "zig build test" }, start: "zig build run && true", port: 7000, gate: "test" })
  expect(wordsOf("npm test")).toEqual(["npm", "test"])
  expect(wordsOf("npm test && echo $A")).toEqual(["sh", "-c", "npm test && echo $A"])
})

test("the runners of the box are what a plain project gets", async () => {
  const box = (name: string): any => Bun.YAML.parse(require("node:fs").readFileSync(join(import.meta.dir, `../../packs/daychain/runners/${name}.yaml`), "utf8"))
  const plain: [string, Record<string, string>][] = [
    ["node", { "package.json": pkg({ scripts: { test: "x" }, dependencies: { a: "1" } }), "package-lock.json": "" }],
    ["python", { "pyproject.toml": '[project]\nname = "a"\n[tool.pytest.ini_options]\n' }],
    ["rust", { "Cargo.toml": '[package]\nname = "a"\n' }],
  ]
  for (const [name, files] of plain) {
    const { recipe } = good(await look(folder(files))), runner = box(name)
    expect(recipe).toMatchObject({ image: runner.platform.linux.dockerImage, checks: runner["x-daychain"].checks, env: runner["x-daychain"].env ?? {}, limits: { cpus: runner.instanceShape.vcpus, memoryMb: runner.instanceShape.memoryGb * 1024 } })
    expect(recipe!.setup.map(words => words.join(" "))).toEqual(runner.setupCommands)
  }
})

test("where the project comes from, and what it is", async () => {
  const at = async (url: string) => good(await look(folder({ ".git/config": `[core]\n\tbare = false\n[remote "origin"]\n\turl = ${url}\n\tfetch = x\n` }))).repository
  expect(await at("git@github.com:acme/shop.git")).toEqual({ owner: "acme", name: "shop", codeForge: "github" })
  expect(await at("https://user:secret@gitlab.com/acme/web/shop.git")).toEqual({ owner: "acme/web", name: "shop", codeForge: "gitlab" })
  expect(await at("ssh://git@git.acme.example:2222/acme/shop")).toEqual({ owner: "acme", name: "shop", codeForge: "git.acme.example" })
  expect((await at("../elsewhere")).owner).toBe("local")

  const about = async (text: string) => good(await look(folder({ "README.md": text }))).about
  expect(await about("# Todo\n\n[![CI](a)](b)\n\nA **todo list** for [families](x) that share a house. It has more.\n")).toBe("A todo list for families that share a house.")
  expect(await about("# Todo\n")).toBeNull()
  expect(await about("<h1 align='center'>Todo for families</h1>\n\nTo start it, run these:\n\n1. npm install\n\nA list that a whole house shares.\n")).toBe("A list that a whole house shares.")
  expect(await about("Hello \u202Ereversed\u001b[31m world, this is long enough.")).toBe("Hello reversed [31m world, this is long enough.")
})

test("a check that somebody gives is taken, also when nobody knows what the project is made with", async () => {
  const given = async (check: string, more = {}) => good(await look(folder({ "notes.txt": "hello" }), { check, ...more }))
  const npm = await given("npm test")
  expect(npm).toMatchObject({ made: null, gate: "test", recipe: { image: "node:26.15.0-bookworm-slim", setup: [], checks: { test: ["npm", "test"] } } })
  expect(npm.notes.at(-1)).toBe("Nothing says how the product starts, so nobody can try it in a browser yet.")
  expect(npm.notes).toContain("Your check runs in node:26.15.0-bookworm-slim. Name another image with --image when it needs one.")
  expect((await given("make check")).recipe!.image).toBe("debian:bookworm-slim")
  expect((await given("constructor")).recipe!.image).toBe("debian:bookworm-slim")
  const mine = await given("npm test", { image: "acme/box:2" })
  expect([mine.recipe!.image, mine.notes.some(note => note.startsWith("Your check runs"))]).toEqual(["acme/box:2", false])
})

test("links and secrets are left alone", async () => {
  const outside = folder({ "package.json": pkg({ scripts: { test: "x" } }), "secret/go.mod": "module a" }), project = folder({ ".env": "PORT=1234" })
  symlinkSync(join(outside, "package.json"), join(project, "package.json"))
  symlinkSync(join(outside, "secret"), join(project, "secret"))
  expect(good(await look(project))).toMatchObject({ from: null, recipe: null, made: null })
})
