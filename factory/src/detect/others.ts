// Go, Rust, Ruby, PHP, Java and Kotlin, .NET, Elixir and Swift.
// The versions of images are only used when a project names none itself.

import type { Draft, Language, Start } from "./draft"
import { fields, major, number, parsed, pinned, port, type Repo, search } from "./repo"

const plain = (path: string): boolean => !/(^|\/)(tests?|examples?|benches|docs)\//.test(path)

export const go: Language = {
  name: "Go", manifests: ["go.work", "go.mod"], sources: /\.go$/,
  detect(repo, manifest) {
    const modules = manifest === "go.work" ? repo.find("**/go.mod").map(file => file.slice(0, -"/go.mod".length)) : []
    const all = modules.length ? modules.map(folder => (folder === "" ? "./..." : `./${folder}/...`)) : ["./..."]
    const version = number(/^toolchain go(\S+)/m.exec(repo.text(manifest) ?? "")?.[1] ?? /^go (\S+)/m.exec(repo.text(manifest) ?? "")?.[1]) ?? pinned(repo, "go", "golang")

    const mains = repo.files.filter(file => /(^|\/)main\.go$/.test(file) && plain(file))
    const served = mains.flatMap(file => {
      const at = port(search(repo, [file, ...repo.files.filter(other => /(^|\/)(server|http|routes?)\.go$/.test(other))], /(?:ListenAndServe|Listen|Run|Start)\w*\(\s*"[^"]*:(\d{2,5})"/, /Addr:\s*"[^"]*:(\d{2,5})"/, /"PORT",\s*"(\d{2,5})"/, /\bport\s*:?=\s*"?:?(\d{2,5})/i))
      return at ? [{ folder: file === "main.go" ? "." : `./${file.slice(0, -"/main.go".length)}`, at }] : []
    })
    return {
      language: "Go", manager: null, image: `golang:${version ? major(version, 2) : "1.26"}-bookworm`, setup: [["go", "mod", "download"]], notes: [],
      noStart: served.length > 1 ? `There are several programs to start: ${served.map(item => item.folder).join(", ")}. Choose one with --start and --port.` : null,
      checks: { ...(repo.find("**/*_test.go").length ? { test: ["go", "test", ...all] } : {}), lint: ["go", "vet", ...all], build: ["go", "build", ...all] },
      start: served.length === 1 ? { command: ["go", "run", served[0]!.folder], port: served[0]!.at } : null,
      hosts: ["proxy.golang.org", "sum.golang.org"], memoryMb: 2048,
    }
  },
}

export const rust: Language = {
  name: "Rust", manifests: ["Cargo.toml"], sources: /\.rs$/,
  detect(repo) {
    const cargo = parsed(repo, "Cargo.toml"), all = cargo["workspace"] ? ["--workspace"] : []
    const channel = number(repo.text("rust-toolchain")) ?? number(String(fields(parsed(repo, "rust-toolchain.toml")["toolchain"])["channel"] ?? "")) ?? pinned(repo, "rust")
    const manifests = repo.find("**/Cargo.toml").map(file => repo.text(file) ?? "").join("\n"), web = /^(axum|actix-web|rocket|warp|poem|salvo|tide)\b/m.exec(manifests)?.[1]
    const mains = repo.files.filter(file => /(^|\/)src\/(main|server|lib)\.rs$/.test(file) && plain(file))
    const at = web ? port(search(repo, mains, /"[\d.[\]:]*:(\d{2,5})"/, /\(\s*(?:\[[^\]]*\]|"[\d.]+"|\w+(?:::\w+)*)\s*,\s*(\d{2,5})\s*\)/)) ?? (web === "rocket" ? 8000 : null) : null
    return {
      language: "Rust", manager: "Cargo", image: `rust:${channel ?? "1.100.1"}-bookworm`, setup: [["cargo", "fetch"]],
      checks: { build: ["cargo", "build", ...all], test: ["cargo", "test", ...all] },
      start: at ? { command: ["cargo", "run"], port: at } : null, env: { CARGO_HOME: "/home/computer/.cargo" },
      hosts: ["index.crates.io", "static.crates.io"], memoryMb: 2048, pids: 512,
      notes: [], noStart: web ? `This looks like a web service made with ${web}, but no port was found.` : null,
    }
  },
}

export const ruby: Language = {
  name: "Ruby", manifests: ["Gemfile"], sources: /\.(rb|erb|rake)$/,
  detect(repo) {
    const gems = `${repo.text("Gemfile")}\n${repo.text("Gemfile.lock") ?? ""}\n${repo.find("*.gemspec").map(file => repo.text(file)).join("\n")}`
    const uses = (gem: string): boolean => new RegExp(`(["']|^ {4})${gem}(["']| )`, "m").test(gems), rails = uses("rails") && repo.has("config/application.rb")
    const version = number(repo.text(".ruby-version")) ?? number(/^ruby ["']([^"']+)/m.exec(gems)?.[1]) ?? pinned(repo, "ruby") ?? "3.4"
    const checks: Draft["checks"] = {}
    if (repo.has(".rspec") || uses("rspec") || uses("rspec-rails")) checks["test"] = ["bundle", "exec", "rspec"]
    else if (rails && repo.find("test/**").length) checks["test"] = ["bundle", "exec", "rails", "test"]
    else if (repo.find("{test,spec}/**/*_test.rb").concat(repo.find("test/**/test_*.rb")).length && repo.has("Rakefile")) checks["test"] = ["bundle", "exec", "rake", "test"]
    if (repo.has(".rubocop.yml") || uses("rubocop")) checks["lint"] = ["bundle", "exec", "rubocop"]
    const start: Start | null = rails ? { command: ["bundle", "exec", "rails", "server", "--port", "3000"], port: 3000 }
      : uses("jekyll") ? { command: ["bundle", "exec", "jekyll", "serve", "--port", "4000"], port: 4000 }
      : repo.has("config.ru") ? { command: ["bundle", "exec", "rackup", "--port", "9292"], port: 9292 } : null
    return { language: "Ruby", manager: "Bundler", image: `ruby:${version}-bookworm`, setup: [["bundle", "install"]], checks, start, hosts: ["rubygems.org", "index.rubygems.org"], notes: [] }
  },
}

export const php: Language = {
  name: "PHP", manifests: ["composer.json"], sources: /\.php$/,
  detect(repo) {
    const manifest = parsed(repo, "composer.json"), scripts = fields(manifest["scripts"]), needs = { ...fields(manifest["require"]), ...fields(manifest["require-dev"]) }
    const php = fields(manifest["require"])["php"], laravel = repo.has("artisan"), checks: Draft["checks"] = {}
    const composer = (name: string): string[] => ["composer", "run-script", name]
    if (scripts["test"]) checks["test"] = composer("test")
    else if (laravel) checks["test"] = ["php", "artisan", "test"]
    else if (needs["pestphp/pest"]) checks["test"] = ["php", "vendor/bin/pest"]
    else if (needs["phpunit/phpunit"] || repo.has("phpunit.xml") || repo.has("phpunit.xml.dist")) checks["test"] = ["php", "vendor/bin/phpunit"]
    if (scripts["lint"]) checks["lint"] = composer("lint")
    else if (needs["laravel/pint"]) checks["lint"] = ["php", "vendor/bin/pint", "--test"]
    if (needs["phpstan/phpstan"] || needs["larastan/larastan"]) checks["typecheck"] = ["php", "vendor/bin/phpstan", "analyse"]
    return {
      language: "PHP", manager: "Composer", image: "composer:2", checks,
      setup: [["composer", "install", "--no-interaction"], ...(laravel && repo.has(".env.example") ? [["sh", "-c", "test -f .env || cp .env.example .env"], ["php", "artisan", "key:generate"]] : [])],
      start: laravel ? { command: ["php", "artisan", "serve", "--port=8000"], port: 8000 } : repo.has("public/index.php") ? { command: ["php", "-S", "127.0.0.1:8000", "-t", "public"], port: 8000 } : null,
      hosts: ["repo.packagist.org", "packagist.org", "api.github.com", "codeload.github.com"],
      // The computers run small Perl programs of the engine, and the official images for PHP either lack Perl or cannot unpack Composer's packages.
      notes: [`No ready image fits a PHP project yet. composer:2 stands in the runner for now, but it has no Perl, which the computers of the factory need. Use one with Debian, ${php ? `PHP ${php}` : "PHP"}, Composer and unzip.`],
    }
  },
}

export const java: Language = {
  name: "Java", manifests: ["pom.xml", "settings.gradle.kts", "settings.gradle", "build.gradle.kts", "build.gradle"], sources: /\.(java|kt|kts)$/,
  detect(repo, manifest) {
    const builds = repo.find("**/{pom.xml,build.gradle,build.gradle.kts,libs.versions.toml}").concat(repo.find("gradle/libs.versions.toml")), text = [...new Set(builds)].map(file => repo.text(file)).join("\n")
    const count = (ending: string): number => repo.files.filter(file => file.endsWith(ending)).length
    const language = count(".kt") > count(".java") ? "Kotlin" : "Java", maven = manifest === "pom.xml"
    if (/com\.android\.(application|library)/.test(text)) return { language, manager: "Gradle", image: null, setup: [], checks: {}, start: null, hosts: [], notes: ["This is an Android project. It needs the Android SDK, and Daychain knows no image that has it."] }

    const version = major(number(/<(?:maven\.compiler\.(?:release|source)|java\.version|release)>([^<]+)/.exec(text)?.[1] ?? /(?:JavaLanguageVersion\.of|jvmToolchain)\(\s*(\d+)/.exec(text)?.[1] ?? /(?:source|target)Compatibility\s*=\s*\D*([\d._]+)/.exec(text)?.[1]?.replace(/^1[._]/, "")) ?? pinned(repo, "java") ?? "21")
    const wrapper = repo.has(maven ? "mvnw" : "gradlew"), tool = maven ? [wrapper ? "./mvnw" : "mvn", "--batch-mode"] : [wrapper ? "./gradlew" : "gradle"]
    const at = port(search(repo, repo.find("**/src/main/resources/application.{properties,yml,yaml,conf}"), /^server\.port\s*[=:]\s*(\d{2,5})/m, /^server:\s*\n(?:\s+.*\n)*?\s+port:\s*(\d{2,5})/m, /\bport\s*=\s*(\d{2,5})/)) ?? 8080
    const start = /spring-boot-maven-plugin|spring-boot-starter-web/.test(text) && maven ? [...tool, "spring-boot:run"] : /org\.springframework\.boot/.test(text) ? [...tool, "bootRun"] : /io\.quarkus/.test(text) ? [...tool, maven ? "quarkus:dev" : "quarkusDev"] : /ktor/.test(text) && !maven ? [...tool, "run"] : null
    return {
      language, manager: maven ? "Maven" : "Gradle", start: start && { command: start, port: at }, notes: [],
      image: maven && !wrapper ? `maven:3-eclipse-temurin-${version}` : wrapper ? `eclipse-temurin:${version}-jdk` : `gradle:jdk${version}`,
      setup: [maven ? [...tool, "dependency:go-offline"] : [...tool, "dependencies"]],
      checks: { ...(repo.find("**/src/test/**").length ? { test: [...tool, "test"] } : {}), build: maven ? [...tool, "package", "-DskipTests"] : [...tool, "assemble"] },
      hosts: ["repo.maven.apache.org", "repo1.maven.org", ...(maven ? [] : ["services.gradle.org", "downloads.gradle.org", "plugins.gradle.org", "plugins-artifacts.gradle.org"])], memoryMb: 2048, pids: 512,
    }
  },
}

export const dotnet: Language = {
  name: ".NET", manifests: ["*.slnx", "*.sln", "*.csproj", "*.fsproj", "global.json"], sources: /\.(cs|fs|vb|razor|cshtml)$/,
  detect(repo) {
    const projects = repo.find("**/*.{csproj,fsproj,vbproj}"), text = projects.map(file => repo.text(file)).join("\n"), notes: string[] = []
    const targets = [...text.matchAll(/net(\d+\.\d+)(?=[;<-])/g)].map(match => match[1]!).sort((a, b) => Number(b) - Number(a))
    const web = projects.filter(file => /Sdk="Microsoft\.NET\.Sdk\.(Web|BlazorWebAssembly)"/.test(repo.text(file) ?? "") && !/test/i.test(file))
    const folder = web[0]?.includes("/") ? web[0].slice(0, web[0].lastIndexOf("/")) : ""
    const at = port(search(repo, [folder ? `${folder}/Properties/launchSettings.json` : "Properties/launchSettings.json"], /http:\/\/[^:"]+:(\d{2,5})/)) ?? 5000
    if (/-(ios|android|maccatalyst|windows)/.test(text) || /<UseWPF>|<UseWindowsForms>/.test(text)) notes.push("Part of this is made for a phone or for Windows. A Linux computer cannot build that part.")
    return {
      language: ".NET", manager: "NuGet", image: `mcr.microsoft.com/dotnet/sdk:${targets[0] ?? major(number(String(fields(parsed(repo, "global.json")["sdk"])["version"] ?? "")) ?? "10.0", 2)}`, setup: [["dotnet", "restore"]], notes,
      checks: { build: ["dotnet", "build", "--no-restore"], ...(/Microsoft\.NET\.Test\.Sdk|xunit|nunit|MSTest|TUnit/i.test(text) ? { test: ["dotnet", "test", "--no-restore"] } : {}) },
      start: web.length === 1 ? { command: ["dotnet", "run", "--project", folder || "."], port: at } : null, noStart: web.length > 1 ? `There are several apps to start: ${web.join(", ")}. Choose one with --start and --port.` : null, hosts: ["api.nuget.org"], memoryMb: 2048, pids: 512,
    }
  },
}

export const elixir: Language = {
  name: "Elixir", manifests: ["mix.exs"], sources: /\.(exs?|heex|eex)$/,
  detect(repo) {
    const text = repo.find("{,apps/*/}mix.exs").map(file => repo.text(file)).join("\n"), web = /:phoenix\b/.test(text)
    const version = pinned(repo, "elixir") ?? number(/elixir:\s*"([^"]+)"/.exec(text)?.[1]) ?? "1.19"
    const at = port(search(repo, repo.find("config/{dev,runtime,config}.exs"), /\bport:\s*(\d{2,5})/, /"PORT"\)?\s*(?:,|\|\|)\s*"(\d{2,5})"/)) ?? 4000
    return {
      language: "Elixir", manager: "Mix", image: `elixir:${major(version, 2)}`, setup: [["mix", "local.hex", "--force"], ["mix", "local.rebar", "--force"], ["mix", "deps.get"]],
      checks: { ...(repo.find("**/*_test.exs").length ? { test: ["mix", "test"] } : {}), ...(repo.has(".formatter.exs") ? { lint: ["mix", "format", "--check-formatted"] } : {}), build: ["mix", "compile"] },
      start: web ? { command: ["mix", "phx.server"], port: at } : null, hosts: ["repo.hex.pm", "builds.hex.pm"], notes: [],
    }
  },
}

export const swift: Language = {
  name: "Swift", manifests: ["Package.swift", "*.xcodeproj/project.pbxproj"], sources: /\.swift$/,
  detect(repo, manifest) {
    const text = repo.text("Package.swift") ?? "", hosts = [...new Set([...text.matchAll(/url:\s*"https:\/\/([\w.-]+)\//g)].map(match => match[1]!.toLowerCase()))]
    if (manifest !== "Package.swift") return { language: "Swift", manager: null, image: null, setup: [], checks: {}, start: null, hosts: [], notes: ["This is an Xcode project. It can only be built on a Mac, and the computers of the factory run Linux."] }
    const web = /vapor|hummingbird/i.test(text), notes: string[] = []
    if (/import (SwiftUI|UIKit|AppKit)\b/.test(repo.files.filter(file => file.endsWith(".swift")).slice(0, 200).map(file => repo.text(file)).join("\n"))) notes.push("Some files use SwiftUI, UIKit or AppKit, which exist only on Apple systems. A Linux computer cannot build those.")
    return {
      language: "Swift", manager: "Swift Package Manager", image: `swift:${pinned(repo, "swift") ?? number(repo.text(".swift-version")) ?? "6.2"}`, setup: [["swift", "package", "resolve"]],
      checks: { build: ["swift", "build"], ...(repo.find("Tests/**/*.swift").length ? { test: ["swift", "test"] } : {}) },
      start: web ? { command: ["swift", "run"], port: port(search(repo, repo.find("Sources/**/*.swift"), /\bport\s*[:=]\s*(\d{2,5})/)) ?? 8080 } : null, hosts, memoryMb: 2048, pids: 512, notes,
    }
  },
}

/** What a compose file starts beside the product: databases and the like. */
export function neighbours(repo: Repo): string[] {
  const file = ["compose.yaml", "compose.yml", "docker-compose.yml", "docker-compose.yaml"].find(name => repo.has(name))
  if (!file) return []
  return Object.values(fields(parsed(repo, file)["services"])).flatMap(service => {
    const image = fields(service)["image"]
    return typeof image === "string" ? [image.replace(/^.*\//, "").replace(/[:@].*$/, "")] : []
  }).filter((name, index, all) => /^[\w.-]+$/.test(name) && all.indexOf(name) === index)
}

/** The target "test" of a Makefile, for a project whose tests were not found otherwise. */
export const madeBy = (repo: Repo): string[] | null => (/^test:/m.test(repo.text("Makefile") ?? "") ? ["make", "test"] : null)
