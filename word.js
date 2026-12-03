/* Turn PDF pages into an editable Word file. Nothing is uploaded. */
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
var WP = HTTP + "schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing";
var A = HTTP + "schemas.openxmlformats.org/drawingml/2006/main";
var PIC = HTTP + "schemas.openxmlformats.org/drawingml/2006/picture";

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

function twips(points) {
  return Math.max(0, Math.round(points * 20));
}

function emu(points) {
  return Math.max(0, Math.round(points * 12700));
}

function median(values) {
  if (!values.length) return 12;
  var sorted = values.slice().sort(function (a, b) { return a - b; });
  return sorted[Math.floor(sorted.length / 2)];
}

function letterCount(text) {
  var count = 0;
  for (var i = 0; i < text.length; i += 1) {
    var code = text.charCodeAt(i);
    if ((code >= 48 && code <= 57) || (code >= 65 && code <= 90) || (code >= 97 && code <= 122)) count += 1;
  }
  return count;
}

function channel(value) {
  var number = Number(value) || 0;
  if (number > 1) number = number / 255;
  return Math.max(0, Math.min(255, Math.round(number * 255)));
}

function hexColor(r, g, b) {
  return [r, g, b].map(function (part) {
    return channel(part).toString(16).padStart(2, "0");
  }).join("").toUpperCase();
}

function mapFamily(name, fallback) {
  var text = String(name || "").toLowerCase();
  if (/courier|mono|consolas|inconsolata/.test(text)) return "Courier New";
  if (/georgia/.test(text)) return "Georgia";
  if (/garamond/.test(text)) return "Garamond";
  if (/cambria/.test(text)) return "Cambria";
  if (/palatino/.test(text)) return "Palatino Linotype";
  if (/times|roman|liberation serif|nimbusrom/.test(text)) return "Times New Roman";
  if (/arial/.test(text)) return "Arial";
  if (/calibri|helvetica|nimbus sans|liberation sans/.test(text)) return "Calibri";
  if (fallback === "serif") return "Times New Roman";
  if (fallback === "monospace") return "Courier New";
  return "Calibri";
}

function sameRun(a, b) {
  return a && b && a.bold === b.bold && a.italic === b.italic &&
    a.family === b.family && a.color === b.color && Math.abs(a.size - b.size) < 0.4;
}

function multiply(m, n) {
  var a = m[0], b = m[1], c = m[2], d = m[3], e = m[4], f = m[5];
  var a2 = n[0], b2 = n[1], c2 = n[2], d2 = n[3], e2 = n[4], f2 = n[5];
  return [
    a * a2 + c * b2,
    b * a2 + d * b2,
    a * c2 + c * d2,
    b * c2 + d * d2,
    a * e2 + c * f2 + e,
    b * e2 + d * f2 + f
  ];
}

function matrixFrom(args) {
  if (!args) return null;
  var source = args;
  if (args.length === 1 && args[0] && args[0].length >= 6) source = args[0];
  if (source.length < 6) return null;
  var values = [];
  for (var i = 0; i < 6; i += 1) values.push(Number(source[i]) || 0);
  return values;
}

function glyphsToString(arg) {
  if (arg == null) return "";
  if (typeof arg === "string") return arg;
  if (typeof arg === "number") return "";
  if (arg.unicode) return arg.unicode;
  var list = Array.isArray(arg) ? arg : [arg];
  var text = "";
  for (var i = 0; i < list.length; i += 1) text += glyphsToString(list[i]);
  return text;
}

function getObj(store, id) {
  return new Promise(function (resolve, reject) {
    var timer = setTimeout(function () { reject(new Error("missing")); }, 2500);
    try {
      store.get(id, function (obj) {
        clearTimeout(timer);
        resolve(obj);
      });
    } catch (err) {
      clearTimeout(timer);
      reject(err);
    }
  });
}

async function imageToPng(img) {
  if (!img || !img.width || !img.height) return null;
  var canvas = document.createElement("canvas");
  canvas.width = img.width;
  canvas.height = img.height;
  var ctx = canvas.getContext("2d");
  if (img.bitmap) {
    ctx.drawImage(img.bitmap, 0, 0, img.width, img.height);
  } else if (img.data) {
    var rgba = new Uint8ClampedArray(img.width * img.height * 4);
    var data = img.data;
    if (data.length === rgba.length) rgba.set(data);
    else if (data.length === img.width * img.height * 3) {
      for (var i = 0, j = 0; i < data.length; i += 3, j += 4) {
        rgba[j] = data[i];
        rgba[j + 1] = data[i + 1];
        rgba[j + 2] = data[i + 2];
        rgba[j + 3] = 255;
      }
    } else {
      for (var g = 0, p = 0; g < data.length && p < rgba.length; g += 1, p += 4) {
        rgba[p] = rgba[p + 1] = rgba[p + 2] = data[g];
        rgba[p + 3] = 255;
      }
    }
    ctx.putImageData(new ImageData(rgba, img.width, img.height), 0, 0);
  } else return null;
  var blob = await new Promise(function (resolve) { canvas.toBlob(resolve, "image/png"); });
  if (!blob) return null;
  return new Uint8Array(await blob.arrayBuffer());
}

