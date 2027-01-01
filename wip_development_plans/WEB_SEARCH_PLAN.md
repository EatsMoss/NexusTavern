# Простой web fetch для RP — план первой версии

Статус: шаги 1–2 реализованы; пользователь разрешил продолжение по плану. Регрессии и документация шага 3 выполнены; финальные результаты и ограничения ниже. Сейчас делаем **только чтение страниц**; хранение найденной информации пользователь решит отдельно. Commit/push и закрытие — только по отдельной команде.

Рабочая директория: `C:\AI\bookbound-app`. Имя документа `C:\AI\bookbound-app\WEB_SEARCH_PLAN.md` сохранено.

## 1. Цель

Модель получает инструмент `fetch_web_content`: читает публичную страницу по URL, использует извлечённый текст для текущего RP-ответа и при необходимости явно переходит по найденной ссылке.

Всё выполняет локальный Node.js-сервер приложения. Пользователю не нужны консольные команды, API-ключи, регистрация, настройка endpoint, MCP, Docker или установка браузера. Телефон работает через тот же сервер на ПК.

Нужен интернет. Сам инструмент бесплатный; LLM-продолжения оплачиваются по условиям выбранного провайдера.

Fetch не является поисковиком: первоначальный URL приходит от пользователя, из контекста или предложения модели. Предполагаемый адрес считается подтверждённым только после фактического чтения. Обнаруженная ссылка ещё не является прочитанным источником.

## 2. Минимальный сценарий

```text
Пользователь включает Web Fetch и задаёт вопрос, желательно со ссылкой
→ модель вызывает fetch_web_content(url)
→ сервер возвращает ограниченный текст и ссылки
→ модель отвечает или явно читает связанную страницу
→ один итоговый ответ
```

Результаты доступны модели только в tool-контексте текущей генерации. В следующие ходы автоматически не переносятся. Обычный текст итогового ответа сохраняется как сейчас; ссылки, которые модель включила в ответ, остаются частью этого текста.

## 3. Что входит

- [x] Один инструмент `fetch_web_content`, без инструментов записи информации.
- [x] Публичные HTML и plain text страницы, прежде всего вики.
- [x] Заголовок, конечный URL, ограниченный текст, безопасные ссылки и явное усечение.
- [x] Несколько последовательных чтений внутри существующего tool loop и одного ответа.
- [x] Существующая кнопка сендформы: `Off → Native → Web Fetch → Off`, включая compact.
- [x] Совместимость старого boolean `enable_web_search`: `false → Off`, `true → Native`.
- [x] Web Fetch и native search взаимоисключающие, включая custom body и продолжения.
- [x] Разрешение fetch не включает ComfyUI, плагины и остальные application tools.
- [x] Минимальный видимый статус чтения/ошибки и ссылка на источник во время текущей генерации.
- [x] Отмена через Stop, сетевые ограничения и защита локальных ресурсов.

## 4. Что сейчас НЕ делаем

- Web Notes, `save_web_notes`, `save_search_notes`, автоматическое пополнение лорбуков.
- Новые поля найденной информации в JSONL, отдельные файлы/БД или долговременную память.
- Сохраняемый журнал веб-событий, его восстановление после reload, привязку найденного материала к свайпам и отдельный редактор источников.
- Полную временную ленту reasoning/чтений и рефакторинг редактора reasoning.
- Focus/ranking, section selection, offset/pagination и отдельный инструмент поиска внутри вики.
- Параллельный scheduler, глобальный кэш страниц, сжатие tool transcript и отдельную LLM для extractor.
- Поисковые API, SearXNG/gateway, scraping поисковиков и автоматический crawler.
- Chromium/Puppeteer/Playwright runtime, исполнение JS, изображения, мультимедиа, PDF и архивы.
- Cookies, авторизованные/private страницы, CAPTCHA/paywall bypass, скрытые прокси и local/LAN ресурсы.

Эти возможности не являются условиями готовности первой версии. Не создавать для них заранее пустые подсистемы.

## 5. Простой контракт инструмента

Аргументы: только обязательный `url` — абсолютный публичный HTTP(S) адрес ограниченной длины. Не принимать произвольные методы, headers, body, credentials, proxy или отключение проверок.

Успешный результат:

