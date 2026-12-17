(() => {
  "use strict";

  const extApi = globalThis.browser || globalThis.chrome;
  const { parseSubfolderInput } = globalThis.YaMusicFilename;
  const { t, initClient } = globalThis.YaMusicI18n;
  const byId = (id) => document.getElementById(id);

  const FOLDER_ERROR_HINT_KEYS = {
    absolute: "folderErrAbsolute", traversal: "folderErrTraversal",
    invalid_chars: "folderErrInvalidChars", reserved: "folderErrReserved"
  };
  const FIELD_MAP = {
    langSelect: "lang", coverSize: "cover", audioFormat: "format", bitrateQuality: "quality",
    tags: "tags", position: "position", albumFolder: "albumFolder", userFolder: "folder"
  };

  class OptionsController {
    #folderEl = byId("folder");
    #folderNameEl = byId("folderName");
    #folderHintEl = byId("folderHint");
    #qualityBlockEl = byId("qualityBlock");
    #copyResetTimer = null;

    constructor() {
      initClient(() => this.#syncFolderFeedback(this.#folderNameEl?.value || ""));
      extApi.storage.local.get("path", (res) => {
        if (res.path === undefined) extApi.storage.local.set({ folder: false, path: "" }, () => this.#loadValues());
        else this.#loadValues();
      });
      this.#bindEvents();
    }

    #loadValues() {
      extApi.storage.local.get([...Object.values(FIELD_MAP), "path"], (raw) => {
        const res = { ...raw, format: raw.format || "mp3", lang: raw.lang || "auto" };
        for (const [domId, key] of Object.entries(FIELD_MAP)) {
          const el = byId(domId);
          if (!el) continue;
          if (el.type === "checkbox") el.checked = Boolean(res[key]);
          else el.value = res[key] || el.value;
        }
        if (res.path !== undefined && this.#folderNameEl) this.#folderNameEl.value = res.path;
        this.#syncFolderFeedback(res.path || "");
        this.#updateVisibility(res);
      });
    }

    #syncFolderFeedback(rawValue) {
      const parsed = parseSubfolderInput(rawValue);
      this.#folderNameEl?.classList.toggle("is-invalid", !parsed.valid);
      if (this.#folderHintEl) {
        this.#folderHintEl.classList.toggle("is-error", !parsed.valid);
        this.#folderHintEl.textContent = t(FOLDER_ERROR_HINT_KEYS[parsed.reason] || "folderHintDefault");
      }
      return parsed;
    }

    #updateVisibility(state) {
      this.#folderEl?.classList.toggle("is-hidden", !state.folder);
      this.#qualityBlockEl?.classList.toggle("is-hidden", state.format === "flac");
    }

    async #copyRepoLink() {
      const btn = byId("copyRepoBtn"), label = byId("copyRepoLabel"), url = byId("repoLink")?.href || "";
      if (!url || !btn || !label) return;
      try { await navigator.clipboard.writeText(url); } catch { return; }
      btn.classList.toggle("is-copied", true);
      label.textContent = t("copiedBtn");
      clearTimeout(this.#copyResetTimer);
      this.#copyResetTimer = setTimeout(() => {
        btn.classList.toggle("is-copied", false);
        label.textContent = t("shareBtn");
      }, 2000);
    }

    #bindEvents() {
      for (const [domId, key] of Object.entries(FIELD_MAP)) {
        const el = byId(domId);
        el?.addEventListener("change", () => extApi.storage.local.set(
          { [key]: el.type === "checkbox" ? el.checked : el.value },
          () => extApi.storage.local.get(Object.values(FIELD_MAP), (state) => this.#updateVisibility(state))
        ));
      }
      this.#folderNameEl?.addEventListener("input", () => {
        const parsed = this.#syncFolderFeedback(this.#folderNameEl.value);
        if (parsed.valid) extApi.storage.local.set({ path: parsed.path });
      });
      byId("copyRepoBtn")?.addEventListener("click", () => this.#copyRepoLink());
    }
  }

  document.addEventListener("DOMContentLoaded", () => new OptionsController());
})();
