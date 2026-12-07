import React, { useEffect, useState } from 'react';
import { buildChatMessageTimeline } from '@core/chats/chatMessageTimeline.js';
import { TimelineTree } from '../organisms/TimelineTree/TimelineTree.jsx';

export function MessageTimelineShowcase() {
  const [graph, setGraph] = useState(null);
  useEffect(() => {
    let cancelled = false;
    buildChatMessageTimeline([
      { name: 'Elowen', mes: 'Two paths lead into the moonlit forest beneath the silver pines.' },
      { name: 'Traveler', is_user: true, mes: 'Check the compass before moving deeper into the mist.' },
      { name: 'Elowen', mes: 'The needle trembles toward the old stone bridge ahead.' },
      { name: 'Traveler', is_user: true, mes: 'Step onto the moss-covered bridge and listen closely.' },
      { name: 'Elowen', mes: 'Below the arch, the current splits toward the valley and the ridge.' },
      { name: 'Traveler', is_user: true, mes: 'Follow the river.', swipes: ['Follow the river.', 'Climb the hill.', 'Unused choice'], swipe_info: [null, { extra: { nexustavern: { continuation: 'hill' } } }] },
      { name: 'Elowen', mes: 'The river carries a distant song through the reeds.' },
    ], { loadContinuation: async () => [{ name: 'Elowen', mes: 'A lantern glows at the summit above the clouds.' }] })
      .then((next) => { if (!cancelled) setGraph(next); });
    return () => { cancelled = true; };
  }, []);
  return (
    <section>
      <h3 className="bb-sandbox-section-title">Message Timeline</h3>
      <p>One message per node. Only continued swipes create paths.</p>
      <div style={{ height: 560, position: 'relative' }}>
        <TimelineTree messageTimeline={graph || { nodes: [], roots: [], activeNodeIds: [] }}
          activeChatFile={graph?.activeNodeIds.at(-1) || ''} loading={!graph} characterName="Elowen" />
      </div>
    </section>
  );
}