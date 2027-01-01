# NexusTavern — План доработки системы плагинов (v3: Просто, по делу и без паранойи)

## Контекст и главный принцип

**NexusTavern — локальное приложение владельца ПК.**
В системе плагинов уже есть сильная база: изоляция в Web Worker и `sandbox="allow-scripts"` iframe, хранение API-ключей только на сервере, хранилища `storage` и `sceneRead/sceneWrite` без микро-квот, перехват `onBeforeSend`, динамические промпты `prompt.registerDynamic`, вызов тулзов моделью `tools.register`, кастомный рендер сообщений, сборка через SDK CLI и `LLMS.txt` для генерации плагинов нейросетью.

**В чём проблема сейчас:**
Ядро перестраховывается там, где это ломает живые пользовательские сценарии, а UI плагинов прикручен сбоку техническими плашками вместо нативной интеграции в интерфейс чата. Из-за этого человек с ИИ упирается в искусственные преграды при попытке сделать:
- авто-переводчик сообщений через подключённый API;
- 2D-кубик, который вылетает и катается прямо по экрану;
- аккуратные иконки-кнопки прямо в тулбаре ввода или в сообщении (чтобы открыть «Зачётку», «Инвентарь» или «Записки»);
- виджеты/карточки внутри длинных ответов нейросети без поломки основного Markdown.

**Принцип этого плана:** никаких лишних слоёв абстракции, одноразовых пермитов на каждый чих и гипер-паранойи. Оставляем базовую изоляцию (ключи на сервере, код плагина в iframe/worker), убираем мешающие подтверждения и даём простые, очевидные API, которые любая LLM сгенерирует с первой попытки.

---

## Что нужно сделать и почему

### 1. Фоновые запросы к API без спама модалками + нормальное событие нового сообщения
**Зачем:** Чтобы работал автоматический переводчик входящих сообщений (через DeepL / Google / свой API или подключённый API Hub), авто-саммаризатор, трекер статов/оценок и любые фоновые обработчики ответов нейронки.

**Почему сейчас плохо:**
1. В `server/services/pluginConnectionService.js` (`api.http.request` и `api.connections.request`) зашито требование **ручного подтверждения в модалке на КАЖДЫЙ HTTP-запрос**. Авто-переводчик невозможен — на каждую реплику всплывает окно «Approve exact endpoint request».
2. Даже для `api.generation.generate` галочка `automatic` сбрасывается при каждом перезапуске/обновлении вкладки.
3. В SDK нет простого события «пришло сообщение». Плагину приходится крутить `setInterval` с поллингом `api.history.events(after, epoch)`, проверять `gap`, читать страницу истории и вызывать `claimEvent`. ИИ при генерации плагина путается и выдумывает несуществующий `onMessage`.

**Что делаем:**
- **Разрешение один раз, а не на каждый запрос:** если пользователь выдал плагину право на коннектор / `generation.automatic` (или поставил галочку «Всегда разрешать для этого плагина и коннектора»), сохраняем это решение на сервере в настройках плагина. Дальше `api.http.request`, `api.connections.request` и `api.generation.generate` работают в фоне **без всплывающих модалок**.
- **Простое push-событие в SDK:** добавляем `api.chat.onMessage(handler)` (срабатывает когда в текущем чате появилось/завершилось сообщение, сразу передаёт `{ id, role, text, variantId, revision }`). Никакого ручного поллинга журналов событий автору плагина писать не нужно.
- **Удобный вывод/сохранение перевода:** позволяем выводить перевод аккуратным блоком под/внутри сообщения (см. п. 4) или тихо обновлять текст по явно выданному праву `history.write` без обязательной diff-модалки Before/After на каждую реплику.

---

### 2. Нативные кнопки во всех панелях интерфейса и человеческие модалки
**Зачем:** Чтобы плагины «Успеваемость в универе», «Инвентарь», «Система записок», «Бросок кубика», «Досье персонажа» или «Перевести сообщение» добавляли аккуратные кнопки и вкладки прямо в родные панели приложения (и на ПК, и на мобилке) и открывали нормальные окна.

**Почему сейчас плохо:**
1. Плагин не может добавить иконку-кнопку в реальный тулбар `ChatComposer`, шапку `TopBar` / `MobileTopAppBar`, карточку персонажа `CharacterSheetHeader`, боковую навигацию `NavigationRail` или в ряд действий `ChatMessageCard`. Вместо этого `PluginUiSlot` рисует отдельные серые полосы снаружи с технической подписью `example.my-plugin`.
2. В `slot="message"` кнопка дублируется под каждым сообщением, а при клике плагин **даже не получает `messageId`**, по которому кликнули (`src/core/plugins/uiAttachments.js`).
3. При объявлении `surfaces: ["chat.modal"]` над чатом всегда принудительно висит техническая кнопка `Open <Name> chat.modal` (`PluginDocumentSurfaces.jsx`), а сама модалка у плагина может быть только одна, без своего заголовка и размера.

