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
  var downloadBtn = document.getElementById("download");
  var restBtn = document.getElementById("download-rest");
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
    extraNote: ""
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
  downloadBtn.addEventListener("click", function () { downloadKept(); });
  restBtn.addEventListener("click", function () { downloadRest(); });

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
      setError("No file was received. Choose a .pdf file.");
      return;
    }
    loadFile(files[0], files.length > 1);
  }

  function loadFile(file, usedFirstOfMany) {
    var token = ++loadToken;
    busy = false;
    state.doc = null;
    state.file = null;
    state.pageCount = 0;
    state.extraNote = "";
    startInput.value = "";
    endInput.value = "";
    lastResult = { ok: false, quiet: "Enter the first page you want to keep." };
    clearError();
    clearStatus();
    render();
    setProgress("Reading " + file.name + " (" + formatBytes(file.size) + ")…", 0);

    readArrayBuffer(file, function (ratio) {
      if (token !== loadToken) return;
      setProgress("Reading " + file.name + " (" + formatBytes(file.size) + ")…", ratio);
    }).then(function (buffer) {
      if (token !== loadToken) return null;
      if (!hasPdfHeader(buffer)) {
        clearProgress();
        setError('"' + file.name + '" is not a PDF. Please choose a .pdf file.');
        return null;
      }
      setProgress("Opening the PDF…", null);
      return yieldPaint().then(function () {
        if (token !== loadToken) return null;
        return PDFDocument.load(buffer).then(
          function (doc) { return doc; },
          function (err) {
            if (token !== loadToken) return null;
            clearProgress();
            setError(loadErrorMessage(file.name, err));
            return null;
          }
        );
      });
    }).then(function (doc) {
      if (!doc || token !== loadToken) return;
      var pageCount = doc.getPageCount();
      if (!pageCount) {
        clearProgress();
        setError('"' + file.name + '" has no pages to split.');
        return;
      }
      state.doc = doc;
      state.file = { name: file.name, size: file.size };
      state.pageCount = pageCount;
      state.extraNote = usedFirstOfMany ? "Only the first file was used." : "";
      lastResult = currentRange(false);
      clearProgress();
      render();
      startInput.focus();
    }).catch(function () {
      if (token !== loadToken) return;
      clearProgress();
      setError('"' + file.name + '" could not be read. It may be damaged or not a real PDF.');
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
    return PDFDocument.create().then(function (out) {
      return out.copyPages(src, indices).then(function (copied) {
        copied.forEach(function (page) { out.addPage(page); });
        return out.save();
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

    if (hasDoc) {
      filenameEl.textContent = state.file.name;
      filesizeEl.textContent = "File size: " + formatBytes(state.file.size);
      pagecountEl.textContent = "Pages: " + state.pageCount;
      extraEl.textContent = state.extraNote;
    }

    fillSummary(hasDoc ? result : null);
    downloadBtn.disabled = busy || !hasDoc;
    restBtn.disabled = busy || !hasDoc || !result.ok || !result.rest;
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
    var noExt = leaf.replace(/\.pdf$/i, "");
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

  function saveBytes(bytes, filename) {
    var blob = new Blob([bytes], { type: "application/pdf" });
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