async function fontInfo(page, id, cache) {
  if (cache.has(id)) return cache.get(id);
  var obj = null;
  try { obj = await getObj(page.commonObjs, id); } catch (err) { obj = null; }
  var name = obj && obj.name || "";
  var info = {
    bold: Boolean(obj && (obj.bold || obj.black)) || /bold|black|heavy|semibold/i.test(name),
    italic: Boolean(obj && obj.italic) || /italic|oblique/i.test(name),
    family: mapFamily(name, obj && obj.fallbackName)
  };
  cache.set(id, info);
  return info;
}

async function readOperators(page, fontCache) {
  var op = await page.getOperatorList();
  var OPS = pdfjs.OPS;
  var fill = "000000";
  var fontId = "";
  var fontSize = 12;
  var records = [];
  var images = [];
  var ctm = [1, 0, 0, 1, 0, 0];
  var stack = [];
  for (var i = 0; i < op.fnArray.length; i += 1) {
    var fn = op.fnArray[i];
    var args = op.argsArray[i];
    if (fn === OPS.save) stack.push(ctm.slice());
    else if (fn === OPS.restore) ctm = stack.length ? stack.pop() : [1, 0, 0, 1, 0, 0];
    else if (fn === OPS.transform) {
      var matrix = matrixFrom(args);
      if (matrix) ctm = multiply(ctm, matrix);
    } else if (fn === OPS.setFillRGBColor && args) {
      fill = hexColor(args[0], args[1], args[2]);
    } else if (fn === OPS.setFillGray && args) {
      fill = hexColor(args[0], args[0], args[0]);
    } else if (fn === OPS.setFillCMYKColor && args) {
      var k = channel(args[3]);
      var r = 255 - Math.min(255, channel(args[0]) * (255 - k) / 255 + k);
      var g = 255 - Math.min(255, channel(args[1]) * (255 - k) / 255 + k);
      var b = 255 - Math.min(255, channel(args[2]) * (255 - k) / 255 + k);
      fill = hexColor(r / 255, g / 255, b / 255);
    } else if (fn === OPS.setFont && args) {
      fontId = args[0];
      fontSize = Number(args[1]) || fontSize;
      await fontInfo(page, fontId, fontCache);
    } else if ((fn === OPS.showText || fn === OPS.showSpacedText) && args) {
      var text = glyphsToString(args[0] == null ? args : args[0]);
      if (text) records.push({ text: text, color: fill, fontId: fontId, fontSize: fontSize });
    } else if (fn === OPS.paintImageXObject || fn === OPS.paintJpegXObject || fn === OPS.paintInlineImageXObject) {
      var imageId = args && args[0];
      var store = fn === OPS.paintInlineImageXObject ? null : page.objs;
      var img = null;
      try {
        img = store ? await getObj(store, imageId) : args[0];
      } catch (err) {
        img = null;
      }
      var png = await imageToPng(img);
      if (png) {
        var width = Math.hypot(ctm[0], ctm[1]);
        var height = Math.hypot(ctm[2], ctm[3]);
        if (width < 2 || height < 2) {
          width = img.width;
          height = img.height;
        }
        images.push({ x: ctm[4], y: ctm[5], width: width, height: height, png: png, top: ctm[5] + height });
      }
    }
  }
  return { records: records, images: images };
}

function styleRuns(items, records, fontCache) {
  var runs = [];
  var recordIndex = 0;
  for (var i = 0; i < items.length; i += 1) {
    var item = items[i];
    if (!item || !item.str) continue;
    var record = null;
    if (recordIndex < records.length && records[recordIndex].text === item.str) {
      record = records[recordIndex];
      recordIndex += 1;
    } else {
      for (var look = recordIndex; look < Math.min(records.length, recordIndex + 5); look += 1) {
        if (records[look].text === item.str) {
          record = records[look];
          recordIndex = look + 1;
          break;
        }
      }
    }
    var font = fontCache.get(item.fontName) || { bold: false, italic: false, family: "Calibri" };
    var transform = item.transform || [1, 0, 0, 1, 0, 0];
    var size = item.height || (record && record.fontSize) || Math.hypot(transform[2], transform[3]) || 12;
    if (!isFinite(size) || size < 1) size = 12;
    runs.push({
      text: item.str,
      x: transform[4],
      y: transform[5],
      width: item.width || 0,
      size: size,
      bold: font.bold,
      italic: font.italic,
      family: font.family,
      color: record ? record.color : "000000"
    });
  }
  return runs;
}

