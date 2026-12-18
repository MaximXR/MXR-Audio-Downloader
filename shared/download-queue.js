(function (root) {
  "use strict";

  const extApi = root.browser || root.chrome;
  const { t } = root.YaMusicI18n;
  const MAX_CONCURRENT_DOWNLOADS = 20;
  const MAX_VISIBLE_TOASTS = 4;

  function sendRuntimeMessage(payload) {
    return new Promise((resolve) => {
      try {
        extApi.runtime.sendMessage(payload, (response) => {
          if (extApi.runtime?.lastError) {
            resolve({ ok: false, error: extApi.runtime.lastError.message });
            return;
          }
          resolve(response || { ok: false, error: "Empty response" });
        });
      } catch (err) {
        resolve({ ok: false, error: err?.message || "Runtime message failed" });
      }
    });
  }

  function cleanText(el) {
    return el?.textContent ? el.textContent.replace(/\s+/g, " ").trim() : "";
  }

  function joinTexts(elements, separator = ", ") {
    return Array.from(elements || [])
      .map(cleanText)
      .filter(Boolean)
      .join(separator);
  }

  function formatTrackLabel(meta) {
    const artist = String(meta?.artist || "").trim();
    const title = String(meta?.title || "").trim();
    if (artist && title) return `${artist} — ${title}`;
    if (title) return title;
    if (artist) return artist;
    return meta?.trackId ? t("trackNumberLabel", meta.trackId) : t("trackFallbackLabel");
  }

  function formatFailureReason(result) {
    if (!result) return t("errDownloadFailed");
    if (result.blocked || result.statusCode === 451) {
      return result.reasonKey ? t(result.reasonKey) : (result.reason || t("errBlockedCopyright"));
    }
    if (result.statusCode === 403 || result.statusCode === 404 || result.statusCode === 410) {
      return t("errTrackUnavailableHttp", result.statusCode);
    }
    return (result.errorKey ? t(result.errorKey) : result.error) || t("errDownloadGeneric");
  }

  class ToastNotifier {
    static #getHostDocument() {
      try {
        if (root.window?.top?.document?.body) return root.window.top.document;
      } catch {
        // Cross-origin frame fallback.
      }
      return root.document || null;
    }

    static #ensureContainer(doc) {
      if (!doc?.createElement || !doc.body) return null;
      let container = doc.getElementById("_yamusic_toast_root");
      if (!container) {
        container = doc.createElement("div");
        container.id = "_yamusic_toast_root";
        container.setAttribute("role", "status");
        container.setAttribute("aria-live", "polite");
        doc.body.appendChild(container);
      }
      return container;
    }

    static show({ title, detail = "", variant = "warning", durationMs = 6500 }) {
      const doc = ToastNotifier.#getHostDocument();
      const container = ToastNotifier.#ensureContainer(doc);
      if (!container) return null;

      while (container.children.length >= MAX_VISIBLE_TOASTS) {
        container.firstElementChild?.remove();
      }

      const toast = doc.createElement("div");
      toast.classList.add("_yamusic_toast", `_yamusic_toast--${variant}`);

      const icon = doc.createElement("span");
      icon.classList.add("_yamusic_toast_icon");
      icon.textContent = variant === "error" ? "❌" : variant === "success" ? "✅" : "⚠️";

      const content = doc.createElement("div");
      content.classList.add("_yamusic_toast_body");

      const titleEl = doc.createElement("div");
      titleEl.classList.add("_yamusic_toast_title");
      titleEl.textContent = title;
      content.appendChild(titleEl);

      if (detail) {
        const detailEl = doc.createElement("div");
        detailEl.classList.add("_yamusic_toast_detail");
        detailEl.textContent = detail;
        content.appendChild(detailEl);
      }

      const closeBtn = doc.createElement("button");
      closeBtn.type = "button";
      closeBtn.classList.add("_yamusic_toast_close");
      closeBtn.setAttribute("aria-label", t("toastCloseAria"));
      closeBtn.textContent = "×";

      let timer = null;
      const dismiss = () => {
        if (timer) clearTimeout(timer);
        toast.remove();
      };

      const scheduleDismiss = () => {
        if (durationMs > 0) {
          timer = setTimeout(dismiss, durationMs);
        }
      };

      closeBtn.addEventListener("click", dismiss);
      toast.addEventListener("mouseenter", () => {
        if (timer) clearTimeout(timer);
      });
      toast.addEventListener("mouseleave", scheduleDismiss);

      toast.appendChild(icon);
      toast.appendChild(content);
      toast.appendChild(closeBtn);
      container.appendChild(toast);
      scheduleDismiss();
      return toast;
    }
  }

  function notifyFileDone(detail = {}) {
    let targetDoc = root.document;
    try {
      if (root.window?.top?.document) targetDoc = root.window.top.document;
    } catch {
      targetDoc = root.document;
    }
    targetDoc?.dispatchEvent(new root.CustomEvent("_yamusic_file_done", { detail }));
  }

  class DownloadQueue {
    #activeCount = 0;
    #queue = [];

    enqueue(buttonEl, trackMeta, callbacks = {}) {
      if (!trackMeta?.trackId) return;
      if (buttonEl?.classList.contains("_loading")) return;

      if (trackMeta.isRestricted) {
        const blockedRes = {
          ok: false,
          blocked: true,
          statusCode: 451,
          reasonKey: "errBlockedReason"
        };
        if (!callbacks.silentToast) {
          ToastNotifier.show({
            title: formatTrackLabel(trackMeta),
            detail: formatFailureReason(blockedRes),
            variant: "warning"
          });
        }
        callbacks.onSettled?.(blockedRes, trackMeta);
        notifyFileDone({ ok: false, trackMeta, result: blockedRes });
        return;
      }

      buttonEl?.classList.add("_loading");
      this.#queue.push({ buttonEl, trackMeta, callbacks });
      this.#pump();
    }

    abortPending() {
      const pending = this.#queue.splice(0, this.#queue.length);
      for (const task of pending) {
        task.buttonEl?.classList.remove("_loading");
      }
      return pending.length;
    }

    #pump() {
      while (this.#activeCount < MAX_CONCURRENT_DOWNLOADS && this.#queue.length > 0) {
        const task = this.#queue.shift();
        this.#activeCount += 1;
        this.#runTask(task);
      }
    }

    async #runTask({ buttonEl, trackMeta, callbacks }) {
      let result = null;
      try {
        result = await sendRuntimeMessage({ message: "downloadTrack", track: trackMeta });
      } finally {
        buttonEl?.classList.remove("_loading");
        this.#activeCount = Math.max(0, this.#activeCount - 1);
        this.#pump();
      }

      if (result?.ok && typeof result.downloadId === "number") {
        this.#watchDownloadCompletion(result.downloadId, { trackMeta, result, callbacks });
        return;
      }

      if (!callbacks.silentToast) {
        ToastNotifier.show({
          title: formatTrackLabel(trackMeta),
          detail: formatFailureReason(result),
          variant: result?.blocked || result?.statusCode === 451 ? "warning" : "error"
        });
      }
      callbacks.onSettled?.(result, trackMeta);
      notifyFileDone({ ok: false, trackMeta, result });
    }

    async #watchDownloadCompletion(downloadId, { trackMeta, result, callbacks }) {
      await sendRuntimeMessage({ message: "waitBrowserDownload", downloadId });
      callbacks.onSettled?.(result, trackMeta);
      notifyFileDone({ ok: true, trackMeta, result });
    }
  }

  function observeBodyMutations(callback) {
    const isDead = () => Boolean(extApi && !extApi.runtime);
    if (!root.MutationObserver || !root.document?.body || isDead()) return null;
    let scheduled = false;
    let pendingRoots = new Set();
    let observer = null;
    const schedule = (mutations) => {
      if (isDead()) { observer?.disconnect(); return; }
      let hasDomChange = !Array.isArray(mutations);
      if (Array.isArray(mutations)) {
        for (const m of mutations) {
          if (m.removedNodes?.length) hasDomChange = true;
          if (!m.addedNodes?.length) continue;
          for (const node of m.addedNodes) {
            if (node?.nodeType !== 1) continue;
            hasDomChange = true;
            if (pendingRoots && pendingRoots.size < 64) pendingRoots.add(node);
            else pendingRoots = null;
          }
        }
      } else {
        pendingRoots = null;
      }
      if (!hasDomChange || scheduled) return;
      scheduled = true;
      const run = () => {
        if (isDead()) { observer?.disconnect(); return; }
        const roots = pendingRoots;
        pendingRoots = new Set();
        scheduled = false;
        callback(roots);
      };
      if (typeof root.requestAnimationFrame === "function") root.requestAnimationFrame(run);
      else setTimeout(run, 16);
    };
    observer = new root.MutationObserver(schedule);
    observer.observe(root.document.body, { childList: true, subtree: true });
    return observer;
  }

  function scanElements(selector, onElement, roots = null) {
    if (!roots) {
      for (const el of root.document.querySelectorAll(selector)) onElement(el);
      return;
    }
    for (const node of roots) {
      if (!node?.isConnected) continue;
      if (node.matches?.(selector)) onElement(node);
      const nested = node.querySelectorAll?.(selector);
      if (nested) for (const el of nested) onElement(el);
    }
  }

  function showBatchSummary(totalCount, failedEntries) {
    if (!Array.isArray(failedEntries) || failedEntries.length === 0) return;
    const succeeded = Math.max(0, totalCount - failedEntries.length);
    const preview = failedEntries
      .slice(0, 3)
      .map((item) => item.label)
      .join(", ");
    const detailList = failedEntries.length > 3 ? t("batchSummaryMore", preview, failedEntries.length - 3) : preview;
    ToastNotifier.show({
      title: t("batchSummaryTitle", succeeded, totalCount, failedEntries.length),
      detail: t("batchSummaryDetail", detailList),
      variant: "warning",
      durationMs: 9000
    });
  }

  const api = {
    MAX_CONCURRENT_DOWNLOADS,
    sendRuntimeMessage,
    observeBodyMutations,
    scanElements,
    cleanText,
    joinTexts,
    formatTrackLabel,
    formatFailureReason,
    showBatchSummary,
    ToastNotifier,
    DownloadQueue
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  } else {
    root.YaMusicDownloadQueue = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : self);
