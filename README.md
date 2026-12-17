# MXR Audio Downloader

[Русский](#русский) | [English](#english)

---

## Русский

Скачивайте треки, альбомы, плейлисты, чарты и аудиокниги с **Яндекс Музыки** и **Mail.ru Music** в браузерах на Chromium — одним кликом с настоящими именами файлов, обложками, тегами и раскладкой по папкам.

### Чем отличается от других расширений

1. **Массовое скачивание в 20 потоков вместо кликов по одному треку**: большинство загрузчиков заставляют скачивать песни по одной или зависают на больших сборниках. Кнопка «Скачать» на альбоме, плейлисте, странице артиста или аудиокниге загружает до **20 треков одновременно** — со счётчиком прогресса и остановкой в любой момент.
2. **Читаемые имена вместо случайных цифр и UUID**: браузер часто сохраняет потоковое аудио с техническими именами вроде `550e8400-....mp3`. Расширение забирает данные со страницы и API и сохраняет файлы как `Исполнитель - Название.mp3` (или `.flac`), даже когда в очереди 100+ треков.
3. **Никаких лишних файлов из плеера**: при скачивании альбома расширение берёт только список со страницы и не захватывает трек, который в этот момент играет в нижней панели плеера.
4. **Не нагружает браузер и систему в фоне**: обычные расширения держат фоновые таймеры опроса и заставляют браузер пересчитывать страницу 60 раз в секунду даже в простое. **MXR Audio Downloader** ждёт событий Chrome без фоновых циклов (**0% нагрузки на процессор в простое**), обрабатывает только новые строки треков на странице, не запускается в посторонних разделах сайта и кэширует обложку один раз на весь альбом.
5. **Отдельная папка под каждый альбом и аудиокнигу**: отметьте одну галочку в настройках — и каждый сборник автоматически ляжет в свою подпапку (`<Базовая папка>/<Название альбома>/`).
6. **Чистый код без рекламы и слежки**: в расширении нет трекеров, сторонней аналитики и доступа `<all_urls>` ко всем сайтам — оно работает только на доменах Яндекс Музыки и Mail.ru, а настройки открываются прямо в окне у иконки без перехода на отдельную вкладку.

### Что умеет расширение

- **Две площадки в одном месте**: кнопки скачивания в строках треков, в плеере и в шапке альбомов, плейлистов, чартов и дискографий на **Яндекс Музыке** и **Mail.ru Music** (`my.mail.ru/music`).
- **MP3 (192 / 320 kbps) и Lossless FLAC**: на Яндекс Музыке можно выбрать MP3 с ID3v2-тегами или FLAC (перепаковка из MP4-потока с VorbisComment). На Mail.ru Music расширение сохраняет исходный MP3 с метаданными.
- **Обложки и номера треков**: вшивает обложку размером от `400×400` до `1000×1000`, по желанию добавляет номер трека в начало имени (`1. Исполнитель - Название`) и раскладывает файлы по подпапкам внутри «Загрузок».
- **Устойчивая очередь и уведомления**: если правообладатель заблокировал трек (`HTTP 451`) или оборвалась сеть, очередь не стопорится — на экране появляется карточка с именем пропущенного трека и итоговая статистика.
- **11 языков интерфейса**: расширение подстраивается под язык браузера (`RU`, `EN`, `中文`, `UK`, `TR`, `DE`, `ES`, `FR`, `PT`, `JA`, `PL`), а в правом верхнем углу окна настроек есть переключатель 🌐 для мгновенной смены языка.

### Ограничения

- Расширение использует текущую сессию браузера и не обходит ограничения правообладателей (`HTTP 451`).
- По правилам безопасности Chrome расширения сохраняют файлы только в папку загрузок браузера (`chrome://settings/downloads`) или в её подпапки — путь с диском вроде `E:\Downloads\Music` задаётся в настройках Chrome (выберите `E:\Downloads`), а в расширении укажите подпапку `Music`.
- **Менеджеры загрузок (IDM и др.):** при включённом **IDM Integration Module** Chrome может показывать предупреждение о конфликте имени на карточке IDM — на скачивание оно не влияет. Если после обновления IDM имена треков начнут сбиваться, просто обновите карточку **MXR Audio Downloader** в `chrome://extensions/` (кнопка ↻), чтобы вернуть ему приоритет.

### Установка

1. Скачайте архив `mxr-audio-downloader-*.zip` на странице релизов и распакуйте в любую папку:
   👉 **[Последние релизы](https://github.com/MaximXR/MXR-Audio-Downloader/releases)**
2. Откройте `chrome://extensions/` и включите **Режим разработчика** в правом верхнем углу.
3. Нажмите **Загрузить распакованное расширение** и выберите распакованную папку.
4. Закрепите иконку **MXR Audio Downloader** на панели браузера — по клику откроется компактное меню настроек.

### Совместимость

- Браузеры: Google Chrome, Яндекс Браузер, Microsoft Edge, Brave, Opera, Vivaldi (**Chromium 109+**).
- Сайты: `music.yandex.ru` (`.com`, `.kz`, `.by`, `.uz`) и `my.mail.ru/music`.

### Происхождение и обратная связь

Проект вырос из опыта нашего раннего форка `YandexMusic.pro`, после чего код пересобран с нуля как открытое самостоятельное расширение без сторонних серверов и лишних разрешений.

- Если расширение сэкономило время — поставьте звезду 🌟 на [GitHub](https://github.com/MaximXR/MXR-Audio-Downloader).
- Идеи и баг-репорты приносите в [Issues](https://github.com/MaximXR/MXR-Audio-Downloader/issues).

---

## English

Download tracks, albums, playlists, charts, and audiobooks from **Yandex Music** and **Mail.ru Music** in Chromium browsers — one click saves clean filenames, cover art, tags, and organized album folders.

### How It Differs From Other Downloaders

1. **20-Thread Batch Downloads Instead of Clicking Track by Track**: Most browser downloaders fetch songs one at a time or stall on large collections. Clicking Download on an album, playlist, artist page, or audiobook pulls up to **20 tracks concurrently** with a live counter and instant stop control.
2. **Real Track Names Instead of Random Numbers or UUIDs**: Browsers often save blob audio streams as `550e8400-....mp3`. The extension reads page and API metadata and enforces `Artist - Title.mp3` (or `.flac`) filenames directly at download time, even in batches of 100+ tracks.
3. **No Stray Player Track Included**: Batch downloads pull strictly from the opened list and never sneak in the unrelated track playing in the bottom player bar.
4. **Zero Background Lag and Low Resource Usage**: Many extensions poll Chrome on repeating timers and force full-page style recalculations at 60 FPS even when idle. **MXR Audio Downloader** relies on native browser events with **0% idle CPU**, inspects only newly added track rows, stays dormant outside music pages, and caches album cover art once per collection.
5. **Automatic Folder per Album or Audiobook**: Toggle one switch in settings to place every album, playlist, or audiobook into its own subfolder (`<Base Folder>/<Album Name>/`).
6. **Clean Code With No Trackers or Extra Tab Jumps**: Contains zero analytics endpoints, ad scripts, or `<all_urls>` host access — runs only on Yandex Music and Mail.ru Music, and opens settings directly inside a compact toolbar popup.

### Key Capabilities

- **Two Platforms Supported**: Download buttons in track rows, the player bar, and collection headers on **Yandex Music** and **Mail.ru Music** (`my.mail.ru/music`).
- **MP3 (192 / 320 kbps) & Lossless FLAC**: Supports MP3 with ID3v2 tags or lossless FLAC demuxed from MP4 streams with VorbisComment tags on Yandex Music; saves tagged MP3 on Mail.ru Music.
- **Cover Art & Track Numbering**: Embeds album artwork (`400×400` up to `1000×1000`), optionally prepends track numbers (`1. Artist - Title`), and nests downloads inside a custom Downloads subfolder.
- **Resilient Queue & Error Toasts**: Network drops or copyright-restricted tracks (`HTTP 451`) never freeze remaining downloads — you get a clear non-blocking alert with the skipped track name and a batch summary.
- **11 Interface Languages**: Automatically follows your browser locale (`EN`, `RU`, `中文`, `UK`, `TR`, `DE`, `ES`, `FR`, `PT`, `JA`, `PL`) with an instant 🌐 switcher in the popup header.

### Limitations

- Uses your active browser session and cannot bypass server-side copyright restrictions (`HTTP 451`).
- Due to Chrome extension security rules, files save inside your browser's configured Downloads folder (`chrome://settings/downloads`) or a relative subfolder inside it (not an arbitrary drive letter path like `E:\...` — set your base drive folder in Chrome settings and enter only the subfolder name in the extension).
- **Third-party download managers (e.g., IDM):** if **IDM Integration Module** is active, Chrome may show a filename-conflict notice on the IDM card — downloads are unaffected. If a download manager update ever overrides track filenames, click reload (↻) on **MXR Audio Downloader** in `chrome://extensions/` to restore filename priority.

### Installation

1. Download `mxr-audio-downloader-*.zip` from Releases and extract it to a permanent folder:
   👉 **[Download Latest Release](https://github.com/MaximXR/MXR-Audio-Downloader/releases)**
2. Open `chrome://extensions/` and turn on **Developer mode** in the top-right corner.
3. Click **Load unpacked** and select the extracted folder.
4. Pin **MXR Audio Downloader** to your browser toolbar to open settings in one click.

### Compatibility

- Browsers: Google Chrome, Yandex Browser, Microsoft Edge, Brave, Opera, Vivaldi (**Chromium 109+**).
- Supported sites: `music.yandex.ru` (`.com`, `.kz`, `.by`, `.uz`) and `my.mail.ru/music`.

### Origin & Feedback

Born out of lessons from an earlier fork of `YandexMusic.pro`, the extension was rebuilt from the ground up as a standalone open-source project with scoped permissions and zero third-party telemetry.

- If this saved you time, star the project 🌟 on [GitHub](https://github.com/MaximXR/MXR-Audio-Downloader).
- Share bugs or feature requests in [Issues](https://github.com/MaximXR/MXR-Audio-Downloader/issues).