function linesFromRuns(runs) {
  var sorted = runs.slice().sort(function (a, b) { return b.y - a.y || a.x - b.x; });
  var lines = [];
  for (var i = 0; i < sorted.length; i += 1) {
    var run = sorted[i];
    var line = lines.length ? lines[lines.length - 1] : null;
    var tolerance = Math.max(2, ((line && line.height) || run.size) * 0.45);
    if (line && Math.abs(line.y - run.y) <= tolerance) {
      line.runs.push(run);
      line.height = Math.max(line.height, run.size);
    } else {
      lines.push({ y: run.y, height: run.size, runs: [run] });
    }
  }
  lines.forEach(function (line) {
    line.runs.sort(function (a, b) { return a.x - b.x; });
    var merged = [];
    line.runs.forEach(function (run) {
      var prev = merged.length ? merged[merged.length - 1] : null;
      if (!prev) {
        merged.push(Object.assign({}, run));
        return;
      }
      var gap = run.x - (prev.x + prev.width);
      if (gap > 36) {
        merged.push(Object.assign({}, run));
        return;
      }
      var text = run.text;
      if (gap > Math.max(1.1, prev.size * 0.15) && !/\s$/.test(prev.text) && !/^\s/.test(text)) text = " " + text;
      if (sameRun(prev, run)) {
        prev.text += text;
        prev.width = (run.x + run.width) - prev.x;
      } else {
        var next = Object.assign({}, run, { text: text });
        merged.push(next);
      }
    });
    line.runs = merged.filter(function (run) { return run.text.trim(); });
    line.x = line.runs.length ? line.runs[0].x : 0;
    var last = line.runs[line.runs.length - 1];
    line.right = last ? last.x + last.width : line.x;
  });
  return lines.filter(function (line) { return line.runs.length; });
}

function splitColumns(lines, pageWidth) {
  if (lines.length < 4) return null;
  var left = [];
  var right = [];
  lines.forEach(function (line) {
    var mid = (line.x + line.right) / 2;
    if (mid < pageWidth * 0.5) left.push(line);
    else right.push(line);
  });
  if (left.length < 2 || right.length < 2) return null;
  var leftTop = Math.max.apply(null, left.map(function (line) { return line.y; }));
  var leftBottom = Math.min.apply(null, left.map(function (line) { return line.y; }));
  var rightTop = Math.max.apply(null, right.map(function (line) { return line.y; }));
  var rightBottom = Math.min.apply(null, right.map(function (line) { return line.y; }));
  if (Math.min(leftTop, rightTop) - Math.max(leftBottom, rightBottom) < 0) return null;
  return [left, right];
}

function lineText(line) {
  return line.runs.map(function (run) { return run.text; }).join("");
}

function tryTable(lines) {
  if (lines.length < 3) return null;
  var rows = lines.map(function (line) { return line.runs; });
  var count = rows[0].length;
  if (count < 2 || count > 8) return null;
  if (!rows.every(function (row) { return row.length === count; })) return null;
  var tooLong = rows.some(function (row) {
    return row.some(function (run) { return run.text.trim().length > 28; });
  });
  if (tooLong) return null;
  for (var c = 0; c < count; c += 1) {
    var xs = rows.map(function (row) { return row[c].x; });
    if (Math.max.apply(null, xs) - Math.min.apply(null, xs) > 14) return null;
  }
  return rows;
}

function listKind(text) {
  if (/^(?:[•●▪◦]|[-*])\s+\S/.test(text)) return "bullet";
  if (/^\d{1,3}[.)]\s+\S/.test(text)) return "number";
  return "";
}

function stripMarker(text, kind) {
  if (kind === "bullet") return text.replace(/^(?:[•●▪◦]|[-*])\s+/, "");
  if (kind === "number") return text.replace(/^\d{1,3}[.)]\s+/, "");
  return text;
}

function stripListRuns(runs, kind) {
  var combined = runs.map(function (run) { return run.text; }).join("");
  var removed = combined.length - stripMarker(combined, kind).length;
  var out = [];
  runs.forEach(function (run) {
    if (removed <= 0) {
      out.push(run);
      return;
    }
    if (run.text.length <= removed) {
      removed -= run.text.length;
      return;
    }
    out.push(Object.assign({}, run, { text: run.text.slice(removed) }));
    removed = 0;
  });
  return out.filter(function (run) { return run.text; });
}