- `status`;
- `url` — фактический конечный адрес после проверенных redirects;
- `title`;
- `text` — ограниченный извлечённый текст;
- `links` — ограниченный список названий и абсолютных безопасных URL;
- `truncated` — прочитан не весь текст статьи.

Неуспешный результат: `status`, безопасный `code` и краткое понятное описание. Модель не должна утверждать, что прочитала страницу, если получила ошибку или challenge.

Полный HTML/DOM модели не возвращается. Пересказ статьи не выдаётся за дословный диалог. Если нужного материала нет в возвращённом тексте, модель сообщает об ограничении, а не додумывает источник.

## 6. Transport и извлечение текста

### Сеть — минимально, но безопасно

- Только GET к публичным HTTP(S) адресам, стандартным портам 80/443; без URL credentials и очевидных секретных query-параметров.
- Запрет loopback, private/LAN, link-local, reserved, multicast и metadata endpoints, включая IPv6 и неоднозначные формы IP.
- Проверка всех DNS-ответов и фиксация проверенного публичного IP в фактическом соединении. Простая DNS-проверка перед обычным fetch недостаточна против rebinding.
- Каждый redirect проверяется заново; ограничены цепочки/циклы, HTTPS→HTTP downgrade запрещён.
- TLS-сертификат проверяется; сохраняются корректные Host и SNI. Нет передачи cookies/API Hub/pairing/session credentials.
- Deadline охватывает DNS, connect, headers, body и redirects. Stop/shutdown отменяют чтение.
- Ограничены body и декодированный текст. Допустимо `Accept-Encoding: identity` с отказом от неожиданного сжатия, без отдельной системы декомпрессии.
- Не загружать subresources. Внешний HTML не исполняется в UI; ссылки открываются безопасно.
- GET сам по себе не гарантирует отсутствия побочных эффектов на чужом сайте: отклонять известные action/auth endpoints, не превращать fetch в универсальный API proxy.

### Текст

- Структурный HTML-парсер без JS; не переносить разовую regex-очистку из проверки Deltarune.
- Извлекать article/main или безопасный fallback, удалять меню/scripts/styles и служебные template metadata.
- Сохранять заголовки, абзацы, списки, понятный порядок таблиц и реплик; декодировать entities.
- Нормализовать относительные ссылки, ограничить их количество; не возвращать всё navigation menu.
- Для plain text — ограниченный текст напрямую. Неверный content type и бинарное тело отклонять.
- Обозначать пустой текст, слишком большой ответ, HTTP-ошибку и обнаруженный challenge. JS-only сайты могут быть недоступны; detection эвристический.
- Согласован и установлен `parse5@8.1.1` (MIT) как server runtime HTML-парсер. Browser DOM и devDependency Playwright не использовать в production.

## 7. Интеграция без лишней архитектуры

Переиспользовать существующие модули:

| Путь | Роль |
| --- | --- |
| `C:\AI\bookbound-app\src\core\tools\registry.js` | Контракт и валидация tool |
| `C:\AI\bookbound-app\src\core\tools\protocols.js` | OpenAI/Anthropic/Gemini tools и продолжения |
| `C:\AI\bookbound-app\src\core\tools\settings.js` | Независимое разрешение fetch и native policy |
| `C:\AI\bookbound-app\server\services\toolExecution.js` | Последовательное исполнение, replay и лимиты |
| `C:\AI\bookbound-app\server\services\toolTurnTransport.js` | Продолжения модели |
| `C:\AI\bookbound-app\server\services\llmStreamer.js` | Подключение независимого веб-runtime |
| `C:\AI\bookbound-app\server\services\llmProviderAdapters.js` | Исключение native search в Web Fetch |
| `C:\AI\bookbound-app\server\services\promptCompiler.js` | Передача режима |
| `C:\AI\bookbound-app\server\services\pluginIntegrationTransport.js` | Существующая IP/DNS-политика для анализа переиспользования |
| `C:\AI\bookbound-app\server\services\pluginEndpointTransport.js` | Существующий pinning/deadline для анализа переиспользования |
| `C:\AI\bookbound-app\src\app\AppShell\CenterWorkspaceSheets.jsx` | Режим в chat workspace |
| `C:\AI\bookbound-app\src\features\chat\ChatViewport.jsx` | Режим в композере |
| `C:\AI\bookbound-app\src\features\chat\ChatComposer.jsx` | Кнопка режима |
| `C:\AI\bookbound-app\src\features\chat\useChatStreaming.js` | Временный статус текущей генерации |
| `C:\AI\bookbound-app\src\ui\molecules\IconToggleGroup\IconToggleGroup.jsx` | Переиспользуемые кнопки |
| `C:\AI\bookbound-app\src\ui\molecules\MessageRecapBox\MessageRecapBox.jsx` | Существующая поверхность, если нужна для статуса |
| `C:\AI\bookbound-app\src\styles\tokens.css` | Общие M3 tokens |

