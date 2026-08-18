(() => {
  "use strict";
  const data = window.SOVERAIN_REWRITE_DATA || {};
  const escape = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
  const inline = (value) => escape(value).replace(/`([^`]+)`/g, "<code>$1</code>").replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>").replace(/\*([^*]+)\*/g, "<em>$1</em>");

  function markdown(source) {
    if (!source) return '<p class="empty">No artifact was published.</p>';
    const lines = source.split(/\r?\n/);
    let html = "";
    let list = "";
    let quote = false;
    const close = () => { if (list) { html += `</${list}>`; list = ""; } if (quote) { html += "</blockquote>"; quote = false; } };
    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index];
      if (/^#{1,3} /.test(line)) {
        close();
        const level = line.match(/^#+/)[0].length;
        html += `<h${level}>${inline(line.slice(level + 1))}</h${level}>`;
      } else if (/^\|.+\|\s*$/.test(line) && /^\|?(\s*:?-+:?\s*\|)+\s*$/.test(lines[index + 1] || "")) {
        close();
        const cells = (row) => row.trim().replace(/^\||\|$/g, "").split("|").map((cell) => cell.trim());
        const headers = cells(line);
        index += 2;
        const rows = [];
        while (index < lines.length && /^\|.+\|\s*$/.test(lines[index])) {
          rows.push(cells(lines[index]));
          index += 1;
        }
        index -= 1;
        html += `<div class="table-scroll"><table><thead><tr>${headers.map((cell) => `<th>${inline(cell)}</th>`).join("")}</tr></thead><tbody>${rows.map((row) => `<tr>${row.map((cell) => `<td>${inline(cell)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
      } else if (/^[-*] /.test(line)) {
        if (quote) { html += "</blockquote>"; quote = false; }
        if (list && list !== "ul") { html += `</${list}>`; list = ""; }
        if (!list) { html += "<ul>"; list = "ul"; }
        html += `<li>${inline(line.slice(2))}</li>`;
      } else if (/^\d+\. /.test(line)) {
        if (quote) { html += "</blockquote>"; quote = false; }
        if (list && list !== "ol") { html += `</${list}>`; list = ""; }
        if (!list) { html += "<ol>"; list = "ol"; }
        html += `<li>${inline(line.replace(/^\d+\. /, ""))}</li>`;
      } else if (/^> /.test(line)) {
        if (list) { html += `</${list}>`; list = ""; }
        if (!quote) { html += "<blockquote>"; quote = true; }
        html += `<p>${inline(line.slice(2))}</p>`;
      } else if (line.trim() === "") {
        close();
      } else {
        close();
        html += `<p>${inline(line)}</p>`;
      }
    }
    close();
    return html;
  }

  function firstUsefulParagraph(source) {
    if (!source) return "No synthesis was published.";
    const lines = source.split(/\r?\n/).map((line) => line.trim());
    const bluf = lines.findIndex((line) => /^##?\s+(bottom line up front|bluf)/i.test(line));
    const candidates = lines.slice(bluf >= 0 ? bluf + 1 : 0).filter((line) => line && !line.startsWith("#") && !line.startsWith("-") && !line.startsWith(">"));
    return (candidates[0] || "See the final brief below.").replace(/[*_`]/g, "");
  }

  const final = data.final || data.draft1 || "";
  document.getElementById("bluf-copy").textContent = firstUsefulParagraph(final);
  document.getElementById("final-document").innerHTML = markdown(final);
  document.getElementById("oracle-document").innerHTML = markdown(data.oracle);
  document.getElementById("sober-document").innerHTML = markdown(data.sober);
  document.getElementById("root-analysis-document").innerHTML = markdown(data.rootAnalysis);
  document.getElementById("process-document").innerHTML = markdown(data.process);
  document.getElementById("rationale-document").innerHTML = markdown(data.rationale);
  document.getElementById("build-id").textContent = `${data.runId || "unlabeled"} · ${(data.repository && data.repository.head || "no-head").slice(0, 12)}`;

  const verdicts = [
    ["Buyer", "Christian media org"],
    ["Proof", "$2,500 paid audit"],
    ["Portfolio", "$25k + $5k reserve"],
    ["Verdict", "Profitable, not fundable yet"],
  ];
  document.getElementById("verdict-grid").innerHTML = verdicts.map(([label, value]) => `<div class="verdict"><span class="eyebrow">${escape(label)}</span><strong>${escape(value)}</strong></div>`).join("");

  document.getElementById("iterations").innerHTML = (data.iterations || []).map((iteration, index) => `
    <details class="iteration" ${index === (data.iterations || []).length - 1 ? "open" : ""}>
      <summary><span class="iteration-number">${String(iteration.number).padStart(2, "0")}</span><span class="iteration-title">${escape(firstUsefulParagraph(iteration.synthesis).slice(0, 88))}</span><span class="iteration-status">${iteration.synthesis ? "synthesized" : "partial"}</span></summary>
      <div class="crevices">
        <details class="crevice"><summary>Capital</summary><article class="document">${markdown(iteration.venture)}</article></details>
        <details class="crevice"><summary>Calling</summary><article class="document">${markdown(iteration.missionary)}</article></details>
        <details class="crevice" open><summary>Decision</summary><article class="document">${markdown(iteration.synthesis)}</article></details>
      </div>
    </details>`).join("");

  const panel = document.getElementById("manifest-panel");
  const panelButton = document.getElementById("manifest-button");
  document.getElementById("manifest-content").innerHTML = `<p><strong>Run:</strong> ${escape(data.runId)}</p><p><strong>Branch:</strong> ${escape(data.repository && data.repository.branch)}</p><p><strong>Commit:</strong> ${escape(data.repository && data.repository.head)}</p><p><strong>Generated:</strong> ${escape(data.generatedAt)}</p><pre>${escape(data.manifest || "Manifest is generated after the final audit.")}</pre>`;
  const togglePanel = (open) => { panel.hidden = !open; panelButton.setAttribute("aria-expanded", String(open)); if (open) panel.querySelector(".panel-close").focus(); };
  panelButton.addEventListener("click", () => togglePanel(panel.hidden));
  panel.querySelector(".panel-close").addEventListener("click", () => { togglePanel(false); panelButton.focus(); });
  document.addEventListener("keydown", (event) => { if (event.key === "Escape" && !panel.hidden) { togglePanel(false); panelButton.focus(); } });

  document.querySelectorAll(".chapter-nav button").forEach((button) => button.addEventListener("click", () => {
    const name = button.dataset.view;
    document.querySelectorAll(".chapter-nav button").forEach((candidate) => candidate.setAttribute("aria-pressed", String(candidate === button)));
    document.querySelectorAll("[data-chapter]").forEach((chapter) => { const active = chapter.dataset.chapter === name; chapter.hidden = !active; chapter.classList.toggle("active", active); });
  }));
})();