function tableBlock(lines) {
  return {
    kind: "table",
    y: lines[0].y,
    rows: lines.map(function (line) {
      return line.runs.map(function (run) {
        return [Object.assign({}, run, { text: run.text.trim() })];
      });
    })
  };
}

function findTableSpan(lines) {
  var best = null;
  for (var start = 0; start < lines.length; start += 1) {
    for (var end = lines.length; end >= start + 3; end -= 1) {
      var slice = lines.slice(start, end);
      if (tryTable(slice)) {
        if (!best || slice.length > best.lines.length) best = { start: start, end: end, lines: slice };
        break;
      }
    }
  }
  return best;
}

function blocksFromLines(lines, pageWidth) {
  if (!lines.length) return [];
  var found = findTableSpan(lines);
  if (!found) return paragraphsFromLines(lines, pageWidth);
  return blocksFromLines(lines.slice(0, found.start), pageWidth)
    .concat([tableBlock(found.lines)])
    .concat(blocksFromLines(lines.slice(found.end), pageWidth));
}

function paragraphsFromLines(lines, pageWidth, marginLeft) {
  var blocks = [];
  var body = median(lines.map(function (line) { return line.height; }));
  var current = null;

  function finish() {
    if (!current) return;
    var text = current.runs.map(function (run) { return run.text; }).join("").trim();
    if (!text) {
      current = null;
      return;
    }
    var kind = listKind(text);
    if (kind) {
      current.runs = stripListRuns(current.runs, kind);
      current.list = kind;
    }
    var heading = !current.list && current.size >= body * 1.34 && text.length <= 90 && text.length >= 2;
    current.heading = heading ? (current.size >= body * 1.6 ? 1 : 2) : 0;
    current.align = alignmentOf(current.lines, pageWidth);
    var indent = current.lines[0].x - marginLeft;
    current.indent = !current.list && current.align === "left" && indent > 10 ? indent : 0;
    blocks.push(current);
    current = null;
  }

  for (var i = 0; i < lines.length; i += 1) {
    var line = lines[i];
    var text = lineText(line).trim();
    if (!text) continue;
    var marker = listKind(text);
    var headingLike = line.height >= body * 1.34 && text.length <= 90;
    if (!current) {
      current = startParagraph(line);
      continue;
    }
    var gap = current.y - line.y;
    var normal = Math.max(current.size, line.height) * 1.85;
    var sizeChanged = Math.abs(line.height - current.size) > Math.max(1.5, body * 0.22);
    var lastText = current.runs.length ? current.runs[current.runs.length - 1].text : "";
    var hyphen = /[A-Za-z]-$/.test(lastText) && /^[a-z]/.test(text);
    if (marker || headingLike || sizeChanged || gap > normal) {
      finish();
      current = startParagraph(line);
      continue;
    }
    if (hyphen && current.runs.length) {
      var last = current.runs[current.runs.length - 1];
      last.text = last.text.replace(/-$/, "");
      appendRuns(current, line.runs, "");
    } else {
      appendRuns(current, line.runs, " ");
    }
    current.lines.push(line);
    current.y = line.y;
    current.size = line.height;
  }
  finish();
  return blocks;

  function startParagraph(line) {
    return {
      kind: "p",
      runs: line.runs.map(function (run) { return Object.assign({}, run); }),
      lines: [line],
      y: line.y,
      size: line.height,
      spaceBefore: 0
    };
  }

  function appendRuns(paragraph, runs, separator) {
    runs.forEach(function (run, index) {
      var copy = Object.assign({}, run);
      if (index === 0 && separator) {
        var prev = paragraph.runs[paragraph.runs.length - 1];
        if (prev && sameRun(prev, copy)) prev.text += separator + copy.text;
        else {
          copy.text = separator + copy.text;
          paragraph.runs.push(copy);
        }
      } else if (paragraph.runs.length && sameRun(paragraph.runs[paragraph.runs.length - 1], copy)) {
        paragraph.runs[paragraph.runs.length - 1].text += copy.text;
      } else paragraph.runs.push(copy);
    });
  }
}

function alignmentOf(lines, pageWidth) {
  if (!lines.length) return "left";
  if (lines.length === 1) {
    var line = lines[0];
    var center = (line.x + line.right) / 2;
    var span = line.right - line.x;
    if (Math.abs(center - pageWidth / 2) < 12 && span < pageWidth * 0.82) return "center";
    if (pageWidth - line.right < 42 && line.x > pageWidth * 0.42) return "right";
    return "left";
  }
  var lefts = lines.map(function (line) { return line.x; });
  var rights = lines.map(function (line) { return line.right; });
  var leftSpread = Math.max.apply(null, lefts) - Math.min.apply(null, lefts);
  var rightSpread = Math.max.apply(null, rights) - Math.min.apply(null, rights);
  var span = Math.max.apply(null, rights) - Math.min.apply(null, lefts);
  if (leftSpread < 5 && rightSpread < 7 && span > pageWidth * 0.55) return "both";
  return "left";
}

