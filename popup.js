const statusEl = document.getElementById("status");
const urlPreviewEl = document.getElementById("urlPreview");
const summaryEl = document.getElementById("summary");
const previewTextEl = document.getElementById("previewText");
const previewBtn = document.getElementById("previewBtn");
const downloadBtn = document.getElementById("downloadBtn");

let transcriptUrl = "";
let lectureTitle = "";
let pageUrl = "";
let pageTranscriptUrls = [];
let pageTranscriptText = "";
let preparedTranscriptText = "";
const SEGMENT_URL_PATTERN = /\/segmentIndex\/\d+\.(vtt|srt)(?:[?#].*)?$/i;

function setStatus(message) {
  statusEl.textContent = message;
}

function setSummary(message = "") {
  summaryEl.textContent = message;
  summaryEl.hidden = !message;
}

function sanitizeFilenamePart(value) {
  return value
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function uniqueValues(values) {
  return Array.from(new Set(values.filter(Boolean)));
}

function cleanCaptionText(sourceText) {
  const lines = sourceText.replace(/\r\n/g, "\n").split("\n");
  const cleaned = [];

  for (const line of lines) {
    const trimmed = line.trim();

    if (!trimmed) {
      continue;
    }

    if (trimmed === "WEBVTT") {
      continue;
    }

    if (/^\d+$/.test(trimmed)) {
      continue;
    }

    if (/^\d{2}:\d{2}:\d{2}[.,]\d{3}\s+-->\s+\d{2}:\d{2}:\d{2}[.,]\d{3}/.test(trimmed)) {
      continue;
    }

    if (/^\d{2}:\d{2}[.,]\d{3}\s+-->\s+\d{2}:\d{2}[.,]\d{3}/.test(trimmed)) {
      continue;
    }

    if (trimmed.startsWith("X-TIMESTAMP-MAP=")) {
      continue;
    }

    if (trimmed.startsWith("NOTE")) {
      continue;
    }

    cleaned.push(trimmed);
  }

  return cleaned.join("\n").trim();
}

function isPlaylist(text, url) {
  const normalizedUrl = url.toLowerCase();
  return normalizedUrl.includes(".m3u8") || text.includes("#EXTM3U");
}

function normalizeCapturedTranscriptUrl(url) {
  return url.replace(SEGMENT_URL_PATTERN, "");
}

function resolveUrl(baseUrl, relativeOrAbsoluteUrl) {
  return new URL(relativeOrAbsoluteUrl, baseUrl).toString();
}

function extractPlaylistSegmentUrls(playlistText, playlistUrl) {
  return playlistText
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#"))
    .map((line) => resolveUrl(playlistUrl, line));
}

async function fetchText(url) {
  const response = await fetch(url);

  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }

  return response.text();
}

function isCaptionResourceUrl(url) {
  const normalizedUrl = url.toLowerCase();
  return normalizedUrl.includes(".vtt") || normalizedUrl.includes(".srt");
}

function longestOverlapSuffixPrefix(previousLines, nextLines) {
  const maxOverlap = Math.min(previousLines.length, nextLines.length, 12);

  for (let size = maxOverlap; size > 0; size -= 1) {
    let matches = true;

    for (let index = 0; index < size; index += 1) {
      if (previousLines[previousLines.length - size + index] !== nextLines[index]) {
        matches = false;
        break;
      }
    }

    if (matches) {
      return size;
    }
  }

  return 0;
}

function mergeCaptionChunks(chunks) {
  const mergedLines = [];

  for (const chunk of chunks) {
    const chunkLines = chunk
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);

    if (!chunkLines.length) {
      continue;
    }

    if (!mergedLines.length) {
      mergedLines.push(...chunkLines);
      continue;
    }

    const overlapSize = longestOverlapSuffixPrefix(mergedLines, chunkLines);
    mergedLines.push(...chunkLines.slice(overlapSize));
  }

  return mergedLines.join("\n").trim();
}

async function collectCaptionChunks(url, visited = new Set()) {
  if (visited.has(url)) {
    return [];
  }

  visited.add(url);

  const responseText = await fetchText(url);

  if (!isPlaylist(responseText, url)) {
    return [cleanCaptionText(responseText)];
  }

  const childUrls = extractPlaylistSegmentUrls(responseText, url);

  if (!childUrls.length) {
    throw new Error("Playlist did not contain any caption entries.");
  }

  const chunks = [];

  for (const childUrl of childUrls) {
    if (isCaptionResourceUrl(childUrl)) {
      chunks.push(cleanCaptionText(await fetchText(childUrl)));
      continue;
    }

    const nestedChunks = await collectCaptionChunks(childUrl, visited);
    chunks.push(...nestedChunks);
  }

  return chunks;
}

async function extractTranscriptText(url) {
  const candidateUrls = [];
  const normalizedUrl = normalizeCapturedTranscriptUrl(url);

  if (normalizedUrl) {
    candidateUrls.push(normalizedUrl);
  }

  if (url && url !== normalizedUrl) {
    candidateUrls.push(url);
  }

  let lastError = null;

  for (const candidateUrl of candidateUrls) {
    try {
      const captionChunks = await collectCaptionChunks(candidateUrl);
      const mergedText = mergeCaptionChunks(captionChunks.filter(Boolean));

      if (mergedText) {
        return mergedText;
      }
    } catch (error) {
      lastError = error;
    }
  }

  if (lastError) {
    throw lastError;
  }

  throw new Error("Transcript could not be extracted.");
}

async function extractTranscriptTextFromCandidates(urls) {
  let lastError = null;

  for (const candidateUrl of uniqueValues(urls)) {
    try {
      const transcriptText = await extractTranscriptText(candidateUrl);

      if (transcriptText) {
        return transcriptText;
      }
    } catch (error) {
      lastError = error;
    }
  }

  if (lastError) {
    throw lastError;
  }

  throw new Error("Transcript could not be extracted.");
}

function buildFilename(url, title) {
  const cleanedTitle = sanitizeFilenamePart(title || "");

  if (cleanedTitle) {
    return `${cleanedTitle.slice(0, 120)}.txt`;
  }

  try {
    const parsed = new URL(url);
    const filePart = parsed.pathname.split("/").pop() || "transcript.srt";
    const baseName = sanitizeFilenamePart(filePart.replace(/\.(srt|vtt)$/i, "")) || "transcript";
    return `${baseName.slice(0, 120)}.txt`;
  } catch {
    return "transcript.txt";
  }
}

function requestActiveTabMetadata() {
  return new Promise((resolve) => {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const activeTab = tabs?.[0];

      if (!activeTab?.id) {
        resolve(null);
        return;
      }

      chrome.tabs.sendMessage(activeTab.id, { type: "get-page-metadata" }, (response) => {
        if (chrome.runtime.lastError) {
          resolve(null);
          return;
        }

        resolve(response || null);
      });
    });
  });
}