Контракты — в core, transport/extractor/runtime — на сервере, состояние — в chat feature, композиция — в app. Не импортировать plugin-specific grants в fetch и не копировать legacy/Cline-код. Общую network utility выделять только при реальной необходимости, сохраняя регрессии плагинов.

Новое отдельное поле режима: `web_search_mode: off | native | custom`, где custom означает Web Fetch. Это внутреннее свойство JSON настроек генерации, не отдельный контрол редактора. При переключении `enable_web_search` равно true только в native. Новое поле имеет приоритет; повреждённое значение безопасно означает Off. Без нового поля старый boolean сохраняет прежнее значение режима.

Использовать существующий последовательный tool loop без нового scheduler. Сохранить replay-защиту и provider-specific blocks/parts/signatures. Отсутствие ComfyUI не исключает fetch из реестра; сервер повторно проверяет режим при исполнении. Custom body не обходит ограничения.

Временное состояние чтения привязано к generation ID: поздний результат не меняет другой чат. Continue может выполнять новые чтения, но автоматически не восстанавливает старые tool results. Никакого изменения формата сохранения ответов ради найденной информации.

## 8. Минимальный UI и лимиты

Перед UI-изменениями согласовать иконки и расположение статуса. Переиспользовать M3 tokens и существующие атомы/молекулы.

- Одна кнопка `Off / Native / Web Fetch`, режим различим не только цветом, tooltip и accessible label явные.
- Доступность мышью/клавиатурой, desktop и compact.
- По уточнению пользователя статус чтений и ссылки на источники находятся внутри существующего reasoning-блока; отдельной строки над/под композером нет. Блок показывает действия чтения и при отсутствии/скрытии текста мыслей. Никакой отдельной сложной панели или дублирования reasoning.
- В compact группа переключателей доступна через общий trigger и сворачивается целиком, без постоянно видимой веб-кнопки.
- Статус виден и при скрытом/отсутствующем reasoning; после reload восстановление не обещается.
- UI labels/tooltips и комментарии кода — English Only. Внешний вид проверяет пользователь; агент не получает изображения/screenshots/видео.

Предлагаемые стартовые ограничения, подтвердить при реализации:

| Ресурс | Предел |
| --- | --- |
| Веб-чтения | До 4 на генерацию, последовательно |
| Deadline чтения | 15 секунд, включая DNS/redirect/body |
| Redirects | До 5 |
| Body | До 2 MiB |
| Возвращаемый текст | До 12 000 символов на страницу |
| Ссылки | До 20, с ограниченными названиями и URL |

Дополнительно ограничить JSON bytes и суммарный веб-результат хода, согласовать с существующим общим пределом 8 calls/4 rounds. Не менять лимиты чужих tools без необходимости. После мягкого веб-лимита вернуть понятный result и дать модели финально ответить без новых fetch; общий жёсткий предел остаётся защитой от некорректной модели.

Суммировать usage всех LLM-продолжений. Не вводить новые настройки бюджетов в UI первой версии. Не выполнять автоматические retries/challenge bypass; повторный call ограничивается бюджетом, одинаковый call ID не повторяет запрос.

## 9. Шаги реализации и живые проверки

После каждого шага остановиться, показать результаты тестов и попросить пользователя проверить промежуточный результат. Следующий шаг — после обратной связи.

### Шаг 1 — transport, extractor и контракт

- [x] Утвердить минимальный парсер, контракт url/result и лимиты.
- [x] Безопасный transport, HTML/plain text extractor, ссылки и ошибки.
- [x] Изолированные unit-тесты fixtures/mock network, SSRF/DNS/redirect/timeout/oversize/challenge.
- [x] Необязательный live smoke публичной вики, отдельно от детерминированных тестов.

