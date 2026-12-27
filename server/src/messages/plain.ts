// "Stop", "wait" and "go on" are heard by the program itself, and only when a message is nothing else, or next to nothing. A model that is asked to stop does it mostly.

const STOP = [
  "stop", "stop it", "stop please", "please stop", "stop now", "stop that", "halt", "hold on", "hold it", "wait", "wait please", "please wait", "wait a moment", "wait a minute", "wait a sec", "just wait", "no wait", "one moment", "pause",
  "wacht", "wacht even", "wacht eens", "stop even", "stop maar", "nee wacht", "nee stop", "even wachten", "ho", "ho stop", "ho eens",
  "warte", "warte mal", "warten", "stopp", "nein warte", "moment", "moment mal", "halt mal", "warte bitte", "bitte warten",
  "attends", "attendez", "arrete", "arretez", "non attends", "attends un peu", "un instant",
  "espera", "para", "detente", "no espera", "alto", "un momento", "aspetta", "fermati", "ferma", "no aspetta", "pare", "parar", "espere", "nao espera",
  "czekaj", "stoj", "zatrzymaj sie", "poczekaj", "dur", "bekle", "hayir bekle", "подожди", "стоп", "стой", "нет подожди", "остановись",
  "停", "停下", "停止", "等等", "等一下", "等一等", "先停", "停一下", "待って", "ちょっと待って", "止めて", "やめて", "ストップ", "잠깐", "잠깐만", "멈춰", "기다려",
]
const GO = [
  "go on", "go ahead", "continue", "please continue", "carry on", "keep going", "you can go on", "go on please", "ok go on", "okay go on", "yes go on", "no go on", "resume", "proceed", "never mind go on",
  "ga door", "ga maar door", "ga verder", "ga maar verder", "ga maar", "oke ga door", "ok ga door", "ja ga door", "nee ga door", "doorgaan", "verder",
  "weiter", "mach weiter", "weitermachen", "mach ruhig weiter", "ok weiter", "fahr fort", "continue s il te plait", "continuez", "vas y", "vas y continue", "ok continue",
  "sigue", "continua", "adelante", "sigue adelante", "ok sigue", "vai avanti", "avanti", "prosegui", "continue por favor", "pode continuar", "segue", "podes continuar",
  "kontynuuj", "dalej", "idz dalej", "mozesz kontynuowac", "devam et", "devam", "продолжай", "продолжайте", "давай дальше", "дальше",
  "继续", "继续吧", "请继续", "接着做", "続けて", "続けてください", "계속", "계속해", "계속해줘",
]
const plain = (text: string): string => text.normalize("NFKD").replace(/\p{M}/gu, "").normalize("NFKC").toLowerCase().replace(/ł/g, "l").replace(/ı/g, "i").replace(/[^\p{L}\p{N}]+/gu, " ").trim()
const stop = new Set(STOP.map(plain)), go = new Set(GO.map(plain))
// People say "ok, looks fine. go on" to somebody who waits for them, and a model that only talks cannot let anybody go. So words that only approve may stand
// before the order. It counts only where something is held.
const FINE = new Set("ok okay yes yeah yep fine good great nice perfect cool right alright sure thanks thank you all looks look looked that this it is i ve have seen now then so please".split(" "))

/** Null: it says more, or something else, and a model reads it. `names`: a message can begin or end with the name of whom it is for. */
export function plainOrder(text: string, names: readonly string[] = []): "stop" | "go" | null {
  let words = plain(text.replace(/^@/, ""))
  for (const name of names.map(plain).filter(Boolean)) words = words.startsWith(`${name} `) ? words.slice(name.length + 1) : words.endsWith(` ${name}`) ? words.slice(0, -name.length - 1) : words
  if (stop.has(words) || go.has(words)) return stop.has(words) ? "stop" : "go"
  const parts = text.replace(/^@/, "").split(/[.!?,;:\n。！？，、]+/).map(plain).filter(Boolean), said = new Set(names.flatMap(name => plain(name).split(" ")))
  return parts.length > 1 && go.has(parts.at(-1)!) && parts.slice(0, -1).every(part => part.split(" ").every(word => FINE.has(word) || said.has(word))) ? "go" : null
}
