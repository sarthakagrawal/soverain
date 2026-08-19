const root = document.documentElement;
const themeButton = document.querySelector("#theme");
const card = document.querySelector("#card");
const empty = document.querySelector("#empty");
const status = document.querySelector("#status");
let packet = null;
let expiryTimer = null;

function setTheme(theme) {
  root.dataset.theme = theme;
  localStorage.setItem("soverain.goodwill.theme", theme);
  themeButton.textContent = theme === "dark" ? "Light mode" : "Dark mode";
}
setTheme(localStorage.getItem("soverain.goodwill.theme") === "light" ? "light" : "dark");
themeButton.addEventListener("click", () => setTheme(root.dataset.theme === "dark" ? "light" : "dark"));

function fillList(selector, values) {
  const list = document.querySelector(selector);
  list.replaceChildren(...values.map((value) => { const item = document.createElement("li"); item.textContent = value; return item; }));
}

function text(selector, value) { document.querySelector(selector).textContent = value; }

function showPacket(next, queued, blockedReason) {
  if (!next) {
    packet = null; card.hidden = true; empty.hidden = false; clearTimeout(expiryTimer);
    text("#empty-title", blockedReason ? "Fleet withheld an ineffective packet." : "No decision needs you.");
    text("#empty-detail", blockedReason || "Fleet will surface one fully prepared question at a time.");
    return;
  }
  if (packet?.packetDigest === next.packetDigest) return;
  packet = next; card.hidden = false; empty.hidden = true; status.textContent = "";
  text("#recommendation", `Recommendation: ${next.recommendation}`); text("#queue", queued ? `${queued} waiting` : "Nothing waiting");
  text("#question", next.question); text("#summary", next.summary); text("#benefit", next.expectedBenefit);
  fillList("#evidence", next.evidence); fillList("#counterarguments", next.counterarguments);
  text("#uncertainty", next.uncertainty); text("#sensitivity", next.sensitivity); text("#enforcement", next.enforcement); text("#protection", next.protection);
  const paths = next.schema === "fleet-decision-packet@2" ? next.displayPaths : next.exactPaths;
  const lineEvidence = next.schema === "fleet-decision-packet@2" ? ` · ${next.novelChangedLines} novel/modified lines · ${next.relocatedLines} proven relocated lines` : "";
  text("#paths", `${paths.join(", ")}${lineEvidence}`); text("#candidate", next.candidateDigest); text("#rollback", next.rollback);
  document.querySelector("#reason").value = ""; document.querySelectorAll("[data-decision]").forEach((button) => { button.disabled = false; });
  clearTimeout(expiryTimer);
  expiryTimer = setTimeout(() => decide("insufficient", "The packet exceeded the one-minute decision contract."), 60_000);
  if (Notification.permission === "granted") new Notification("Soverain Fleet decision", { body: next.question, tag: next.packetDigest });
  else if (Notification.permission === "default") Notification.requestPermission().catch(() => {});
}

async function refresh() {
  try { const response = await fetch("/api/state", { cache: "no-store" }); const state = await response.json(); showPacket(state.activePacket, state.queued, state.blockedReason); }
  catch { status.textContent = "Fleet inbox is temporarily unavailable."; }
}

async function decide(decision, fallbackReason) {
  if (!packet) return;
  clearTimeout(expiryTimer); document.querySelectorAll("[data-decision]").forEach((button) => { button.disabled = true; });
  const reason = document.querySelector("#reason").value.trim() || fallbackReason || "No additional comment supplied.";
  const response = await fetch("/api/decisions", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ packetDigest: packet.packetDigest, decision, reason }) });
  const result = await response.json();
  if (!response.ok) { status.textContent = result.error || "Decision could not be recorded."; document.querySelectorAll("[data-decision]").forEach((button) => { button.disabled = false; }); return; }
  status.textContent = result.decision === "insufficient" ? result.reason : `Recorded: ${result.decision}.`;
  packet = null; setTimeout(refresh, 350);
}

document.querySelectorAll("[data-decision]").forEach((button) => button.addEventListener("click", () => decide(button.dataset.decision)));
await refresh(); setInterval(refresh, 2_000);
