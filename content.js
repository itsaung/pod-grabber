function textFromElement(element) {
  return element?.textContent?.replace(/\s+/g, " ").trim() || "";
}

function pushUnique(values, value) {
  if (value && !values.includes(value)) {
    values.push(value);
  }
}

function normalizeUrl(value) {
  if (!value) {
    return "";
  }

  try {
    return new URL(value, window.location.href).toString();
  } catch {
    return "";
  }
}

function isTranscriptCandidateUrl(value) {
  const normalizedValue = value.toLowerCase();

  if (normalizedValue.includes(".vtt") || normalizedValue.includes(".srt")) {
    return true;
  }

  if (
    normalizedValue.includes("servewebvtt") ||
    normalizedValue.includes("caption") ||
    normalizedValue.includes("subtitle")
  ) {
    return true;
  }

  return normalizedValue.includes(".m3u8") && (
    normalizedValue.includes("caption") ||
    normalizedValue.includes("subtitle") ||
    normalizedValue.includes("servewebvtt")
  );
}

function cleanCueText(text) {
  return text
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("\n")
    .trim();
}

function isCaptionTrack(track) {
  const kind = `${track?.kind || ""}`.toLowerCase();
  const label = `${track?.label || ""}`.toLowerCase();

  return (
    kind === "captions" ||
    kind === "subtitles" ||
    label.includes("caption") ||
    label.includes("subtitle")
  );
}

function collectTranscriptUrls() {
  const urls = [];

  for (const trackElement of document.querySelectorAll("track")) {
    const src = normalizeUrl(trackElement.getAttribute("src") || trackElement.src || "");

    if (src && isTranscriptCandidateUrl(src)) {
      pushUnique(urls, src);
    }
  }

  for (const mediaElement of document.querySelectorAll("video, audio")) {
    for (const trackElement of mediaElement.querySelectorAll("track")) {
      const src = normalizeUrl(trackElement.getAttribute("src") || trackElement.src || "");

      if (src && isTranscriptCandidateUrl(src)) {
        pushUnique(urls, src);
      }
    }
  }

  return urls;
}

function collectTranscriptText() {
  const transcriptLines = [];

  for (const mediaElement of document.querySelectorAll("video, audio")) {
    const textTracks = mediaElement.textTracks || [];

    for (let index = 0; index < textTracks.length; index += 1) {
      const textTrack = textTracks[index];

      if (!isCaptionTrack(textTrack)) {
        continue;
      }

      const cues = textTrack.cues || textTrack.activeCues;

      if (!cues || !cues.length) {
        continue;
      }

      for (let cueIndex = 0; cueIndex < cues.length; cueIndex += 1) {
        const cue = cues[cueIndex];
        const cueText = cleanCueText(`${cue?.text || ""}`);

        if (!cueText) {
          continue;
        }

        const previousLine = transcriptLines[transcriptLines.length - 1] || "";

        if (cueText !== previousLine) {
          transcriptLines.push(cueText);
        }
      }
    }
  }

  return transcriptLines.join("\n").trim();
}

function firstMatchingText(selectors) {
  for (const selector of selectors) {
    const element = document.querySelector(selector);
    const text = textFromElement(element);

    if (text) {
      return text;
    }
  }

  return "";
}

function firstMatchingMeta(names) {
  for (const name of names) {
    const element =
      document.querySelector(`meta[property="${name}"]`) ||
      document.querySelector(`meta[name="${name}"]`);
    const content = element?.getAttribute("content")?.replace(/\s+/g, " ").trim() || "";

    if (content) {
      return content;
    }
  }

  return "";
}

function pickLectureTitle() {
  const explicitTitle = firstMatchingText([
    "[data-testid*='lecture']",
    "[data-test*='lecture']",
    "[class*='lecture-title']",
    "[class*='lesson-title']",
    "[class*='video-title']",
    "[class*='chapter-title']",
    "main h1",
    "article h1",
    "h1",
    "main h2",
    "article h2"
  ]);

  if (explicitTitle) {
    return explicitTitle;
  }

  const metaTitle = firstMatchingMeta([
    "og:title",
    "twitter:title",
    "title"
  ]);

  if (metaTitle) {
    return metaTitle;
  }

  return document.title.replace(/\s+/g, " ").trim();
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type !== "get-page-metadata") {
    return false;
  }

  sendResponse({
    lectureTitle: pickLectureTitle(),
    pageUrl: window.location.href,
    transcriptUrls: collectTranscriptUrls(),
    transcriptText: collectTranscriptText()
  });

  return false;
});
