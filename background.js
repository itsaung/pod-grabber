const TARGET_HOST = "kaltura.com";
const PODCAST_HOST = "podcast.ucsd.edu";
const SEGMENT_URL_PATTERN = /\/segmentIndex\/\d+\.(vtt|srt)(?:[?#].*)?$/i;

function isTranscriptUrl(url, sourcePageUrl = "") {
  const normalizedUrl = url.toLowerCase();
  const normalizedSourcePageUrl = sourcePageUrl.toLowerCase();
  const isSupportedSource =
    normalizedUrl.includes(TARGET_HOST) ||
    normalizedSourcePageUrl.includes(PODCAST_HOST);

  if (!isSupportedSource) {
    return false;
  }

  if (normalizedUrl.includes(".vtt") || normalizedUrl.includes(".srt")) {
    return true;
  }

  if (
    normalizedUrl.includes("servewebvtt") ||
    normalizedUrl.includes("caption") ||
    normalizedUrl.includes("subtitle") ||
    normalizedUrl.includes("serve/caption")
  ) {
    return true;
  }

  return normalizedUrl.includes(".m3u8") && (
    normalizedUrl.includes("caption") ||
    normalizedUrl.includes("subtitle") ||
    normalizedUrl.includes("servewebvtt")
  );
}

function normalizeTranscriptUrl(url) {
  return url.replace(SEGMENT_URL_PATTERN, "");
}

function getTranscriptPriority(url) {
  const normalizedUrl = url.toLowerCase();

  if (SEGMENT_URL_PATTERN.test(url)) {
    return 1;
  }

  if (normalizedUrl.includes(".m3u8") || normalizedUrl.includes("servewebvtt")) {
    return 3;
  }

  if (normalizedUrl.includes(".vtt") || normalizedUrl.includes(".srt")) {
    return 2;
  }

  return 2;
}

chrome.webRequest.onBeforeRequest.addListener(
  (details) => {
    const sourcePageUrl = details.initiator || details.documentUrl || "";

    console.log("Request observed:", details.url);

    if (!isTranscriptUrl(details.url, sourcePageUrl)) {
      return;
    }

    const requestedUrl = details.url;
    const normalizedUrl = normalizeTranscriptUrl(requestedUrl);
    const transcriptPriority = getTranscriptPriority(requestedUrl);

    console.log("Transcript candidate:", {
      requestedUrl,
      normalizedUrl,
      transcriptPriority
    });

    const storeTranscript = (lectureTitle = "") => {
      chrome.storage.local.get(["lastTranscriptUrl", "lastTranscriptPriority", "lastPageUrl"], (stored) => {
        const storedPriority = typeof stored.lastTranscriptPriority === "number"
          ? stored.lastTranscriptPriority
          : 0;
        const storedPageUrl = stored.lastPageUrl || "";
        const shouldReplace =
          !stored.lastTranscriptUrl ||
          storedPageUrl !== sourcePageUrl ||
          transcriptPriority >= storedPriority;

        if (!shouldReplace) {
          return;
        }

        chrome.storage.local.set({
          lastTranscriptUrl: normalizedUrl,
          lastRequestedTranscriptUrl: requestedUrl,
          lastTranscriptPriority: transcriptPriority,
          lastLectureTitle: lectureTitle,
          lastPageUrl: sourcePageUrl,
          capturedAt: Date.now()
        });
      });
    };

    if (typeof details.tabId !== "number" || details.tabId < 0) {
      storeTranscript("");
      return;
    }

    chrome.tabs.get(details.tabId, (tab) => {
      if (chrome.runtime.lastError) {
        console.warn("Could not read tab title:", chrome.runtime.lastError.message);
        storeTranscript("");
        return;
      }

      storeTranscript(tab?.title || "");
    });
  },
  { urls: ["<all_urls>"] }
);

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === "get-last-transcript") {
    chrome.storage.local.get(
      [
        "lastTranscriptUrl",
        "lastRequestedTranscriptUrl",
        "lastTranscriptPriority",
        "lastLectureTitle",
        "lastPageUrl",
        "capturedAt"
      ],
      (result) => {
        sendResponse({
          url: result.lastTranscriptUrl || "",
          requestedUrl: result.lastRequestedTranscriptUrl || "",
          priority: result.lastTranscriptPriority || 0,
          lectureTitle: result.lastLectureTitle || "",
          pageUrl: result.lastPageUrl || "",
          capturedAt: result.capturedAt || null
        });
      }
    );

    return true;
  }

  if (message?.type === "download-text-file") {
    const plainText = typeof message.plainText === "string" ? message.plainText : "";
    const filename = typeof message.filename === "string" ? message.filename : "transcript.txt";

    if (!plainText.trim()) {
      sendResponse({
        ok: false,
        error: "Transcript text was empty."
      });
      return false;
    }

    const blob = new Blob([plainText], { type: "text/plain" });
    const objectUrl = URL.createObjectURL(blob);

    chrome.downloads.download(
      {
        url: objectUrl,
        filename,
        saveAs: true
      },
      (downloadId) => {
        const errorMessage = chrome.runtime.lastError?.message || "";

        if (errorMessage) {
          URL.revokeObjectURL(objectUrl);
          sendResponse({
            ok: false,
            error: errorMessage
          });
          return;
        }

        if (typeof downloadId !== "number") {
          URL.revokeObjectURL(objectUrl);
          sendResponse({
            ok: false,
            error: "Firefox did not create a download."
          });
          return;
        }

        window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60000);
        sendResponse({
          ok: true,
          downloadId
        });
      }
    );

    return true;
  }

  return false;
});
