/* PDF Split. The PDF is read and written only in this browser. */
(function () {
  "use strict";

  var PDFDocument = window.PDFLib && window.PDFLib.PDFDocument;

  var dropEl = document.getElementById("drop");
  var fileInput = document.getElementById("file");
  var workspace = document.getElementById("workspace");
  var filenameEl = document.getElementById("filename");
  var filesizeEl = document.getElementById("filesize");
  var pagecountEl = document.getElementById("pagecount");
  var extraEl = document.getElementById("extra");
  var changeBtn = document.getElementById("change");
  var startInput = document.getElementById("start");
  var endInput = document.getElementById("end");
  var summaryEl = document.getElementById("summary");
  var wholeWrap = document.getElementById("whole");
  var downloadWholeBtn = document.getElementById("download-whole");
  var downloadBtn = document.getElementById("download");
  var restBtn = document.getElementById("download-rest");
  var wordBtn = document.getElementById("download-word");
  var errorEl = document.getElementById("error");
  var statusEl = document.getElementById("status");
  var progressEl = document.getElementById("progress");
  var barEl = document.getElementById("bar");
  var overlayEl = document.getElementById("overlay");
  var appEl = document.getElementById("app");

  var state = {
    doc: null,
    file: null,
    pageCount: 0,
    extraNote: "",
    origin: "pdf",
    wholeBytes: null,
    wholeName: "",
    pdfBytes: null
  };
  var busy = false;
  var loadToken = 0;
  var dragDepth = 0;
  var lastResult = { ok: false };

  if (!PDFDocument) {
    setError("This page did not finish loading. Refresh it and try again.");
    return;
  }

  fileInput.addEventListener("change", function () {
    var files = fileInput.files;
    handleFiles(files);
    fileInput.value = "";
  });

  changeBtn.addEventListener("click", function () {
    if (busy) return;
    fileInput.click();
  });

  startInput.addEventListener("input", onFieldsChanged);
  endInput.addEventListener("input", onFieldsChanged);
  startInput.addEventListener("keydown", onFieldKeydown);
  endInput.addEventListener("keydown", onFieldKeydown);
  downloadWholeBtn.addEventListener("click", function () { downloadWhole(); });
  downloadBtn.addEventListener("click", function () { downloadKept(); });
  restBtn.addEventListener("click", function () { downloadRest(); });
  wordBtn.addEventListener("click", function () { downloadWord(); });

  window.addEventListener("dragenter", function (event) {
    if (!isFileDrag(event)) return;
    event.preventDefault();
    dragDepth += 1;
    setDragging(true);
  });

  window.addEventListener("dragover", function (event) {
    if (!isFileDrag(event)) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
  });

  window.addEventListener("dragleave", function (event) {
    if (!isFileDrag(event)) return;
    dragDepth -= 1;
    if (dragDepth <= 0) {
      dragDepth = 0;
      setDragging(false);
    }
  });

  window.addEventListener("dragend", function () {
    dragDepth = 0;
    setDragging(false);
  });

  window.addEventListener("drop", function (event) {
    if (!isFileDrag(event)) return;
    event.preventDefault();
    dragDepth = 0;
    setDragging(false);
    handleFiles(event.dataTransfer && event.dataTransfer.files);
  });

  render();

  function handleFiles(fileList) {
    if (busy) return;
    var files = [];
    if (fileList) {
      for (var i = 0; i < fileList.length; i += 1) files.push(fileList[i]);
    }
    if (!files.length) {
      setError("No file was received. Choose a .pdf or .epub file.");
      return;
    }
    loadFile(files[0], files.length > 1);
  }

  function resetForLoad() {
    busy = true;
    state.doc = null;
    state.file = null;
    state.pageCount = 0;
    state.extraNote = "";
    state.origin = "pdf";
    state.wholeBytes = null;
    state.wholeName = "";
    state.pdfBytes = null;
    startInput.value = "";
    endInput.value = "";
    lastResult = { ok: false, quiet: "Enter the first page you want to keep." };
    clearError();
    clearStatus();
    render();
  }

  function finishLoaded(doc, displayName, size, note) {
    var pageCount = doc.getPageCount();
    if (!pageCount) {
      busy = false;
      clearProgress();
      setError('"' + displayName + '" has no pages to split.');
      render();
      return;
    }
    state.doc = doc;
    state.file = { name: displayName, size: size };
    state.pageCount = pageCount;
    state.extraNote = note || "";
    lastResult = currentRange(false);
    busy = false;
    clearProgress();
    render();
    if (state.origin !== "epub") startInput.focus();
  }

  function loadFile(file, usedFirstOfMany) {
    var token = ++loadToken;
    resetForLoad();
    setProgress("Reading " + file.name + " (" + formatBytes(file.size) + ")…", 0);

    readArrayBuffer(file, function (ratio) {
      if (token !== loadToken) return;
      setProgress("Reading " + file.name + " (" + formatBytes(file.size) + ")…", ratio);
    }).then(function (buffer) {
      if (token !== loadToken) return;
      if (hasPdfHeader(buffer)) return openPdf(buffer, file, token, usedFirstOfMany);
      if (hasZipHeader(buffer) && looksLikeEpub(file)) return openEpub(buffer, file, token, usedFirstOfMany);
      busy = false;
      clearProgress();
      setError(rejectMessage(file));
      render();
    }).catch(function () {
      if (token !== loadToken) return;
      busy = false;
      clearProgress();
      setError('"' + file.name + '" could not be read. It may be damaged.');
      render();
    });
  }

  function openPdf(buffer, file, token, usedFirstOfMany) {
    state.pdfBytes = new Uint8Array(buffer.slice(0));
    setProgress("Opening the PDF…", null);
    return yieldPaint().then(function () {
      if (token !== loadToken) return null;
      return PDFDocument.load(buffer);
    }).then(function (doc) {
      if (!doc || token !== loadToken) return;
      var note = usedFirstOfMany ? "Only the first file was used." : "";
      finishLoaded(doc, file.name, file.size, note);
    }).catch(function (err) {
      if (token !== loadToken) return;
      busy = false;
      clearProgress();
      setError(loadErrorMessage(file.name, err));
      render();
    });
  }

  function openEpub(buffer, file, token, usedFirstOfMany) {
    if (!window.EpubToPdf) {
      busy = false;
      clearProgress();
      setError("This page did not finish loading. Refresh it and try again.");
      render();
      return null;
    }
    setProgress("Opening the EPUB…", null);
    return yieldPaint().then(function () {
      if (token !== loadToken) return null;
      return window.EpubToPdf.convert(buffer, {
        cancelled: function () { return token !== loadToken; },
        progress: function (label, ratio) {
          if (token !== loadToken) return null;
          setProgress(label, ratio);
          return yieldPaint();
        }
      });
    }).then(function (result) {
      if (!result || token !== loadToken) return;
      state.origin = "epub";
      state.wholeBytes = result.bytes;
      state.pdfBytes = result.bytes;
      state.wholeName = safeBase(file.name) + ".pdf";
      var note = "Converted from \"" + file.name + "\" in this browser. This is a simple reading copy, not the original page layout.";
      if (result.skippedImages) note += " Some pictures were left out.";
      if (usedFirstOfMany) note += " Only the first file was used.";
      finishLoaded(result.doc, state.wholeName, result.bytes.length, note);
    }).catch(function (err) {
      if (token !== loadToken) return;
      busy = false;
      clearProgress();
      setError(epubErrorMessage(file.name, err));
      render();
    });
  }

  function onFieldsChanged() {
    clearStatus();
    lastResult = currentRange(false);
    if (lastResult.message) setError(lastResult.message);
    else clearError();
    render();
  }

  function onFieldKeydown(event) {
    if (event.key !== "Enter") return;
    event.preventDefault();
    downloadKept();
  }

  function downloadWhole() {
    if (busy || !state.wholeBytes) return;
    clearError();
    saveBytes(state.wholeBytes, state.wholeName);
  }

  function downloadKept() {
    if (busy || !state.doc) return;
    var result = currentRange(true);
    lastResult = result;
    render();
    if (!result.ok) {
      setError(result.message || "Check the page numbers and try again.");
      focusField(result.field);
      return;
    }
    clearError();
    runSplit(result.indices, result.keptName);
  }

  function downloadRest() {
    if (busy || !state.doc) return;
    var result = currentRange(true);
    lastResult = result;
    render();
    if (!result.ok) {
      setError(result.message || "Check the page numbers and try again.");
      focusField(result.field);
      return;
    }
    if (!result.rest) {
      setError("That range includes every page, so there are no other pages to download.");
      return;
    }
    clearError();
    runSplit(result.rest.indices, result.rest.name);
  }

  function wordRange() {
    var startParsed = parsePage(startInput.value);
    var endParsed = parsePage(endInput.value);
    if (startParsed.kind === "empty" && endParsed.kind === "empty") {
      return { ok: true, start: 1, end: state.pageCount, full: true };
    }
    if (startParsed.kind === "empty") {
      return {
        ok: false,
        field: "start",
        message: "Enter a start page, or clear both boxes to convert the whole PDF."
      };
    }
    var result = currentRange(true);
    if (!result.ok) return result;
    return {
      ok: true,
      start: result.start,
      end: result.end,
      full: result.start === 1 && result.end === state.pageCount
    };
  }

  function downloadWord() {
    if (busy || !state.doc || !state.pdfBytes) return;
    var range = wordRange();
    if (!range.ok) {
      setError(range.message || "Check the page numbers and try again.");
      focusField(range.field);
      return;
    }
    if (!window.PdfToWord) {
      setError("This page did not finish loading. Refresh it and try again.");
      return;
    }
    var token = loadToken;
    busy = true;
    clearError();
    render();
    var total = range.end - range.start + 1;
    setProgress("Reading page 1 of " + total + " for Word…", null);
    var base = safeBase(state.file.name);
    var filename = range.full ? base + ".docx" : base + "_p" + range.start + "-" + range.end + ".docx";
    yieldPaint().then(function () {
      return window.PdfToWord.convert(state.pdfBytes, {
        start: range.start,
        end: range.end,
        title: base,
        cancelled: function () { return token !== loadToken; },
        progress: function (label, ratio) {
          if (token !== loadToken) return null;
          setProgress(label, ratio);
          return yieldPaint();
        }
      });
    }).then(function (bytes) {
      if (!bytes || token !== loadToken) return;
      saveBytes(bytes, filename, "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
    }).catch(function (err) {
      if (token !== loadToken) return;
      clearProgress();
      var message = wordErrorMessage(state.file.name, err);
      if (message) setError(message);
    }).then(function () {
      if (token !== loadToken) return;
      busy = false;
      render();
    });
  }

  function runSplit(indices, filename) {
    busy = true;
    render();
    setProgress("Splitting your PDF…", null);
    return yieldPaint().then(function () {
      return pagesToPdf(state.doc, indices);
    }).then(function (bytes) {
      saveBytes(bytes, filename);
    }).catch(function (err) {
      clearProgress();
      setError(splitErrorMessage(err));
    }).then(function () {
      busy = false;
      render();
    });
  }

  function pagesToPdf(src, indices) {
    var PDFObjectCopier = window.PDFLib.PDFObjectCopier;
    var PDFPage = window.PDFLib.PDFPage;
    var chunk = 20;
    return PDFDocument.create().then(function (out) {
      return src.flush().then(function () {
        var copier = PDFObjectCopier.for(src.context, out.context);
        var srcPages = src.getPages();
        var total = indices.length;

        function step(start) {
          var end = Math.min(start + chunk, total);
          for (var n = start; n < end; n += 1) {
            var node = copier.copy(srcPages[indices[n]].node);
            var ref = out.context.register(node);
            out.addPage(PDFPage.of(node, ref, out));
          }
          setProgress("Copying page " + end + " of " + total + "…", end / total);
          if (end >= total) {
            setProgress("Finishing the PDF…", 1);
            return yieldPaint().then(function () { return out.save(); });
          }
          return yieldPaint().then(function () { return step(end); });
        }

        setProgress("Copying page 1 of " + total + "…", null);
        return yieldPaint().then(function () { return step(0); });
      });
    });
  }

  function currentRange(showRequired) {
    var pageCount = state.pageCount;
    var startParsed = parsePage(startInput.value);
    var endParsed = parsePage(endInput.value);
    var result = {
      ok: false,
      field: "start",
      message: "",
      quiet: "",
      start: 0,
      end: 0,
      indices: [],
      keptName: "",
      rest: null
    };

    if (!state.doc) {
      result.quiet = "Choose a PDF to start.";
      return result;
    }

    if (startParsed.kind === "empty") {
      result.field = "start";
      if (showRequired) result.message = "Enter a start page. Page 1 is the first page.";
      else result.quiet = "Enter the first page you want to keep.";
      return result;
    }
    if (startParsed.kind !== "ok") {
      result.field = "start";
      result.message = "Start page needs to be a whole number, like 3.";
      return result;
    }
    if (startParsed.value < 1 || startParsed.value > pageCount) {
      result.field = "start";
      result.message = "Start page must be from 1 to " + pageCount + ". This PDF has " + countLabel(pageCount) + ".";
      return result;
    }

    var start = startParsed.value;
    var end = pageCount;
    if (endParsed.kind === "empty") {
      end = pageCount;
    } else if (endParsed.kind !== "ok") {
      result.field = "end";
      result.message = "End page needs to be a whole number, or leave it blank for the last page.";
      return result;
    } else if (endParsed.value < 1 || endParsed.value > pageCount) {
      result.field = "end";
      result.message = "End page must be from 1 to " + pageCount + ". This PDF has " + countLabel(pageCount) + ".";
      return result;
    } else if (endParsed.value < start) {
      result.field = "end";
      result.message = "End page cannot be before the start page.";
      return result;
    } else {
      end = endParsed.value;
    }

    result.ok = true;
    result.field = "";
    result.start = start;
    result.end = end;
    result.indices = indicesFrom(start, end);
    result.keptName = fileName(state.file.name, start, end, "keep");
    var restCount = (start - 1) + (pageCount - end);
    if (restCount > 0) {
      result.rest = {
        count: restCount,
        indices: restIndices(pageCount, start, end),
        name: fileName(state.file.name, start, end, "rest"),
        phrase: restPhrase(pageCount, start, end)
      };
    }
    return result;
  }

  function render() {
    document.body.classList.toggle("is-busy", busy);
    appEl.setAttribute("aria-busy", busy ? "true" : "false");
    var result = lastResult || { ok: false };
    var hasDoc = Boolean(state.doc);
    workspace.hidden = !hasDoc;
    dropEl.hidden = hasDoc;
    wholeWrap.hidden = !(hasDoc && state.origin === "epub");
    downloadWholeBtn.disabled = busy || !state.wholeBytes;

    if (hasDoc) {
      filenameEl.textContent = state.file.name;
      filesizeEl.textContent = "File size: " + formatBytes(state.file.size);
      pagecountEl.textContent = "Pages: " + state.pageCount;
      extraEl.textContent = state.extraNote;
    }

    fillSummary(hasDoc ? result : null);
    downloadBtn.disabled = busy || !hasDoc;
    restBtn.disabled = busy || !hasDoc || !result.ok || !result.rest;
    wordBtn.disabled = busy || !hasDoc || !state.pdfBytes;
    startInput.disabled = busy;
    endInput.disabled = busy;
    changeBtn.disabled = busy;
    fileInput.disabled = busy;
    markField(startInput, result.field === "start" && Boolean(result.message));
    markField(endInput, result.field === "end" && Boolean(result.message));
    syncDescribedBy();
  }

  function fillSummary(result) {
    summaryEl.replaceChildren();
    if (!result) return;
    if (!result.ok) {
      if (result.quiet) addLine(result.quiet);
      return;
    }
    var keptCount = result.end - result.start + 1;
    addLine("Keeps " + spanLabel(result.start, result.end) + " (" + countLabel(keptCount) + ").");
    addLine("Saved as " + result.keptName + ".");
    if (result.rest) {
      addLine("Other pages: " + result.rest.phrase + " (" + countLabel(result.rest.count) + ").");
      addLine("The other file is saved as " + result.rest.name + ".");
    } else {
      addLine("This range is the whole PDF, so there is nothing else to download.");
    }
  }

  function addLine(text) {
    var p = document.createElement("p");
    p.textContent = text;
    summaryEl.appendChild(p);
  }

  function readArrayBuffer(file, onProgress) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onprogress = function (event) {
        if (event.lengthComputable && event.total > 0) onProgress(event.loaded / event.total);
      };
      reader.onload = function () { resolve(reader.result); };
      reader.onerror = function () { reject(reader.error || new Error("Could not read the file.")); };
      reader.readAsArrayBuffer(file);
    });
  }

  function hasPdfHeader(buffer) {
    var length = Math.min(buffer.byteLength, 1024);
    var bytes = new Uint8Array(buffer, 0, length);
    var target = [0x25, 0x50, 0x44, 0x46, 0x2d];
    for (var i = 0; i <= bytes.length - target.length; i += 1) {
      var found = true;
      for (var j = 0; j < target.length; j += 1) {
        if (bytes[i + j] !== target[j]) {
          found = false;
          break;
        }
      }
      if (found) return true;
    }
    return false;
  }

  function hasZipHeader(buffer) {
    if (!buffer || buffer.byteLength < 2) return false;
    var bytes = new Uint8Array(buffer, 0, 2);
    return bytes[0] === 0x50 && bytes[1] === 0x4b;
  }

  function looksLikeEpub(file) {
    var name = String(file && file.name || "").toLowerCase();
    var type = String(file && file.type || "").toLowerCase();
    return name.endsWith(".epub") || type.indexOf("epub") !== -1;
  }

  function rejectMessage(file) {
    var name = file && file.name ? file.name : "That file";
    return '"' + name + '" is not a PDF or an EPUB. Please choose a .pdf or .epub file.';
  }

  function epubErrorMessage(name, err) {
    var code = err && err.code;
    if (code === "protected") {
      return '"' + name + '" is protected with DRM or FairPlay, so it cannot be converted here.';
    }
    if (code === "empty") {
      return '"' + name + '" has no readable text to turn into a PDF.';
    }
    return '"' + name + '" could not be read. It may be damaged, or locked with DRM or FairPlay.';
  }

  function parsePage(raw) {
    var text = String(raw || "").trim();
    if (text === "") return { kind: "empty" };
    if (!/^\d+$/.test(text)) return { kind: "invalid" };
    var value = Number(text);
    if (!Number.isSafeInteger(value)) return { kind: "invalid" };
    return { kind: "ok", value: value };
  }

  function indicesFrom(start, end) {
    var indices = [];
    for (var page = start; page <= end; page += 1) indices.push(page - 1);
    return indices;
  }

  function restIndices(pageCount, start, end) {
    var indices = [];
    for (var page = 1; page <= pageCount; page += 1) {
      if (page < start || page > end) indices.push(page - 1);
    }
    return indices;
  }

  function restPhrase(pageCount, start, end) {
    var parts = [];
    if (start > 1) parts.push(start - 1 === 1 ? "1" : "1 to " + (start - 1));
    if (end < pageCount) {
      parts.push(end + 1 === pageCount ? String(pageCount) : (end + 1) + " to " + pageCount);
    }
    var count = (start - 1) + (pageCount - end);
    if (count === 1) return "page " + parts[0];
    return "pages " + parts.join(" and ");
  }

  function spanLabel(start, end) {
    if (start === end) return "page " + start;
    return "pages " + start + " to " + end;
  }

  function countLabel(count) {
    if (count === 1) return "1 page";
    return count + " pages";
  }

  function fileName(original, start, end, kind) {
    var base = safeBase(original);
    var range = start === end ? "p" + start : "p" + start + "-" + end;
    if (kind === "rest") return base + "_except_" + range + ".pdf";
    return base + "_" + range + ".pdf";
  }

  function safeBase(filename) {
    var leaf = String(filename || "").split(/[/\\]/).pop() || "";
    var noExt = leaf.replace(/\.(pdf|epub)$/i, "");
    var cleaned = noExt
      .replace(/[<>:"/\\|?*\u0000-\u001f]+/g, "")
      .replace(/\s+/g, " ")
      .trim()
      .replace(/[. ]+$/g, "")
      .slice(0, 80);
    return cleaned || "document";
  }

  function loadErrorMessage(name, err) {
    var msg = String((err && (err.message || err)) || "");
    if (/encrypt/i.test(msg)) {
      return '"' + name + '" is password-protected, so it cannot be split here. Remove the password, then try again.';
    }
    return '"' + name + '" could not be read. It may be damaged or not a real PDF.';
  }

  function splitErrorMessage(err) {
    var msg = String((err && (err.message || err)) || "");
    if (/memory|allocation|out of memory/i.test(msg) || (err && err.name === "RangeError")) {
      return "This PDF is too large for this browser to split. Try a computer with more memory.";
    }
    return "Could not create the new PDF. If the file is very large, this browser may not have enough memory.";
  }

  function wordErrorMessage(name, err) {
    var code = err && err.code;
    if (code === "scanned") {
      return '"' + name + '" looks like a scan, so it cannot be turned into editable text. The pages are pictures, not words.';
    }
    if (code === "protected" || /encrypt|password/i.test(String(err && err.message || ""))) {
      return '"' + name + '" is password-protected, so it cannot be turned into a Word file.';
    }
    if (code === "cancelled") return "";
    return '"' + name + '" could not be turned into a Word file. If it is a scan, there is no text to edit.';
  }

  function saveBytes(bytes, filename, mimeType) {
    var blob = new Blob([bytes], { type: mimeType || "application/pdf" });
    var url = URL.createObjectURL(blob);
    var clicker = document.createElement("a");
    clicker.href = url;
    clicker.download = filename;
    clicker.rel = "noopener";
    clicker.style.display = "none";
    document.body.appendChild(clicker);
    clicker.click();
    clicker.remove();

    var link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.textContent = filename;

    progressEl.hidden = true;
    barEl.classList.remove("is-busy");
    barEl.style.transform = "";
    statusEl.hidden = false;
    statusEl.classList.remove("is-progress");
    statusEl.classList.add("is-success");
    statusEl.replaceChildren();
    statusEl.appendChild(document.createTextNode("Saved. If it did not download, tap the file name."));
    statusEl.appendChild(document.createElement("br"));
    statusEl.appendChild(link);
    window.setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
  }

  function setProgress(label, ratio) {
    statusEl.hidden = false;
    statusEl.textContent = label;
    statusEl.classList.remove("is-success");
    statusEl.classList.add("is-progress");
    progressEl.hidden = false;
    if (ratio == null || ratio <= 0) {
      barEl.classList.add("is-busy");
      barEl.style.transform = "";
    } else {
      barEl.classList.remove("is-busy");
      var clamped = Math.max(0, Math.min(1, ratio));
      barEl.style.transform = "scaleX(" + clamped + ")";
    }
  }

  function clearProgress() {
    progressEl.hidden = true;
    barEl.classList.remove("is-busy");
    barEl.style.transform = "";
    if (statusEl.classList.contains("is-progress")) clearStatus();
  }

  function clearStatus() {
    statusEl.textContent = "";
    statusEl.hidden = true;
    statusEl.classList.remove("is-success", "is-progress");
    progressEl.hidden = true;
  }

  function setError(text) {
    clearStatus();
    errorEl.hidden = false;
    errorEl.textContent = text;
    syncDescribedBy();
  }

  function clearError() {
    errorEl.textContent = "";
    errorEl.hidden = true;
    syncDescribedBy();
  }

  function syncDescribedBy() {
    var ids = ["range-hint"];
    if (!errorEl.hidden && errorEl.textContent) ids.push("error");
    var value = ids.join(" ");
    startInput.setAttribute("aria-describedby", value);
    endInput.setAttribute("aria-describedby", value);
  }

  function markField(input, bad) {
    if (bad) input.setAttribute("aria-invalid", "true");
    else input.removeAttribute("aria-invalid");
  }

  function focusField(field) {
    var el = field === "end" ? endInput : startInput;
    el.focus();
    if (el.select) el.select();
  }

  function setDragging(on) {
    document.body.classList.toggle("is-dragover", on);
    overlayEl.hidden = !on;
  }

  function isFileDrag(event) {
    var types = event.dataTransfer && event.dataTransfer.types;
    if (!types) return false;
    for (var i = 0; i < types.length; i += 1) {
      if (types[i] === "Files") return true;
    }
    return false;
  }

  function yieldPaint() {
    return new Promise(function (resolve) {
      var done = false;
      function finish() {
        if (done) return;
        done = true;
        resolve();
      }
      requestAnimationFrame(function () { window.setTimeout(finish, 20); });
      window.setTimeout(finish, 200);
    });
  }

  function formatBytes(bytes) {
    var n = Number(bytes) || 0;
    if (n < 1024) return n === 1 ? "1 byte" : n + " bytes";
    var kb = n / 1024;
    if (kb < 1024) return trimNumber(kb) + " KB";
    var mb = kb / 1024;
    if (mb < 1024) return trimNumber(mb) + " MB";
    return trimNumber(mb / 1024) + " GB";
  }

  function trimNumber(value) {
    return value.toFixed(1).replace(/\.0$/, "");
  }
})();
