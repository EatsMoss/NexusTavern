# Bookbound — Smart Lore Retrieval: Актуальное ТЗ и План (Фаза R7)

> **Назначение документа:** Единственный актуальный инженерный контракт по подсистеме лорбуков, гибридного поиска (BM25 + Embeddings + LLM Router) и плана выхода на полное превосходство над SillyTavern. Исторические черновики удалены: агент обязан опираться на **реальный код репозитория** и **данный документ**.

---

## 1. Жёсткие правила для агента-исполнителя (Anti-Paranoia & Anti-Bloat Contract)

1. **ПРОВЕРЯЙ КОД ПЕРЕД ЛЮБЫМ УТВЕРЖДЕНИЕМ:**
   - Запрещено писать «в ST больше возможностей», «это нужно для безопасности» или «добавим лимит на всякий случай», не прочитав фактические файлы проекта. Любое решение опирается строго на реальный код.
2. **СТРОГИЙ ЗАПРЕТ НА ВЫДУМАННЫЕ ЛИМИТЫ И КАПЫ:**
   - Пользователь запускает приложение локально на своём ПК и работает с лорбуками любого объёма (500 000+ токенов, сотни записей, десятки мегабайт текста).
   - **Запрещено** вводить искусственные потолки `MAX_BOOKS`, `MAX_ENTRIES`, `MAX_CHUNKS`, `MAX_FILE_BYTES`, `MAX_QUERY_CHARS`, `slice(0, N)` на пользовательские данные или занижать существующие диапазоны настроек в `src/core/lore/retrievalSettings.js`.
   - **Существующий дефект к устранению:** в `server/services/loreEmbeddingRetrieval.js` зашит `maxBooks = 6`, который молча прерывает (`stop`) и вытесняет 7-ю активную книгу. Активные книги одного запроса и книги с запущенной ручной индексацией никогда не должны вытеснять друг друга.
3. **НУЛЕВОЙ SAFETY- / PRIVACY-СПАМ И НУЛЕВАЯ ЦЕНЗУРА:**
   - Bookbound — локальное single-user приложение для художественного RP любой тематики с собственными ключами владельца в API Hub.
   - **Запрещено** добавлять в UI карточки-дисклеймеры (`Privacy & Cost`, `Provider & Key Guidance`, «данные отправляются провайдеру», «не является гарантией квоты», модалки подтверждения риска, баннеры `Experimental`).
   - **Запрещена** любая фильтрация, маскирование, цензура или пессимизация RP-контента, а также любые модерирующие инструкции в системном промпте LLM Router (для Gemini всегда используется `BLOCK_NONE` из `llmProviderAdapters.js`).
   - **Запрещено** тянуть SSRF-блокировщики локальных адресов на подключения API Hub: пользователь вправе направлять эмбеддинги и роутер на `localhost` / `127.0.0.1` / LAN (`Ollama`, `llama.cpp`, `vLLM`, `KoboldCpp`, `TEI`).
4. **НИКАКИХ «НАСТРОЕК РАДИ НАСТРОЕК» И МЁРТВОГО ГРУЗА ИЗ SILLYTAVERN:**
   - **Строго НЕ реализуем и НЕ выводим в UI:**
     - STScript / Slash-команды управления лором и `automationId` (Quick Replies при активации записи);
     - `minActivations` + `maxDepth` (устаревший костыль ST, растягивающий `scanDepth` назад по чату и втаскивающий протухший контекст; поля допускаются только для молчаливого чтения старых `settings.json`, без исполнения и без UI);
     - 15 захардкоженных списков провайдеров из ST Vectors (все OpenAI-compatible и Gemini эндпоинты уже работают через единый `apiHubStore`);
     - LLM-суммаризацию чанков перед векторизацией (`summarize` из ST Vectors).
5. **ЗАПРЕТ НА «МЁРТВЫЕ» ТУМБЛЕРЫ В UI:**
   - Каждый переключатель и слайдер в UI обязан реально влиять на движок и быть покрыт тестом. Если контрол ничего не делает или вреден — он удаляется из UI.

