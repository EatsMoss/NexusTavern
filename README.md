Основной проверяемый режим — Windows ПК. Адаптивный мобильный UI есть; физическая приёмка телефона/LAN/туннеля остаётся отдельной проверкой владельца.


# NexusTavern

Application version: **0.7.0-beta**. Supported runtime: **Node.js 24.24.0+ within 24.x**.

Windows launchers (`start.bat`, `start-dev.bat`) automatically prefer an installed supported Node.js with its matching npm, checking PATH, nvm-windows, fnm, Volta and standard Windows installation locations. This changes PATH only for the launcher and its child processes; it does not switch your system-wide runtime or download Node.js. For a custom location, set `NEXUSTAVERN_NODE_PATH` to the installation directory or its `node.exe`. If no supported version is found, the launcher warns and falls back to an available Node.js/npm installation.

Windows-лаунчеры автоматически выбирают установленный Node.js **24.24.0+ в ветке 24.x** вместе с его npm, не меняя глобальную версию Node.js. Проверяются PATH, nvm-windows, fnm, Volta и стандартные каталоги установки. Для нестандартного пути задайте `NEXUSTAVERN_NODE_PATH` — каталог установки или путь к `node.exe`. Если подходящей версии нет, запуск продолжится на доступной версии с предупреждением; ничего автоматически не скачивается.

[Написать плагин](./tools/plugin-sdk/README.md)

**Modern Material You (M3) AI Roleplay Workspace — 100% Compatible with SillyTavern User Data**

