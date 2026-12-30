// ===================================================================
// Reads the cells of an Excel file in the browser, without a library:
// an .xlsx is a zip of XML files. .csv is read too; old .xls is not.
// Result: [{ name, rows }] where rows[r][c] is the text of that cell.
// ===================================================================
const Excel = {
  maxBytes: 5 * 1024 * 1024,

  async read(file) {
    if (file.size > this.maxBytes) throw new Error("The file is larger than 5 MB.");
    if (/\.csv$/i.test(file.name)) return [{ name: file.name, rows: this.csv(await file.text()) }];
    if (!/\.xlsx$/i.test(file.name)) throw new Error("This old .xls format cannot be read. In Excel use Save As and choose .xlsx.");
    return this.xlsx(new Uint8Array(await file.arrayBuffer()));
  },

  csv(text) {
    const rows = [[]];
    let value = "", quoted = false;
    const source = text.replace(/^﻿/, "");
    for (let i = 0; i < source.length; i++) {
      const ch = source[i];
      if (quoted) {
        if (ch === '"' && source[i + 1] === '"') { value += '"'; i++; }
        else if (ch === '"') quoted = false;
        else value += ch;
      } else if (ch === '"') quoted = true;
      else if (ch === ",") { rows[rows.length - 1].push(value); value = ""; }
      else if (ch === "\n") { rows[rows.length - 1].push(value); value = ""; rows.push([]); }
      else if (ch !== "\r") value += ch;
    }
    rows[rows.length - 1].push(value);
    return rows;
  },

  // name -> function that unpacks that file of the zip
  unzip(bytes) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let end = bytes.length - 22;
    while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
    if (end < 0) throw new Error("This is not a readable .xlsx file (is it password protected?).");
    const files = {};
    let at = view.getUint32(end + 16, true);
    for (let n = view.getUint16(end + 10, true); n > 0; n--) {
      const method = view.getUint16(at + 10, true), size = view.getUint32(at + 20, true);
      const nameLength = view.getUint16(at + 28, true), local = view.getUint32(at + 42, true);
      const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength));
      const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
      const packed = bytes.subarray(start, start + size);
      files[name] = async () => (method === 0 ? new TextDecoder().decode(packed)
        : new Response(new Blob([packed]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).text());
      at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
    }
    return files;
  },

  async xlsx(bytes) {
    const files = this.unzip(bytes);
    const xml = async (name) => (files[name] ? new DOMParser().parseFromString(await files[name](), "application/xml") : null);
    const all = (node, tag) => (node ? [...node.getElementsByTagNameNS("*", tag)] : []);
    // a text may be cut into runs; phonetic guides (rPh) are not part of it
    const textOf = (node) => all(node, "t").filter((t) => t.parentNode.localName !== "rPh").map((t) => t.textContent).join("");

    const shared = all(await xml("xl/sharedStrings.xml"), "si").map(textOf);
    const targets = {};
    all(await xml("xl/_rels/workbook.xml.rels"), "Relationship").forEach((r) => {
      const target = r.getAttribute("Target");
      targets[r.getAttribute("Id")] = target.startsWith("/") ? target.slice(1) : "xl/" + target;
    });

    const sheets = [];
    for (const sheet of all(await xml("xl/workbook.xml"), "sheet")) {
      if (sheet.getAttribute("state")) continue;   // hidden sheets are left out
      const id = sheet.getAttribute("r:id") || sheet.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id");
      const doc = await xml(targets[id]);
      const rows = [];
      all(doc, "row").forEach((row, i) => {
        const r = Number(row.getAttribute("r") || i + 1) - 1;
        rows[r] = [];
        all(row, "c").forEach((cell, j) => {
          const letters = (cell.getAttribute("r") || "").replace(/\d/g, "");
          const c = letters ? [...letters].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1 : j;
          const type = cell.getAttribute("t");
          const v = all(cell, "v")[0];
          rows[r][c] = type === "inlineStr" ? textOf(cell)
            : !v ? "" : type === "s" ? shared[Number(v.textContent)] || "" : v.textContent;
        });
      });
      // a merged block keeps its text in the first cell only: give it to every cell (a Category over many rows)
      const place = (ref) => {
        const [, letters, number] = ref.match(/^([A-Z]+)(\d+)$/) || [];
        return letters && { c: [...letters].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1, r: Number(number) - 1 };
      };
      all(doc, "mergeCell").forEach((merge) => {
        const [from, to] = (merge.getAttribute("ref") || "").split(":").map(place);
        if (!from || !to || !rows[from.r]) return;
        const text = rows[from.r][from.c] || "";
        for (let r = from.r; r <= Math.min(to.r, from.r + 5000); r++) {
          rows[r] = rows[r] || [];
          for (let c = from.c; c <= Math.min(to.c, from.c + 100); c++) rows[r][c] = text;
        }
      });
      sheets.push({ name: sheet.getAttribute("name"), rows: Array.from(rows, (r) => Array.from(r || [], (c) => c || "")) });
    }
    if (!sheets.length) throw new Error("The file has no sheet to read.");
    return sheets;
  },

  // column number (0 = A) as Excel writes it
  letter(c) {
    let name = "";
    for (let n = c + 1; n > 0; n = Math.floor((n - 1) / 26)) name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
    return name;
  },
};