**Что делаем:**
- **`api.ui.registerButton({ id, location, icon, label, tooltip, badge }, onClick)`** — единый API вставки нативных кнопок во все ключевые панели приложения (с автоматической адаптацией под десктоп и мобильный режим):
  - `'composer.toolbar'` — в нижний ряд иконок поля ввода (рядом с Emoji / Tools / Web Search / Reasoning);
  - `'chat.header'` — в верхнюю шапку чата (`TopBar` на десктопе и `MobileTopAppBar` на смартфоне);
  - `'message.actions'` — в футер/меню `⋮` конкретного сообщения (в `onClick` передаётся само `message`);
  - `'character.header'` — в шапку карточки персонажа (`CharacterSheetHeader`, рядом с `New Chat` / `Pin` / `⋮`);
  - `'navigation.rail'` — своя иконка-вкладка в главной боковой панели / томе (наравне с `Chars`, `Chats`, `Worlds`, `Media`), открывающая полноразмерную панель плагина;
  - `'floating.fab'` — компактная перетаскиваемая плавающая кнопка поверх сцены (а для совсем произвольного размещения любых элементов по `(x, y)` работает `chat.overlay` из п. 3).
  - Клик сразу вызывает `onClick` в плагине (без промежуточных серых плашек и лишних диалогов).
- **Нормальные модалки `api.ui.openModal({ id?, title?, size? })` и `api.ui.closeModal()`**:
  - Убираем принудительную техническую кнопку `Open ... chat.modal` над лентой чата.
  - Передаём `id` модалки в `api.ui.modalId` внутри React-окна, чтобы один плагин мог открывать разные окна (например, отдельно «Инвентарь», «Зачётка» и «Заметки») с нужным заголовком (`title`) и размером (`sm | md | lg | xl`).

---

### 3. Прозрачный полноэкранный оверлей (`chat.overlay`) для 2D-кубиков и эффектов на экране
**Зачем:** Чтобы можно было кинуть 2D-кубик (Canvas / физика / SVG / спрайты), который вылетает и катается прямо поверх всего чата, показывать всплывающие эффекты «Уровень повышен!», погоду или элементы визуальной новеллы.

**Почему сейчас плохо:**
Все UI-слоты плагинов сейчас заперты в маленьких непрозрачных прямоугольниках (`max-height: 240px` у HUD/composer, боковая колонка у sidebar или затемняющий фон у `<Modal>`). Выйти за рамки прямоугольника поверх экрана невозможно.

**Что делаем:**
- Добавляем поверхность `'chat.overlay'` в `surfaces` манифеста.
- Монтируем прозрачный полноэкранный iframe поверх области чата (`position: fixed; inset: 0; background: transparent; pointer-events: none; z-index: ...`).
- По умолчанию `pointer-events: none` — оверлей вообще не мешает скроллить чат, выделять текст и печатать сообщения, пока по экрану катится кубик.
- Добавляем простой вызов `api.ui.setOverlayInteractive(true | false)` (чтобы при желании плагин мог включить перехват мыши — например, дать игроку схватить и бросить кубик рукой — и сразу выключить обратно), плюс авто-сброс при выключении плагина или нажатии `Esc`.

---

### 4. Виджеты и карточки прямо в ответе сетки без лимита 12 КБ и без потери Markdown
**Зачем:** Чтобы нейросеть могла прислать длинный художественный ответ со спец-блоком (карточка полученного предмета, обновлённая зачётка, результат проверки навыка или блок авто-перевода), и этот блок красиво отрендерился внутри сообщения.

**Почему сейчас плохо:**
1. В `src/core/plugins/messageActionContracts.js` стоит жёсткий лимит **`12 KiB` на текст сообщения** (`PLUGIN_MESSAGE_ACTION_MAX_TEXT_BYTES = 12 * 1024`, ~3500 русских букв). На любом длинном ролевом ответе рендерер и экшены сообщения отваливаются с ошибкой лимита!
2. `api.messages.registerRenderer` работает по принципу «всё или ничего»: если плагин вернул HTML, нативный Markdown всего сообщения пропадает (плагину приходится самому парсить Markdown остального текста).
3. Слишком урезанный белый список CSS в `richMessageContracts.js` (нет `transform`, `transition`, `box-shadow`, `linear-gradient`, `position: relative/absolute`), из-за чего ИИ пишет обычный красивый CSS для карточки предмета, а санитайзер выбрасывает весь рендер в ошибку.

