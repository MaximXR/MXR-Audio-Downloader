# AGENTS.md — MXR Audio Downloader

> **Self-Maintenance:** Keep this file `<= 140` lines (`State, Not History`). Update `Directory Tree`, `Zero-Shot Locator`, or `Verification` in the same session whenever modules, message routes, or invariants change.

## 1. Tech Stack

| Layer | Runtime / Entry | Role |
| :--- | :--- | :--- |
| Manifest & SW | `manifest.json`, `sw.js` | MV3 entrypoint (`importScripts` shared + background), toolbar popup settings |
| Background | `background/bg.js` | `PROVIDER_RESOLVERS` (`yandex`, `mailru`), `onDeterminingFilename`, storage defaults |
| Offscreen | `offscreen/offscreen.html`, `offscreen/offscreen.js` | Parallel CDN fetch (with HTTP status), tagging, extension-origin `blob:` URLs |
| Content Adapters | `content/content.js`, `content/mailru.js`, `content/content.css` | Yandex Music & Mail.ru DOM extractors + UI controls + toast styles |
| Shared SSOT | `shared/filename.js`, `shared/i18n.js`, `shared/download-queue.js`, `shared/*-api.js`, `shared/audio-tagger.js` | Filename & folder sanitizer, 11-language i18n (`_locales/`), 20-slot queue + toasts, API parsers, tagger |
| Popup Options UI | `options/options.html`, `options/options.css`, `options/options.js` | Compact popup settings + top-right language globe, GitHub & share controls |

## 2. Directory Tree

```text
MXR-Audio-Downloader/
├── AGENTS.md                  # Architecture passport (<= 140 lines)
├── manifest.json              # MV3 manifest (permissions: storage, downloads, offscreen; default_popup)
├── sw.js                      # Service worker bootstrap (importScripts)
├── _locales/                  # 11 official Chrome i18n dictionaries (en default + ru, zh_CN, uk, tr, de, es, fr, pt_BR, ja, pl)
├── build.bat                  # Run tests & build clean POSIX-path ZIP into dist/
├── background/
│   └── bg.js                  # Download orchestrator, PROVIDER_RESOLVERS, onDeterminingFilename
├── offscreen/
│   ├── offscreen.html         # Hidden DOM host for Blob URLs
│   └── offscreen.js           # Parallel fetch + HTTP status errors + YaMusicTagger
├── content/
│   ├── content.js             # Yandex Music DOM extractor & batch UI
│   ├── mailru.js              # Mail.ru Music (.song-item, playlist API, song, player) UI
│   ├── content.css            # Track/batch/Mail.ru controls + out-of-flow toast styles
│   └── tag.js                 # Third-party browserId3Writer UMD bundle
├── shared/
│   ├── filename.js            # SSOT filename, albumFolder & path sanitization
│   ├── i18n.js                # SSOT localization helper (auto chrome.i18n + manual globe override)
│   ├── download-queue.js      # SSOT 20-worker DownloadQueue + ToastNotifier (451/error alerts)
│   ├── yamusic-api.js         # SSOT Yandex HMAC-SHA256 get-file-info signer & metadata merger
│   ├── mailru-api.js          # SSOT Mail.ru playlist/stream URL parser
│   └── audio-tagger.js        # SSOT MP3 ID3 & MP4->FLAC demux/VorbisComment/Picture packager
├── options/
│   ├── options.html           # Toolbar popup settings UI
│   ├── options.css            # Compact no-scroll popup styles
│   └── options.js             # Settings form bindings & folder input filter
└── tests/
    ├── arch_guard.test.mjs    # Mechanical invariants, privacy/permission guards, budgets, CSS orphans, BOM/docs checks
    └── core.test.mjs          # Unit tests for filename, APIs, tagger, queue, toasts, offscreen, bg
```

## 3. Zero-Shot Locator

| Задача | Единственная точка правки (SSOT) | Связанные адаптеры |
| :--- | :--- | :--- |
| Санитизация и шаблон имени файла / подпапок | `shared/filename.js` | `background/bg.js`, `options/options.js` |
| Переводы и переключение языка (11 локалей) | `shared/i18n.js`, `_locales/*/messages.json` | `manifest.json`, `options/*`, `content/*`, `shared/download-queue.js`, `background/bg.js` |
| 20-поточная очередь и тост-уведомления (451/ошибки) | `shared/download-queue.js` | `content/content.js`, `content/mailru.js`, `content/content.css` |
| Подпись `get-file-info`, парсинг `/tracks`, обложки | `shared/yamusic-api.js` | `background/bg.js`, `content/content.js` |
| API плейлистов и извлечение `k2`-ссылок Mail.ru | `shared/mailru-api.js` | `background/bg.js`, `content/mailru.js` |
| ID3-теги (MP3) и MP4→FLAC демультиплексор + Vorbis | `shared/audio-tagger.js` | `offscreen/offscreen.js`, `background/bg.js` |
| Оркестрация загрузки и `PROVIDER_RESOLVERS` | `background/bg.js` (`onDeterminingFilename`) | `offscreen/offscreen.js`, `sw.js` |
| Компактный popup настроек | `options/options.html`, `options/options.css` | `options/options.js`, `manifest.json` |

## 4. Hard Invariants & Fail-Safe

1. **SSOT Filename & No Random Names:** Имена файлов и подпапок (`albumFolder`, `path`) формируются ТОЛЬКО через `YaMusicFilename.buildDownloadFilename` / `buildFallbackFilename`. Запрещены случайные числовые имена (`Math.random()`) и сырой fallback на UUID.
2. **Extension-Origin Blobs + `onDeterminingFilename`:** `Blob` и `URL.createObjectURL` создаются в `offscreen/offscreen.js` (при отсутствии `chrome.offscreen` — `data:` fallback в `background/bg.js`), а `background/bg.js` принудительно закрепляет имя в `chrome.downloads.onDeterminingFilename`.
3. **20-Thread Queue & Error Visibility:** `DownloadQueue` (`MAX_CONCURRENT_DOWNLOADS = 20`) освобождает слот в `finally`, всегда шлёт `_yamusic_file_done` и показывает тост при блокировке (`HTTP 451` / `IsRestricted`) или ошибке.
4. **Minimal Permissions & No Trackers:** Нет сторонней телеметрии, удалённых конфигов, `<all_urls>`, `tabs`, `scripting`, `alarms`, `declarativeNetRequest`, `management` или `yandexmusic.pro` / `configanalytics.icu`; настройки открываются в `action.default_popup`.
5. **Provider Isolation & Batch Boundaries:** Провайдеры подключаются через `PROVIDER_RESOLVERS` в `background/bg.js`; пакетные кнопки исключают плеер и чужие блоки (`.l-music__player`, `._yamusic_save_next_player`).
6. **Fail-Safe & Portability:** `0` файлов с UTF-8 BOM; в `.md` внутри репозитория запрещены `file://` и абсолютные пути с диском; при конфликте контрактов MV3 / лимитов `arch_guard` — `STOP` и согласование с пользователем.

## 5. Verification (DoD)

| Контур | Обязательная команда проверки |
| :--- | :--- |
| Синтаксис всех модулей + Unit-тесты + Arch-Guard | `node --test tests/arch_guard.test.mjs tests/core.test.mjs` |
| Полная сборка релиза в `dist/` | `.\build.bat` |
| Проверка синтаксиса JS (при точечной правке) | `node --check <file>` |