function measureMargins(blocks, images, width, height) {
  var lefts = [];
  var rights = [];
  var tops = [];
  var bottoms = [];
  blocks.forEach(function (block) {
    if (block.kind !== "p" || !block.lines) return;
    block.lines.forEach(function (line) {
      tops.push(height - (line.y + line.height));
      bottoms.push(Math.max(0, line.y - line.height * 0.25));
      if (block.align === "center" || block.align === "right") return;
      lefts.push(line.x);
      rights.push(width - line.right);
    });
  });
  images.forEach(function (image) {
    lefts.push(image.x);
    rights.push(width - (image.x + image.width));
    tops.push(height - image.top);
    bottoms.push(Math.max(0, image.y));
  });
  function pick(values, fallback) {
    if (!values.length) return fallback;
    var value = Math.min.apply(null, values);
    return Math.max(36, Math.min(value, 96));
  }
  var side = Math.min(pick(lefts, 54), pick(rights, 54));
  return {
    left: side,
    right: side,
    top: pick(tops, 54),
    bottom: pick(bottoms, 54)
  };
}

function spaceBefore(previousBottom, top) {
  if (previousBottom == null) return 0;
  var gap = previousBottom - top;
  if (gap < 3) return 0;
  return Math.min(gap, 28);
}

function explodeWideLines(lines) {
  var out = [];
  lines.forEach(function (line) {
    var groups = [];
    var current = [];
    line.runs.forEach(function (run, index) {
      if (index > 0) {
        var prev = line.runs[index - 1];
        if (run.x - (prev.x + prev.width) > 48) {
          groups.push(current);
          current = [];
        }
      }
      current.push(run);
    });
    if (current.length) groups.push(current);
    groups.forEach(function (runs) {
      var last = runs[runs.length - 1];
      out.push({
        y: line.y,
        height: line.height,
        runs: runs,
        x: runs[0].x,
        right: last.x + last.width
      });
    });
  });
  return out;
}

function flowLines(lines, width) {
  if (!lines.length) return [];
  var exploded = explodeWideLines(lines);
  var columns = splitColumns(exploded, width);
  var groups = columns || [exploded];
  var blocks = [];
  groups.forEach(function (group) {
    paragraphsFromLines(group, width).forEach(function (block) { blocks.push(block); });
  });
  return blocks;
}

function arrangePage(lines, images, width, height) {
  var found = findTableSpan(lines);
  var blocks = found
    ? flowLines(lines.slice(0, found.start), width).concat([tableBlock(found.lines)], flowLines(lines.slice(found.end), width))
    : flowLines(lines, width);
  images.forEach(function (image) {
    blocks.push({ kind: "img", y: image.top, image: image });
  });
  blocks.sort(function (a, b) { return b.y - a.y; });
  var textBlocks = blocks.filter(function (block) { return block.kind === "p"; });
  var margins = measureMargins(textBlocks, images, width, height);
  textBlocks.forEach(function (block) {
    if (block.align === "left" && !block.list && block.lines && block.lines.length) {
      var indent = block.lines[0].x - margins.left;
      block.indent = indent > 10 ? indent : 0;
    } else block.indent = 0;
  });
  var previous = null;
  blocks.forEach(function (block) {
    var top = block.kind === "img" ? block.image.top : (block.lines && block.lines.length ? block.lines[0].y + block.lines[0].height : block.y);
    block.spaceBefore = spaceBefore(previous, top);
    previous = block.kind === "img" ? block.image.y : (block.lines && block.lines.length ? block.lines[block.lines.length - 1].y : block.y);
  });
  if (!blocks.length) blocks.push({ kind: "p", runs: [{ text: "", bold: false, italic: false, size: 11, family: "Calibri", color: "000000" }], align: "left", heading: 0, spaceBefore: 0, indent: 0 });
  return { blocks: blocks, margins: margins };
}