---

## 2. Текущая кодовая база и архитектурные инварианты (Что уже работает и нельзя ломать)

### 2.1. Реализованный фундамент
- **Классическое ядро World Info (`src/core/worlds/`):** `worldInfoModel.js`, `worldInfoEntryCodec.js`, `worldInfoSerializer.js`, `worldInfoMatchers.js`, `worldInfoEngine.js` — первичный и вторичный матчинг (`AND ANY / AND ALL / NOT ANY / NOT ALL`), Unicode/кириллический `matchWholeWords`, `/regex/flags`, `sticky / cooldown / delay`, `inclusion groups` (`groupWeight`, `groupOverride`), рекурсия (`excludeRecursion`, `preventRecursion`, `delayUntilRecursion`), `probability`, `characterFilter`, `triggers`, `@Depth` с ролями, `Outlet`, lossless round-trip неизвестных полей ST через `rawExtra`.
- **Ядро Smart Lore Retrieval (`src/core/lore/`):**
  - `chunker.js` (нарезка на пассажи с `respectStructuralBreaks`), `tokenizer.js` + `aliases.js` (RU/EN морфология и алиасы), `bm25.js` (локальный BM25).
  - `activation.js` (ворота авторской логики: `disabled`, `constant`, `probability < 100`, `delayUntilRecursion`, `characterFilter/triggers`, многословные phrase-ключи).
  - `embeddings.js` (`Float32Array` L2-нормализация, косинусное сходство, батчинг `packEmbeddingBatches` со склейкой сегментов длинных пассажей, `rankChunksByEmbedding`).
  - `llmRouter.js` (компактный каталог записей + JSON-парсер `{"ids":[...]}`), `rrf.js` (взвешенный Reciprocal Rank Fusion).
  - `facets.js` + `facetCompress.js` + `passageSelection.js` (фасетные веса, сжатие предложений, `twoPass`), `packer.js` (жёсткий бюджет лора + авто-лестница + `constantReservePercent`).
  - `retrievalSettings.js` (нормализация `world_info.retrieval`, проверенные дефолты батчей `maxItemsPerBatch: 100`, `maxTokensPerBatch: 24000`, `requestsPerMinute: 30`).
- **Серверный слой (`server/services/`):**
  - `worldInfoScanner.js` (синхронный скан и сборка позиций промпта), `loreIndexStore.js` + `loreVectorStore.js` (кэш BM25 и инкрементальный кэш векторов по `chunkHash` на диске), `loreEmbeddings.js` (Gemini + OpenAI-compatible транспорт с изоляцией от мутабельного chat `activeRouteId`), `loreEmbeddingRequestQueue.js` (единая очередь на `connectionId`, RPM/interval пейсинг, `429 Retry-After` backoff), `loreRouter.js`, `loreEmbeddingRetrieval.js` (фоновая доиндексация и подготовка `precomputedLoreRetrieval` на async-границе `promptPreparation.js`).

### 2.2. Незыблемые границы модулей (`WORKSPACE_CONTRACTS.md`)
1. **`src/core/lore/*` и `src/core/worlds/*`** — 100% чистые изоморфные ES-модули. Запрещены `node:fs`, `node:path`, `fetch`, `React`, DOM API и импорты из `server/*`, `src/ui/*`, `src/features/*`.
2. **Синхронный компилятор промпта:** `runWorldInfoEngine`, `scanWorldInfoForPrompt` и `compileChatPrompt` обязаны оставаться **строго синхронными**. Все сетевые вызовы (LLM Router, Query Embedding) выполняются заранее в async `prepareChatPrompt` и передаются через `precomputedLoreRetrieval`.
3. **Единый подсчёт токенов:** в `src/core/**` — только `estimateLoreTokens` из `worldInfoModel.js`; на сервере после резолва макросов — `estimateTokens` из `macroResolver.js`.
4. **Сохранность файлов пользователя:** `worlds/*.json` никогда не мутируются ретривером; при `retrieval.enabled === false` движок работает в чистом классическом режиме.

---

