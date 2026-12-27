import type { Draft, Language, Start } from "./draft"
import { fields, major, number, parsed, pinned, port, type Repo, search } from "./repo"

export const python: Language = {
  name: "Python", manifests: ["pyproject.toml", "setup.py", "setup.cfg", "Pipfile", "requirements.txt", "manage.py"], sources: /\.py$/,
  detect(repo) {
    const project = parsed(repo, "pyproject.toml"), tools = fields(project["tool"]), about = fields(project["project"])
    const lists = repo.find("{,requirements/}*requirements*.txt").concat(repo.find("requirements/{dev,test,testing,tests}.txt"))
    const manifests = ["pyproject.toml", "setup.py", "setup.cfg", "Pipfile", "tox.ini", ...lists].map(file => repo.text(file) ?? "").join("\n").toLowerCase()
    const uses = (name: string): boolean => new RegExp(`(^|[^\\w-])${name}([^\\w-]|$)`, "m").test(manifests)

    const tests = repo.find("**/{test_*,*_test}.py")
    const pytest = uses("pytest") || repo.has("pytest.ini") || repo.find("**/conftest.py").length > 0 || search(repo, tests.slice(0, 20), /^\s*(?:import|from)\s+(pytest)\b/m) !== null
    const { name, setup, run } = managerOf(repo, project, lists, pytest && !uses("pytest"), pytest)

    const checks: Draft["checks"] = {}
    if (pytest) checks["test"] = run("python", "-m", "pytest")
    else if (repo.has("manage.py")) checks["test"] = run("python", "manage.py", "test")
    else if (tests.length) checks["test"] = run("python", "-m", "unittest", "discover", ...(tests.every(file => file.startsWith("tests/")) ? ["-s", "tests"] : []))
    if (uses("ruff") || tools["ruff"] || repo.has("ruff.toml") || repo.has(".ruff.toml")) checks["lint"] = run("python", "-m", "ruff", "check", ".")
    if (tools["mypy"] || repo.has("mypy.ini")) checks["typecheck"] = run("python", "-m", "mypy", ...(fields(tools["mypy"])["files"] || fields(tools["mypy"])["packages"] ? [] : ["."]))

    const start = startOf(repo, uses, run)
    return { language: "Python", manager: name, image: `python:${versionOf(repo, about, tools)}-slim`, setup, checks, start, hosts: ["pypi.org", "files.pythonhosted.org"], notes: [], noStart: ["fastapi", "flask", "streamlit", "starlette"].some(uses) ? "This looks like a web app, but the file that starts it was not found." : null }
  },
}

type Run = (...command: string[]) => string[]

function managerOf(repo: Repo, project: Record<string, unknown>, lists: string[], addPytest: boolean, pytest: boolean): { name: string; setup: string[][]; run: Run } {
  const tools = fields(project["tool"])
  const through = (tool: string, ...install: string[]) => ({ name: tool, setup: [["pip", "install", "--user", tool], ["python", "-m", tool, ...install]], run: ((...command) => ["python", "-m", tool, "run", ...command]) as Run })
  if (repo.has("uv.lock") || tools["uv"]) return through("uv", "sync", ...(repo.has("uv.lock") ? ["--frozen"] : []))
  if (repo.has("poetry.lock") || tools["poetry"]) return through("poetry", "install")
  if (repo.has("pdm.lock") || tools["pdm"]) return through("pdm", "install")
  if (repo.has("Pipfile")) return through("pipenv", ...(repo.has("Pipfile.lock") ? ["sync"] : ["install"]), "--dev")

  const extras = Object.keys(fields(fields(project["project"])["optional-dependencies"])).filter(extra => /^(dev|tests?|testing)$/.test(extra))
  const groups = Object.keys(fields(project["dependency-groups"])).filter(group => /^(dev|tests?|testing)$/.test(group))
  const installs = Boolean(project["build-system"] || project["project"]) || repo.has("setup.py")
  const words = [...(installs ? [extras.length ? `.[${extras.join(",")}]` : "."] : []), ...lists.flatMap(file => ["-r", file]), ...groups.flatMap(group => ["--group", group]), ...(addPytest || (pytest && installs && !extras.length && !groups.length && !lists.length) ? ["pytest"] : [])]
  return { name: "pip", setup: words.length ? [["pip", "install", "--user", ...words]] : [], run: (...command) => command }
}

function versionOf(repo: Repo, about: Record<string, unknown>, tools: Record<string, unknown>): string {
  const pin = number(repo.text(".python-version")) ?? pinned(repo, "python")
  if (pin) return major(pin, 2)
  const range = about["requires-python"] ?? fields(fields(tools["poetry"])["dependencies"])["python"]
  const fits = (version: string): boolean => typeof range !== "string" || Bun.semver.satisfies(`${version}.99`, range.replaceAll(",", " ").replaceAll("~=", "~").replaceAll(/\s+/g, " "))
  return ["3.12", "3.13", "3.14", "3.11", "3.10", "3.9"].find(fits) ?? "3.12"
}

function startOf(repo: Repo, uses: (name: string) => boolean, run: Run): Start | null {
  if (repo.has("manage.py")) return { command: run("python", "manage.py", "runserver", "8000"), port: 8000 }
  const files = repo.files.filter(file => /^(src\/)?([\w-]+\/){0,2}(main|app|server|api|asgi|wsgi|__init__|streamlit_app)\.py$/.test(file) && !/(^|\/)tests?\//.test(file))
  const holding = (pattern: RegExp) => files.map(file => ({ file, variable: pattern.exec(repo.text(file) ?? "")?.[1] })).find(item => item.variable)
  const module = (file: string): string => file.replace(/^src\//, "").replace(/(\/__init__)?\.py$/, "").replaceAll("/", ".")
  const from = (file: string): string[] => (file.startsWith("src/") ? ["--app-dir", "src"] : [])

  const web = holding(/^(\w+)(?:\s*:\s*\w+)?\s*=\s*(?:fastapi\.)?(?:FastAPI|Starlette|Litestar)\(/m)
  if (web) {
    const at = port(search(repo, [web.file], /\bport\s*=\s*(\d{2,5})/)) ?? 8000
    return { command: run("python", "-m", "uvicorn", ...from(web.file), `${module(web.file)}:${web.variable}`, "--port", String(at)), port: at }
  }
  const flask = holding(/^(\w+)\s*=\s*(?:flask\.)?Flask\(/m) ?? holding(/^def (create_app|make_app)\(/m)
  if (flask && uses("flask")) {
    const at = port(search(repo, [flask.file], /\bport\s*=\s*(\d{2,5})/)) ?? 5000
    return { command: run("python", "-m", "flask", "--app", flask.file.startsWith("src/") ? flask.file : module(flask.file), "run", "--port", String(at)), port: at }
  }
  const streamlit = uses("streamlit") && files.find(file => /streamlit/.test(repo.text(file) ?? ""))
  return streamlit ? { command: run("python", "-m", "streamlit", "run", streamlit, "--server.headless", "true"), port: 8501 } : null
}