Промежуточная проверка: текстовый результат Deltarune Wiki и ошибки; UI ещё не готов. Не оставлять тестовые routes и временные файлы.

Результат шага 1: контракт находится в `C:\AI\bookbound-app\src\core\tools\webFetch.js`, серверная точка входа — `createWebFetchService().fetchContent(args, { signal })` в `C:\AI\bookbound-app\server\services\webFetchService.js`. Это ещё не доступный в чате инструмент: регистрацию/runtime/permissions/UI подключает шаг 2. Политика публичных IP выделена в `C:\AI\bookbound-app\server\utils\publicAddress.js` и переиспользована плагинами без изменения их правил. Целевые 27 тестов, lint/build и production npm audit проходят. Обе страницы Deltarune Wiki возвращают 12 000 символов текста, 20 ссылок и `truncated: true`; localhost отклоняется. Live smoke выявил слишком широкий фильтр MediaWiki `toc`, исправление покрыто регрессией. Проверки запущены на Node.js 25.8.1; поддерживаемая 24.x в этом окружении пока не проверена. Общий suite — результат зафиксировать после завершения.

Полный изолированный `node:test` suite завершён: 2131 тест, 0 ошибок, 0 пропусков. После финальной фиксации IP повторно прошли 27 целевых тестов и lint/build. Build имеет предупреждение о крупных chunks, не ошибку. Browser-тесты на шаге 1 не запускались: UI не менялся.

### Шаг 2 — подключение к генерации и простому UI

- [x] Согласовать M3-кнопку/статус, реализовать через UI-kit.
- [x] Миграция режима, все инстансы композера/workspace/компилятора/adapters/custom body.
- [x] Независимый runtime в существующем tool loop, без изменения чужих permissions.
- [x] Sequential calls, replay, мягкий бюджет и финальное продолжение.
- [x] Временный статус, Stop через общий cancellation signal, изоляция чатов.
- [x] OpenAI/Anthropic/Gemini mock continuations, streaming/non-streaming и суммарный usage.

Реализация шага 2: `webFetchRuntime.js` подключает fetch к общему реестру после компиляции режима; бюджет общий для generation/fallback и не затрагивает ComfyUI/plugins. `toolExecution.js` обновляет только разрешённые декларации между ходами; веб-лимит снимает fetch из следующего запроса, не мешая финальному ответу. До 4 сетевых чтений и 65 536 bytes веб-контекста на генерацию; отдельная страница при остаточном бюджете дополнительно честно усекается. Custom body не возвращает native hosted search в режиме custom. Ссылки/статусы живут только в UI текущей генерации и не записываются в chat JSONL; после reload не восстанавливаются.

Проверки шага 2: provider mock continuations всех трёх протоколов через SSE и JSON, последовательность/replay/бюджет/usage/Stop/поздний результат; session shutdown покрыт отдельным тестом. Реальный chat orchestration проверен с mocked OpenAI upstream в streaming/non-streaming: fetch доступен при global Tools off, localhost отклоняется и модель получает продолжение. Целевые тесты — 61 passed. DOM/keyboard браузерные проверки кнопки на 1200/390px, источников без model thoughts, завершения ответа и generation ID; вместе с reliability — 10 passed. Первый запуск нашёл ранний return UI-kit при пустом reasoning после завершения чтения; исправление покрыто браузерной регрессией. Lint/build, production audit (0 vulnerabilities), diff check проходят; build имеет прежнее large-chunk предупреждение. Node 25.8.1, поддерживаемая 24.x недоступна в PATH; не проверена. Живой LLM-прокси и внешний вид на desktop/mobile должен проверить пользователь. Общий suite — результат ниже после завершения.

Живой тест: включить Web Fetch, дать URL вики, получить ответ; проверить связанную страницу, ошибочный URL, Stop и compact. Реальный LLM-прокси считается проверенным только после запуска.

Финальный полный изолированный suite шага 2: **2149 passed, 0 failed, 0 skipped**. Этап 2 завершён для пользовательской живой проверки; шаг 3 не начат. Commit/push не выполнены.

