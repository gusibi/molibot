// Self-contained DOCX writer for Meeting Notes exports.
// Mini Apps run from a copied data directory without repository node_modules,
// so this emits a minimal stored ZIP + OOXML document with no dependencies.

const encoder = new TextEncoder();

function escapeXml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&apos;"
  })[character]);
}

// XML 1.0 forbids most control characters; strip them instead of emitting a
// file Word refuses to open.
function xmlText(value) {
  return escapeXml(String(value ?? "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, ""));
}

function run(text, props = "") {
  const rPr = [];
  if (props.bold) rPr.push("<w:b/>");
  if (props.italic) rPr.push("<w:i/>");
  if (props.color) rPr.push(`<w:color w:val="${props.color}"/>`);
  if (props.size) rPr.push(`<w:sz w:val="${props.size}"/><w:szCs w:val="${props.size}"/>`);
  const properties = rPr.length ? `<w:rPr>${rPr.join("")}</w:rPr>` : "";
  return `<w:r>${properties}<w:t xml:space="preserve">${xmlText(text)}</w:t></w:r>`;
}

function paragraph(runs, { spacingAfter = 120, spacingBefore = 0, indent = 0, keepNext = false } = {}) {
  const pPr = [
    `<w:spacing w:before="${spacingBefore}" w:after="${spacingAfter}" w:line="300" w:lineRule="auto"/>`
  ];
  if (indent) pPr.push(`<w:ind w:left="${indent}"/>`);
  if (keepNext) pPr.push("<w:keepNext/>");
  return `<w:p><w:pPr>${pPr.join("")}</w:pPr>${runs.join("")}</w:p>`;
}

function boldRuns(text, base = {}) {
  const parts = String(text ?? "").split(/\*\*([^*]+)\*\*/g);
  const runs = [];
  parts.forEach((part, index) => {
    if (!part) return;
    runs.push(run(part, { ...base, bold: index % 2 === 1 || base.bold === true }));
  });
  return runs.length ? runs : [run("", base)];
}

function notesParagraphs(notes, emptyLabel) {
  const out = [];
  const source = String(notes ?? "").replace(/\[u:[a-f0-9-]+(?:\s+[^\]]*)?\]/gi, "");
  const lines = source.split(/\r?\n/);
  let emitted = false;
  for (const raw of lines) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    emitted = true;
    const heading = /^(#{1,6})\s+(.+)$/.exec(trimmed);
    if (heading) {
      const level = heading[1].length;
      const size = level <= 1 ? 32 : level === 2 ? 28 : 24;
      out.push(paragraph([run(heading[2].replace(/\*\*/g, ""), { bold: true, size, color: "1F2328" })], {
        spacingBefore: 260, spacingAfter: 100, keepNext: true
      }));
      continue;
    }
    const bullet = /^([-*]|\d+[.)])\s+(.+)$/.exec(trimmed);
    if (bullet) {
      const prefix = /^\d/.test(bullet[1]) ? `${bullet[1]} ` : "• ";
      out.push(paragraph([run(prefix, { color: "57606A" }), ...boldRuns(bullet[2])], { spacingAfter: 80, indent: 360 }));
      continue;
    }
    out.push(paragraph(boldRuns(trimmed), { spacingAfter: 110 }));
  }
  if (!emitted) out.push(paragraph([run(emptyLabel, { italic: true, color: "57606A" })], { spacingAfter: 120 }));
  return out.join("");
}