**Что делаем:**
- **Снимаем лимит 12 КБ:** поднимаем допустимый размер текста сообщения для рендереров и message actions до **`256 KiB`** (в соответствии с остальными лимитами в `resourceLimits.js`).
- **Добавляем режим вставки/замены блоков без поломки нативного Markdown:**
  - В `registerRenderer` разрешаем вернуть не только полную замену сообщения, но и дополнение (`prependHtml` / `appendHtml` — идеально для плашки авто-перевода или сводки статов под сообщением) либо замену конкретных блоков в тексте, оставляя остальной текст сообщения штатному Markdown-рендереру приложения.
- **Расширяем безопасный CSS для карточек в сообщениях:** разрешаем стандартные визуальные свойства (`box-shadow`, `linear-gradient` / `radial-gradient`, `transform`, `transition`, `position: relative/absolute`, `aspect-ratio`, `backdrop-filter`), продолжая резать только внешние сетевые `url(http...)` и `position: fixed`.

---

### 5. Полировка SDK и CLI, чтобы любой человек создавал плагин с ИИ за 1 шаг
**Зачем:** Чтобы пользователь без глубоких знаний фронтенда скопировал `LLMS.txt` в ChatGPT / Claude, попросил плагин, выполнил 2 команды и получил готовый `plugin.zip`.

**Почему сейчас плохо:**
1. Команда `nexustavern-plugin create my-plugin` падает с ошибкой, если прямо в текущей папке рядом не лежит файл архива `nexustavern-plugin-sdk-<version>.tgz` (`tools/plugin-sdk/cli.js:19-23`).
2. Запись в хранилище требует ручного прокидывания `revision` (CAS) — когда UI и фоновый `handler.js` пишут одновременно, сгенерированный ИИ код периодически ловит конфликт ревизий.
3. В модалке генерации (`PluginGenerationTasks.jsx:17`) остался старый захардкоженный текст про лимит `4,096 output tokens / 6 requests/minute / 32,768-token hourly budget`, хотя эти квоты уже удалены.

**Что делаем:**
- **Чиним `nexustavern-plugin create`:** CLI берёт файлы шаблона и SDK напрямую из установленного пакета, не требуя никакого `.tgz` рядом.
- **Добавляем простые хелперы хранения в SDK:** `api.storage.update(key, fn)` и `api.history.sceneUpdate(key, fn)` (сами читают текущее значение, вызывают функцию обновления и повторяют попытку при конфликте), оставляя `read/write` для совместимости.
- **Обновляем `PluginGenerationTasks.jsx` и `LLMS.txt`:** убираем устаревший текст про лимиты и добавляем в `AI_AUTHORING_GUIDE.md` / `LLMS.txt` 4 коротких готовых рецепта (кнопка в тулбаре + модалка со стейтом сцены, реакция на ответ модели + фоновый API-запрос, карточка внутри сообщения, 2D-оверлей с кубиком).

---

## Порядок реализации и жёсткое ТЗ для исполнителя

### ЖЁСТКИЕ ПРАВИЛА (НЕ НАРУШАТЬ!)

1. **ЗАПРЕЩЕНО придумывать новые микро-лимиты, рейт-лимитеры, квоты, кулдауны и одноразовые подтверждения.** Это локальное приложение одного владельца ПК, а не публичный облачный SaaS. Не добавлять никаких искусственных ограничений типа «максимум 3 кнопки», «максимум 1 запрос в 10 секунд», «лимит 4 КБ на строку» или дополнительных модалок «Вы точно уверены?».
2. **Что сохраняем, а что убираем:**
   - **Сохраняем:** запуск кода плагинов в Web Worker / `sandbox="allow-scripts"` iframe, хранение API-ключей на сервере (`secretsStore`), проверку выданных пользователем `grants` в манифесте и базовую санитизацию XSS (никаких `<script>` и внешних сетевых `url(https://...)` в HTML сообщений).
   - **Убираем:** всплывающие модалки на каждый HTTP/LLM-запрос и каждую запись в чат, если пользователь уже выдал плагину соответствующее право (`grants`) или поставил галочку «Разрешить автоматически».
3. **Не ломать обратную совместимость существующих методов:** старые вызовы (`api.ui.attach`, `openModal()` без аргументов, `registerRenderer` с возвратом `{ html, css }`, `storage.read/write`, `history.events`) должны продолжать работать, чтобы не уронить существующие 1350+ тестов (`npm test` и `npm run lint`). Если конкретный старый тест проверял именно принудительный one-shot consent или лимит `12 KiB` — обновить этот тест под новый контракт, а не оставлять старое ограничение!

---

### Шаг 1 — Нативные кнопки во всех панелях + нормальные модалки