[English](#english) · [Русский](#русский)

---

## English

**NexusTavern** is a clean, modular standalone application for narrative AI roleplay built from the ground up with **React 19 + Vite** and a lightweight **Node.js (Express)** core. Originally inspired by the *BookboundUI* aesthetic, it replaces legacy monolithic DOM code with a fast, atomic **Material Design 3** workspace while maintaining **100% backward compatibility** with SillyTavern's `data/default-user` formats.

### Key Features
- **100% SillyTavern Data Compatibility** — Reads and writes Character Cards Spec v2 & v3 (`.png` `chara`/`ccv3` chunks & `.json`), `.jsonl` chat histories with swipes & branches, user personas, World Info / Lorebooks, Regex scripts, and completion presets.
- **Virtualized Chat & Timeline Graph** — Tail-first pagination, smooth streaming, collapsible Chain-of-Thought (`<think>`), inline Live-Markdown editor, and an interactive visual branching tree.
- **Prompt & Context Engineering** — Visual Prompt Manager with nested XML groups, **Regex Studio** with live debugger & ReDoS guard, **Message Recap** context compressor, **Refusal Catcher** with automatic fallback routing, and Anthropic/Claude prompt caching.
- **Dynamic Material You Theming** — Automatic Dark & Light palette engine, perceptual color extraction from character portraits (`Auto Portrait`), 8-slot RP typography colors, built-in 2:3 portrait cropper, and mobile-first bottom sheets.
- **Local & Paired Remote Access** — Server-only `secrets.json`, optional LAN/tunnel transport and QR pairing; JSON/SSE E2EE and media limitations are described below.

### Tech Stack
- **Client**: JavaScript (ESNext), React 19, Vite 6, Atomic M3 UI-Kit (`src/ui/`)
- **Server**: Node.js, Express 5, atomic filesystem persistence, built-in `node:test` suite

### Web Fetch and Native Search

Expand the composer's generation toggles and click **Web** to cycle **Off → Native → Web Fetch → Off**. The entire toggle group collapses together on desktop and mobile.

- **Off** does not add web tools. **Native** keeps provider-hosted search on supported routes. **Web Fetch** lets a function-calling model read known public HTTP(S) URLs through the local server; it is not a search engine. Supply a URL when possible. Native search is excluded in Web Fetch mode, including hosted-search settings in custom request bodies.
- No extra API keys, browser runtime or fetch endpoint setup are needed. Internet access and model/route function-calling support are required. Fetch permission does not enable ComfyUI or plugin tools.
- Reading status, errors and clickable sources appear inside the reasoning block, even without model thoughts. UI statuses are English. After generation, the heading is **Reasoning finished.** or **Reasoning and source reading finished.** Stop cancels ongoing reading.
- Each generation allows up to **4 reads** and **64 KiB of web context**, shared across fallback attempts. A page returns up to **12,000 text characters** and **20 links**; truncation is indicated. Following a link requires another explicit tool call. These limits do not guarantee a complete transcript.
- Page content and source actions are temporary: no Web Notes, lorebook updates or saved source journal are created, and source actions are not restored after reload. The final answer and any links written into it persist as ordinary chat text.
- Sites receive requests from the server PC's network; the selected LLM provider receives extracted text. The fetch itself has no service fee, but model continuations consume tokens and may cost money. Private/local URLs, authenticated pages and unsafe redirects are blocked. JavaScript-only sites, CAPTCHA, paywalls, PDF and multimedia are unsupported; failures are reported rather than treated as successful reads.
- Legacy presets keep `enable_web_search: true → Native` and `false → Off`. New presets use `web_search_mode: off | native | custom` (`custom` is Web Fetch); an explicit invalid mode resolves to Off.

### Quick Start

Requires **[Node.js 24 LTS](https://nodejs.org/)**, **24.24.0 or newer within 24.x** (`.nvmrc`), with npm 11.19.1 or newer. This is the supported runtime for both development and production; other release lines, including the previously observed Node.js 25, are not declared supported. **Git is not required.**

**One-Line Install & Launch — Windows (PowerShell, no Git needed):**
```powershell
curl.exe -fsSL https://github.com/EatsMoss/NexusTavern/archive/refs/heads/main.tar.gz -o nt.tgz; mkdir NexusTavern -Force | Out-Null; tar.exe -xzf nt.tgz --strip-components=1 -C NexusTavern; Remove-Item nt.tgz; cd NexusTavern; .\start.bat
```

**One-Line Install & Launch — Windows (CMD, no Git needed):**
```bat
curl.exe -fsSL https://github.com/EatsMoss/NexusTavern/archive/refs/heads/main.tar.gz -o nt.tgz && (if not exist NexusTavern mkdir NexusTavern) && tar.exe -xzf nt.tgz --strip-components=1 -C NexusTavern && del nt.tgz && cd NexusTavern && start.bat
```

**One-Line Install & Launch — Linux / macOS (no Git needed):**
```bash
mkdir -p NexusTavern && curl -fsSL https://github.com/EatsMoss/NexusTavern/archive/refs/heads/main.tar.gz | tar -xz --strip-components=1 -C NexusTavern && cd NexusTavern && npm install && npm run build && npm start
```

> **Next launches on Windows:** double-click **`start.bat`**. It installs missing dependencies and builds missing/revision-outdated `dist/` before starting `http://localhost:8088` (browser opening respects settings). After local source changes or a replacement archive, explicitly run `npm run build`; no universal startup-time guarantee is made. Stop the existing app first: the launcher may terminate the process listening on its configured port.

**Alternative (with Git, supports `git pull` updates):**
```bash
git clone https://github.com/EatsMoss/NexusTavern.git && cd NexusTavern
# Windows: run start.bat
# Linux / macOS: npm install && npm run build && npm start
```

### Local Development & Phone Access

- **PC development:** `npm run dev` or `start-dev.bat`. Vite listens only on `127.0.0.1:5173`; preview is also loopback-only. API and media proxies remain available.
- Development checks server source contents once per second and restarts only when file contents change (including additions/deletions), not on timestamp-only filesystem notifications. Real server edits still briefly interrupt API requests; for uninterrupted normal use, prefer `npm run build` followed by `npm start`. If unexpected restarts persist, the `[dev-server] Source content changed:` log identifies the files actually changed.
- **Trusted LAN development (explicit opt-in):** `npm run dev:lan` or `start-dev.bat --lan`. Vite listens on all IPv4 interfaces, with host checking enabled. Use the PC's private IP address. For a hostname you control, set `__VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS` to that exact hostname; never use `allowedHosts: true` or expose Vite through an internet tunnel. Private files under `data/` cannot be downloaded directly through Vite.
- **Phone / normal use:** run `npm run build` followed by `npm start` (or use `start.bat`), then open **QR & Pairing** on the host PC. The standalone server serves `dist/` on port 8088 and requires pairing for LAN clients. Internet access is separately enabled using the tunnel controls and targets the standalone server, not Vite. HTTP LAN is for a trusted network and does not guarantee encrypted payloads.
- Default development no longer advertises LAN Vite links. To use the standalone phone client alongside local development, build `dist/` first. Real phone connectivity still depends on the router and Windows firewall and must be checked on the device.

### Remote Payload Protection — Current Boundaries

- Localhost JSON/SSE work without pairing. Plain HTTP LAN JSON/SSE use the paired bearer token, **not E2EE**, when Web Crypto is unavailable. Use a private IP literal (IPv4 or private/link-local IPv6); HTTP custom hostnames and public addresses are not eligible for this fallback.
- Other remote JSON/SSE require HTTPS, the master pairing key and Web Crypto. Encryption failures stop the request; successful plaintext responses/events are rejected. Encrypted HTTP errors are decrypted before reporting their status. Protected standalone requests are authorized before JSON parsing; paired E2EE clients also receive encrypted parser and decryption errors. Pre-auth/origin/proxy plaintext errors expose only the HTTP status, not untrusted error text. Re-pair after rotating the host key.
- JSON request bodies, including JSON-based base64 uploads, can be encrypted by these helpers. Multipart, binary and non-JSON bodies are rejected when E2EE is active; they are not silently sent as plaintext.
- Media/thumbnail/download URLs use bearer-token authorization, **not application-layer E2EE**. The helper adds the token only to same-origin `/api` or `/user-data` URLs. Treat authorized URLs as secrets: do not share them. The token is still visible to the tunnel intermediary for these channels.
- The application HTML, standalone responses (including media/errors), Vite dev and preview use `no-referrer`. JSON/SSE and attachment fetches also set it explicitly; sanitized message links/images cannot weaken it. Ordinary structured logs mask pairing/auth fields, labelled credentials and secret URL parameters before terminal, console stream or clipboard output. Unhandled HTTP errors no longer use Express's raw terminal dump.
- **QR & Pairing** and the system network settings keep compact pairing and tunnel controls, without persistent protection warnings. The boundaries are documented here; removing notices does not disable authorization, encryption, request rejection, log masking or referrer protection. Transport status is not proof of browser E2EE.
- These controls do not hide the destination URL from its recipient, the bearer token from a media/tunnel intermediary, or arbitrary private chat text in prompt/output logs. Do not publish logs or authorized URLs. The remaining server channel/error matrix, wider browser security checks and real phone/tunnel acceptance are still pending H1.3 work.
- This does not protect against a compromised host PC, modified client JavaScript or the AI provider receiving the prompt.

### Quality Checks

```bash
npm run lint   # ESLint + architectural layer boundaries
npm test       # Each node:test child uses its own temporary data directory
npm run build
# Optional browser checks (development only):
npx playwright install chromium
npm run test:browser
```

Tests can run from the working project: the bootstrap and direct `node --test` imports select private process-specific storage before server services load. Inherited `NEXUSTAVERN_DATA_DIR` is ignored in test children; external network and tunnel launches are blocked (loopback fixtures and mocks remain available).

For the nonstandard case where a VPN changes Windows routes and Chromium reports
`net::ERR_NETWORK_CHANGED` while loading local fixture modules, opt in with
`$env:BOOKBOUND_BROWSER_FIXTURE_TRANSPORT='1'; npm.cmd run test:browser` (PowerShell).
This test-only transport fulfills main-frame loopback JS/CSS through Playwright's
request context. Existing mocks and aborts still take precedence; API calls,
plugin iframe traffic, navigation and remote resources are not intercepted by
this transport. It adds no retries, timeout increases, CORS headers or browser
security exceptions. Default runs and production remain unchanged. Remove the
variable afterwards with `Remove-Item Env:BOOKBOUND_BROWSER_FIXTURE_TRANSPORT`.

The Quality workflow runs `npm ci`, lint, isolated Node tests, build and Chromium checks on Windows and Ubuntu for push/PR. Playwright is a development-only dependency for actual editor recovery, composer keyboard/draft, safe HTML/scroll and chat-switch scenarios; it is not needed to launch the application. `test:browser` fixtures do not launch the backend or use the owner's library; optional `profile:browser` runs the production server only on synthetic data. Screenshots, video and traces are disabled. Ubuntu CI is an additional compatibility check, not physical phone, macOS, LAN or tunnel acceptance.

Historical H3/H4 runs are recorded in the improvement plan; they are not current guarantees. The current H5 verification and same-condition measurements are recorded in [PERFORMANCE.md](./wip_development_plans/PERFORMANCE.md). Hosted CI/Ubuntu/macOS and physical phone/LAN/tunnel acceptance remain unverified.

### Workspace Architecture (H4)

Chat and character workspaces compose explicit scenario hooks over one session-state
owner. The server's `cardStore` remains a stable facade over shared storage, index,
settings and persona owners. Native formats, caches and H2 file locks are retained.
Pure prompt/card/picker/timeline models live in `src/core`, not JSX components.
See [workspace and storage contracts](./wip_development_plans/WORKSPACE_CONTRACTS.md) for ownership,
admission, dirty-draft and API contracts. `npm test` includes model, service-ownership
and transitive import-graph checks; browser checks execute the real workspace hooks
against synthetic HTTP fixtures. No database, global workspace store, TypeScript
migration or new architecture dependency is required.

H4's delivery evidence is historical. H5 keeps those contracts and uses measured
production chunk boundaries and a single-pass validated JSONL reader; it does not
replace filesystem storage or add background profiling. See [the improvement plan](./wip_development_plans/IMPROVEMENT_PLAN.md).

### Measured Performance (H5)

`npm run profile:build`, `npm run profile:backend` and `npm run profile:browser` are
opt-in development tools; browser profiling needs the existing Playwright Chromium
installation and built `dist/`. Backend/browser tools create synthetic temporary
libraries, never read or mutate the owner library, and do not call AI providers or
tunnels. Reports default to ignored `test-results/`. See [tool instructions](./tools/workspace-benchmark/README.md)
and [measurements/limitations](./wip_development_plans/PERFORMANCE.md). Cold caches do not mean a flushed
OS cache, mobile emulation is not a phone, and results do not promise FPS or watts.

### Errors, Recovery and Shutdown

- `server/app.js` exports `createApp()` without listening, opening a browser/tunnel, initializing pairing or migrating storage. `server/index.js` exports explicit `startServer()` and starts only when invoked as the entry point.
- HTTP failures use `{ ok: false, code, error, line? }` with JSON content type (400/401/403/404/409/413/415/500/503/504). Storage corruption retains `STORED_DATA_INVALID` and sanitized line diagnostics; internal exceptions stay in the masked host console. SSE keeps `type: 'error'`, a code/message and its sequence cursor, followed by terminal completion. Expired resume is an error, not a successful partial reply.
- Ordinary JSON requests default to a 120-second deadline. Generation and live SSE do not use that short deadline; JSON uploads keep the 50 MiB wire/decoded limit, with existing smaller domain limits. A timed-out mutation might finish: inspect its state before retrying; cancellation is not rollback.
- Independent workspace boundaries can retry a failed area without reloading the page. Parent controllers remain mounted; plain text fields are recovered in memory in the tab. Password/file inputs are not copied; unsaved rich formatting and file selections are not guaranteed. Cached lazy chunks cannot always recover without a later manual reload, but the app no longer reloads automatically and discards drafts.
- Ctrl+C/SIGTERM stops new requests, cancels generation/ComfyUI recovery, drains current atomic writes/import work, and closes streams, workers, timers and owned tunnel/directory-picker children. The shutdown deadline is 10 seconds; exceeding it is reported as forced closure, not graceful success. Windows task termination, console-window closure, power loss and SIGKILL are not graceful-shutdown guarantees. The one-writer and backup limitations still apply.

### Storage Reliability

- `NEXUSTAVERN_DATA_DIR` selects the user directory; absolute paths are recommended. Relative paths resolve against the project root, not the current shell directory. The default remains `data/default-user`.
- One server process serializes full read–modify–write operations per resource. Do not run another server, SillyTavern or an external editor against the same files concurrently. Multiple-file operations are recoverable, not filesystem-wide transactions.
- Invalid existing JSON/JSONL is not replaced with defaults. Storage routes return `409`, `STORED_DATA_INVALID`, and a JSONL line number when available, without including the damaged text. A missing file can still be initialized. Explicit recovery validates replacement data and saves the damaged original first; there is no automatic repair of the owner library.
- Prompt compilation stops on damaged chat history or active lorebooks instead of silently generating without them. Generation reports storage diagnostics in its SSE error event and terminates the stream. Character/group deletion validates selected chat histories and completes mandatory backups before deleting any selected file.
- Atomic replacement retries transient Windows contention; persistent `EPERM`, `EACCES`, `EBUSY` or disk failures leave the original intact and fail the operation. There is no truncating direct-write fallback.
- Safety copies are verified before mutation. Ordinary saves may throttle copies to one per resource per 60 seconds; deletes, destructive changes, recovery and migrations force them. Retention is 10 copies per resource; failed rotation can leave extra copies rather than discard the newest valid backup. Copies beside the library do not replace an external disk backup.

> Detailed architecture, directory layout, and data specifications are documented in **[PROJECT.md](./PROJECT.md)**.

Classic macro parsing and history models live in `src/core/macros/`; their behavior and compatibility limits are covered by the macro tests in `tests/`.

---

## Русский

**NexusTavern** — самостоятельное модульное приложение для текстового ролевого отыгрыша (RP) с ИИ на чистом стеке **React 19 + Vite** и лёгком **Node.js (Express)** ядре. Приложение сочетает атомарную дизайн-систему **Material Design 3 (Material You)** и высокую производительность со **100% обратной совместимостью** пользовательских данных SillyTavern (`data/default-user`).

### Ключевые возможности
- **100% совместимость с данными SillyTavern** — прямая работа с карточками персонажей Spec v2 / v3 (`.png` чанки `chara`/`ccv3` и `.json`), файлами чатов `.jsonl` (свайпы, таймлайны, рассуждения), персонами, лорбуками (World Info), Regex-скриптами и пресетами промптов.
- **Быстрый чат и граф таймлайнов** — Tail-First подгрузка истории, плавный стриминг, сворачиваемые блоки `Chain of Thought`, Live-Markdown редактор и интерактивное дерево ветвлений чата.
- **Инструменты промптинга и контекста** — визуальный Prompt Manager с вложенными группами, **Regex Studio** с живым отладчиком, авто-сжатие контекста **Message Recap**, перехватчик отказов **Refusal Catcher** с резервной маршрутизацией и кэширование промптов.
- **Динамическая кастомизация Material You** — авто-генерация тёмных и светлых палитр, извлечение цветов из портрета персонажа (`Auto Portrait`), 8 слотов РП-типографики, встроенный 2:3 кроппер аватарок и полная адаптация под смартфоны.
- **Безопасный локальный и мобильный доступ** — изолированное хранилище ключей `secrets.json` на сервере (ротация ключей и телеметрия), доступ по локальной сети (LAN) и опциональный E2EE SSH-туннель (`AES-256-GCM`) по QR-коду.

### Web Fetch и Native Search

Раскройте группу generation toggles в сендформе и нажимайте **Web**: **Off → Native → Web Fetch → Off**. Вся группа сворачивается вместе и на ПК, и в compact UI.

- **Native** сохраняет поиск провайдера на поддерживаемых маршрутах. **Web Fetch** даёт модели с function calling чтение известных публичных HTTP(S) URL через сервер приложения, а не поисковик. Лучше указывать ссылку явно. Native search в этом режиме исключён, в том числе из custom body.
- Не нужны дополнительные API-ключи, настройка fetch endpoint или браузерный runtime. Нужны интернет и поддержка function tools моделью/маршрутом. Fetch не включает разрешения ComfyUI и плагинов.
- Статус чтения, ошибки и ссылки на источники показываются внутри reasoning-блока, даже без мыслей модели. Системные UI-статусы на английском; итоговый заголовок — **Reasoning finished.** или **Reasoning and source reading finished.** Stop отменяет чтение.
- Лимит генерации, включая fallback: **4 чтения / 64 KiB веб-контекста**; страница — до **12 000 символов / 20 ссылок**, усечение обозначается. Ссылка считается прочитанной только после отдельного вызова инструмента. Полная стенограмма не гарантируется.
- Нет Web Notes, пополнения лорбуков или сохраняемого журнала источников. Веб-контекст временный; actions не восстанавливаются после reload. Итоговый ответ и записанные моделью ссылки сохраняются как обычный текст чата.
- Сайты видят запрос с сети ПК, провайдер LLM получает извлечённый текст. Сам fetch не имеет отдельной платы, но продолжения модели расходуют токены и могут оплачиваться. Local/private адреса, authenticated страницы и unsafe redirects запрещены; JS-only, CAPTCHA/paywall, PDF и multimedia не поддерживаются. Ошибки не выдаются за успешное чтение.
- Старые presets: `enable_web_search: true → Native`, `false → Off`. Новое поле — `web_search_mode: off | native | custom`, где `custom` означает Web Fetch; явно некорректный режим разрешается как Off.

### Быстрый запуск

Требуется **[Node.js 24 LTS](https://nodejs.org/)**, **24.24.0 или новее в ветке 24.x** (`.nvmrc`), с npm 11.19.1 или новее. Эта ветка поддерживается для разработки и обычного запуска; другие ветки, включая ранее использованную Node.js 25, не заявлены поддерживаемыми. **Установленный Git не нужен.**

**Установка и запуск одной командой — Windows (PowerShell, без Git):**
```powershell
curl.exe -fsSL https://github.com/EatsMoss/NexusTavern/archive/refs/heads/main.tar.gz -o nt.tgz; mkdir NexusTavern -Force | Out-Null; tar.exe -xzf nt.tgz --strip-components=1 -C NexusTavern; Remove-Item nt.tgz; cd NexusTavern; .\start.bat
```

**Установка и запуск одной командой — Windows (CMD / командная строка, без Git):**
```bat
curl.exe -fsSL https://github.com/EatsMoss/NexusTavern/archive/refs/heads/main.tar.gz -o nt.tgz && (if not exist NexusTavern mkdir NexusTavern) && tar.exe -xzf nt.tgz --strip-components=1 -C NexusTavern && del nt.tgz && cd NexusTavern && start.bat
```

**Установка и запуск одной командой — Linux / macOS (без Git):**
```bash
mkdir -p NexusTavern && curl -fsSL https://github.com/EatsMoss/NexusTavern/archive/refs/heads/main.tar.gz | tar -xz --strip-components=1 -C NexusTavern && cd NexusTavern && npm install && npm run build && npm start
```

> **Последующие запуски на Windows:** открывайте **`start.bat`**. Он установит отсутствующие зависимости и соберёт отсутствующий/устаревший по Git revision `dist/`, затем запустит `http://localhost:8088` (открытие браузера учитывает настройки). После локальных правок или замены архива явно выполните `npm run build`. Время старта не гарантируется; сначала остановите прежнее приложение — launcher может завершить процесс, занимающий настроенный порт.

**Альтернативный вариант (через Git, с поддержкой обновлений через `git pull`):**
```bash
git clone https://github.com/EatsMoss/NexusTavern.git && cd NexusTavern
# Windows: запустите start.bat
# Linux / macOS: npm install && npm run build && npm start
```

### Разработка и доступ с телефона

- **Разработка на ПК:** `npm run dev` или `start-dev.bat`. Vite и preview по умолчанию слушают только loopback; прокси API и медиа сохраняются.
- **Разработка в доверенной LAN:** явно запустите `npm run dev:lan` или `start-dev.bat --lan`. Используйте частный IP ПК. Дополнительное собственное имя хоста разрешается через `__VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS`; безусловный `allowedHosts: true` запрещён. Не направляйте внешний туннель на Vite. Прямая загрузка файлов `data/` через Vite закрыта.
- **Телефон и обычная работа:** `npm run build`, затем `npm start`, либо `start.bat`. Откройте **QR & Pairing** на ПК: standalone-сервер выдаёт `dist/` на порту 8088, LAN-клиенту требуется сопряжение. Интернет-туннель включается отдельно и направляется на standalone-сервер. HTTP LAN допустим только в доверенной сети и не гарантирует шифрование содержимого.
- Обычный dev-режим больше не предлагает LAN-ссылки Vite. Чтобы открыть standalone-клиент телефона параллельно локальной разработке, сначала соберите `dist/`. Доступ с реального телефона зависит также от роутера и брандмауэра Windows и требует отдельной проверки.

### Защита удалённых данных — текущие границы

- На localhost JSON/SSE работают без сопряжения. В HTTP LAN при отсутствии Web Crypto используется секретный токен сопряжения, **без E2EE**. Используйте частный IP-адрес (IPv4 или private/link-local IPv6); для HTTP с собственным именем хоста или публичным адресом такой fallback запрещён.
- Остальные удалённые JSON/SSE требуют HTTPS, основного ключа сопряжения и Web Crypto. Ошибка шифрования останавливает отправку; успешный ответ/событие открытым текстом отклоняется. Зашифрованная HTTP-ошибка сначала расшифровывается. Незашифрованные ошибки авторизации/parser/proxy показывают только HTTP-статус, без недоверенного текста. После смены ключа на ПК требуется повторное сопряжение.
- JSON-тела, включая загрузки base64 внутри JSON, поддерживают шифрование этих клиентов. Multipart, бинарные и не-JSON тела при активном E2EE отклоняются, а не отправляются молча открытым текстом.
- Медиа, миниатюры и скачивания по URL защищены токеном доступа, **не прикладным E2EE**. Функция добавляет токен только к `/api` или `/user-data` того же origin. Такие URL секретны: не передавайте их другим людям. Для этих каналов токен остаётся видимым посреднику туннеля.
- HTML приложения, standalone-ответы (включая медиа/ошибки), Vite dev и preview используют `no-referrer`. JSON/SSE и fetch вложений также задают его явно; ссылки/изображения в очищенном HTML сообщений не могут ослабить политику. Обычные структурированные логи маскируют поля pairing/auth, явно подписанные секреты и секретные URL-параметры до терминала, console stream и копирования. Необработанные HTTP-ошибки больше не используют сырой terminal dump Express.
- Это не скрывает адрес назначения от получателя, bearer-токен медиа от посредника туннеля или произвольный приватный текст чатов в prompt/output-логах. Не публикуйте логи и авторизованные URL. Остальные каналы/ошибки, предупреждения UI, более широкая браузерная проверка безопасности и реальная приёмка телефона/туннеля остаются открытыми в H1.3.
- Это не защищает от скомпрометированного ПК, изменённого клиентского JavaScript и AI-провайдера, получающего промпт.

> **Тесты и данные:** полный `npm test` и прямой `node --test` используют отдельные временные каталоги каждого процесса, игнорируя унаследованный путь владельца. `NEXUSTAVERN_DATA_DIR` настраивает каталог обычного сервера; по умолчанию сохраняется `data/default-user`. Ошибки повреждённых JSON/JSONL возвращаются как `409`, без автоматического ремонта. Проверки H2 и ограничения одного писателя описаны выше и в плане.

> Подробное описание архитектуры, структуры директорий и стандартов разработки находится в **[PROJECT.md](./PROJECT.md)**.

### H5: измерения и текущая приёмка

Версия приложения, package/lockfile, API status и splash согласованы: **0.7.0-beta**.
Замеры до/после и текущие проверки — [PERFORMANCE.md](./wip_development_plans/PERFORMANCE.md), команды —
[tools/workspace-benchmark/README.md](./tools/workspace-benchmark/README.md). Профилирование
не запускается вместе с приложением: это отдельные dev-команды на синтетических
данных с результатами в игнорируемом `test-results/`. Закрытые редакторы сохраняют
lazy-загрузку; JSONL проверяется и разбирается за один проход, без изменения формата,
диагностики `409` и ограничения одного писателя. Физический телефон/LAN/туннель,
hosted CI, Ubuntu/macOS, внешний вид, FPS и энергопотребление не подтверждаются
эмуляцией или историческими checkbox. Владелец подтвердил работающие сценарии ПК
после H4; H5 требует новой ручной приёмки после передачи.

