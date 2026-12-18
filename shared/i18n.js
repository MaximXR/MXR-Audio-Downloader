(function (root) {
  "use strict";

  const getExtApi = () => root.browser || root.chrome;
  const SUPPORTED_LANGS = ["auto", "ru", "en", "zh_CN", "uk", "tr", "de", "es", "fr", "pt_BR", "ja", "pl"];
  const VALID_LOCALES = new Set(SUPPORTED_LANGS.filter((code) => code !== "auto"));
  let overrideDict = null;
  let activeLang = "auto";

  function getAssetUrl(relPath, api = getExtApi()) {
    try {
      const url = api?.runtime?.getURL?.(relPath);
      if (url && !url.includes("invalid/")) return url;
      if (api?.runtime?.id) return `chrome-extension://${api.runtime.id}/${relPath}`;
    } catch {}
    return "";
  }

  function formatTemplate(raw, args) {
    let text = String(raw || "");
    for (let i = 0; i < args.length; i++) {
      text = text.replaceAll(`{${i}}`, String(args[i] ?? ""));
    }
    return text;
  }

  function t(key, ...args) {
    if (!key) return "";
    const extApi = getExtApi();
    let template = overrideDict?.[key]?.message;
    if (!template && extApi?.i18n?.getMessage) {
      try { template = extApi.i18n.getMessage(key); } catch { template = ""; }
    }
    return formatTemplate(template || key, args);
  }

  function applyDom(doc = root.document) {
    if (!doc?.querySelectorAll) return;
    for (const el of doc.querySelectorAll("[data-i18n]")) {
      el.textContent = t(el.getAttribute("data-i18n"));
    }
    for (const el of doc.querySelectorAll("[data-i18n-title]")) {
      el.title = t(el.getAttribute("data-i18n-title"));
    }
    for (const el of doc.querySelectorAll("[data-i18n-placeholder]")) {
      el.placeholder = t(el.getAttribute("data-i18n-placeholder"));
    }
    for (const el of doc.querySelectorAll("[data-i18n-aria-label]")) {
      el.setAttribute("aria-label", t(el.getAttribute("data-i18n-aria-label")));
    }
  }

  async function loadOverride(lang) {
    const extApi = getExtApi();
    const cleanLang = VALID_LOCALES.has(lang) ? lang : "auto";
    activeLang = cleanLang;
    if (cleanLang === "auto") {
      overrideDict = null;
      return;
    }
    try {
      if (root.location?.protocol === "chrome-extension:" && typeof fetch === "function") {
        const res = await fetch(extApi.runtime.getURL(`_locales/${cleanLang}/messages.json`));
        overrideDict = res.ok ? await res.json() : null;
      } else if (extApi?.runtime?.sendMessage) {
        const res = await new Promise((resolve) => {
          extApi.runtime.sendMessage({ message: "getLocaleMessages", lang: cleanLang }, (r) => {
            void extApi.runtime?.lastError;
            resolve(r);
          });
        });
        overrideDict = res?.ok && res.dict ? res.dict : null;
      }
    } catch {
      overrideDict = null;
    }
  }

  async function initClient(onChange) {
    const extApi = getExtApi();
    const sync = async (nextLang) => {
      await loadOverride(nextLang);
      applyDom();
      onChange?.(activeLang);
    };

    if (extApi?.storage?.local?.get) {
      await new Promise((resolve) => {
        try {
          extApi.storage.local.get("lang", async (res) => {
            await sync(res?.lang || "auto");
            resolve();
          });
        } catch { resolve(); }
      });
    } else {
      applyDom();
    }

    try {
      extApi?.storage?.onChanged?.addListener((changes, areaName) => {
        if (areaName === "local" && changes?.lang) sync(changes.lang.newValue || "auto");
      });
    } catch {}
  }

  function setOverrideDict(dict, lang = "custom") {
    overrideDict = dict || null;
    activeLang = lang;
  }

  const api = { SUPPORTED_LANGS, VALID_LOCALES, t, applyDom, initClient, setOverrideDict, getAssetUrl };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.YaMusicI18n = api;
})(typeof globalThis !== "undefined" ? globalThis : self);