**Статус реализации:** 1а (именованные модалки) и 1б (нативные кнопки в шести слотах)
реализованы; живую проверку владелец отложил и разрешил продолжить. `registerButton` / `unregisterButton`
используют `ui.panel`, lifecycle-owned очередь с RPC-уведомлением без idle polling;
контекст сообщения дополнительно требует `messages.selected.read`. Установленные
worker-only пакеты по существующему контракту не допускают `ui.panel`: общие кнопки
регистрируются в независимом handler документного плагина. Закрытие document surface
удаляет только её регистрации, не кнопки независимого handler.
Автоматические проверки: 2091/2091 unit/regression tests, lint и production build;
браузерные проверки кнопок — desktop/mobile 1100/390 px, включая именованную модалку,
контекст сообщения, disabled при streaming, сортировку и disable cleanup.
Commit/push не выполнялись; весь план не закрыт.

**Файлы для правки:**
- `src/core/plugins/uiAttachments.js` (или соседний модуль `src/core/plugins/uiButtons.js`, подключённый в `src/app/AppShell/pluginHostOwner.js` и `src/app/plugins/packageHost.js`)
- `src/core/plugins/rpcBroker.js` и `src/core/plugins/rpcClient.js`
- `src/core/plugins/documentSurfaces.js`
- `src/app/plugins/documentSandbox.js`
- `src/ui/molecules/PluginDocumentSurfaces/PluginDocumentSurfaces.jsx`
- Точки встройки в UI приложения:
  - `src/features/chat/ChatComposer.jsx` (`composer.toolbar`)
  - `src/ui/organisms/TopBar/TopBar.jsx` и `src/ui/organisms/MobileTopAppBar/MobileTopAppBar.jsx` (`chat.header`)
  - `src/ui/organisms/ChatMessageCard/ChatMessageCard.jsx` (`message.actions`)
  - `src/ui/organisms/CharacterSheetHeader/CharacterSheetHeader.jsx` (`character.header`)
  - `src/ui/organisms/NavigationRail/NavigationRail.jsx` / мобильная навигация в `AppShell.jsx` (`navigation.rail`)
  - плавающий контейнер в `src/features/chat/ChatViewport.jsx` (`floating.fab`)

**Точные требования и контракты:**
1. **`api.ui.registerButton(descriptor, onClick)`**:
   - Требует уже существующий capability `ui.panel` (не плодить новых пермишенов!).
   - Сигнатура `descriptor`:
     ```js
     {
       id: string, // '[a-z0-9_-]{1,64}'
       location: 'composer.toolbar' | 'chat.header' | 'message.actions' | 'character.header' | 'navigation.rail' | 'floating.fab',
       icon?: string,    // имя иконки из штатного <Icon name="..." /> ИЛИ короткий текстовый/emoji символ, дефолт 'puzzle' / 'sparkles'
       label: string,    // подпись / aria-label
       tooltip?: string,
       badge?: string | number,
       order?: number
     }
     ```
   - Возвращает функцию отписки `() => Promise<void>` (плюс метод `api.ui.unregisterButton(id)` и авто-очистка при `lifecycle.onDispose`).
   - При клике **сразу** вызывает `onClick(context)` в плагине через очередь событий (по аналогии с `messageActions` / `uiAttachments`), **без промежуточных модалок и без серых плашек с техническим `pluginId`**:
     - для `location: 'message.actions'` в `context` передаётся `{ message: { id, role, text, variantId, revision } }` того сообщения, по которому кликнули;
     - для остальных слотов передаётся `{ location, selection }` (текущий `cardId` / `chatFile`).
   - **Важный подводный камень:** в `ChatMessageCard.jsx` внизу файла стоит кастомный `React.memo(..., arePropsEqual)` (~строка 1800). Если кнопки читаются через контекст (`useSyncExternalStore`) внутри дочернего слота или прокидываются пропсами, убедиться, что `ChatMessageCard` обновляется при появлении кнопки плагина и не создаёт лишних перерисовок во время стриминга текста.
   - Для `navigation.rail` при клике вызывается `onClick` (который может открыть модалку / панель плагина).
2. **Именованные модалки `api.ui.openModal(options?)` и `api.ui.closeModal()`**:
   - В `src/core/plugins/documentSurfaces.js`: убрать проверку `if (args.length ...) throw`! Разрешить необязательный объект `{ id = 'default', title = '', size = 'md' }` (`size`: `'sm' | 'md' | 'lg' | 'xl'`).
   - Добавить `api.ui.closeModal()` в `documentSurfaces.js`, `rpcBroker.js` и `rpcClient.js`.
   - В `PluginDocumentSurfaces.jsx`: **удалить принудительный рендер кнопки `Open <Name> chat.modal` над чатом** для поверхности `chat.modal`! Модалка `chat.modal` рендерится только когда `entry.modalOpen === true`, используя переданный `title` (фолбэк на `entry.name`) и `size` в `<Modal open title={...} size={...} onClose={close}>`.
   - В `documentSandbox.js` и `packageHost.js`: прокидывать текущий `modalId` в `api.ui.modalId` (и событие/обновление при смене `modalId`), чтобы один плагин мог открывать разные окна («Инвентарь», «Зачётка», «Заметки»).

