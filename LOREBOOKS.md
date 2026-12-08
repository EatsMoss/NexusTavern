# NexusTavern — Архитектура и Пошаговый План Разработки Лорбуков (Journal / World Info)

Данный документ фиксирует требования, стандарты Material You (M3), схему хранения внутри JSON-файлов SillyTavern, а также актуальный чеклист того, **что уже реализовано** и **что ещё предстоит сделать** по функционалу лорбуков (`src/core/worlds/`, `src/features/worlds/`, `src/ui/molecules/`, `server/services/world*`).

Все работы выполняются в строгом соответствии с правилами из **[PROJECT.md](./PROJECT.md)** и **[adaptation.md](./adaptation.md)**:
- Чистая модульная архитектура **React 19 + Vite + Node.js**, атомарный UI-Kit (`src/ui/`) без костылей и legacy-кода.
- Строго английский язык во всём UI, комментариях и логах кода.
- Пошаговая реализация с обязательной промежуточной живой проверкой пользователем после каждого шага.

---

## 1. Архитектура хранения и 100% совместимость с SillyTavern

Все нововведения хранятся **непосредственно внутри файла самого лорбука** (`data/default-user/worlds/<name>.json`), не ломая нативный словарь `entries` и сканер SillyTavern:

```json
{
  "entries": {
    "0": { "uid": 0, "key": ["..."], "content": "...", "order": 100 }
  },
  "extensions": {
    "nexustavern": {
      "version": 1,
      "libraryFolder": "Dark Fantasy",
      "libraryOrder": 0,
      "coverImage": "data:image/webp;base64,...",
      "sections": [
        { "id": "sec_1", "title": "Chapter 1", "collapsed": false }
      ],
      "folders": [
        { "id": "fld_1", "title": "Main Heroes", "sectionId": "sec_1", "collapsed": false },
        { "id": "fld_2", "title": "Locations", "sectionId": null, "collapsed": false }
      ],
      "entryPlacement": {
        "0": { "sectionId": "sec_1", "folderId": "fld_1" }
      }
    }
  }
}
```

- **Совместимость с ST**: SillyTavern читает корневой словарь `entries`, игнорируя `extensions.nexustavern`. Все сторонние/неизвестные поля на уровне книги (`rawBookExtra`) и на уровне отдельных записей (`rawExtra`) сохраняются без потерь при любом редактировании и экспорте `.json`.
- **Самодостаточность файла**: квадратная обложка (`1:1`, сжатая до `256×256` WebP), принадлежность к папке библиотеки, порядок сортировки и двухуровневая структура разделов/папок записей путешествуют вместе с `.json`-файлом лорбука при экспорте и импорте.

---

## 2. Что уже сделано ✅

### Базовое ядро, движок сканирования и редактор записей
- [x] **Счётчик токенов и `Definitions → Links`**: после количества записей отображается общий UI-kit `TokenCountChip` с оценкой токенов включённых записей. Отвязка основного лорбука сохраняет явное пустое `extensions.world`, которое не восстанавливается merge-логикой карточки. В `Links` используются существующие `Dropdown.triggerAction` + B2 `unlink` для основного/чатового лорбука; действия блокируются во время сохранения привязок. Обновление привязок и извлечение встроенного лорбука сохраняют несвязанные локальные правки карточки и синхронизируют чистый snapshot; библиотека обновляется после действий из `Links`. Дополнительные привязки очищают старые aliases имени/файла персонажа. Чатовая привязка отображается только после успешного сохранения. Добавлены `tests/cardLoreBindings.test.js`; живая проверка владельцем ожидается.
- [x] **Видимость новых групп и отступы**: после успешного создания секции/папки открытая книга раскрывает родительскую секцию, сбрасывает скрывающие фильтры и прокручивает `VirtualTree` к заголовку новой группы, даже если она ещё не смонтирована. Создание папки библиотеки также сбрасывает поиск и показывает её заголовок. Между карточками лорбуков внутри папки применяется `--bb-space-1` (4 px), как в `PromptManager`; лишний верхний отступ контейнера тома убран только для открытой книги. Добавлены `tests/worldGroupReveal.test.js` и пример `Reveal last entry` в UI-kit. Автопроверки пройдены; живая проверка владельцем ожидается.
- [x] **Перенос внутри лорбука**: записи, папки и секции используют общий `useSortableTreeDrag` из UI-kit, как в `PromptManager` (pointer/touch, ghost, индикатор вставки, сдвиг соседей и автопрокрутка). `VirtualTree` предоставляет геометрию всех логических строк, включая невидимые, и удерживает источник в DOM. Папки переносятся между секциями и корнем вместе с записями; секции остаются в корне. Смешанный порядок папок и записей сохраняется в `extensions.nexustavern.treeOrder`, приоритеты сканирования и содержимое записей не меняются. Витрина на 3 000 записей поддерживает перенос; добавлены `tests/worldEntryTree.test.js`. Живая проверка владельцем ожидается.
- [x] **Оптимизация списка энтри**: `JournalEntryTree` использует переиспользуемый UI-kit `VirtualTree` с оконным рендерингом корневых строк, разделов и вложенных папок, overscan, измерением видимых строк через `ResizeObserver` и rAF-батчингом. Источник перетаскивания удерживается в DOM. Пример на 3 000 записей добавлен в UI-kit; геометрия и интеграция покрыты `tests/virtualTree.test.js`. Поиск/фильтры сохраняют иерархию и временно раскрывают группы с совпадениями без изменения сохранённого состояния; строки мемоизированы, выделение проверяется через `Set`. Автопроверки пройдены; живая проверка владельцем ещё ожидается.
- [x] **Изоморфный движок World Info** (`src/core/worlds/worldInfoEngine.js`, `worldInfoMatchers.js`, `worldInfoEntryCodec.js`, `worldInfoSerializer.js`, `server/services/worldInfoScanner.js`):
  - Поддержка стратегий `Always Active (Constant)`, `Keyword / Regex (/.../flags)` и `Vectorized`, вторичных ключей (`AND ANY`, `AND ALL`, `NOT ALL`, `NOT ANY`), Unicode/кириллических границ слов, рекурсии, групп включения (`Inclusion Groups` + `Prioritize` / веса), таймеров (`Sticky`, `Cooldown`, `Delay`) и процентного/жёсткого бюджета контекста.
  - Интеграция в компилятор промпта (`promptCompiler.js`). По запросу владельца `Live Scan Tester` удалён из интерфейса вместе с его состоянием и preview API; движок сканирования для генерации сохранён.
