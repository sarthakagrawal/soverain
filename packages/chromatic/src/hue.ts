export interface ChromaticRole { readonly id: string; readonly tags: readonly string[]; readonly label: string; readonly mark: string; }
export interface ChromaticHue { readonly id: "read" | "thesis" | "connections" | "evidence"; readonly label: string; readonly question: string; readonly description: string; readonly roles: readonly string[]; }
export interface ChromaticDefinition { readonly version: "chromatic/0.1"; readonly stylesheet: "chromatic.css"; readonly preserve: readonly string[]; readonly roles: readonly ChromaticRole[]; readonly fallback: Omit<ChromaticRole, "tags">; readonly hues: readonly ChromaticHue[]; }

/** {<The canonical bounded hue language derives from research/chromatic/hue.ts and language.rn. A hue selects declared presentation roles; it cannot execute scripts, import styles, fetch data, or alter disclosure. ^provenance ^invariant>} */
export function parseHue(source: string): ChromaticDefinition {
  if (source.length > 64_000) throw new Error("CHROMATIC_TOO_LARGE");
  const tokens = [...source.matchAll(/\s+|"(?:[^"\\]|\\.)*"|@[a-z][a-z-]*|\^[A-Za-z][A-Za-z0-9-]*|[A-Za-z][A-Za-z0-9-]*|\d+(?:\.\d+)?|[{}():;,]|./gs)].map(match => match[0]).filter(token => !/^\s+$/.test(token));
  let position = 0;
  const take = () => { const token = tokens[position++]; if (token === undefined) throw new Error("CHROMATIC_UNEXPECTED_END"); return token; };
  const expect = (token: string) => { if (take() !== token) throw new Error(`CHROMATIC_EXPECTED:${token}`); };
  const identifier = () => { const id = take(); if (!/^[a-z][a-z0-9-]*$/.test(id)) throw new Error("CHROMATIC_IDENTIFIER_INVALID"); return id; };
  const quoted = () => { const token = take(); if (!token.startsWith('"')) throw new Error("CHROMATIC_STRING_REQUIRED"); const value: unknown = JSON.parse(token); if (typeof value !== "string" || !value.trim() || value.length > 2000) throw new Error("CHROMATIC_STRING_INVALID"); return value; };
  const list = (end: string, rag = false) => { const values: string[] = []; while (tokens[position] !== end) { const token = take(); if (!(rag ? /^\^[A-Za-z][A-Za-z0-9-]*$/ : /^[a-z][a-z0-9-]*$/).test(token)) throw new Error("CHROMATIC_SELECTOR_INVALID"); values.push(rag ? token.slice(1) : token); if (tokens[position] !== end) expect(","); } expect(end); if (!values.length || new Set(values).size !== values.length) throw new Error("CHROMATIC_SELECTOR_INVALID"); return values; };
  const properties = (keys: readonly string[]) => {
    const strings: Record<string, string> = {}, roles: string[] = []; expect("{");
    const seen = new Set<string>();
    while (tokens[position] !== "}") { const key = identifier(); if (!keys.includes(key) || seen.has(key)) throw new Error("CHROMATIC_PROPERTY_INVALID"); seen.add(key); expect(":"); if (key === "focus") roles.push(...list(";")); else { strings[key] = quoted(); expect(";"); } }
    expect("}"); if (keys.some(key => !seen.has(key))) throw new Error("CHROMATIC_PROPERTY_MISSING");
    if (roles.includes("all") && roles.length !== 1) throw new Error("CHROMATIC_FOCUS_INVALID");
    return { strings, roles: roles[0] === "all" ? [] : roles };
  };
  expect("@chromatic"); expect("0.1"); expect(";"); expect("@stylesheet"); if (quoted() !== "chromatic.css") throw new Error("CHROMATIC_EXTERNAL_STYLESHEET_DENIED"); expect(";"); expect("@preserve"); const preserve = list(";", true);
  const roles: ChromaticRole[] = [], hues: ChromaticHue[] = []; let fallback: ChromaticDefinition["fallback"] | null = null;
  const seen = new Set<string>();
  while (position < tokens.length) {
    const type = take(), id = identifier();
    if (seen.has(`${type}:${id}`)) throw new Error("CHROMATIC_DUPLICATE"); seen.add(`${type}:${id}`);
    if (type === "@role") { expect("("); const tags = list(")", true), { strings } = properties(["label", "mark"]); roles.push({ id, tags, label: strings.label!, mark: strings.mark! }); }
    else if (type === "@fallback") { if (fallback) throw new Error("CHROMATIC_DUPLICATE"); const { strings } = properties(["label", "mark"]); fallback = { id, label: strings.label!, mark: strings.mark! }; }
    else if (type === "@hue") { if (!["read", "thesis", "connections", "evidence"].includes(id)) throw new Error("CHROMATIC_LAYOUT_UNSUPPORTED"); const { strings, roles: focus } = properties(["label", "question", "description", "focus"]); hues.push({ id: id as ChromaticHue["id"], label: strings.label!, question: strings.question!, description: strings.description!, roles: focus }); }
    else throw new Error("CHROMATIC_DECLARATION_INVALID");
  }
  if (!fallback || !hues.some(hue => hue.id === "read" && !hue.roles.length) || hues.some(hue => hue.roles.some(id => !roles.some(role => role.id === id)))) throw new Error("CHROMATIC_DEFINITION_INVALID");
  return { version: "chromatic/0.1", stylesheet: "chromatic.css", preserve, roles, fallback, hues };
}

export interface ChromaticPassage { readonly id: string; readonly text: string; readonly source: string; readonly parent: string | null; readonly written: readonly { readonly name: string }[]; }
export function chromaticView(passages: readonly ChromaticPassage[], definition: ChromaticDefinition, selected = "read") {
  const hue = definition.hues.find(hue => hue.id === selected);
  if (!hue) throw new Error("CHROMATIC_HUE_UNKNOWN");
  return { hue, hues: definition.hues, passages: passages.map(passage => {
    const names = passage.written.map(tag => tag.name), role = definition.roles.find(role => role.tags.some(tag => names.includes(tag))) ?? definition.fallback;
    return { ...passage, role: role.id, roleLabel: role.label, mark: role.mark, emphasized: !hue.roles.length || hue.roles.includes(role.id) || definition.preserve.some(tag => names.includes(tag)) };
  }) };
}