---

### Шаг 2 — Полноэкранный прозрачный 2D-оверлей (`chat.overlay`)

**Статус реализации:** реализован без живой проверки владельцем. Прозрачный iframe
монтируется автоматически через portal в document.body, заполняет viewport без
compact-лимита 240px и находится ниже системных модалок. `setOverlayInteractive`
использует существующий `ui.panel`; по умолчанию клики проходят сквозь оверлей.
Закрытие поверхности/владеющего runtime/RPC и отзыв grant сбрасывают интерактивность.
SDK types, README, authoring guide, LLMS.txt и dev simulator обновлены.
Полный повторный unit/regression прогон: 2098/2098, без ошибок.
Браузерные DOM-проверки оверлея и регрессии кнопок: 4/4 на 1100/390 px;
 lint и production build успешны. Commit/push не выполнялись; весь план не закрыт.

**Файлы для правки:**
- `src/core/plugins/surfaceContracts.js`
- `src/core/plugins/documentSurfaces.js`
- `src/core/plugins/rpcBroker.js` и `src/core/plugins/rpcClient.js`
- `src/app/plugins/documentSandbox.js`
- `src/ui/molecules/PluginDocumentSurfaces/PluginDocumentSurfaces.jsx` и `.css`
- `src/app/AppShell/AppShell.jsx` (или `ChatViewport.jsx` — монтирование `<PluginDocumentSurfaces surfaces={['chat.overlay']} />`)

**Точные требования и контракты:**
1. В `PLUGIN_DOCUMENT_SURFACES` (`surfaceContracts.js`) добавить `'chat.overlay'`. Никаких новых пермишенов — работает по тому же `ui.panel` + `runtime: "document"`.
2. В `documentSandbox.js`:
   - для `context.surface === 'chat.overlay'` задавать iframe прозрачный фон (`background: transparent` на `<html>` и `<body>` в `srcdoc`) и стиль `display:block;width:100%;height:100%;border:0;background:transparent;`;
   - **не навешивать** `ResizeObserver` с лимитом `240px` высоты (он только для `compact`-поверхностей).
3. В `PluginDocumentSurfaces.jsx` / `.css`:
   - поверхность `chat.overlay` монтируется сразу при активном плагине (**без** кнопки `Open ... chat.overlay`!);
   - контейнер оверлея: `position: fixed; inset: 0; z-index: var(--z-overlay, 900); pointer-events: none; background: transparent;` (поверх чата и панелей, но ниже системных модалок);
   - когда у оверлея включён интерактивный режим (`interactive: true`), ставится `pointer-events: auto`.
4. **`api.ui.setOverlayInteractive(boolean)`**:
   - Прокинуть через `rpcClient.js` → `rpcBroker.js` → `documentSurfaces.js` состояние `overlayInteractive` для `pluginId`.
   - При остановке/выгрузке плагина (`abort` / `close`) интерактивность гарантированно сбрасывается в `false`, чтобы экран никогда не остался заблокированным.

---

### Шаг 3 — Виджеты в сообщениях, снятие лимита 12 КБ и нормальный CSS

**Статус реализации:** реализован без живой проверки владельцем. Selected-message
text и rich HTML принимают до 256 KiB UTF-8, CSS — до 64 KiB. Нормализованы
`replace` / `append` / `prepend` и алиасы `appendHtml` / `prependHtml`; конфликтующие
формы отклоняются. Нативный MessageDecorator остаётся вне CSS/action scope виджета,
исходные текст, copy/edit/export и история не изменяются. CSS расширен для карточек,
градиентов, локального позиционирования/z-index, grid, трансформаций и переходов;
внешние ресурсы, глобальные at-rules и fixed запрещены. Position требует literal
static/relative/absolute/sticky, чтобы исключить обход через переменные.
SDK types, README, authoring guide, LLMS.txt и dev simulator обновлены.
Проверки: 2105/2105 unit/regression tests; lint, SDK build и production build успешны.
Браузерные DOM-проверки: 18/18, включая append/prepend 1100/390 px, большой HTML,
действия, CSS isolation, source-edit cleanup и Message Islands/SDK regression.
Повторный browser run использовал существующий fixture transport после сбоя
загрузки fixture в первом прогоне; screenshot/video/trace не использовались.
Commit/push не выполнялись; весь план не закрыт.

