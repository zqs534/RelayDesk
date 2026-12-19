const entities: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};
export const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (char) => entities[char]);
function inline(line: string) {
  return escapeHtml(line)
    .replace(/\x60([^\x60]+)\x60/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
}
// Only emit fixed tags. URLs, attributes and raw HTML remain text.
export function renderMarkdown(input: string) {
  const output: string[] = [];
  let code = false,
    list = "";
  function endList() {
    if (list) output.push("</" + list + ">");
    list = "";
  }
  for (const line of input.split(/\r\n?|\n/)) {
    if (/^\s*\x60{3}/.test(line)) {
      endList();
      output.push(code ? "</code></pre>" : "<pre><code>");
      code = !code;
      continue;
    }
    if (code) {
      output.push(escapeHtml(line) + "\n");
      continue;
    }
    const item = line.match(/^\s*([-*+]|\d+\.)\s+(.*)$/);
    const kind = item ? (item[1].endsWith(".") ? "ol" : "ul") : "";
    if (list !== kind) {
      endList();
      list = kind;
      if (list) output.push("<" + list + ">");
    }
    if (item) {
      output.push("<li>" + inline(item[2]) + "</li>");
      continue;
    }
    const title = line.match(/^(#{1,6})\s+(.*)$/);
    if (title) {
      const tag = "h" + title[1].length;
      output.push("<" + tag + ">" + inline(title[2]) + "</" + tag + ">");
    } else if (line.startsWith("> "))
      output.push("<blockquote>" + inline(line.slice(2)) + "</blockquote>");
    else if (line.trim()) output.push("<p>" + inline(line) + "</p>");
  }
  endList();
  if (code) output.push("</code></pre>");
  return output.join("");
}
