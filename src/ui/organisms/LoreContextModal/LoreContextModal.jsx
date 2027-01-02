import React, { useMemo, useState } from 'react';
import { Modal } from '../Modal/Modal.jsx';
import { Button } from '../../atoms/Button/Button.jsx';
import { Badge } from '../../atoms/Badge/Badge.jsx';
import { Icon } from '../../atoms/Icon/Icon.jsx';
import { Input } from '../../atoms/Input/Input.jsx';
import { ToggleGroup } from '../../molecules/ToggleGroup/ToggleGroup.jsx';
import { TokenCountChip } from '../../molecules/TokenCountChip/TokenCountChip.jsx';
import { loreMechanismLabel } from '../../../core/lore/retrievalDiagnostics.js';
import './LoreContextModal.css';

const VIEW_OPTIONS = [
  { value: 'entries', label: 'Entries' },
  { value: 'combined', label: 'Full Text' },
];

const numeric = (value) => typeof value === 'number' && Number.isFinite(value);

export function formatLoreTriggerChip(item = {}) {
  if (item.matchedKey) return `Key: ${item.matchedKey}`;
  if (item.strategy === 'constant' && (!item.mechanism || item.mechanism === 'constant')) {
    return 'Always';
  }
  return loreMechanismLabel(item.mechanism || item.strategy || '') || 'Lore';
}