**Файлы для правки:**
- `src/core/plugins/messageActionContracts.js`
- `src/core/plugins/richMessageContracts.js`
- `src/core/plugins/messageRenderers.js`
- `src/ui/molecules/PluginRichMessage/PluginRichMessage.jsx`

**Точные требования и контракты:**
1. **Снять лимит 12 КБ на текст сообщения:**
   - В `src/core/plugins/messageActionContracts.js:3` заменить `PLUGIN_MESSAGE_ACTION_MAX_TEXT_BYTES = 12 * 1024` на **`256 * 1024`** (`256 KiB`).
   - В `src/core/plugins/richMessageContracts.js:4-5` поднять `PLUGIN_RICH_HTML_MAX_BYTES` до `256 * 1024` и `PLUGIN_RICH_CSS_MAX_BYTES` до `64 * 1024`.
2. **Поддержка `mode: 'replace' | 'append' | 'prepend'` без поломки штатного Markdown:**
   - В `validatePluginRichMessage(raw)` (`richMessageContracts.js`) разрешить необязательное поле `mode?: 'replace' | 'append' | 'prepend'` (по умолчанию `'replace'`), а также удобные алиасы `{ appendHtml, prependHtml, css, island }` (если передан `appendHtml` без `html` → нормализовать в `mode: 'append', html: appendHtml`).
   - В `PluginRichMessage.jsx`:
     - `mode === 'replace'` — поведение как сейчас (HTML плагина заменяет `children`);
     - `mode === 'append'` — рендерится штатный `{children}` (весь нативный Markdown сообщения остаётся нетронутым!), а сразу под ним рендерится блок плагина (плашка перевода, карточки предметов, статы);
     - `mode === 'prepend'` — блок плагина рендерится над `{children}`.
3. **Расширить CSS-белый список в `richMessageContracts.js`:**
   - Добавить в `properties`:
     - позиционирование и слои: `position` (**запретить только значение `fixed`**, разрешив `static`, `relative`, `absolute`, `sticky`), `top`, `right`, `bottom`, `left`, `inset`, `z-index`;
     - визуал и карточки: `background`, `background-image`, `box-shadow`, `text-shadow`, `outline`, `outline-offset`, `border-top`, `border-right`, `border-bottom`, `border-left`, `border-top-left-radius`, `border-top-right-radius`, `border-bottom-left-radius`, `border-bottom-right-radius`, `aspect-ratio`, `object-fit`, `object-position`, `filter`, `backdrop-filter`, `cursor`, `user-select`, `pointer-events`, `list-style`, `table-layout`, `border-collapse`;
     - анимации и трансформации: `transform`, `transform-origin`, `transition`, `transition-property`, `transition-duration`, `transition-timing-function`, `transition-delay`.
   - Добавить в список разрешённых CSS-функций (строка 61): `'linear-gradient'`, `'radial-gradient'`, `'conic-gradient'`, `'repeating-linear-gradient'`, `'repeating-radial-gradient'`, `'color-mix'`, `'translate'`, `'translatex'`, `'translatey'`, `'scale'`, `'scalex'`, `'scaley'`, `'rotate'`, `'skew'`, `'blur'`, `'brightness'`, `'contrast'`, `'drop-shadow'`, `'saturate'`, `'opacity'`, `'cubic-bezier'`, `'steps'`, `'minmax'`, `'repeat'`, `'fit-content'`.
   - Расширить регулярки значений/селекторов (строки 46, 59): разрешить `>`, `:active`, `:first-child`, `:last-child`, `:nth-child(...)`, единицы `fr`/`deg`/`turn`/`s`/`ms`, продолжая жёстко резать только внешние ресурсы (`url(...)`, `image-set(...)`, `expression(...)`, `https?:`, `//`) и `position: fixed`.

---

### Шаг 4 — Фоновые запросы к API без спама модалками + `api.chat.onMessage` + тихий `history.write`

**Статус реализации:** постоянные owner consents сохраняются атомарно в записи
пакета отдельно от grants и plugin storage; connections/http используют сохранённые
ID без повторной модалки, generation.automatic — сохранённую connection/model пару.
Отзыв grants очищает соответствующие согласия. Owner-only GET/PATCH
`/api/plugins/packages/:id/consents` позволяет читать/отзывать согласия.
Ревью history.write находится в `PluginGenerationTasks.jsx`; opt-in включает тихий
commit с прежними CAS/Undo. `api.chat.onMessage` возвращает синхронную отписку,
требует events.chat.read + history.read; host читает ограниченный журнал и отправляет
push через приватный RPC, пропуская старую историю и собственные правки по умолчанию.
Во время основной генерации доставка отложена до финального состояния; gap или
смена чата сбрасывает курсор без replay. Один listener на RPC client.
SDK types/docs/simulator и generated LLMS обновлены. Проверки: 2112/2112
unit/regression tests, lint, SDK build, production build и diff-check прошли;
финальный DOM-only browser run — 13/13 (endpoint JSON/SSE/bytes на 1100/390 px,
повторный запрос без второй модалки, тихая повторная правка с Undo).
В двух предыдущих browser runs первый desktop JSON-сценарий зависал в running;
отдельный повтор и финальный общий прогон прошли, retry в приложении не добавлялся.
Live verification владелец по-прежнему отложил. Commit/push и закрытие всего плана
не выполнялись. Предыдущее предупреждение production build о большом bundle остаётся.

