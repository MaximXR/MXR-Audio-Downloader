# История изменений / Changelog

## [1.1.2] - 2026-12-18

### Русский
- **Защита от инвалидации контекста расширения (`chrome.runtime === undefined`):** после обновления или перезагрузки расширения на уже открытой вкладке (а также при выгрузке встроенного `iframe`) контент-скрипты больше не падают с `Uncaught TypeError: Cannot read properties of undefined (reading 'id')`. Добавлен единый резолвер `getAssetUrl` в `shared/i18n.js`, автоотключение `MutationObserver` в `shared/download-queue.js` и защитные проверки в `content/content.js` и `content/mailru.js`.
- **Оптимизация сканера заголовков:** в `TrackScanner` добавлено кэширование элемента шапки (`#headerControlsEl.isConnected`), чтобы не выполнять лишний `document.querySelector` при каждой DOM-мутации.
- **Документация:** в `README.md` добавлена памятка по работе с IDM и сторонними менеджерами загрузок.

### English
- **Extension Context Invalidation Guard (`chrome.runtime === undefined`):** reloading or updating the extension with an open tab (or detaching an embedded `iframe`) no longer throws `Uncaught TypeError: Cannot read properties of undefined (reading 'id')`. Added a shared `getAssetUrl` helper in `shared/i18n.js`, automatic `MutationObserver` disconnect in `shared/download-queue.js`, and runtime guards in `content/content.js` and `content/mailru.js`.
- **Header Scanner Optimization:** cached `#headerControlsEl` with `isConnected` in `TrackScanner` to avoid repeated `document.querySelector` scans on every DOM mutation.
- **Documentation:** added a note in `README.md` about IDM and third-party download managers.

## [1.1.1] - 2026-12-17

### Русский
- **Производительность (0% нагрузки в простое):** удалена фоновая CSS-анимация на `body` (`@property` / `60 FPS`), анимация перенесена строго на активную кнопку загрузки `._loading`.
- **Мгновенная реакция на DOM (`rAF` + SSOT):** сканирование треков на Яндекс Музыке и Mail.ru объединено через `requestAnimationFrame` по добавленным узлам (`scanElements` / `observeBodyMutations`) с кэшированием DOM-ссылок плеера и заголовков, а также пропуском лишней инициализации в пакетном iframe и на немузыкальных страницах Mail.ru.
- **Событийная очередь вместо поллинга:** завершение загрузок отслеживается напрямую по `chrome.downloads.onChanged` (`waitBrowserDownload`) без 350 мс циклов опроса; убраны лишние чтения `storage.local.get` при пробуждении Service Worker.
- **Кэш обложек и zero-copy FLAC-парсинг:** добавлен bounded TTL-кэш обложек (`MAX_COVER_CACHE = 32`, `2` минуты) в `offscreen.js` и срезы `subarray()` в `FlacDemuxer`.
- Обновлён `README.md`: добавлен блок преимуществ по нулевой фоновой нагрузке и оптимизации ресурсов.

### English
- **0% Idle CPU Performance:** removed infinite background `body` CSS animation; bounce animation runs strictly on active `_loading` download buttons.
- **Coalesced DOM & Cache Optimization:** unified `requestAnimationFrame` mutation batching over newly added nodes (`scanElements` / `observeBodyMutations`), cached player/header DOM references, skipped batch iframe UI setup on Yandex Music and dormant initialization on non-music Mail.ru pages.
- **Event-Driven Completion & Zero Wakeup I/O:** replaced 350ms `downloads.search` polling loops with native `chrome.downloads.onChanged` push events (`waitBrowserDownload`) and eliminated redundant Service Worker startup `storage.get` calls.
- **Cover Art Cache & Zero-Copy Demuxer:** added bounded 32-entry TTL cover art caching in `offscreen.js` and zero-copy `subarray()` slicing in `FlacDemuxer`.
- Updated `README.md` to highlight zero idle CPU overhead and low browser resource usage.

## [1.1.0] - 2026-12-17

### Русский
- Полная локализация расширения на 11 официальных языков Chrome (`ru`, `en`, `zh_CN`, `uk`, `tr`, `de`, `es`, `fr`, `pt_BR`, `ja`, `pl`) с автоопределением по языку браузера и компактным переключателем 🌐 в правом верхнем углу настроек.
- В шапку окна настроек добавлены кнопки **GitHub** (открыть репозиторий) и **Поделиться** (скопировать ссылку без сдвига интерфейса).
- Устранена ошибка `Unchecked runtime.lastError: Could not establish connection` в `offscreen/offscreen.html` за счёт обработчика `offscreenKeepAlive`.
- Обновлена документация `README.md` (поддержка Яндекс Музыки и Mail.ru Music, отличия и ограничения Chrome).

### English
- Added full 11-language localization (`en`, `ru`, `zh_CN`, `uk`, `tr`, `de`, `es`, `fr`, `pt_BR`, `ja`, `pl`) with automatic browser detection and a compact 🌐 globe switcher in the popup header.
- Added **GitHub** (open repository) and **Share** (Zero-CLS link copy) buttons to the settings popup header.
- Fixed `Unchecked runtime.lastError: Could not establish connection` in `offscreen/offscreen.html` by handling `offscreenKeepAlive` port connections cleanly.
- Updated `README.md` highlighting Yandex Music & Mail.ru Music support, key differentiators, and Chrome folder limitations.

## [1.0.0] - 2026-12-17

### Русский
- Начальный стабильный релиз **MXR Audio Downloader** как самостоятельного Chrome MV3 расширения без сторонних трекеров, скрытых конфигов и лишних разрешений.
- Настройки теперь открываются прямо в компактном popup при клике на иконку на панели браузера (без переключения на отдельную вкладку и вертикальной прокрутки).
- Поддержка скачивания треков, альбомов, плейлистов, чартов и аудиокниг с **Яндекс Музыки** (MP3 192/320 kbps и FLAC с VorbisComment и обложками) и **Mail.ru Music** (`my.mail.ru/music`).
- Сохранение корректных имён файлов и ID3-тегов через offscreen Blob URL и `chrome.downloads.onDeterminingFilename`, до 20 параллельных загрузок, опциональное создание подпапки для каждого альбома/плейлиста и тост-уведомления о заблокированных треках (`HTTP 451` / `IsRestricted`) и ошибках.

### English
- Initial stable release of **MXR Audio Downloader** as a standalone Chrome MV3 extension with no external trackers, remote configs, or unrelated permissions.
- Settings now open directly in a compact toolbar popup when clicking the extension icon (no separate tab switch and no vertical scrollbar).
- Supports downloading tracks, albums, playlists, charts, and audiobooks from **Yandex Music** (MP3 192/320 kbps and FLAC with VorbisComment & cover art) and **Mail.ru Music** (`my.mail.ru/music`).
- Preserves readable filenames and ID3 tags via offscreen Blob URLs and `chrome.downloads.onDeterminingFilename`, runs up to 20 concurrent downloads, optionally creates per-album/playlist subfolders, and displays non-blocking toast notifications for restricted (`HTTP 451` / `IsRestricted`) or failed tracks.
