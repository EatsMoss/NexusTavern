import React from 'react';
import { TimelineBranchList } from '../../src/ui/organisms/TimelineBranchList/TimelineBranchList.jsx';

export function TimelineStartFixture() {
  return <main style={{ width: 'min(320px, 100%)', height: '90vh', margin: '12px auto' }}>
    <button type="button">Outside story</button>
    <TimelineBranchList chatCardId="Fixture.json" characterName="Fixture"
      chats={[{ fileName: 'story.jsonl', customTimelineTitle: 'Fixture story', introTitle: 'Forest arrival',
        messageCount: 3, firstPreview: 'A winding path led through the forest. '.repeat(5), lastPreview: 'Latest reply' }]}
      onSelectChatFile={() => { throw new Error('Reading a start must not select a chat'); }} />
  </main>;
}