export function LoreContextModal({
  open = false,
  onClose,
  title = 'Lorebook Context',
  subtitle = '',
  entries = [],
  totalTokens = null,
  budgetTokens = null,
  activatedRawTokens = null,
  retentionPercent = null,
  onOpenEntry = null,
}) {
  const [view, setView] = useState('entries');
  const [query, setQuery] = useState('');
  const [copiedId, setCopiedId] = useState('');
  const [expandedMap, setExpandedMap] = useState({});
  const [scrollTick, setScrollTick] = useState(0);

  const list = useMemo(() => (Array.isArray(entries) ? entries : []), [entries]);
  const hasAnyContent = useMemo(
    () => list.some((item) => typeof item?.content === 'string' && item.content.trim().length > 0),
    [list],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return list;
    return list.filter((item) => {
      const hay = [
        item.title,
        item.book,
        item.matchedKey,
        item.mechanism,
        item.strategy,
        item.content,
      ]
        .filter(Boolean)
        .join('\n')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [list, query]);

  const combinedText = useMemo(() => {
    if (!hasAnyContent) return '';
    return list
      .filter((item) => typeof item?.content === 'string' && item.content.trim().length > 0)
      .map((item) => {
        const heading = item.title || 'Untitled entry';
        const book = item.book ? ` (${item.book})` : '';
        const text = item.content.trim();
        if (text.startsWith(heading) || text.startsWith(`[${heading}]`)) return text;
        return `### ${heading}${book}\n${text}`;
      })
      .join('\n\n---\n\n');
  }, [list, hasAnyContent]);

  const copyText = (text, key) => {
    if (!text || !navigator?.clipboard?.writeText) return;
    navigator.clipboard.writeText(text).catch(() => {});
    setCopiedId(key);
    setTimeout(() => setCopiedId((prev) => (prev === key ? '' : prev)), 1400);
  };

  const countLabel = `${list.length} ${list.length === 1 ? 'entry' : 'entries'}`;
  const resolvedSubtitle = subtitle || countLabel;

  return (
    <Modal
      open={open}
      title={title}
      subtitle={resolvedSubtitle}
      icon="bookAtlas"
      width={780}
      onClose={onClose}
      scrollWatchValue={`${view}:${query}:${filtered.length}:${scrollTick}`}
      footer={
        <div className="bb-lore-modal__footer">
          {hasAnyContent && (
            <Button
              size="sm"
              variant="b1"
              emphasis="outlined"
              icon={copiedId === 'all' ? 'check' : 'copy'}
              onClick={() => copyText(combinedText, 'all')}
            >
              {copiedId === 'all' ? 'Copied All' : 'Copy Full Context'}
            </Button>
          )}
          <Button size="sm" variant="b1" emphasis="filled" onClick={onClose}>
            Close
          </Button>
        </div>
      }
    >
      <div className="bb-lore-modal">
        <div className="bb-lore-modal__summary">
          <div className="bb-lore-modal__chips">
            {numeric(totalTokens) && (
              <TokenCountChip tokens={totalTokens} label="Injected lore tokens" prefix="Injected " />
            )}
            {numeric(budgetTokens) && (
              <TokenCountChip tokens={budgetTokens} label="Lore budget limit" prefix="Limit " />
            )}
            {numeric(activatedRawTokens) && activatedRawTokens > 0 && (
              <TokenCountChip
                tokens={activatedRawTokens}
                label="Raw activated lore before retention"
                prefix={numeric(retentionPercent) ? `Raw (${retentionPercent}%) ` : 'Raw '}
              />
            )}
          </div>
          <ToggleGroup
            title="Lore view mode"
            size="sm"
            columns={2}
            options={VIEW_OPTIONS}
            value={view}
            onChange={setView}
          />
        </div>

        {view === 'entries' ? (
          <>
            {list.length > 3 && (
              <div className="bb-lore-modal__search">
                <Input
                  value={query}
                  placeholder="Filter by title, book, trigger, or text…"
                  aria-label="Filter lore entries"
                  onChange={(event) => setQuery(event.target.value)}
                />
              </div>
            )}

            <div className="bb-lore-modal__list">
              {filtered.length === 0 && (
                <p className="bb-lore-modal__empty">
                  {list.length === 0 ? 'No lorebook entries were injected.' : 'No entries match your filter.'}
                </p>
              )}

              {filtered.map((item, idx) => {
                const entryKey = `${item.book || 'lore'}-${item.uid ?? idx}-${idx}`;
                const hasText = typeof item.content === 'string' && item.content.trim().length > 0;
                const isOpen = expandedMap[entryKey] ?? (filtered.length <= 3);
                return (
                  <details
                    key={entryKey}
                    className="bb-lore-modal__entry"
                    open={isOpen}
                    onToggle={(event) => {
                      const nextOpen = event.currentTarget.open;
                      setExpandedMap((prev) =>
                        prev[entryKey] === nextOpen ? prev : { ...prev, [entryKey]: nextOpen },
                      );
                      setScrollTick((tick) => tick + 1);
                    }}
                  >
                    <summary className="bb-lore-modal__entry-summary">
                      <span className="bb-lore-modal__entry-main">
                        <span className="bb-lore-modal__entry-title">
                          {item.title || 'Untitled entry'}
                        </span>
                        {item.book && <span className="bb-lore-modal__entry-book">{item.book}</span>}
                      </span>
                      <span className="bb-lore-modal__entry-meta">
                        <Badge size="xs" variant="tonal">
                          {formatLoreTriggerChip(item)}
                        </Badge>
                        {item.wholeEntry === false && (
                          <Badge size="xs" variant="outline">
                            Excerpt
                          </Badge>
                        )}
                        {numeric(item.tokens) && (
                          <span className="bb-lore-modal__entry-tokens">~{item.tokens} tok</span>
                        )}
                      </span>
                    </summary>

                    <div className="bb-lore-modal__entry-body">
                      <div className="bb-lore-modal__entry-actions">
                        {hasText && (
                          <Button
                            size="xs"
                            variant="b1"
                            emphasis="outlined"
                            icon={copiedId === entryKey ? 'check' : 'copy'}
                            onClick={() => copyText(item.content, entryKey)}
                          >
                            {copiedId === entryKey ? 'Copied' : 'Copy'}
                          </Button>
                        )}
                        {onOpenEntry && item.book && item.uid != null && (
                          <Button
                            size="xs"
                            variant="b1"
                            emphasis="outlined"
                            icon="externalLink"
                            onClick={() => {
                              onClose?.();
                              onOpenEntry(item);
                            }}
                          >
                            Open in Journal
                          </Button>
                        )}
                      </div>

                      {hasText ? (
                        <pre className="bb-lore-modal__code">{item.content}</pre>
                      ) : (
                        <p className="bb-lore-modal__missing">
                          <Icon name="info" size={13} />
                          <span>
                            Full text was not saved for this older message. New messages and Lore Inspector include full text.
                          </span>
                        </p>
                      )}
                    </div>
                  </details>
                );
              })}
            </div>
          </>
        ) : (
          <div className="bb-lore-modal__combined">
            {hasAnyContent ? (
              <pre className="bb-lore-modal__code bb-lore-modal__code--full">{combinedText}</pre>
            ) : (
              <p className="bb-lore-modal__empty">
                Full text was not saved for this older message. New messages and Lore Inspector include full text.
              </p>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