## 3. Архитектурное разделение векторных подсистем: Lorebooks vs Chat Memory vs Data Bank

В SillyTavern расширение `vectors` сваливает World Info, историю чата и файлы Data Bank в один монолитный комбайн. **В Bookbound эти три задачи строго разделены по доменам, индексам и бюджетам** и никогда не смешиваются в UI лорбуков:

| Подсистема | Назначение и данные | Жизненный цикл индекса | Бюджет и место в промпте | Где живёт в коде и UI |
|---|---|---|---|---|
| **1. Lorebooks (`Smart Lore Retrieval`)** *(текущая)* | Канонические знания мира, персонажи, правила, локации (`worlds/*.json` + `character_book`) | Долгоживущий кэш на книгу (`.nexustavern/lore-index/`), привязан к `chunkHash`, общий между чатами | Свой `Lore Budget` (`packer.js`), уважает WI activation gates, `position`, `@Depth`, `Order`, `Outlet` | `src/core/lore/*`, `server/services/lore*`, UI: `Journal` |
| **2. Chat Vector Memory** *(отдельная будущая)* | Долгосрочная эпизодическая память **конкретного чата** (реплики, выпавшие за окно контекста) | Привязан к `chatId` и активной ветке свайпов: удалённые/пересвайпнутые реплики и `protect last N` не всплывают | Отдельный `Episodic Memory Budget` и свой слот вставки, **не** отъедает бюджет лорбуков и не проходит через WI-ключи | Отдельный домен `src/core/memory/*` + настройки чата, **не** внутри `Journal` |
| **3. Data Bank / Attachments** *(отдельная будущая)* | Справочные файлы (`.txt`, `.md`, книги, заметки), прикреплённые глобально, к карточке или к чату | Нарезка документов с overlap и заголовками разделов, кэш по `sha256` файла (`.nexustavern/databank-index/`) | Отдельный слот и бюджет справочных вложений (`Reference Attachments`), без WI-рекурсии и `sticky/cooldown` | Отдельный модуль `Data Bank` |

**Общий фундамент (чтобы не дублировать код):**
- Единый низкоуровневый транспорт эмбеддингов (Gemini + OpenAI-compatible через `apiHubStore`) и **общая очередь запросов на `connectionId`** (`loreEmbeddingRequestQueue.js`), чтобы параллельная индексация лорбука и памяти чата через один прокси никогда не выбивала `429`.
- Чистая математика (`normalizeVector`, `cosineSimilarityNormalized`, бинарная/компактная сериализация `Float32Array`, `packEmbeddingBatches`), не привязанная к `entryUid`.

---

## 4. Строгая спецификация доработок движка и модели данных

### 4.1. Честность классического движка и совместимость со свежим ST (0 лишних настроек)

1. **Ревизия мёртвых тумблеров (`JournalScanSettingsView.jsx` + `worldInfoEngine.js`):**
   - **`overflowAlert` — УДАЛИТЬ из UI `JournalScanSettingsView.jsx`.** У нас есть точный `Lore Inspector` с чипами `Usage / Limit` и списком `Skipped by budget`. Всплывающие алерты при штатной обрезке бюджетом вредны. Поле `world_info_overflow_alert` в `worldInfoModel.js` остаётся только для молчаливого round-trip старых настроек.
   - **`useGroupScoring` — РЕАЛИЗОВАТЬ в `src/core/worlds/worldInfoEngine.js` и `worldInfoMatchers.js`** (с поддержкой per-entry override `entry.useGroupScoring`):
     - Когда для кандидата в группе `(entry.useGroupScoring ?? cfg.useGroupScoring) === true` (и нет `groupOverride`), участники одной `Inclusion Group` сначала соревнуются по числу совпавших ключей в буфере (в классике — сумма сработавших primary + secondary ключей; для чистых retrieval-хитов — `retrievalScore`), и только при ничьей применяется розыгрыш по `groupWeight` / `order`.
   - **`minActivations` / `maxDepth`** — оставить только silent-чтение в `normalizeWorldScanSettings`, в движок и UI **не добавлять** (§1 п.4).