- [x] **Исправление состояния `Unsaved changes` в редакторе записей (`LoreEntryEditorSheet.jsx`)**:
  - Устранён баг с вечно висящей плашкой `Unsaved changes`: рендер `UnsavedChangesBar` приведён к единому условному контракту UI-Kit (`{(isDirty || saving) && <UnsavedChangesBar ... />}` с пропами `label`, `ariaLabel`, `saveLabel`, `saving`), выровнено сравнение снапшотов `isDirty` для новых и существующих записей и добавлена защита при сохранении.

### Шаг L1 — Оформление папок и Drag & Drop в Библиотеке ✅
- [x] **Единый визуальный язык папок и вложенности как в `PromptManager` (`CollapsibleTreeGroup` / UI-Kit)**:
  - Реализован `CollapsibleTreeGroup` с поддержкой `variant="section"` и `variant="folder"`, уровнями вложенности, ручками захвата (`gripVertical`), счётчиками и групповыми тумблерами.
  - Обновлена витрина в `TokenSandbox`.
- [x] **Плавный Drag & Drop папок и лорбуков в `JournalHubView`**:
  - Реализована физика перетаскивания на базе pointer/touch с поддержкой `long-press`.
  - Поддержка перемещения книг между папками, изменения порядка папок и книг в корне.
  - Сохранение кастомного порядка (`libraryOrder` / `libraryFolderOrder`) в `extensions.nexustavern`.

### Первичная реализация обложек, привязки к персонажам и схемы `extensions.nexustavern`
- [x] **Модель организации `src/core/worlds/worldBookOrganization.js` + unit-тесты (`tests/worldInfoEngine.test.js`)**:
  - Lossless чтение/мерж `extensions.nexustavern` внутри `rawBookExtra`, группировка библиотеки и построение 2-уровневого дерева `Раздел -> Папка -> Записи` с авто-очисткой осиротевших `uid`.
- [x] **Квадратные обложки лорбуков (`1:1`)**:
  - Кроп через штатный `ImageCropModal` (`aspectRatio: 1`) + авто-сжатие `compressDataUrlForBookCover` (`256×256` WebP) с хранением внутри `worlds/<name>.json`.
  - Отображение квадратной обложки в карточке списка `LorebookRow` (`42×42px`), в `Active in Current Chat` (`30×30px`), в шапке открытого лорбука (`38×38px`) и в модалке создания книги.
- [x] **Привязка лорбука к персонажам в стиле страницы `Prompts` (`LorebookRow`, `JournalBookView`, `worldStore.js`, `cardStore.js`, `useCharacterWorkspace.js`)**:
  - Только списочный вид карточек (без `2:3` плиток).
  - Справа на карточке лорбука перед тумблером `Global` выстроена цепочка со страницы `Prompts` (`PresetVaultInspector` / `CharacterBindingBar`):
    `[AvatarStack привязанных персов] -> [Круглая кнопка link привязки к активному персу] -> [Switch Global] -> [⋮ KebabMenu]`.


