import { greeting } from "./greeting.js"

document.querySelector("#hello").addEventListener("click", () => {
  document.querySelector("#answer").textContent = greeting(new Date().getHours())
})