async function downloadTranscript() {
  if (!preparedTranscriptText) {
    return;
  }

  downloadBtn.disabled = true;
  setStatus("Saving transcript...");

  try {
    chrome.runtime.sendMessage({
      type: "download-text-file",
      plainText: preparedTranscriptText,
      filename: buildFilename(transcriptUrl || pageUrl, lectureTitle)
    }, (result) => {
      if (chrome.runtime.lastError) {
        setStatus(`Download failed: ${chrome.runtime.lastError.message}`);
        downloadBtn.disabled = false;
        return;
      }

      if (!result?.ok) {
        setStatus(`Download failed: ${result?.error || "Unknown error."}`);
        downloadBtn.disabled = false;
        return;
      }

      setStatus("Transcript download started. Save it from Firefox's download prompt.");
      downloadBtn.disabled = false;
    });
  } catch (error) {
    setStatus(`Download failed: ${error.message}`);
    downloadBtn.disabled = false;
  }
}

async function prepareTranscriptPreview() {
  if (!pageTranscriptText && !transcriptUrl && !pageTranscriptUrls.length) {
    return;
  }

  previewBtn.disabled = true;
  downloadBtn.disabled = true;
  preparedTranscriptText = "";
  previewTextEl.value = "";
  setSummary("");
  setStatus("Loading transcript preview...");

  try {
    const plainText = pageTranscriptText || await extractTranscriptTextFromCandidates([
      ...pageTranscriptUrls,
      transcriptUrl
    ]);

    if (!plainText) {
      throw new Error("Transcript was empty after cleaning.");
    }

    preparedTranscriptText = plainText;
    previewTextEl.value = plainText;

    const lineCount = plainText.split("\n").filter(Boolean).length;
    const wordCount = plainText.trim().split(/\s+/).filter(Boolean).length;

    setSummary(`${lineCount} lines, ${wordCount} words. Review it before saving.`);
    setStatus("Preview loaded. Check whether it looks complete, then save it.");
    downloadBtn.disabled = false;
  } catch (error) {
    setStatus(`Preview failed: ${error.message}`);
  } finally {
    previewBtn.disabled = false;
  }
}

async function loadCapturedTranscript() {
  const pageMetadata = await requestActiveTabMetadata();

  transcriptUrl = "";
  lectureTitle = pageMetadata?.lectureTitle || "";
  pageUrl = pageMetadata?.pageUrl || "";
  pageTranscriptUrls = uniqueValues(Array.isArray(pageMetadata?.transcriptUrls) ? pageMetadata.transcriptUrls : []);
  pageTranscriptText = typeof pageMetadata?.transcriptText === "string"
    ? pageMetadata.transcriptText.trim()
    : "";
  preparedTranscriptText = "";
  previewTextEl.value = "";
  setSummary("");

  if (pageTranscriptUrls.length) {
    transcriptUrl = normalizeCapturedTranscriptUrl(pageTranscriptUrls[0]);
  }

  if (pageTranscriptText || pageTranscriptUrls.length) {
    setStatus("Transcript found on the current page. Load a preview to verify it before saving.");
    urlPreviewEl.textContent = lectureTitle || transcriptUrl || pageUrl;
    previewBtn.disabled = false;
    downloadBtn.disabled = true;
    return;
  }

  chrome.runtime.sendMessage({ type: "get-last-transcript" }, (response) => {
    transcriptUrl = normalizeCapturedTranscriptUrl(response?.url || "");
    lectureTitle = response?.lectureTitle || lectureTitle;
    pageUrl = response?.pageUrl || pageUrl;

    if (!transcriptUrl) {
      setStatus("No transcript was found on the page or in captured requests yet.");
      urlPreviewEl.textContent = lectureTitle || pageUrl;
      previewBtn.disabled = true;
      downloadBtn.disabled = true;
      return;
    }

    setStatus("Transcript captured from a matching media request. Load a preview to verify it before saving.");
    urlPreviewEl.textContent = lectureTitle || transcriptUrl;
    previewBtn.disabled = false;
    downloadBtn.disabled = true;
  });
}

previewBtn.addEventListener("click", prepareTranscriptPreview);
downloadBtn.addEventListener("click", downloadTranscript);
loadCapturedTranscript();
