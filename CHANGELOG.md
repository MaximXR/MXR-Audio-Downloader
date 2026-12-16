# История изменений / Changelog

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
