/* Turn PDF text into an editable Word file. Nothing is uploaded. */
import * as pdfjs from "./vendor/pdf.min.mjs";

var HTTP = "http" + "://";
var WML = HTTP + "schemas.openxmlformats.org/wordprocessingml/2006/main";
var REL = HTTP + "schemas.openxmlformats.org/officeDocument/2006/relationships";
var PKG = HTTP + "schemas.openxmlformats.org/package/2006/relationships";
var CT = HTTP + "schemas.openxmlformats.org/package/2006/content-types";
var DC = HTTP + "purl.org/dc/elements/1.1/";
var DCTERMS = HTTP + "purl.org/dc/terms/";
var DCMI = HTTP + "purl.org/dc/dcmitype/";
var XSI = HTTP + "www.w3.org/2001/XMLSchema-instance";
var CP = HTTP + "schemas.openxmlformats.org/package/2006/metadata/core-properties";

pdfjs.GlobalWorkerOptions.workerSrc = new URL("./vendor/pdf.worker.min.mjs", import.meta.url).href;

function fail(code, message) {
  var err = new Error(message);
  err.code = code;
  throw err;
}

function xmlEscape(value) {
  return String(value)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function median(values) {
  if (!values.length) return 12;
  var sorted = values.slice().sort(function (a, b) { return a - b; });
  return sorted[Math.floor(sorted.length / 2)];
}

function linesFromItems(items) {
  var glyphs = [];
  for (var i = 0; i < items.length; i += 1) {
    var item = items[i];
    if (!item || !item.str) continue;
    var transform = item.transform || [1, 0, 0, 1, 0, 0];
    var height = Math.hypot(transform[2], transform[3]) || item.height || 10;
    if (!isFinite(height) || height < 0.5) height = item.height || 10;
    glyphs.push({
      str: item.str,
      x: transform[4],
      y: transform[5],
      width: item.width || 0,
      height: height
    });
  }
  glyphs.sort(function (a, b) { return b.y - a.y || a.x - b.x; });
  var lines = [];
  for (var g = 0; g < glyphs.length; g += 1) {
    var glyph = glyphs[g];
    var line = lines.length ? lines[lines.length - 1] : null;
    var tolerance = Math.max(2, (line ? line.height : glyph.height) * 0.45);
    if (line && Math.abs(line.y - glyph.y) <= tolerance) {
      line.items.push(glyph);
      line.height = Math.max(line.height, glyph.height);
    } else {
      lines.push({ y: glyph.y, height: glyph.height, items: [glyph] });
    }
  }
  var built = [];
  for (var n = 0; n < lines.length; n += 1) {
    var row = lines[n];
    row.items.sort(function (a, b) { return a.x - b.x; });
    var text = "";
    var prev = null;
    for (var k = 0; k < row.items.length; k += 1) {
      var piece = row.items[k];
      if (prev) {
        var gap = piece.x - (prev.x + prev.width);
        var needsSpace = gap > Math.max(1.2, prev.height * 0.18);
        var alreadySpaced = /\s$/.test(text) || /^\s/.test(piece.str);
        if (needsSpace && !alreadySpaced) text += " ";
      }
      text += piece.str;
      prev = piece;
    }
    text = text.replace(/[ \t]+/g, " ").trim();
    if (text) built.push({ text: text, y: row.y, height: row.height });
  }
  return built;
}

function paragraphsFromLines(lines) {
  if (!lines.length) return [];
  var body = median(lines.map(function (line) { return line.height; }));
  var paragraphs = [];
  var current = null;

  function pushCurrent() {
    if (!current) return;
    current.text = current.text.replace(/[ \t]+/g, " ").trim();
    if (current.text) paragraphs.push(current);
    current = null;
  }

  for (var i = 0; i < lines.length; i += 1) {
    var line = lines[i];
    var heading = line.height >= body * 1.34 && line.text.length <= 90 && line.text.length >= 2;
    var level = line.height >= body * 1.6 ? 1 : 2;
    if (!current) {
      current = { text: line.text, heading: heading ? level : 0, size: line.height, y: line.y };
      continue;
    }
    var gap = current.y - line.y;
    var normal = Math.max(current.size, line.height) * 1.85;
    var sizeChanged = Math.abs(line.height - current.size) > Math.max(1.5, body * 0.22);
    var hyphen = /[A-Za-z]-$/.test(current.text) && /^[a-z]/.test(line.text);
    if (heading || sizeChanged || gap > normal) {
      pushCurrent();
      current = { text: line.text, heading: heading ? level : 0, size: line.height, y: line.y };
    } else if (hyphen) {
      current.text = current.text.slice(0, -1) + line.text;
      current.y = line.y;
      current.size = line.height;
    } else {
      current.text += " " + line.text;
      current.y = line.y;
    }
  }
  pushCurrent();
  return paragraphs;
}

function letterCount(text) {
  var count = 0;
  for (var i = 0; i < text.length; i += 1) {
    var code = text.charCodeAt(i);
    if ((code >= 48 && code <= 57) || (code >= 65 && code <= 90) || (code >= 97 && code <= 122)) count += 1;
  }
  return count;
}

function paragraphXml(paragraph) {
  var style = "";
  if (paragraph.heading === 1) style = "<w:pPr><w:pStyle w:val=\"Heading1\"/></w:pPr>";
  else if (paragraph.heading === 2) style = "<w:pPr><w:pStyle w:val=\"Heading2\"/></w:pPr>";
  return "<w:p>" + style + "<w:r><w:t xml:space=\"preserve\">" + xmlEscape(paragraph.text) + "</w:t></w:r></w:p>";
}

function pageBreakXml() {
  return "<w:p><w:r><w:br w:type=\"page\"/></w:r></w:p>";
}

function buildDocx(pages, title) {
  var body = [];
  for (var i = 0; i < pages.length; i += 1) {
    var paragraphs = pages[i];
    for (var p = 0; p < paragraphs.length; p += 1) body.push(paragraphXml(paragraphs[p]));
    if (i < pages.length - 1) body.push(pageBreakXml());
  }
  var documentXml = "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>" +
    "<w:document xmlns:w=\"" + WML + "\" xmlns:r=\"" + REL + "\">" +
    "<w:body>" + body.join("") +
    "<w:sectPr><w:pgSz w:w=\"12240\" w:h=\"15840\"/>" +
    "<w:pgMar w:top=\"1440\" w:right=\"1440\" w:bottom=\"1440\" w:left=\"1440\" w:header=\"720\" w:footer=\"720\" w:gutter=\"0\"/>" +
    "</w:sectPr></w:body></w:document>";

  var styles = "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>" +
    "<w:styles xmlns:w=\"" + WML + "\">" +
    "<w:style w:type=\"paragraph\" w:default=\"1\" w:styleId=\"Normal\"><w:name w:val=\"Normal\"/>" +
    "<w:rPr><w:sz w:val=\"22\"/><w:szCs w:val=\"22\"/></w:rPr></w:style>" +
    "<w:style w:type=\"paragraph\" w:styleId=\"Heading1\"><w:name w:val=\"Heading 1\"/><w:basedOn w:val=\"Normal\"/><w:uiPriority w:val=\"9\"/><w:qFormat/>" +
    "<w:pPr><w:spacing w:before=\"240\" w:after=\"80\"/></w:pPr><w:rPr><w:b/><w:sz w:val=\"32\"/><w:szCs w:val=\"32\"/></w:rPr></w:style>" +
    "<w:style w:type=\"paragraph\" w:styleId=\"Heading2\"><w:name w:val=\"Heading 2\"/><w:basedOn w:val=\"Normal\"/><w:uiPriority w:val=\"9\"/><w:qFormat/>" +
    "<w:rPr><w:b/><w:sz w:val=\"26\"/><w:szCs w:val=\"26\"/></w:rPr></w:style>" +
    "</w:styles>";

  var contentTypes = "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>" +
    "<Types xmlns=\"" + CT + "\">" +
    "<Default Extension=\"rels\" ContentType=\"application/vnd.openxmlformats-package.relationships+xml\"/>" +
    "<Default Extension=\"xml\" ContentType=\"application/xml\"/>" +
    "<Override PartName=\"/word/document.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml\"/>" +
    "<Override PartName=\"/word/styles.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml\"/>" +
    "<Override PartName=\"/docProps/core.xml\" ContentType=\"application/vnd.openxmlformats-package.core-properties+xml\"/>" +
    "</Types>";

  var rootRels = "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>" +
    "<Relationships xmlns=\"" + PKG + "\">" +
    "<Relationship Id=\"rId1\" Type=\"" + REL + "/officeDocument\" Target=\"word/document.xml\"/>" +
    "<Relationship Id=\"rId2\" Type=\"" + PKG + "/metadata/core-properties\" Target=\"docProps/core.xml\"/>" +
    "</Relationships>";

  var docRels = "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>" +
    "<Relationships xmlns=\"" + PKG + "\">" +
    "<Relationship Id=\"rId1\" Type=\"" + REL + "/styles\" Target=\"styles.xml\"/>" +
    "</Relationships>";

  var safeTitle = xmlEscape(title || "Document");
  var core = "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>" +
    "<cp:coreProperties xmlns:cp=\"" + CP + "\" xmlns:dc=\"" + DC + "\" xmlns:dcterms=\"" + DCTERMS + "\" xmlns:dcmitype=\"" + DCMI + "\" xmlns:xsi=\"" + XSI + "\">" +
    "<dc:title>" + safeTitle + "</dc:title><dc:creator>PDF Split</dc:creator>" +
    "</cp:coreProperties>";

  var zipped = window.fflate.zipSync({
    "[Content_Types].xml": window.fflate.strToU8(contentTypes),
    "_rels/.rels": window.fflate.strToU8(rootRels),
    "word/document.xml": window.fflate.strToU8(documentXml),
    "word/_rels/document.xml.rels": window.fflate.strToU8(docRels),
    "word/styles.xml": window.fflate.strToU8(styles),
    "docProps/core.xml": window.fflate.strToU8(core)
  });
  return zipped;
}

async function convert(data, options) {
  if (!window.fflate || !window.fflate.zipSync) fail("unreadable", "This page did not finish loading.");
  var start = options && options.start ? options.start : 1;
  var end = options && options.end ? options.end : start;
  var progress = options && options.progress;
  var cancelled = options && options.cancelled;

  async function tick(label, ratio) {
    if (cancelled && cancelled()) fail("cancelled", "Cancelled.");
    if (progress) await progress(label, ratio);
  }

  var bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  var copy = bytes.slice();
  await tick("Opening the PDF for Word…", null);
  var task = pdfjs.getDocument({
    data: copy,
    isEvalSupported: false,
    disableAutoFetch: true,
    disableStream: true,
    useSystemFonts: false,
    verbosity: pdfjs.VerbosityLevel ? pdfjs.VerbosityLevel.ERRORS : 0
  });
  var pdf;
  try {
    pdf = await task.promise;
  } catch (err) {
    var message = String(err && err.message || err || "");
    if (/password|encrypt/i.test(message)) fail("protected", "This PDF is password-protected.");
    fail("unreadable", "This PDF could not be read.");
  }

  var last = Math.min(end, pdf.numPages);
  var first = Math.max(1, start);
  if (first > last) fail("empty", "That page range has no pages.");
  var total = last - first + 1;
  var pages = [];
  var letters = 0;
  var combined = "";

  try {
    for (var pageNumber = first; pageNumber <= last; pageNumber += 1) {
      var index = pageNumber - first;
      if (index === 0 || index % 5 === 0 || pageNumber === last) {
        await tick("Reading page " + pageNumber + " of " + last + " for Word…", index / total);
      }
      var page = await pdf.getPage(pageNumber);
      var content = await page.getTextContent();
      var lines = linesFromItems(content.items || []);
      var paragraphs = paragraphsFromLines(lines);
      for (var p = 0; p < paragraphs.length; p += 1) {
        letters += letterCount(paragraphs[p].text);
        combined += " " + paragraphs[p].text;
      }
      pages.push(paragraphs);
    }
  } finally {
    pdf.destroy();
  }

  if (letters < 20 || (letters / total) < 8) {
    fail("scanned", "This PDF looks like a scan, so there is no text to edit.");
  }
  await tick("Building the Word file…", 1);
  return buildDocx(pages, options && options.title);
}

window.PdfToWord = { convert: convert };