---

## 3. Что ещё нужно сделать (Пошаговый план работ) 📋

### Шаг L2 — Приведение экрана `Scan & Budget Rules` к эталонным стилям `Settings` и `Prompts > Samplers` (`JournalScanSettingsView.jsx`)
- [ ] **Рефакторинг `src/features/worlds/JournalScanSettingsView.jsx` под каноничный UI-Kit `Settings` + `PresetSamplersTab`**:
  - Заменить некорректные конструкции `<SettingsCard><Slider /></SettingsCard>` на эталонные строки **`<Slider variant="row" label="..." description="..." defaultValue={...} unit="..." />`**, как в `Prompts > Samplers` (`PresetSamplersTab.jsx`) и `Settings` (`LayoutAndSurfacesSection.jsx` / `ChatAndAiSection.jsx`), с поддержкой сброса к `defaultValue` и чистым числовым полем справа.
  - Оформить зависимые настройки рекурсии (`Recursive Scanning` -> `Max Recursion Steps`) через **`SettingsExpander` + `Slider variant="row"` / `SettingsSubRow`**, точно как `Smooth Word-Paced Streaming` и `Chain-of-Thought` на вкладке `Settings -> Chat & AI`.
  - Оформить секцию бюджета (`Context Budget %` с `unit="%"`, `Hard Token Cap` с `unit="tok"`, `Min Activations` + `Max Depth` при необходимости) и булевы переключатели (`Include Speaker Names`, `Case-Sensitive Keys`, `Match Whole Words`, `Group Scoring`, `Overflow Alert`) в единой плоской M3-сетке `SettingsGroup` с иконками групп (`icon="comments"`, `icon="sliders"`), без лишних вложенных рамок.
- **Живая проверка Шага L2**: визуальное и тактильное совпадение `Scan & Budget Rules` со вкладками `Settings` и `Prompts > Samplers` в Dark и Light темах.

---

### Шаг L3 — Двухуровневая система сворачиваемых Разделов (`Sections`) и Папок (`Folders`) для записей внутри лорбука (`JournalBookView` + `LoreEntryEditorSheet`)
- [ ] **Двухуровневая иерархия внутри открытого лорбука (`JournalBookView.jsx`) в стиле `PromptManager`**:
  - **Уровень 1 — Сворачиваемые Разделы (`Sections`)** (например: *«Персонажи»*, *«Глава 1»*, *«Глава 2»*) в оформлении Level-1 группы `PromptManager`:
    - Сворачивание/разворачивание (сохраняется в `extensions.nexustavern.sections[].collapsed`), счётчик записей и суммарных токенов активных записей, групповой `Switch` включения/выключения всех записей раздела одним кликом, быстрые кнопки `+ Entry` / `+ Folder` и `⋮` меню (`Rename Section`, `Add Subfolder`, `Ungroup Section`).
  - **Уровень 2 — Сворачиваемые Папки (`Folders`)** (например: *«Главные герои»*, *«НПС»*, *«Локации»*) в оформлении Level-2 группы `PromptManager` (`.is-level-2`), которые могут располагаться **как внутри любого Раздела**, так и **самостоятельно в корне книги**:
    - Сворачивание/разворачивание, счётчик записей и токенов, групповой `Switch` вкл/выкл записей папки, кнопка `+ Entry` сразу в эту папку и `⋮` меню (`Rename Folder`, `Move to Section...`, `Ungroup Folder`).
- [ ] **Drag & Drop и управление размещением записей**:
  - Перетаскивание разделов, папок и записей (`LoreEntryRow`): изменение порядка, перетаскивание записей между папками, разделами и корнем книги, а также перетаскивание папки внутрь раздела или из раздела в корень.
  - Выбор `Section / Folder` прямо в редакторе записи (`LoreEntryEditorSheet.jsx`) с корректным отслеживанием `UnsavedChangesBar`.
  - Быстрый перенос записей через `⋮` меню строки и массовый перенос выделенных записей в Раздел / Папку через `MultiSelectBar`.
  - Авто-раскрытие совпавших разделов и папок при активном поиске или фильтре в книге (`forceOpen`).
- **Живая проверка Шага L3**: создание разделов и подпапок внутри книги, групповые тумблеры вкл/выкл, Drag & Drop разделов/папок/записей, редактирование привязки к папке в `LoreEntryEditorSheet`, проверка сохранения всей структуры внутри `worlds/<name>.json` и работы сканера в чате.