2. **Полная совместимость импорта со свежими карточками ST (`worldInfoEntryCodec.js` + `worldInfoMatchers.js` + `worldInfoEngine.js`):**
   - **`matchCharacterPersonality`**: добавить в `KNOWN_ENTRY_KEYS`, нормализовать `Boolean(src.matchCharacterPersonality ?? ext.match_character_personality)` и включать `extraContext.charPersonality` в `buildEntryBaseHaystack` и `prepareLoreRetrievalContext`.
   - **Массивный формат `characterFilter` из свежего ST**: поддержать в `worldInfoEntryCodec.js` чтение как старого объекта `{ isExclude, names, tags }`, так и нового массива `[{ type: 'character' | 'tag', name, state }]` (включая `extensions.character_filter`) с чистым round-trip.
   - **Первоклассный `Outlet` (`position === 7`)**: поднять `outletName: String(src.outletName ?? ext.outlet_name ?? ext.outletName ?? '')` в `normalizeLoreEntry`, добавить `WI_POSITION.OUTLET` (`value: 7`, `label: 'Outlet (Macro / Template)'`, `shortLabel: 'Outlet'`) в `WI_POSITION_OPTIONS` и `formatEntryPlacementLabel`, а в `LoreEntryEditorSheet` показывать поле `Outlet Name` при выборе `Outlet`.

### 4.2. Фильтрация векторного шума Embeddings (Умнее плоского `score_threshold` из ST)

**Проблема (`src/core/lore/embeddings.js:103`):** сейчас `if (score <= 0) continue;` пускает в `topK` и далее в RRF любые случайные совпадения (`cosine = 0.15..0.30`). Так как RRF суммирует **ранги** (`1 / (k + rank)`), слабый мусор на 1-м месте получает такой же RRF-вес, как точное попадание `0.88`.

**Спецификация решения:**
1. **`embeddings.minScore` в `src/core/lore/retrievalSettings.js`:**
   - Диапазон `0..0.95`, шаг `0.01`, дефолт `0.35` (`0` = порог выключен).
   - В `rankChunksByEmbedding` все чанки с `score < minScore` отбрасываются **до** формирования списка для RRF.
   - **Обязательный инвариант кэша:** `minScore` работает только на этапе чтения/ранжирования запроса. Он **НЕ должен** входить в `signature` книги в `loreEmbeddingRetrieval.js` или ключи `loreIndexStore` — изменение `Min Similarity` **никогда не сбрасывает векторный кэш и не запускает переиндексацию**!
2. **Адаптивное отсечение слабого хвоста и прозрачность в `Lore Inspector`:**
   - Если в запросе есть сильный лидер `bestScore`, отсекать далёкий шумовой хвост (относительный провал от `bestScore`) внутри `rankChunksByEmbedding` без раздувания UI лишними слайдерами.
   - Правило R7b: сильный лидер — `bestScore >= 0.70`; адаптивный минимум — `bestScore * 0.75`. Абсолютный и адаптивный фильтры считаются отдельно, после activation gates и дедупликации, до `topK` и RRF. Для границ применяется допуск `1e-7` из-за Float32. `minScore = 0` выключает абсолютный порог, но не адаптивное отсечение при сильном лидере.
   - Сохранять для каждого пассажа его сырой `embeddingScore` (`cosine`) и прокидывать в `LoreRetrievalPreview.jsx`: показывать сырой `Cosine` рядом с механизмом пассажа, а в `Retrieval diagnostics` — `Best cosine` запроса и `Filtered below similarity threshold: N`.

### 4.3. Пер-записный контроль автора (`retrievalMode`, `keepWhole`, `ignoreBudget`) и снятие `maxBooks`

