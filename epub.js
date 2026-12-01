/* Turn an EPUB into a PDF in this browser. Nothing is uploaded. */
(function () {
  "use strict";

  var PDFLib = window.PDFLib;
  var fflate = window.fflate;
  var HTTP = "http" + "://";
  var HTTPS = "https" + "://";
  var FONT_OBFUSCATION = {};
  FONT_OBFUSCATION[HTTP + "www.idpf.org/2008/embedding"] = true;
  FONT_OBFUSCATION[HTTP + "ns.adobe.com/pdf/enc#RC"] = true;

  var PAGE_W = 612;
  var PAGE_H = 792;
  var MARGIN_X = 54;
  var MARGIN_TOP = 64;
  var MARGIN_BOTTOM = 56;
  var CONTENT_W = PAGE_W - MARGIN_X * 2;
  var BLOCKS = {
    p: 1, div: 1, section: 1, article: 1, h1: 1, h2: 1, h3: 1, h4: 1, h5: 1, h6: 1,
    li: 1, blockquote: 1, table: 1, ul: 1, ol: 1, figure: 1, header: 1, footer: 1,
    aside: 1, nav: 1, main: 1, figcaption: 1, tr: 1, pre: 1
  };

  function fail(code, message) {
    var err = new Error(message);
    err.code = code;
    throw err;
  }

  function clean(value) {
    return String(value || "").replace(/\s+/g, " ").trim();
  }

  function byLocal(root, name) {
    var all = root.getElementsByTagName("*");
    var found = [];
    for (var i = 0; i < all.length; i += 1) {
      if (all[i].localName && all[i].localName.toLowerCase() === name) found.push(all[i]);
    }
    return found;
  }

  function parseXml(text) {
    var doc = new DOMParser().parseFromString(text, "application/xml");
    if (doc.getElementsByTagName("parsererror").length) return null;
    return doc;
  }

  function parseHtml(text) {
    var xml = new DOMParser().parseFromString(text, "application/xhtml+xml");
    if (!xml.getElementsByTagName("parsererror").length) return xml;
    return new DOMParser().parseFromString(text, "text/html");
  }

  function decodeEntry(bytes) {
    return fflate.strFromU8(bytes).replace(/^\uFEFF/, "");
  }

  function indexZip(buffer) {
    var unzipped;
    try {
      unzipped = fflate.unzipSync(new Uint8Array(buffer));
    } catch (err) {
      fail("unreadable", "Could not open the EPUB.");
    }
    var files = Object.create(null);
    var keys = Object.keys(unzipped);
    var total = 0;
    if (keys.length > 20000) fail("unreadable", "This EPUB has too many files.");
    for (var i = 0; i < keys.length; i += 1) {
      var key = keys[i].replace(/\\/g, "/").replace(/^\.?\//, "");
      var bytes = unzipped[keys[i]];
      total += bytes.length;
      if (total > 80 * 1024 * 1024) fail("unreadable", "This EPUB is too large for this browser.");
      files[key.toLowerCase()] = { path: key, bytes: bytes };
    }
    return files;
  }

  function file(files, path) {
    if (!path) return null;
    var cleanPath = path.split("#")[0].split("?")[0];
    try { cleanPath = decodeURIComponent(cleanPath); } catch (err) { /* keep the raw path */ }
    cleanPath = cleanPath.replace(/\\/g, "/").replace(/^\.?\//, "");
    return files[cleanPath.toLowerCase()] || null;
  }

  function resolvePath(baseDir, href) {
    var raw = String(href || "").trim();
    if (!raw || isRemote(raw) || raw.indexOf("data:") === 0) return raw;
    var parts = (baseDir + raw).split("/");
    var out = [];
    for (var i = 0; i < parts.length; i += 1) {
      if (!parts[i] || parts[i] === ".") continue;
      if (parts[i] === "..") out.pop();
      else out.push(parts[i]);
    }
    return out.join("/");
  }

  function isRemote(src) {
    var value = String(src || "").trim().toLowerCase();
    return value.indexOf(HTTP) === 0 || value.indexOf(HTTPS) === 0 || value.indexOf("//") === 0;
  }

  function assertNotProtected(files) {
    if (files["meta-inf/sinf.xml"] || files["meta-inf/rights.xml"]) {
      fail("protected", "This EPUB is protected.");
    }
    var entry = files["meta-inf/encryption.xml"];
    if (!entry) return;
    var xml = parseXml(decodeEntry(entry.bytes));
    if (!xml) fail("protected", "This EPUB is protected.");
    var methods = byLocal(xml, "encryptionmethod");
    var refs = byLocal(xml, "cipherreference");
    if (!methods.length && !refs.length) return;
    for (var i = 0; i < methods.length; i += 1) {
      var algorithm = (methods[i].getAttribute("Algorithm") || methods[i].getAttribute("algorithm") || "").trim();
      var lower = algorithm.toLowerCase();
      if (!FONT_OBFUSCATION[algorithm] || lower.indexOf("fairplay") !== -1 || lower.indexOf("adept") !== -1 || lower.indexOf("lcp") !== -1) {
        fail("protected", "This EPUB is protected.");
      }
    }
    for (var j = 0; j < refs.length; j += 1) {
      var uri = (refs[j].getAttribute("URI") || refs[j].getAttribute("uri") || "").toLowerCase();
      if (!/\.(otf|ttf|woff2?|fon)(\?|#|$)/.test(uri)) fail("protected", "This EPUB is protected.");
    }
  }

  function textOf(el) {
    var clone = el.cloneNode(true);
    var junk = clone.querySelectorAll("script, style, svg");
    for (var i = 0; i < junk.length; i += 1) junk[i].remove();
    return clean(clone.textContent || "");
  }

  function hasBlockChild(el) {
    var kids = el.children;
    for (var i = 0; i < kids.length; i += 1) {
      var tag = kids[i].tagName.toLowerCase();
      if (BLOCKS[tag] || tag === "img" || tag === "table") return true;
    }
    return false;
  }

  function extractBlocks(html) {
    var doc = parseHtml(html);
    var root = doc.body || doc.documentElement;
    var blocks = [];
    if (!root) return blocks;

    function addImage(el) {
      var src = el.getAttribute("src");
      if (src && String(src).trim()) blocks.push({ type: "image", src: String(src).trim() });
    }

    function addParagraph(el, prefix) {
      var images = el.querySelectorAll("img");
      var text = textOf(el);
      if (prefix && text) text = prefix + text;
      if (text) blocks.push({ type: "para", text: text });
      for (var i = 0; i < images.length; i += 1) addImage(images[i]);
    }

    function walk(el) {
      if (!el || el.nodeType !== 1) return;
      var tag = el.tagName.toLowerCase();
      if (tag === "script" || tag === "style" || tag === "svg" || tag === "noscript") return;
      if (tag === "img") {
        addImage(el);
        return;
      }
      if (/^h[1-6]$/.test(tag)) {
        var heading = textOf(el);
        if (heading) blocks.push({ type: "heading", level: Number(tag.charAt(1)), text: heading });
        return;
      }
      if (tag === "table") {
        var rows = el.getElementsByTagName("tr");
        for (var r = 0; r < rows.length; r += 1) {
          var rowText = clean(rows[r].textContent || "");
          if (rowText) blocks.push({ type: "para", text: rowText });
        }
        return;
      }
      if (tag === "li") {
        addParagraph(el, "• ");
        return;
      }
      if (tag === "p" || tag === "blockquote" || tag === "figcaption" || tag === "pre") {
        addParagraph(el, "");
        return;
      }
      if (hasBlockChild(el)) {
        for (var i = 0; i < el.children.length; i += 1) walk(el.children[i]);
        return;
      }
      addParagraph(el, "");
    }

    walk(root);
    return blocks;
  }

  var encodeCache = Object.create(null);

  function canEncode(font, ch) {
    if (Object.prototype.hasOwnProperty.call(encodeCache, ch)) return encodeCache[ch];
    try {
      font.encodeText(ch);
      encodeCache[ch] = true;
    } catch (err) {
      encodeCache[ch] = false;
    }
    return encodeCache[ch];
  }

  function sanitize(font, text) {
    var mapped = String(text || "")
      .replace(/\u00A0/g, " ")
      .replace(/[\u200B-\u200D\uFEFF]/g, "")
      .replace(/\uFB00/g, "ff")
      .replace(/\uFB01/g, "fi")
      .replace(/\uFB02/g, "fl")
      .replace(/\uFB03/g, "ffi")
      .replace(/\uFB04/g, "ffl");
    var out = "";
    for (var i = 0; i < mapped.length; i += 1) {
      var ch = mapped.charAt(i);
      var code = mapped.charCodeAt(i);
      if (code >= 0xD800 && code <= 0xDBFF && i + 1 < mapped.length) {
        i += 1;
        continue;
      }
      if (ch === "\n" || ch === "\t") {
        out += " ";
        continue;
      }
      if (canEncode(font, ch)) out += ch;
    }
    return out.replace(/[ ]{2,}/g, " ").trim();
  }

  function wrapLines(text, font, size, maxWidth) {
    var words = text.split(" ");
    var lines = [];
    var current = "";
    function pushLong(word) {
      var piece = "";
      for (var c = 0; c < word.length; c += 1) {
        var next = piece + word.charAt(c);
        if (piece && font.widthOfTextAtSize(next, size) > maxWidth) {
          lines.push(piece);
          piece = word.charAt(c);
        } else {
          piece = next;
        }
      }
      return piece;
    }
    for (var i = 0; i < words.length; i += 1) {
      var word = words[i];
      if (!word) continue;
      var trial = current ? current + " " + word : word;
      if (font.widthOfTextAtSize(trial, size) <= maxWidth) {
        current = trial;
      } else {
        if (current) lines.push(current);
        if (font.widthOfTextAtSize(word, size) > maxWidth) current = pushLong(word);
        else current = word;
      }
    }
    if (current) lines.push(current);
    return lines;
  }

  function sniffImage(bytes) {
    if (!bytes || bytes.length < 4) return "";
    if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4E && bytes[3] === 0x47) return "png";
    if (bytes[0] === 0xFF && bytes[1] === 0xD8 && bytes[2] === 0xFF) return "jpeg";
    return "";
  }

  function dataImage(src) {
    var match = String(src).match(/^data:image\/(png|jpeg|jpg);base64,([\s\S]+)$/i);
    if (!match) return null;
    try {
      var binary = atob(match[2].replace(/\s/g, ""));
      var bytes = new Uint8Array(binary.length);
      for (var i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
      return bytes;
    } catch (err) {
      return null;
    }
  }

  async function convert(buffer, options) {
    if (!PDFLib || !PDFLib.PDFDocument || !fflate || !fflate.unzipSync) {
      fail("unreadable", "This page did not finish loading.");
    }
    var progress = options && options.progress;
    var cancelled = options && options.cancelled;
    var lastTick = 0;

    async function tick(label, ratio) {
      if (cancelled && cancelled()) fail("cancelled", "Cancelled.");
      if (progress) await progress(label, ratio);
    }

    await tick("Opening the EPUB…", null);
    var files = indexZip(buffer);
    assertNotProtected(files);

    var containerEntry = files["meta-inf/container.xml"];
    if (!containerEntry) fail("unreadable", "This EPUB could not be read.");
    var container = parseXml(decodeEntry(containerEntry.bytes));
    var rootfile = container && byLocal(container, "rootfile")[0];
    var opfPath = rootfile && rootfile.getAttribute("full-path");
    var opfEntry = file(files, opfPath);
    if (!opfEntry) fail("unreadable", "This EPUB could not be read.");
    var opfDoc = parseXml(decodeEntry(opfEntry.bytes));
    if (!opfDoc) fail("unreadable", "This EPUB could not be read.");

    var opfDir = opfEntry.path.indexOf("/") === -1 ? "" : opfEntry.path.slice(0, opfEntry.path.lastIndexOf("/") + 1);
    var metadata = byLocal(opfDoc, "metadata")[0];
    var title = "";
    var creator = "";
    var coverId = "";
    if (metadata) {
      var titles = byLocal(metadata, "title");
      if (titles[0]) title = clean(titles[0].textContent);
      var creators = byLocal(metadata, "creator");
      if (creators[0]) creator = clean(creators[0].textContent);
      var metas = byLocal(metadata, "meta");
      for (var m = 0; m < metas.length; m += 1) {
        if ((metas[m].getAttribute("name") || "").toLowerCase() === "cover") {
          coverId = metas[m].getAttribute("content") || "";
        }
      }
    }

    var manifest = Object.create(null);
    var items = byLocal(opfDoc, "item");
    for (var i = 0; i < items.length; i += 1) {
      var id = items[i].getAttribute("id");
      if (!id) continue;
      manifest[id] = {
        href: items[i].getAttribute("href") || "",
        type: (items[i].getAttribute("media-type") || "").toLowerCase()
      };
    }

    var spine = [];
    var refs = byLocal(opfDoc, "itemref");
    for (var s = 0; s < refs.length; s += 1) {
      var item = manifest[refs[s].getAttribute("idref")];
      if (!item) continue;
      if (item.type.indexOf("html") === -1) continue;
      spine.push(item);
    }
    if (!spine.length) fail("empty", "This EPUB has no readable text.");

    var pdf = await PDFLib.PDFDocument.create();
    var font = await pdf.embedFont(PDFLib.StandardFonts.Helvetica);
    var bold = await pdf.embedFont(PDFLib.StandardFonts.HelveticaBold);
    var ink = PDFLib.rgb(0.11, 0.1, 0.09);
    var gray = PDFLib.rgb(0.4, 0.38, 0.34);
    var page = null;
    var y = 0;
    var pageCount = 0;
    var skippedImages = 0;

    function atTop() {
      return page && Math.abs(y - (PAGE_H - MARGIN_TOP)) < 2;
    }

    function newPage() {
      page = pdf.addPage([PAGE_W, PAGE_H]);
      pageCount += 1;
      y = PAGE_H - MARGIN_TOP;
      var label = String(pageCount);
      var width = font.widthOfTextAtSize(label, 9);
      page.drawText(label, { x: (PAGE_W - width) / 2, y: 32, size: 9, font: font, color: gray });
    }

    function ensure(height) {
      if (!page || y - height < MARGIN_BOTTOM) newPage();
    }

    function drawLines(text, usedFont, size, leading, gapAfter) {
      var safe = sanitize(usedFont, text);
      if (!safe) return;
      var lines = wrapLines(safe, usedFont, size, CONTENT_W);
      for (var line = 0; line < lines.length; line += 1) {
        ensure(leading);
        page.drawText(lines[line], {
          x: MARGIN_X,
          y: y - size,
          size: size,
          font: usedFont,
          color: ink
        });
        y -= leading;
      }
      y -= gapAfter;
    }

    async function drawImageBytes(bytes) {
      var kind = sniffImage(bytes);
      if (!kind) {
        skippedImages += 1;
        return;
      }
      var image;
      try {
        image = kind === "png" ? await pdf.embedPng(bytes) : await pdf.embedJpg(bytes);
      } catch (err) {
        skippedImages += 1;
        return;
      }
      var maxW = CONTENT_W;
      var maxH = 420;
      var scale = Math.min(maxW / image.width, maxH / image.height, 1);
      var width = image.width * scale;
      var height = image.height * scale;
      if (height > PAGE_H - MARGIN_TOP - MARGIN_BOTTOM) {
        scale = (PAGE_H - MARGIN_TOP - MARGIN_BOTTOM) / image.height;
        width = image.width * scale;
        height = image.height * scale;
      }
      ensure(height + 8);
      page.drawImage(image, { x: MARGIN_X, y: y - height, width: width, height: height });
      y -= height + 12;
    }

    async function drawImageSrc(src, baseDir) {
      if (isRemote(src)) {
        skippedImages += 1;
        return;
      }
      var bytes = null;
      if (src.indexOf("data:") === 0) bytes = dataImage(src);
      else {
        var entry = file(files, resolvePath(baseDir, src));
        if (entry) bytes = entry.bytes;
      }
      if (!bytes) {
        if (/\.(png|jpe?g)$/i.test(src)) skippedImages += 1;
        return;
      }
      await drawImageBytes(bytes);
    }

    if (title) {
      newPage();
      drawLines(title, bold, 22, 28, 12);
      if (creator) drawLines(creator, font, 13, 18, 16);
      drawLines("Reading copy. Chapters are kept in order. The original fonts and page design are not.", font, 11, 16, 0);
    }

    if (coverId && manifest[coverId]) {
      var cover = manifest[coverId];
      if (cover.type.indexOf("image/") === 0) {
        if (!page) newPage();
        await drawImageSrc(cover.href, opfDir);
      }
    }

    for (var chapter = 0; chapter < spine.length; chapter += 1) {
      await tick("Reading chapter " + (chapter + 1) + " of " + spine.length + "…", chapter / spine.length);
      var part = spine[chapter];
      var chapterPath = resolvePath(opfDir, part.href);
      var chapterEntry = file(files, chapterPath);
      if (!chapterEntry) continue;
      var baseDir = chapterPath.indexOf("/") === -1 ? "" : chapterPath.slice(0, chapterPath.lastIndexOf("/") + 1);
      var blocks = extractBlocks(decodeEntry(chapterEntry.bytes));
      if (!blocks.length) continue;
      if (!atTop()) newPage();
      for (var b = 0; b < blocks.length; b += 1) {
        var block = blocks[b];
        if (block.type === "heading") {
          if (block.level === 1 && !atTop()) newPage();
          var headingSize = block.level === 1 ? 18 : block.level === 2 ? 14 : 12;
          var headingLead = block.level === 1 ? 24 : block.level === 2 ? 20 : 16;
          if (!atTop()) y -= block.level === 1 ? 8 : 6;
          drawLines(block.text, bold, headingSize, headingLead, 8);
        } else if (block.type === "image") {
          await drawImageSrc(block.src, baseDir);
        } else {
          drawLines(block.text, font, 11.5, 16, 8);
        }
        if (pageCount - lastTick >= 8) {
          lastTick = pageCount;
          await tick("Laying out page " + pageCount + "…", null);
        }
      }
    }

    if (!pageCount) fail("empty", "This EPUB has no readable text.");
    await tick("Finishing the PDF…", 1);
    var bytes = await pdf.save();
    return {
      doc: pdf,
      bytes: bytes,
      pageCount: pageCount,
      skippedImages: skippedImages
    };
  }

  window.EpubToPdf = { convert: convert };
})();