function documentXml(input) {
  const labels = input.labels || {};
  const body = [];
  body.push(paragraph([run(input.title || "", { bold: true, size: 40, color: "1F2328" })], { spacingAfter: 60 }));
  if (input.meta) body.push(paragraph([run(input.meta, { size: 20, color: "57606A" })], { spacingAfter: 240 }));
  body.push(paragraph([run(labels.notesTitle || "Notes", { bold: true, size: 30, color: "1F2328" })], {
    spacingBefore: 220, spacingAfter: 100, keepNext: true
  }));
  body.push(notesParagraphs(input.notes, labels.noNotes || "(No notes)"));
  if (Array.isArray(input.transcript) && input.transcript.length) {
    body.push(paragraph([run(labels.transcriptTitle || "Transcript", { bold: true, size: 30, color: "1F2328" })], {
      spacingBefore: 300, spacingAfter: 100, keepNext: true
    }));
    for (const item of input.transcript) {
      const runs = [
        run(`${item.time || ""}  `, { size: 20, color: "57606A" }),
        run(`${item.speaker || ""}  `, { bold: true, size: 22, color: "1F2328" }),
        run(item.text || "", { size: 22, color: "1F2328" })
      ];
      body.push(paragraph(runs, { spacingAfter: item.translation ? 20 : 120 }));
      if (item.translation) {
        body.push(paragraph([run(item.translation, { italic: true, size: 20, color: "2463A8" })], {
          spacingAfter: 140, indent: 360
        }));
      }
    }
  }
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body.join("")}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>`;
}

const CONTENT_TYPES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`;

const ROOT_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`;

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
      value = (value & 1) ? (0xEDB88320 ^ (value >>> 1)) : (value >>> 1);
    }
    table[index] = value >>> 0;
  }
  return table;
})();

export function crc32(bytes) {
  let crc = 0xFFFFFFFF;
  for (let index = 0; index < bytes.length; index += 1) {
    crc = CRC_TABLE[(crc ^ bytes[index]) & 0xFF] ^ (crc >>> 8);
  }
  return (crc ^ 0xFFFFFFFF) >>> 0;
}

function u16(value) { return [value & 0xFF, (value >>> 8) & 0xFF]; }
function u32(value) { return [value & 0xFF, (value >>> 8) & 0xFF, (value >>> 16) & 0xFF, (value >>> 24) & 0xFF]; }

export function buildStoredZip(files) {
  const chunks = [];
  const central = [];
  let offset = 0;
  for (const file of files) {
    const name = encoder.encode(file.name);
    const data = file.data instanceof Uint8Array ? file.data : encoder.encode(String(file.data));
    const sum = crc32(data);
    const local = new Uint8Array([
      ...u32(0x04034B50), ...u16(20), ...u16(0x0800), ...u16(0),
      ...u16(0), ...u16(0), ...u32(sum), ...u32(data.length), ...u32(data.length),
      ...u16(name.length), ...u16(0)
    ]);
    chunks.push(local, name, data);
    central.push(new Uint8Array([
      ...u32(0x02014B50), ...u16(20), ...u16(20), ...u16(0x0800), ...u16(0),
      ...u16(0), ...u16(0), ...u32(sum), ...u32(data.length), ...u32(data.length),
      ...u16(name.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0),
      ...u32(offset)
    ]), name);
    offset += local.length + name.length + data.length;
  }
  const centralSize = central.reduce((sum, part) => sum + part.length, 0);
  const end = new Uint8Array([
    ...u32(0x06054B50), ...u16(0), ...u16(0), ...u16(files.length), ...u16(files.length),
    ...u32(centralSize), ...u32(offset), ...u16(0)
  ]);
  const total = offset + centralSize + end.length;
  const output = new Uint8Array(total);
  let cursor = 0;
  for (const part of [...chunks, ...central, end]) {
    output.set(part, cursor);
    cursor += part.length;
  }
  return output;
}

export function buildMeetingDocx(input) {
  return buildStoredZip([
    { name: "[Content_Types].xml", data: CONTENT_TYPES },
    { name: "_rels/.rels", data: ROOT_RELS },
    { name: "word/document.xml", data: documentXml(input) }
  ]);
}

export function bytesToBase64(bytes) {
  let binary = "";
  const chunk = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunk) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunk));
  }
  return btoa(binary);
}