1. **Режим участия записи в Smart Retrieval (`retrievalMode`):**
   - Хранится без поломки ST JSON в `extensions.bookbound.retrievalMode` (`'auto' | 'keywords_only'`, дефолт `'auto'`).
   - Режимы записи:
     - `Auto (Keys + Smart)` *(дефолт)* — запись срабатывает по ключам **и** участвует в BM25 / Embeddings / Router (с соблюдением ворот `activation.js`).
     - `Keywords Only` (`'keywords_only'`) — запись активируется **только** классическим сканером ключей/regex/рекурсии. В `evaluateLoreActivation` (`src/core/lore/activation.js`) возвращается `{ allowed: false, reason: 'keywords-only' }` — ни BM25, ни Embeddings, ни Router никогда не тянут её по смыслу.
     - `Always Active` (`constant: true`) и `Disabled` (`disable: true`).
   - *Совместимость со старыми книгами ST:* сырой `vectorized: false` из импортированного ST JSON **не блокирует** Smart Retrieval по умолчанию (в старых книгах он `false` почти везде). Глобальный тумблер `onlyVectorizedEntries` не добавляем: авторский контроль осуществляется через `retrievalMode`.
2. **Запрет фрагментации конкретной записи (`keepWhole`):**
   - Поле `extensions.bookbound.keepWhole` (`Boolean`, дефолт `false`).
   - При `keepWhole === true` запись в `retriever.js` и `worldInfoEngine.js` всегда собирается целиком (`wholeEntry: true`, `compressed: false`) независимо от `wholeEntryThresholdPercent` и фасета `facts`.
3. **Поддержка поля ST `ignoreBudget`:**
   - Нормализовать `ignoreBudget: Boolean(src.ignoreBudget ?? ext.ignore_budget)` в `worldInfoEntryCodec.js`.
   - В `packLoreBudget` (`src/core/lore/packer.js`) записи с `ignoreBudget === true` проходят **Pass 0 (`admittedBy: 'ignore-budget'`)** в порядке `order` — они гарантированно попадают в промпт мимо лимита бюджета, а их токены честно прибавляются к `usedTokens`.
4. **Устранение капа `maxBooks = 6` в `server/services/loreEmbeddingRetrieval.js`:**
   - Карта `books` обязана удерживать все книги текущего активного запроса (`context.chunkSets`) и любые книги с запущенной ручной индексацией без взаимного вызова `stop()`. Очистка памяти применяется только к неактивным книгам прошлых сессий.

---

## 5. UI/UX-ревью текущего раздела Journal & Lore (Карта наведения порядка)

### 5.1. Что является мусором и визуальным шумом (УДАЛИТЬ)
1. **Четыре простыни комплаенс-спама на двух экранах:**
   - В открытой книге (`JournalBookEmbeddingStatus.jsx:69-70`) огромная карточка `Indexing privacy & cost` на 6 строк висит прямо **над списком записей**, съедая первый экран при каждом открытии книги.
   - В `JournalRetrievalProviders.jsx` висят ещё 3 такие же текстовые карточки без контролов: `Router Privacy & Cost` (стр. 61), `Provider & Key Guidance` (стр. 96), `Embedding Privacy & Cost` (стр. 97).
   - **Действие:** удалить все 4 карточки полностью.
2. **Мёртвый тумблер `Overflow Alert`** (`JournalScanSettingsView.jsx:136-142`) — не читается движком и бесполезен при наличии `Lore Inspector`. Удалить.
3. **Два конкурирующих бюджета и два `Hard Cap` на одном экране (`JournalScanSettingsView`):**
   - Вверху в `Recursion & Context Budget` висят `Context Budget (%)` и `Hard Token Cap`. Чуть ниже в `Smart Lore Retrieval` (включённом по умолчанию) висят `Lore Budget (Auto / %)` и `Hard Lore Cap`. При включённом Smart Lore верхний `Context Budget (%)` вообще не работает, а оба `Hard Cap` тайно пересекаются через `Math.min`.
   - **Действие:** оставить **ОДИН** блок бюджета, который показывает умный бюджет (`Auto / %` + единый `Hard Cap` + `Constant Reserve`) при включённом Smart Lore и переключается на классический `Context Budget (%)` + тот же `Hard Cap` при выключенном.

