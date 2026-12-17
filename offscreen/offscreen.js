(() => {
  "use strict";

  const activeBlobUrls = new Map();
  const coverCache = new Map();
  const MAX_BLOB_LIFETIME_MS = 15 * 60 * 1000;
  const COVER_CACHE_TTL_MS = 2 * 60 * 1000;
  const MAX_COVER_CACHE = 32;
  let activeJobs = 0;
  let keepAlivePort = null;

  function retainKeepAlive() {
    activeJobs += 1;
    if (activeJobs === 1 && !keepAlivePort) {
      try {
        keepAlivePort = chrome.runtime.connect({ name: "offscreenKeepAlive" });
        keepAlivePort.onDisconnect.addListener(() => {
          void chrome.runtime?.lastError;
          keepAlivePort = null;
        });
      } catch {
        keepAlivePort = null;
      }
    }
  }

  function releaseKeepAlive() {
    activeJobs = Math.max(0, activeJobs - 1);
    if (activeJobs === 0 && keepAlivePort) {
      try {
        keepAlivePort.disconnect();
      } catch {
        // Ignore disconnect errors if service worker already restarted.
      }
      keepAlivePort = null;
    }
  }

  function revokeBlobUrl(blobUrl) {
    if (!blobUrl) return;
    const timer = activeBlobUrls.get(blobUrl);
    if (timer) {
      clearTimeout(timer);
      activeBlobUrls.delete(blobUrl);
    }
    try {
      URL.revokeObjectURL(blobUrl);
    } catch {
      // Ignore already-revoked URLs.
    }
  }

  async function fetchRequiredBuffer(url) {
    const res = await fetch(url);
    if (!res.ok) {
      const err = new Error(`Audio fetch failed (${res.status})`);
      err.statusCode = res.status;
      throw err;
    }
    return res.arrayBuffer();
  }

  function fetchOptionalBuffer(url) {
    if (!url) return Promise.resolve(null);
    const now = Date.now();
    const cached = coverCache.get(url);
    if (cached && cached.expiresAt > now) {
      return cached.promise;
    }
    if (coverCache.size >= MAX_COVER_CACHE) {
      const oldest = coverCache.keys().next().value;
      if (oldest !== undefined) coverCache.delete(oldest);
    }
    const promise = fetch(url)
      .then((res) => (res.ok ? res.arrayBuffer() : null))
      .catch(() => null)
      .then((buf) => {
        if (!buf) coverCache.delete(url);
        return buf;
      });
    coverCache.set(url, { promise, expiresAt: now + COVER_CACHE_TTL_MS });
    return promise;
  }

  async function handlePrepareBlob(msg) {
    retainKeepAlive();
    try {
      let [audioBuffer, coverBuffer] = await Promise.all([
        fetchRequiredBuffer(msg.cdnUrl),
        fetchOptionalBuffer(msg.coverUrl)
      ]);

      const { buffer, mimeType, ext } = globalThis.YaMusicTagger.packageAudioBuffer({
        audioBuffer,
        coverBuffer,
        format: msg.format,
        meta: msg.meta,
        applyTags: msg.applyTags !== false
      });
      audioBuffer = null;

      const blob = new Blob([new Uint8Array(buffer)], { type: mimeType });
      const blobUrl = URL.createObjectURL(blob);
      const timer = setTimeout(() => revokeBlobUrl(blobUrl), MAX_BLOB_LIFETIME_MS);
      activeBlobUrls.set(blobUrl, timer);

      return { ok: true, blobUrl, mimeType, ext };
    } catch (err) {
      const statusCode = Number(err?.statusCode || 0);
      return {
        ok: false,
        error: err?.message || "Offscreen prepare failed",
        statusCode: statusCode || undefined,
        blocked: statusCode === 451 || statusCode === 403
      };
    } finally {
      releaseKeepAlive();
    }
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || msg.target !== "offscreen") return false;

    if (msg.action === "ping") {
      sendResponse({ ok: true });
      return false;
    }

    if (msg.action === "prepareBlob") {
      handlePrepareBlob(msg).then(sendResponse);
      return true;
    }

    if (msg.action === "revokeBlob") {
      revokeBlobUrl(msg.blobUrl);
      sendResponse({ ok: true });
      return false;
    }

    return false;
  });
})();