function runXml(run) {
  var props = "<w:rFonts w:ascii=\"" + xmlEscape(run.family) + "\" w:hAnsi=\"" + xmlEscape(run.family) + "\" w:cs=\"" + xmlEscape(run.family) + "\"/>";
  if (run.bold) props += "<w:b/>";
  if (run.italic) props += "<w:i/>";
  var size = Math.max(8, Math.round(run.size * 2));
  props += "<w:sz w:val=\"" + size + "\"/><w:szCs w:val=\"" + size + "\"/>";
  if (run.color && run.color !== "000000") props += "<w:color w:val=\"" + run.color + "\"/>";
  return "<w:r><w:rPr>" + props + "</w:rPr><w:t xml:space=\"preserve\">" + xmlEscape(run.text) + "</w:t></w:r>";
}

function paragraphXml(block, imageIds) {
  if (block.kind === "img") return imageParagraph(block, imageIds);
  if (block.kind === "table") return tableXml(block);
  var props = [];
  if (block.heading === 1) props.push("<w:pStyle w:val=\"Heading1\"/>");
  else if (block.heading === 2) props.push("<w:pStyle w:val=\"Heading2\"/>");
  if (block.align === "center") props.push("<w:jc w:val=\"center\"/>");
  else if (block.align === "right") props.push("<w:jc w:val=\"right\"/>");
  else if (block.align === "both") props.push("<w:jc w:val=\"both\"/>");
  if (block.list === "bullet") props.push("<w:numPr><w:ilvl w:val=\"0\"/><w:numId w:val=\"1\"/></w:numPr>");
  else if (block.list === "number") props.push("<w:numPr><w:ilvl w:val=\"0\"/><w:numId w:val=\"2\"/></w:numPr>");
  if (block.indent) props.push("<w:ind w:left=\"" + twips(block.indent) + "\"/>");
  if (block.spaceBefore) props.push("<w:spacing w:before=\"" + twips(block.spaceBefore) + "\"/>");
  var pPr = props.length ? "<w:pPr>" + props.join("") + "</w:pPr>" : "";
  return "<w:p>" + pPr + block.runs.map(runXml).join("") + "</w:p>";
}

function imageParagraph(block, imageIds) {
  var image = block.image;
  var id = imageIds.get(image);
  var before = block.spaceBefore ? "<w:spacing w:before=\"" + twips(block.spaceBefore) + "\"/>" : "";
  return "<w:p><w:pPr>" + before + "</w:pPr><w:r><w:drawing><wp:inline distT=\"0\" distB=\"0\" distL=\"0\" distR=\"0\">" +
    "<wp:extent cx=\"" + emu(image.width) + "\" cy=\"" + emu(image.height) + "\"/>" +
    "<wp:effectExtent l=\"0\" t=\"0\" r=\"0\" b=\"0\"/>" +
    "<wp:docPr id=\"" + id + "\" name=\"Picture " + id + "\"/>" +
    "<wp:cNvGraphicFramePr><a:graphicFrameLocks xmlns:a=\"" + A + "\" noChangeAspect=\"1\"/></wp:cNvGraphicFramePr>" +
    "<a:graphic xmlns:a=\"" + A + "\"><a:graphicData uri=\"" + PIC + "\">" +
    "<pic:pic xmlns:pic=\"" + PIC + "\"><pic:nvPicPr><pic:cNvPr id=\"" + id + "\" name=\"Picture " + id + "\"/>" +
    "<pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed=\"rIdImg" + id + "\"/>" +
    "<a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x=\"0\" y=\"0\"/>" +
    "<a:ext cx=\"" + emu(image.width) + "\" cy=\"" + emu(image.height) + "\"/></a:xfrm>" +
    "<a:prstGeom prst=\"rect\"><a:avLst/></a:prstGeom></pic:spPr></pic:pic>" +
    "</a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>";
}

function tableXml(block) {
  var rows = block.rows.map(function (row) {
    var cells = row.map(function (runs) {
      return "<w:tc><w:tcPr><w:tcW w:w=\"0\" w:type=\"auto\"/></w:tcPr><w:p>" +
        runs.map(runXml).join("") + "</w:p></w:tc>";
    }).join("");
    return "<w:tr>" + cells + "</w:tr>";
  }).join("");
  return "<w:tbl><w:tblPr><w:tblW w:w=\"5000\" w:type=\"pct\"/>" +
    "<w:tblBorders>" +
    ["top", "left", "bottom", "right", "insideH", "insideV"].map(function (edge) {
      return "<w:" + edge + " w:val=\"single\" w:sz=\"4\" w:space=\"0\" w:color=\"B7AD9E\"/>";
    }).join("") +
    "</w:tblBorders></w:tblPr>" + rows + "</w:tbl>";
}