### 5.2. Что лежит не там и плохо сгруппировано (ПЕРЕГРУППИРОВАТЬ)
1. **Перегруженная шапка открытой книги (`JournalBookView.jsx`):**
   - Над списком записей сейчас 5 этажей: `Header` → большая карточка `Enable Globally` → `CharacterBindingBar` → 2 карточки `EmbeddingStatus` → тулбар поиска и фильтров.
   - **Действие:** сжать `Global`, привязку к персонажам и статус индекса в компактную полосу привязки; когда индекс `Ready` или эмбеддинги выключены, показывать аккуратный однострочный статус/чип вместо огромных карточек.
2. **Смешение повседневных ручек качества и инженерной кишки прокси в `Smart Lore Retrieval`:**
   - В `Embeddings` на первом уровне вывалены `Dimensions`, `Max Inputs per Batch`, `Max Tokens per Batch`, `Rate Limit Mode`, `RPM`, но нет главного ползунка качества — `Min Similarity`. А важный `Whole Entry Threshold` запрятан внутрь `Chunking & Monoliths` к размерам чанков `300 / 600` и `Two-Pass`.
   - **Целевая 3-уровневая группировка `Scan & Budget Rules`:**
     1. **Режим, Скан и Единый Бюджет:** режим (`Smart Hybrid` / `Classic`), единый блок бюджета с живыми токенами, `Scan Depth`, `Recursive Scanning`.
     2. **Источники и Точность поиска:**
        - `Embeddings`: тумблер + `ConnectionModelPicker` + `Model ID` + **`Min Similarity`** + компактный статус индекса; низкоуровневые параметры (`Dimensions`, `Batch Inputs/Tokens`, `RPM/Interval`) убрать под вложенный спойлер `Transport & Proxy Limits (Advanced)`.
        - `LLM Router`: тумблер + `Use Main Model` / `Picker`.
        - `Retrieval Mix`: веса RRF (`BM25`, `Embeddings`, `Router`).
     3. **Подача текста и Тонкая настройка (свёрнуты по умолчанию):**
        - Подача: `Whole Entry Threshold (%)`, `Top K Passages`, `Respect Structural Breaks`.
        - `Advanced Tuning`: `Chunk Target / Max`, `Facet Mix & Sentence Compression`, `Two-Pass`, классические дефолты ключей (`Case Sensitive`, `Match Whole Words`, `Include Speaker Names`, `Group Scoring`).

### 5.3. Недоработки Редактора Записи и QoL больших книг
1. **Честный выбор режима в `LoreEntryEditorSheet.jsx`:** разделить `Auto (Keys + Smart)` и `Keywords Only` (сейчас только `Triggered by Keys / Always Active / Disabled` с вводящей в заблуждение подсказкой).
2. **`Outlet` в дропдауне позиции:** добавить пропущенный `Outlet (value: 7)` в `WI_POSITION_OPTIONS` и показывать поле `Outlet Name`.
3. **Недостающие контролы автора в `LoreEntryAdvancedExpander.jsx`:** `Keep Whole Entry`, `Ignore Lore Budget`, `Character / Tag Filter`.
4. **QoL навигации и массовых правок:**
   - Кнопки `Duplicate` и `Delete` прямо в шапке `LoreEntryEditorSheet`.
   - Кликабельные записи в `Lore Inspector` (`LoreRetrievalPreview.jsx`) → мгновенное открытие записи в редакторе.
   - Массовая смена режима (`Set Strategy: Auto / Keywords Only / Constant`) в `MultiSelectBar` (`JournalBookView.jsx`), чтобы за пару кликов чистить десятки `Constant`-записей в импортированных мега-книгах.

---

## 6. Атомарный план реализации (`R7a – R7e`) и Критерии готовности (DoD)

Каждая подзадача выполняется атомарно, с проверкой `npm test`, `node --import ./tests/setupAliases.js --test tests/workspaceArchitecture.test.js` и `npm run build` в конце каждого шага.