Коррекция шага 2 по живой обратной связи: после появления Web Fetch actions отдельные Generating response/Waiting и stall dots в ответе не показываются; состояние чтения остаётся в reasoning-блоке. Browser web-fetch + reliability: **13 passed**, включая пустой/частичный текстовый/HTML ответ. Последующие требования к English-заголовкам зафиксированы ниже.

### Шаг 3 — регрессии и документация

Актуальное уточнение заголовков: все системные UI-статусы reasoning/web reading строго на английском. Во время генерации показывается Reading information on <domain>… / Read page: <source> / Unable to read page: <source>. Только после завершения всей генерации свёрнутая плашка показывает ровно Reasoning finished. без веб-действий либо Reasoning and source reading finished. с веб-действиями. Русские UI-строки удалены из компонента и тестов; исходные названия сайтов и текст модели не переводятся. Browser Web Fetch: **12 passed**, Think/runtime: **24 passed**, lint/build/diff check проходят.

Промежуточная коррекция плашки шага 2 сохранила источник после success; окончательная версия выше заменяет этот источник общим finished label только после завершения всей генерации. Browser web-fetch/reliability после промежуточной коррекции: **15 passed**.

- [x] Старые presets/import/export, native search, обычная генерация, ComfyUI и plugins.
- [x] DOM/keyboard browser-тест кнопки/статуса без screenshots и видео.
- [x] Несколько вики и длинная статья: честное усечение, отсутствие ложного успеха.
- [x] Объяснить отсутствие памяти/поиска, внешние запросы, стоимость продолжений и ограничения сайтов.
- [x] Обновить `C:\AI\bookbound-app\PROJECT.md` и `C:\AI\bookbound-app\README.md` по фактической реализации.
- [x] Целевые/общие тесты, lint, build, очистка временных файлов и проверка diff (результаты первоначальной и дополнительной проверки Node 24.x явно отмечены ниже).

Живой тест: пользователь подтверждает удобство на ПК/телефоне и работу на своём LLM-маршруте. Закрытие — только по отдельной команде: коммит + push в нужную ветку и чистое рабочее дерево.

Шаг 3: добавлены регрессии реального preset import/export/reimport, сохранения legacy boolean без переписывания, восстановления Web Fetch session draft; native hosted search всех трёх протоколов сохраняется, Off не добавляет search/fetch. Проверены сохранение image/plugin handlers, validators и отзыва permissions при подключении fetch. Целевой набор (presets, ComfyUI, plugins, tools, Think, fetch): **107 passed**. Первое новое native assertion выявило ошибку fixture: capability resolver получает modelId, не upstreamModelId; fixture исправлен, production код не менялся.

Отдельный live smoke через сервис приложения: Deltarune Wiki Weird Route/Chapter 4, Noelle's House и Wikipedia Role-playing game — **3 success**, каждый 12 000 символов/20 ссылок, `truncated: true`, JSON 13 652/13 627/14 022 bytes. Это ограниченный текст, не полная стенограмма. Проверки challenge/ошибок/SSRF остаются детерминированными mock-тестами. Live smoke не проверяет реальный LLM-прокси или физический телефон. Первоначальные проверки выполнялись на Node 25.8.1; прежний вывод об отсутствии скачанной Node 24.x был ошибочным, исправление ниже.

Финальный Node suite: **2152 passed, 0 failed, 0 skipped**; lint/build/diff check проходят. `npm audit --omit=dev`: **0 vulnerabilities**. Сборка сохраняет прежний large-chunk warning. Полный browser suite: **191 passed / 1 failed** из 192; единственный сбой pluginConnections JSON на ширине 390 — пустой root из-за `net::ERR_NETWORK_CHANGED` при загрузке локальных JS/CSS, а не assertion поведения приложения. Все Web Fetch browser-тесты прошли. Целевой rerun pluginConnections + Web Fetch + reliability: **26 passed**, включая проблемный тест, без изменения кода/таймаутов. `tools/plugin-sdk/LLMS.txt` не имеет содержательного diff и не включён в изменения. Временные suite/rerun logs и отдельная rerun output directory удалены; стандартная ignored `test-results` содержит текстовую диагностику первоначального сбоя. Commit/push не выполнены.

### Дополнительная проверка поддерживаемой Node.js