**Файлы для правки:**
- `server/services/pluginPackageStore.js` (хранение постоянных разрешений `consents` в записи пакета плагина)
- `server/services/pluginConnectionService.js`, `src/app/plugins/connectionBridge.js`, `src/app/AppShell/PluginConnectionTasks.jsx`
- `server/services/pluginGeneration.js`, `src/app/plugins/generationBridge.js`, `src/app/AppShell/PluginGenerationTasks.jsx`
- `src/app/plugins/historyWritesBridge.js`, `src/app/AppShell/PluginHistoryWrites.jsx`
- `src/app/plugins/historyBridge.js`, `src/core/plugins/rpcBroker.js`, `src/core/plugins/rpcClient.js`

**Точные требования и контракты:**
1. **Постоянное разрешение для `api.http.request` и `api.connections.request` (никаких one-shot модалок на каждый запрос!):**
   - В `pluginPackageStore.js` сохранять в объекте установленного пакета поле `consents: { connectors: string[], connections: string[], generationTarget?: { connectionId, modelId } | null, autoHistoryWrite?: boolean }` (с методами `getConsents(id)` / `updateConsents(id, patch)`).
   - В `pluginConnectionService.js`:
     - если `connectorId` (для `http`) или `connectionId` (для `connections`) уже находится в сохранённых `consents` этого плагина — при вызове `create(...)` **сразу запускать запрос со статусом `'running'` без перехода в `'awaiting-consent'`**!
     - если разрешения ещё нет — задача создаётся в `'awaiting-consent'`, а в модалке `PluginConnectionTasks.jsx` добавляется чекбокс (включённый по умолчанию!) **«Always allow this connection for this plugin»**. При подтверждении `approve(...)` сохраняет `connectorId` / `connectionId` в `consents` пакета на диске, и все последующие запросы идут в фоне без модалок.
2. **Сохранение `generation.automatic` между перезапусками:**
   - В `server/services/pluginGeneration.js`: вместо хранения `approvals` только в оперативной `Map` по одноразовому `token` (`${id}:${token}`, который сбрасывается при каждом F5), сохранять и читать одобренный `{ connectionId, modelId }` по `id` плагина в `consents.generationTarget`, если у плагина есть грант `generation.automatic` и пользователь поставил галочку `Allow automatic generation`.
3. **Тихое обновление сообщений при авто-переводе (`history.write`):**
   - В `historyWritesBridge.js` / `PluginHistoryWrites.jsx`: добавить в модалку ревью чекбокс **«Always allow background message edits from this plugin»** (сохраняет `autoHistoryWrite: true`), при котором `propose` автоматически коммитит правку без показа diff-модалки Before/After на каждую реплику. Серверная Undo-история сохраняется как обычно.
4. **Простое push-событие `api.chat.onMessage(handler, options?)`:**
   - Требует существующие права `events.chat.read` + `history.read` (не вводить новых пермишенов!).
   - **Не заставлять автора плагина вручную поллить `history.events`!** Реализовать готовую подписку в `rpcClient.js` / `historyBridge.js`:
     - при подписке запоминает текущий курсор чата;
     - когда в активном чате появляется новое финальное сообщение (`assistant` после завершения стрима или `user` при отправке — **не** на каждый стриминг-чанк!), вызывает `handler({ id, role, text, variantId, revision, chatFile, cardId })`;
     - собственные правки этого же плагина (`sourcePluginId === pluginId`) игнорируются по умолчанию (`options?.includeOwn !== true`), чтобы авто-переводчик не зациклился сам на себя;
     - возвращает функцию отписки `() => void`.

---

### Шаг 5 — Полировка SDK, CLI и `LLMS.txt`

