(() => {
  "use strict";

  const extApi = globalThis.browser || globalThis.chrome;
  const { parseSubfolderInput } = globalThis.YaMusicFilename;

  const FOLDER_ERROR_HINTS = {
    absolute: "Полный путь (E:\\..., :\\..., \\\\...) Chrome блокирует по безопасности. Укажите подпапку внутри «Загрузок» (например: Music или \\Music), а диск задаётся в chrome://settings/downloads.",
    traversal: "Нельзя использовать «..» для выхода за пределы папки загрузок Chrome.",
    invalid_chars: "Запрещённые символы (< > : \" | ? * @ # $ и др.) или двойной слеш — используйте обычное имя подпапки.",
    reserved: "Запрещённое системное имя папки (CON, NUL, . и т. п.)."
  };

  const FIELD_MAP = {
    coverSize: "cover",
    audioFormat: "format",
    bitrateQuality: "quality",
    tags: "tags",
    position: "position",
    albumFolder: "albumFolder",
    userFolder: "folder"
  };

  class OptionsController {
    #folderEl = document.getElementById("folder");
    #folderNameEl = document.getElementById("folderName");
    #folderHintEl = document.getElementById("folderHint");
    #qualityBlockEl = document.getElementById("qualityBlock");
    #defaultHint = this.#folderHintEl?.textContent || "";

    constructor() {
      extApi.storage.local.get("path", (res) => {
        if (res.path === undefined) extApi.storage.local.set({ folder: false, path: "" }, () => this.#loadValues());
        else this.#loadValues();
      });
      this.#bindEvents();
    }

    #loadValues() {
      extApi.storage.local.get([...Object.values(FIELD_MAP), "path"], (res) => {
        if (res.format === undefined) res.format = "mp3";
        for (const [domId, key] of Object.entries(FIELD_MAP)) {
          const el = document.getElementById(domId);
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
        this.#folderHintEl.textContent = FOLDER_ERROR_HINTS[parsed.reason] || this.#defaultHint;
      }
      return parsed;
    }

    #updateVisibility(state) {
      this.#folderEl?.classList.toggle("is-hidden", !state.folder);
      this.#qualityBlockEl?.classList.toggle("is-hidden", state.format === "flac");
    }

    #bindEvents() {
      for (const [domId, key] of Object.entries(FIELD_MAP)) {
        const el = document.getElementById(domId);
        if (!el) continue;
        el.addEventListener("change", () => {
          const val = el.type === "checkbox" ? el.checked : el.value;
          extApi.storage.local.set({ [key]: val }, () => {
            extApi.storage.local.get(Object.values(FIELD_MAP), (state) => this.#updateVisibility(state));
          });
        });
      }

      this.#folderNameEl?.addEventListener("input", () => {
        const parsed = this.#syncFolderFeedback(this.#folderNameEl.value);
        if (parsed.valid) extApi.storage.local.set({ path: parsed.path });
      });
    }
  }

  document.addEventListener("DOMContentLoaded", () => new OptionsController());
})();
