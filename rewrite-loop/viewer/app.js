(() => {
  "use strict";
  const data = window.SOVERAIN_REWRITE_DATA || {};
  const presentation = data.presentation || {};
  const escape = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
  const inline = (value) => escape(value).replace(/`([^`]+)`/g, "<code>$1</code>").replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>").replace(/\*([^*]+)\*/g, "<em>$1</em>");

  function markdown(source) {
    if (!source) return '<p class="empty">No artifact was published.</p>';
    const lines = source.split(/\r?\n/);
    let html = "";
    const heading = (line) => /^#{1,4} /.test(line);
    const unordered = (line) => /^[-*] /.test(line);
    const ordered = (line) => /^\d+\. /.test(line);
    const tableStart = (index) => /^\|.+\|\s*$/.test(lines[index] || "") && /^\|?(\s*:?-+:?\s*\|)+\s*$/.test(lines[index + 1] || "");
    const blockStart = (index) => heading(lines[index] || "") || unordered(lines[index] || "") || ordered(lines[index] || "") || /^> /.test(lines[index] || "") || /^```/.test(lines[index] || "") || tableStart(index);
    let index = 0;
    while (index < lines.length) {
      const line = lines[index];
      if (line.trim() === "") {
        index += 1;
      } else if (heading(line)) {
        const level = line.match(/^#+/)[0].length;
        html += `<h${level}>${inline(line.slice(level + 1))}</h${level}>`;
        index += 1;
      } else if (tableStart(index)) {
        const cells = (row) => row.trim().replace(/^\||\|$/g, "").split("|").map((cell) => cell.trim());
        const headers = cells(line);
        index += 2;
        const rows = [];
        while (index < lines.length && /^\|.+\|\s*$/.test(lines[index])) {
          rows.push(cells(lines[index]));
          index += 1;
        }
        html += `<div class="table-scroll"><table><thead><tr>${headers.map((cell) => `<th>${inline(cell)}</th>`).join("")}</tr></thead><tbody>${rows.map((row) => `<tr>${row.map((cell) => `<td>${inline(cell)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
      } else if (/^```/.test(line)) {
        const language = line.slice(3).trim();
        const code = [];
        index += 1;
        while (index < lines.length && !/^```/.test(lines[index])) {
          code.push(lines[index]);
          index += 1;
        }
        if (index < lines.length) index += 1;
        html += `<pre${language ? ` data-language="${escape(language)}"` : ""}><code>${escape(code.join("\n"))}</code></pre>`;
      } else if (unordered(line) || ordered(line)) {
        const kind = unordered(line) ? "ul" : "ol";
        const marker = kind === "ul" ? /^[-*] / : /^\d+\. /;
        html += `<${kind}>`;
        while (index < lines.length && marker.test(lines[index])) {
          let item = lines[index].replace(marker, "").trim();
          index += 1;
          while (index < lines.length && lines[index].trim() && !unordered(lines[index]) && !ordered(lines[index]) && !heading(lines[index]) && !/^> |^```/.test(lines[index]) && !tableStart(index)) {
            item += ` ${lines[index].trim()}`;
            index += 1;
          }
          html += `<li>${inline(item)}</li>`;
          while (index < lines.length && lines[index].trim() === "") index += 1;
        }
        html += `</${kind}>`;
      } else if (/^> /.test(line)) {
        const quoted = [];
        while (index < lines.length && /^> /.test(lines[index])) {
          quoted.push(lines[index].slice(2).trim());
          index += 1;
        }
        html += `<blockquote><p>${inline(quoted.join(" "))}</p></blockquote>`;
      } else {
        const paragraph = [line.trim()];
        index += 1;
        while (index < lines.length && lines[index].trim() && !blockStart(index)) {
          paragraph.push(lines[index].trim());
          index += 1;
        }
        html += `<p>${inline(paragraph.join(" "))}</p>`;
      }
    }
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
  document.title = presentation.title || document.title;
  document.getElementById("hero-eyebrow").textContent = presentation.eyebrow || "SOVERAIN / FIVE-PASS DECISION / RECEIPT-BEARING";
  document.getElementById("bluf-heading").textContent = presentation.hero || "Keep them separate. Make evidence pay rent.";
  document.getElementById("hero-boundary").innerHTML = `<strong>${escape(presentation.boundaryLabel || "Architecture rule:")}</strong> ${escape(presentation.boundary || "Keep the products separate. Let evidence earn the bridge.")}`;
  document.getElementById("carlin-heading").textContent = presentation.carlinHeading || "If four roadmaps share a metaphor but no buyer, that is not a platform. It is a group costume.";
  document.getElementById("carlin-copy").textContent = presentation.carlinCopy || "Carlin is the requested anti-sanctimony conscience, not an impersonation: strip the sacred adjectives away and ask who pays, what works now, what can fail, and who answers the phone.";
  document.getElementById("bluf-copy").textContent = firstUsefulParagraph(final);
  document.getElementById("final-document").innerHTML = markdown(final);
  document.getElementById("oracle-document").innerHTML = markdown(data.oracle);
  document.getElementById("sober-document").innerHTML = markdown(data.sober);
  document.getElementById("root-analysis-document").innerHTML = markdown(data.rootAnalysis);
  document.getElementById("process-document").innerHTML = markdown(data.process);
  document.getElementById("rationale-document").innerHTML = markdown(data.rationale);
  document.getElementById("build-id").textContent = `${data.runId || "unlabeled"} · ${(data.repository && data.repository.head || "no-head").slice(0, 12)}`;

  const verdicts = presentation.verdicts || [
    ["Soverain2", "Admit nothing yet"],
    ["Vibe Shell", "Sell one closeout pilot"],
    ["bshown", "Keep current; gate expansion"],
    ["Learn Haven", "Sell the $2,500 audit"],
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