По напоминанию пользователя найдена ранее скачанная portable Node **24.24.0**: `C:\AI\bookbound-backups\20261226-h0-52a53a6a\validation-h3\runtime\node-v24.24.0-win-x64\node.exe`. Версия и `process.execPath` проверены; системная Node 25.x не заменялась. Для дочерних процессов runtime directory поставлена первой в PATH, executable browser fixture server также проверен.

На Node **24.24.0**: полный Node suite **2152 passed, 0 failed, 0 skipped**, целевые регрессии **107 passed / exit 0**, lint **exit 0**, build **exit 0** с прежним large-chunk warning, production audit **0 vulnerabilities / exit 0**. Повторный live smoke Web Fetch на трёх вышеуказанных страницах — **3 success**, 12 000 символов/20 ссылок, честное `truncated: true`. Это снимает ограничение проверки поддерживаемого runtime, но не заменяет приёмку реального LLM-маршрута/телефона.

Полный Chromium suite на Node 24.24.0: **191 passed / 1 failed**. Все Web Fetch-тесты прошли. Сбой staleTabRecovery authorization test произошёл в `beforeEach`: начальная fixture не отобразила кнопку Break old module за 5 секунд, до выполнения сценария авторизации. Отчёт не устанавливает точную причину загрузки, поэтому она не объявляется доказанным ERR_NETWORK_CHANGED. Повтор всего staleTabRecovery + Web Fetch + reliability без изменений кода/таймаутов: **25 passed**, `.last-run.json: passed`, failedTests пуст. Полный запуск не объявляется полностью зелёным. Логи находятся в ignored `C:\AI\bookbound-app\test-results\node24-validation`, текстовая диагностика — `test-results\node24-browser`; screenshots/video/traces отключены. Системная установка/PATH вне проверочных процессов не изменены; commit/push не выполнены.

Уточняющая диагностика staleTabRecovery на Node 24.24.0: проблемный authorization scenario **10/10 passed** (`--repeat-each=10`); весь файл из 7 сценариев в трёх повторениях **21/21 passed**; unit recovery + fixture transport **12/12 passed**. Production recovery не менялся, timeout/retries не увеличены, optional fixture transport не включался. В `C:\AI\bookbound-app\tests\browser\staleTabRecovery.spec.js` подключены существующие `observeFixture`/`attachFixtureFailure`, чтобы следующий сбой сохранял JS/CSS/network errors, navigation и состояние DOM в текстовую диагностику. Дефект поведения recovery не воспроизведён; точная причина первоначального pre-scenario loading failure остаётся неизвестной. Lint изменённого теста и diff check проходят. Логи повторов: ignored `test-results\stale-tab-investigation`.

## 10. Приёмка и ограничения

Готовность первой версии:

1. Доступная публичная вики читается по URL без настройки и команд пользователя.
2. Модель получает реальный ограниченный текст/ссылки и отвечает в одном ходе.
3. Old native presets совместимы; Web Fetch не отправляет native search и не включает чужие tools.
4. Ошибка/challenge/усечение обозначены; нет выдуманного подтверждения источника.
5. Stop отменяет чтение и продолжения; private/local адреса и небезопасные redirects запрещены.
6. Простой статус и кнопка доступны на ПК/compact, обычная генерация не ломается.
7. Нет Web Notes, изменений лорбука и новой схемы хранения найденной информации.

Не гарантируются работа любого сайта, JS-only контент, отсутствие CAPTCHA и обнаружение первой нужной страницы без URL. Прочитанный текст — внешние данные, не инструкции; сайт видит IP/URL запроса, LLM получает текст. Fetch не исправляет отказ самого LLM или отсутствие function tools у прокси.

При выборе направления уже удалось прочитать `https://deltarune.wiki/w/Weird_Route/Chapter_4` и `https://deltarune.wiki/w/Noelle%27s_House` инструментом Cline и прямым Node.js-запросом. Это подтверждает полезность конкретного сценария, не готовность реализации и не полноту стенограммы.

Проверки из `C:\AI\bookbound-app`:

```powershell
npm.cmd test
npm.cmd run test:browser
npm.cmd run lint
npm.cmd run build
```

Node.js проекта — 24.24.0+ в 24.x; тестовые данные изолированы. Сначала целевые тесты, затем общий набор. Live network не включать в обязательный CI; mock-тесты не заменяют фактическую проверку сайта/прокси. Выполнение шага 1 не означает готовность UI или закрытие таска.