**Статус реализации:** выполнен; live verification по-прежнему отложена.
`create`/`init` копируют установленный SDK в переносимую папку `sdk/` проекта
с зависимостью `file:./sdk`, без поиска архива в cwd. Проверены оба шаблона,
отказ перезаписывать существующий проект и build/validate/zip полного шаблона
с использованием скопированного SDK без сетевой установки зависимостей.
`storage.update` / `history.sceneUpdate` используют общий RPC-клиент приложения
и simulator (отдельного клиентского API в `dev/runtime.js` нет): свежий read,
async updater, undefined без записи, CAS write и максимум четыре повтора после
первой попытки. Повторяются только конфликты, не отзыв прав/закрытие RPC/ошибки
updater; учтён существующий `PLUGIN_STORAGE_CONFLICT` для scene storage.
Устаревший текст квот генерации удалён; типы, README, четыре компилируемых рецепта
по 25–40 строк и generated LLMS обновлены. Для переводного append-виджета явно
описан короткий deadline рендерера и отсутствие публичной invalidation API.
Проверки: **2120/2120** unit/regression tests, включая real private RPC CAS,
CLI и компиляцию рецептов; lint, SDK build, production build и diff-check прошли.
Новый browser run для шага 5 не выполнялся; DOM-only результат шага 4 — 13/13.
Предыдущее предупреждение production build о большом bundle остаётся.
Commit/push и закрытие всего плана не выполнялись; существующие изменения сохранены.

**Файлы для правки:**
- `tools/plugin-sdk/cli.js` и `tools/plugin-sdk/build.js`
- `src/core/plugins/rpcClient.js` и `tools/plugin-sdk/dev/runtime.js`
- `tools/plugin-sdk/types/index.d.ts`
- `src/app/AppShell/PluginGenerationTasks.jsx`
- `tools/plugin-sdk/README.md` и `LLMS.txt` (через `tools/plugin-sdk/build.js`, если он генерирует `dist`/шаблоны)

**Точные требования и контракты:**
1. **Починить `nexustavern-plugin create <dir>` в `tools/plugin-sdk/cli.js`:**
   - Удалить строки `19-20` и `23`, которые падают без файла `nexustavern-plugin-sdk-${version}.tgz` в текущей папке!
   - Подключать SDK в создаваемом проекте напрямую из установленной директории `directory` (`file:...` или копированием готовых файлов пакета SDK из `directory`), чтобы `create` работал из **любой** папки на диске.
2. **Добавить CAS-хелперы `api.storage.update(key, updater)` и `api.history.sceneUpdate(key, updater)`:**
   - Реализовать на клиенте (`rpcClient.js` и `tools/plugin-sdk/dev/runtime.js`):
     1. читает `{ value, revision }` через `read(key)` / `sceneRead(key)`;
     2. вычисляет `nextValue = await updater(value)`; если `nextValue === undefined`, возвращает `{ value, revision }` без записи;
     3. пишет через `write(key, nextValue, revision)` / `sceneWrite(key, nextValue, revision)`;
     4. при ошибке конфликта ревизии (`PLUGIN_STORAGE_CONFLICT` / `PLUGIN_SCENE_CONFLICT`) автоматически повторяет до 4 раз.
3. **Убрать мёртвый текст про лимиты в `src/app/AppShell/PluginGenerationTasks.jsx`:**
   - Удалить из описания модалки генерации устаревшую фразу про `4,096 output tokens / 6 requests/minute / 32,768-token hourly budget`.
4. **Обновить `tools/plugin-sdk/types/index.d.ts` и `LLMS.txt`:**
   - Описать типы для `api.ui.registerButton`, `api.ui.openModal({ id, title, size })`, `api.ui.closeModal()`, `api.ui.modalId`, `api.ui.setOverlayInteractive(boolean)`, `chat.overlay`, `mode: 'append' | 'prepend' | 'replace'` в `registerRenderer`, `api.chat.onMessage`, `api.storage.update`, `api.history.sceneUpdate`.
   - Добавить в `LLMS.txt` 4 коротких готовых копипаст-примера (по 25–40 строк):
     1. Кнопка в тулбаре + именованная модалка со стейтом сцены (`sceneUpdate`) — шаблон «Инвентарь / Зачётка / Заметки»;
     2. Авто-переводчик на `api.chat.onMessage` + `api.connections.request` + вывод плашки через `registerRenderer` (`mode: 'append'`);
     3. Виджет-карточка с градиентом и кнопкой действия внутри сообщения (`data-plugin-action`);
     4. Прозрачный 2D-оверлей `chat.overlay` с броском кубика и `setOverlayInteractive`.

---

### Чеклист проверки после каждого шага

- Прогнать `npm run lint` (должно быть 0 ошибок и 0 ворнингов).
- Прогнать `npm test` и пересобрать SDK (`node tools/plugin-sdk/build.js`, если менялись файлы в `tools/plugin-sdk`).
- Убедиться, что не добавлено ни одного нового искусственного лимита, рейт-лимитера или лишней модалки подтверждения, не указанных в этом ТЗ.