function sectionXml(page, finalSection) {
  return "<w:sectPr>" +
    "<w:pgSz w:w=\"" + twips(page.width) + "\" w:h=\"" + twips(page.height) + "\"/>" +
    "<w:pgMar w:top=\"" + twips(page.margins.top) + "\" w:right=\"" + twips(page.margins.right) +
    "\" w:bottom=\"" + twips(page.margins.bottom) + "\" w:left=\"" + twips(page.margins.left) +
    "\" w:header=\"0\" w:footer=\"0\" w:gutter=\"0\"/>" +
    (finalSection ? "" : "<w:type w:val=\"nextPage\"/>") +
    "</w:sectPr>";
}

function buildDocx(pages, title) {
  var images = [];
  pages.forEach(function (page) {
    page.blocks.forEach(function (block) {
      if (block.kind === "img") images.push(block.image);
    });
  });
  var imageIds = new Map();
  images.forEach(function (image, index) { imageIds.set(image, index + 1); });
  var body = [];
  pages.forEach(function (page, index) {
    page.blocks.forEach(function (block) { body.push(paragraphXml(block, imageIds)); });
    if (index < pages.length - 1) body.push("<w:p><w:pPr>" + sectionXml(page, false) + "</w:pPr></w:p>");
  });
  var last = pages[pages.length - 1];
  var documentXml = "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>" +
    "<w:document xmlns:w=\"" + WML + "\" xmlns:r=\"" + REL + "\" xmlns:wp=\"" + WP + "\" xmlns:a=\"" + A + "\" xmlns:pic=\"" + PIC + "\">" +
    "<w:body>" + body.join("") + sectionXml(last, true) + "</w:body></w:document>";

  var styles = "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>" +
    "<w:styles xmlns:w=\"" + WML + "\">" +
    "<w:style w:type=\"paragraph\" w:default=\"1\" w:styleId=\"Normal\"><w:name w:val=\"Normal\"/>" +
    "<w:rPr><w:rFonts w:ascii=\"Calibri\" w:hAnsi=\"Calibri\"/><w:sz w:val=\"22\"/><w:szCs w:val=\"22\"/></w:rPr></w:style>" +
    "<w:style w:type=\"paragraph\" w:styleId=\"Heading1\"><w:name w:val=\"Heading 1\"/><w:basedOn w:val=\"Normal\"/><w:uiPriority w:val=\"9\"/><w:qFormat/>" +
    "<w:pPr><w:spacing w:before=\"240\" w:after=\"80\"/></w:pPr><w:rPr><w:b/><w:sz w:val=\"32\"/><w:szCs w:val=\"32\"/></w:rPr></w:style>" +
    "<w:style w:type=\"paragraph\" w:styleId=\"Heading2\"><w:name w:val=\"Heading 2\"/><w:basedOn w:val=\"Normal\"/><w:uiPriority w:val=\"9\"/><w:qFormat/>" +
    "<w:rPr><w:b/><w:sz w:val=\"26\"/><w:szCs w:val=\"26\"/></w:rPr></w:style></w:styles>";

  var numbering = "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>" +
    "<w:numbering xmlns:w=\"" + WML + "\">" +
    "<w:abstractNum w:abstractNumId=\"0\"><w:multiLevelType w:val=\"hybridMultilevel\"/>" +
    "<w:lvl w:ilvl=\"0\"><w:start w:val=\"1\"/><w:numFmt w:val=\"bullet\"/><w:lvlText w:val=\"•\"/>" +
    "<w:lvlJc w:val=\"left\"/><w:pPr><w:ind w:left=\"720\" w:hanging=\"360\"/></w:pPr></w:lvl></w:abstractNum>" +
    "<w:abstractNum w:abstractNumId=\"1\"><w:multiLevelType w:val=\"hybridMultilevel\"/>" +
    "<w:lvl w:ilvl=\"0\"><w:start w:val=\"1\"/><w:numFmt w:val=\"decimal\"/><w:lvlText w:val=\"%1.\"/>" +
    "<w:lvlJc w:val=\"left\"/><w:pPr><w:ind w:left=\"720\" w:hanging=\"360\"/></w:pPr></w:lvl></w:abstractNum>" +
    "<w:num w:numId=\"1\"><w:abstractNumId w:val=\"0\"/></w:num>" +
    "<w:num w:numId=\"2\"><w:abstractNumId w:val=\"1\"/></w:num></w:numbering>";

  var contentTypes = "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>" +
    "<Types xmlns=\"" + CT + "\">" +
    "<Default Extension=\"rels\" ContentType=\"application/vnd.openxmlformats-package.relationships+xml\"/>" +
    "<Default Extension=\"xml\" ContentType=\"application/xml\"/>" +
    "<Default Extension=\"png\" ContentType=\"image/png\"/>" +
    "<Override PartName=\"/word/document.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml\"/>" +
    "<Override PartName=\"/word/styles.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml\"/>" +
    "<Override PartName=\"/word/numbering.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml\"/>" +
    "<Override PartName=\"/docProps/core.xml\" ContentType=\"application/vnd.openxmlformats-package.core-properties+xml\"/>" +
    "</Types>";

  var rootRels = "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>" +
    "<Relationships xmlns=\"" + PKG + "\">" +
    "<Relationship Id=\"rId1\" Type=\"" + REL + "/officeDocument\" Target=\"word/document.xml\"/>" +
    "<Relationship Id=\"rId2\" Type=\"" + PKG + "/metadata/core-properties\" Target=\"docProps/core.xml\"/>" +
    "</Relationships>";

  var rels = ["<Relationship Id=\"rIdStyles\" Type=\"" + REL + "/styles\" Target=\"styles.xml\"/>",
    "<Relationship Id=\"rIdNumbering\" Type=\"" + REL + "/numbering\" Target=\"numbering.xml\"/>"];
  var files = {
    "[Content_Types].xml": window.fflate.strToU8(contentTypes),
    "_rels/.rels": window.fflate.strToU8(rootRels),
    "word/document.xml": window.fflate.strToU8(documentXml),
    "word/styles.xml": window.fflate.strToU8(styles),
    "word/numbering.xml": window.fflate.strToU8(numbering),
    "docProps/core.xml": window.fflate.strToU8(
      "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>" +
      "<cp:coreProperties xmlns:cp=\"" + CP + "\" xmlns:dc=\"" + DC + "\" xmlns:dcterms=\"" + DCTERMS +
      "\" xmlns:dcmitype=\"" + DCMI + "\" xmlns:xsi=\"" + XSI + "\"><dc:title>" +
      xmlEscape(title || "Document") + "</dc:title><dc:creator>PDF Split</dc:creator></cp:coreProperties>"
    )
  };
  images.forEach(function (image) {
    var id = imageIds.get(image);
    rels.push("<Relationship Id=\"rIdImg" + id + "\" Type=\"" + REL + "/image\" Target=\"media/image" + id + ".png\"/>");
    files["word/media/image" + id + ".png"] = image.png;
  });
  files["word/_rels/document.xml.rels"] = window.fflate.strToU8(
    "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><Relationships xmlns=\"" + PKG + "\">" +
    rels.join("") + "</Relationships>"
  );
  return window.fflate.zipSync(files);
}