### Шаг R7a — Движок, модель данных и снятие `maxBooks` (Backend & Core)
- [x] Снять искусственный кап `maxBooks = 6` в `server/services/loreEmbeddingRetrieval.js` и инвалидирующий планы кап в `loreVectorStore.js`: никогда не останавливать и не вытеснять активные книги текущего запроса и запущенной индексации.
- [x] Реализовать `useGroupScoring` (global + per-entry) в `src/core/worlds/worldInfoMatchers.js` и `src/core/worlds/worldInfoEngine.js`.
- [x] Добавить `matchCharacterPersonality`, массивный формат `characterFilter`, `outletName`, `ignoreBudget`, а также `extensions.bookbound.retrievalMode` (`'auto' | 'keywords_only'`) и `extensions.bookbound.keepWhole` в `worldInfoEntryCodec.js` + `WI_POSITION_OPTIONS` / `formatEntryPlacementLabel` в `worldInfoModel.js`.
- [x] Внедрить ворота `retrievalMode === 'keywords_only'` в `src/core/lore/activation.js`, обход нарезки/сжатия для `keepWhole` в `retriever.js` / `worldInfoEngine.js` и Pass 0 для `ignoreBudget` в `src/core/lore/packer.js`.
- [x] Покрыть все новые ветки unit-тестами (`tests/worldInfoEngine.test.js`, `tests/loreActivation.test.js`, `tests/lorePacker.test.js`, `tests/loreEmbeddingRetrieval.test.js`).

### Шаг R7b — Анти-шум Embeddings и прозрачность скоров (Core & Server)
- [x] Добавить `embeddings.minScore` (`0..0.95`, дефолт `0.35`) в `src/core/lore/retrievalSettings.js` (строго query-time — **вне** `signature` векторного кэша на диске!).
- [x] Обновить `rankChunksByEmbedding` (`src/core/lore/embeddings.js`) и `retriever.js`: отсечение по `minScore` + адаптивное отсечение слабого хвоста до RRF, сохранение сырого `embeddingScore` и счётчика `filteredBelowMinScore` в диагностике.
- [x] Добавить unit-тесты в существующий `tests/loreEmbeddings.test.js` и `tests/loreRetrievalSettings.test.js`, а также интеграционные проверки в `tests/loreEmbeddingRetrieval.test.js` и `tests/loreRetriever.test.js` (фильтрация, RRF overlap, сохранность дискового и query-кэша при смене `minScore`). `Min Similarity` и cosine-диагностика Inspector реализованы с SSR- и браузерными тестами; остальная ревизия UI остаётся в R7d.

Проверки R7b: полный набор `npm test` (тот же node test runner) — **2372/2372**, профильный набор — **75/75**, architecture — **5/5**, Playwright `journalRetrievalProviders.spec.js` — **5/5**. ESLint и `git diff --check` без ошибок; production build успешен (предупреждение Vite о крупных чанках).

### Шаг R7c — Выделение общего низкоуровневого слоя эмбеддингов под будущие Chat Memory и Data Bank (это мы не делаем, откажемся от векторизации чата и доков вообще.)
- [ ] Оформить чистые низкоуровневые экспорты векторной математики, транспорта и общей очереди запросов по `connectionId` без привязки к `entryUid` лорбуков, чтобы будущие `Chat Vector Memory` и `Data Bank` переиспользовали единый API Hub транспорт и rate-limit очередь, сохраняя раздельные хранилища, бюджеты и UI (§3).

### Шаг R7d — Ревизия UI/UX Journal, Scan & Budget, Editor и Lore Inspector
- [x] Удалить все 4 карточки-дисклеймера `Privacy & Cost` / `Key Guidance` из `JournalBookEmbeddingStatus.jsx` и `JournalRetrievalProviders.jsx`, а также мёртвый тумблер `Overflow Alert` из `JournalScanSettingsView.jsx`.
- [x] Объединить дублирующиеся блоки бюджета лора в один честный блок и перегруппировать `JournalScanSettingsView` / `JournalRetrievalSettings` / `JournalRetrievalProviders` (вывести `Min Similarity`, спрятать транспортно-батчевые лимиты под вложенный спойлер `Transport & Proxy Limits`).
  - Единый Hard Cap показывает действующее ограничение импортированных настроек; редактирование синхронизирует legacy/retrieval caps. Открытие экрана не меняет сохранённые значения. Classic показывает свой процент и реальный legacy cap; Smart — Auto/% и Constant Reserve. Text Delivery, Advanced Tuning и Classic Key Defaults свёрнуты по умолчанию.
