import React, { useState } from 'react';
import {
  Badge,
  Button,
  Icon,
  Input,
  Switch,
} from '@ui/index.js';

export function LiveScanTesterCard({
  bookName = '',
  hasActiveChat = false,
  liveScanResult = null,
  scanning = false,
  onRunScan,
  onClearScan,
}) {
  const [sampleText, setSampleText] = useState('');
  const [includeActiveStack, setIncludeActiveStack] = useState(true);

  const handleRun = (e) => {
    e?.preventDefault?.();
    onRunScan?.({
      customText: sampleText,
      useActiveContext: includeActiveStack,
    });
  };

  const activated = liveScanResult?.activated || [];
  const bookHits = bookName
    ? activated.filter(
        (x) => String(x.bookName || '').toLowerCase() === String(bookName).toLowerCase(),
      )
    : activated;

  return (
    <form className="bb-lore-tester" onSubmit={handleRun}>
      <div className="bb-lore-tester__head">
        <div className="bb-lore-tester__title">
          <Icon name="bolt" size={14} />
          <span>Live Scan Tester</span>
          {liveScanResult && (
            <Badge
              size="xs"
              variant={activated.length > 0 ? 'saved' : 'neutral'}
              mono
            >
              {bookName && includeActiveStack
                ? `${bookHits.length} in book · ${activated.length} total`
                : `${activated.length} matched`}{' '}
              ({liveScanResult.totalTokens || 0} tok)
            </Badge>
          )}
        </div>

        <Switch
          bare
          size="sm"
          inlineLabel="Include Chat & Global"
          title="Scan alongside active chat messages and globally enabled lorebooks"
          checked={includeActiveStack}
          onChange={setIncludeActiveStack}
        />
      </div>

      <div className="bb-lore-tester__row">
        <div className="bb-lore-tester__input">
          <Input
            size="sm"
            value={sampleText}
            onChange={(e) => setSampleText(e.target.value)}
            placeholder={
              hasActiveChat
                ? 'Optional test message (or click Test to scan current chat)...'
                : 'Type a sample message to see which entries fire...'
            }
          />
        </div>
        <Button
          type="submit"
          variant="b1"
          emphasis="tonal"
          size="sm"
          icon="bolt"
          disabled={scanning}
        >
          {scanning ? 'Scanning...' : 'Test'}
        </Button>
        {liveScanResult && (
          <Button
            type="button"
            variant="b2"
            size="sm"
            icon="close"
            title="Clear scan highlights"
            onClick={() => onClearScan?.()}
          />
        )}
      </div>
    </form>
  );
}