async function convert(data, options) {
  if (!window.fflate || !window.fflate.zipSync) fail("unreadable", "This page did not finish loading.");
  var start = options && options.start ? options.start : 1;
  var end = options && options.end ? options.end : start;
  var progress = options && options.progress;
  var cancelled = options && options.cancelled;
  var fontCache = new Map();

  async function tick(label, ratio) {
    if (cancelled && cancelled()) fail("cancelled", "Cancelled.");
    if (progress) await progress(label, ratio);
  }

  var bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  await tick("Opening the PDF for Word…", null);
  var pdf;
  try {
    pdf = await pdfjs.getDocument({
      data: bytes.slice(),
      isEvalSupported: false,
      disableAutoFetch: true,
      disableStream: true,
      useSystemFonts: false,
      verbosity: pdfjs.VerbosityLevel ? pdfjs.VerbosityLevel.ERRORS : 0
    }).promise;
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

  try {
    for (var pageNumber = first; pageNumber <= last; pageNumber += 1) {
      var index = pageNumber - first;
      if (index === 0 || index % 4 === 0 || pageNumber === last) {
        await tick("Reading page " + pageNumber + " of " + last + " for Word…", index / total);
      }
      var page = await pdf.getPage(pageNumber);
      var view = page.view;
      var width = Math.abs(view[2] - view[0]);
      var height = Math.abs(view[3] - view[1]);
      if (page.rotate === 90 || page.rotate === 270) {
        var swap = width;
        width = height;
        height = swap;
      }
      var content = await page.getTextContent();
      var operators = await readOperators(page, fontCache);
      var runs = styleRuns(content.items || [], operators.records, fontCache);
      runs.forEach(function (run) { letters += letterCount(run.text); });
      var lines = linesFromRuns(runs);
      var laid = arrangePage(lines, operators.images, width, height);
      pages.push({
        width: width,
        height: height,
        margins: laid.margins,
        blocks: laid.blocks
      });
    }
  } finally {
    pdf.destroy();
  }

  if (letters < 20 || letters / total < 8) {
    fail("scanned", "This PDF looks like a scan, so there is no text to edit.");
  }
  await tick("Building the Word file…", 1);
  return buildDocx(pages, options && options.title);
}

window.PdfToWord = { convert: convert };