- [x] Уплотнить шапку `JournalBookView.jsx` (компактная полоса `Global + Bindings + Index chip`, массовая смена стратегии в `MultiSelectBar`).
- [x] Обновить `LoreEntryEditorSheet.jsx`, `LoreEntryAdvancedExpander.jsx` и `LoreRetrievalPreview.jsx`: режим `Keywords Only`, `Outlet` + `Outlet Name`, `Keep Whole`, `Ignore Budget`, `Character / Tag Filter`, кнопки `Duplicate / Delete` в редакторе, показ `Cosine` и переход к записи кликом из `Lore Inspector`.
- [x] Обновить/добавить UI- и браузерные тесты (`tests/journalRetrievalSettings.test.js`, `tests/browser/journalRetrievalProviders.spec.js`).

Результат R7d: компактная полоса Global + Bindings + Index и однострочный статус индекса реализованы. Редактор поддерживает Auto / Keywords Only, Outlet Name, Keep Whole, Ignore Lore Budget, Character / Tag Filter (старый объект и ST-массив с сохранением дополнительных полей), Scan Character Personality. Массовые Auto / Keywords Only / Always меняют только стратегию, сохраняя disable и остальные поля. Duplicate/Delete работают с актуальной книгой-владельцем, даже когда в Journal открыта другая книга, и проходят существующий unsaved guard. Duplicate открывает копию; Delete закрывает редактор только после успешного сохранения. Для новых несохранённых записей эти действия недоступны. Inspector открывает актуальную запись по book + uid через guard активного workspace; переход доступен и для отклонённых по бюджету записей, отсутствующая запись сообщает ошибку без потери текущего редактора.

Финальные проверки R7d: полный node test runner — **2376/2376**, профильные UI/layout — **29/29**, architecture — **5/5**, Playwright (5 Journal-спеков) — **24/24**, lossless PNG/ST world/ZIP проверки — **16/16**. ESLint и production build (exit 0) успешны, `git diff --check` без ошибок. Vite сохраняет предупреждение о чанках больше 500 kB. Браузерная проверка использует предусмотренный проектом `BOOKBOUND_BROWSER_FIXTURE_TRANSPORT=1`; без него наблюдались таймауты загрузки fixture. Логи: `r7d-actions-suite-verified.log`, `r7d-actions-browser-final.log`, `r7d-actions-build-complete.log`, `r7d-actions-lossless.log`.

### Шаг R7e — Финальная верификация
- [x] Прогнать полный набор проверок (`npm test`, `node --import ./tests/setupAliases.js --test tests/workspaceArchitecture.test.js`, `npm run build`, профильные Playwright-спеки Journal).
- [x] Проверить отсутствие регрессий импорта/экспорта карточек и лорбуков SillyTavern (lossless round-trip).

### Размещение глобальных настроек лора
`Scan & Budget Rules` перенесён из Journal в настройки приложения отдельным разделом. Поиск настроек находит раздел по lore, scan, budget, embeddings, similarity и Inspector. Journal содержит только библиотеку и редакторы книг; параметры продолжают сохраняться через существующий worlds workspace без миграции данных. AppShell подключает экран через slot настроек, сохраняя границы features, текущий контекст Preview и unsaved guard переходов Inspector. Экран имеет собственные стили и не зависит от предварительного открытия Journal.

Проверки переноса: полный node runner **2377/2377**, профильные настройки/layout/architecture **40/40**, Playwright (Journal + новые application settings сценарии) **26/26** с `BOOKBOUND_BROWSER_FIXTURE_TRANSPORT=1`. ESLint, production build (exit 0) и `git diff --check` успешны; предупреждение Vite о крупных чанках остаётся. Логи: `lore-settings-suite.log`, `lore-settings-focused-final.log`, `lore-settings-browser.log`, `lore-settings-build-final.log`.
