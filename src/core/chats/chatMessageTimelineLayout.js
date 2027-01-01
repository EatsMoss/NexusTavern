const MIN_COLLAPSIBLE_CHAIN_LENGTH = 4;

function toExpandedSet(expandedChainIds) {
  if (!expandedChainIds) return new Set();
  if (expandedChainIds instanceof Set) return expandedChainIds;
  if (Array.isArray(expandedChainIds)) return new Set(expandedChainIds);
  return new Set();
}

function projectMessageLayoutNode(node, nodeWidth, nodeHeight, extra = null) {
  const resolvedParent = extra?.parentId !== undefined ? extra.parentId : node.parentId;
  const resolvedCheckpoint =
    extra?.checkpoint !== undefined
      ? extra.checkpoint
      : node.checkpoint || node.message?.checkpoint || null;
  return {
    ...node,
    ...(extra || {}),
    checkpoint: resolvedCheckpoint,
    fileName: node.id,
    parentFile: resolvedParent,
    parentId: resolvedParent,
    rootFile: 'message-timeline',
    familyIndex: 0,
    depth: node.index,
    messageCount: node.index + 1,
    timestampMs: Date.parse(node.message.send_date) || 0,
    baseTitle: node.message.name || (node.message.is_user ? 'User' : 'Character'),
    timelineTitle: 'Current chat',
    lastMessage: node.message,
    lastPreview: node.message.mes,
    lastSendDate: node.message.send_date,
    width: nodeWidth,
    height: nodeHeight,
    children: [],
  };
}

/**
 * Adapt message identities to the timeline canvas layout contract.
 * Long fork-free linear segments (>= 4 consecutive single-path messages) collapse into:
 *   1. First message of the chain (root or right after a fork)
 *   2. Interactive summary node showing how many middle messages are collapsed
 *   3. Last message of the chain (right before the next fork or branch leaf)
 */
export function buildChatMessageTimelineLayout(
  graph,
  {
    orientation = 'horizontal',
    nodeWidth = 264,
    nodeHeight = 84,
    collapsedNodeWidth = 236,
    collapsedNodeHeight = 88,
    collapseChains = true,
    expandedChainIds = null,
  } = {},
) {
  const vertical = orientation === 'vertical';
  const rawNodes = Array.isArray(graph?.nodes) ? graph.nodes : [];
  const rawById = new Map(rawNodes.map((node) => [node.id, node]));
  const expandedSet = toExpandedSet(expandedChainIds);
  const nodes = [];
  const childIdsByLayoutId = new Map();
  const collapsibleChainIds = [];

  if (!collapseChains || rawNodes.length === 0) {
    for (const raw of rawNodes) {
      nodes.push(projectMessageLayoutNode(raw, nodeWidth, nodeHeight));
      childIdsByLayoutId.set(raw.id, Array.isArray(raw.children) ? raw.children.slice() : []);
    }
  } else {
    for (const raw of rawNodes) {
      const parent = raw.parentId ? rawById.get(raw.parentId) : null;
      const isChainStart = !parent || (parent.children?.length || 0) > 1;
      if (!isChainStart) continue;

      const chain = [raw];
      let cursor = raw;
      while (Array.isArray(cursor.children) && cursor.children.length === 1) {
        const next = rawById.get(cursor.children[0]);
        if (!next) break;
        chain.push(next);
        cursor = next;
      }

      if (chain.length === 1) {
        nodes.push(projectMessageLayoutNode(chain[0], nodeWidth, nodeHeight));
        childIdsByLayoutId.set(chain[0].id, (chain[0].children || []).slice());
        continue;
      }

      // Checkpoints act as fixed visible landmarks and never collapse inside a summary node.
      const anchorIndices = [0];
      for (let i = 1; i < chain.length - 1; i += 1) {
        if (chain[i].checkpoint || chain[i].message?.checkpoint) {
          anchorIndices.push(i);
        }
      }
      anchorIndices.push(chain.length - 1);

      const intervals = [];
      for (let s = 0; s < anchorIndices.length - 1; s += 1) {
        const a = anchorIndices[s];
        const b = anchorIndices[s + 1];
        const segLen = b - a + 1;
        const isCollapsible = segLen >= MIN_COLLAPSIBLE_CHAIN_LENGTH;
        const chainId = `chain:${chain[a].id}`;
        if (isCollapsible) collapsibleChainIds.push(chainId);
        const isExpanded = isCollapsible && expandedSet.has(chainId);
        const expandedMeta = isExpanded
          ? {
              expandedChainId: chainId,
              expandedChainCount: segLen - 2,
              chainStartNodeId: chain[a].id,
            }
          : null;
        intervals.push({ a, b, segLen, isCollapsible, chainId, isExpanded, expandedMeta });
      }

      nodes.push(
        projectMessageLayoutNode(chain[0], nodeWidth, nodeHeight, intervals[0].expandedMeta),
      );

      for (let s = 0; s < intervals.length; s += 1) {
        const { a, b, isCollapsible, chainId, isExpanded, expandedMeta } = intervals[s];
        const nextExpandedMeta = intervals[s + 1]?.expandedMeta || expandedMeta;
        const firstRaw = chain[a];
        const lastRaw = chain[b];

        if (isCollapsible && !isExpanded) {
          const hidden = chain.slice(a + 1, b);
          const collapsedId = `timeline-collapsed-${firstRaw.id}`;
          childIdsByLayoutId.set(firstRaw.id, [collapsedId]);

          nodes.push({
            id: collapsedId,
            fileName: collapsedId,
            parentId: firstRaw.id,
            parentFile: firstRaw.id,
            rootFile: 'message-timeline',
            familyIndex: 0,
            isCollapsedChain: true,
            chainId,
            chainStartNodeId: firstRaw.id,
            chainEndNodeId: lastRaw.id,
            collapsedCount: hidden.length,
            startIndex: hidden[0].index,
            endIndex: hidden[hidden.length - 1].index,
            hiddenNodeIds: hidden.map((item) => item.id),
            active: hidden.some((item) => Boolean(item.active)),
            index: hidden[0].index,
            depth: hidden[0].index,
            messageCount: hidden[hidden.length - 1].index + 1,
            timestampMs: 0,
            baseTitle: `${hidden.length} messages collapsed`,
            timelineTitle: 'Current chat',
            lastMessage: null,
            lastPreview: '',
            lastSendDate: '',
            width: collapsedNodeWidth,
            height: collapsedNodeHeight,
            children: [],
          });
          childIdsByLayoutId.set(collapsedId, [lastRaw.id]);

          nodes.push(
            projectMessageLayoutNode(lastRaw, nodeWidth, nodeHeight, {
              ...(nextExpandedMeta || {}),
              parentId: collapsedId,
            }),
          );
        } else {
          childIdsByLayoutId.set(firstRaw.id, [chain[a + 1].id]);
          for (let k = a + 1; k < b; k += 1) {
            nodes.push(projectMessageLayoutNode(chain[k], nodeWidth, nodeHeight, expandedMeta));
            childIdsByLayoutId.set(chain[k].id, [chain[k + 1].id]);
          }
          nodes.push(
            projectMessageLayoutNode(lastRaw, nodeWidth, nodeHeight, nextExpandedMeta),
          );
        }
      }

      const finalRaw = chain[chain.length - 1];
      childIdsByLayoutId.set(finalRaw.id, (finalRaw.children || []).slice());
    }
  }
  const byFile = new Map(nodes.map((node) => [node.id, node]));
  const roots = (graph?.roots || []).map((id) => byFile.get(id)).filter(Boolean);
  const edges = [];
  for (const node of nodes) {
    const childIds = childIdsByLayoutId.get(node.id) || [];
    node.children = childIds.map((id) => byFile.get(id)).filter(Boolean);
    if (node.parentId && byFile.has(node.parentId)) {
      edges.push({
        id: `${node.parentId}->${node.id}`,
        from: byFile.get(node.parentId),
        to: node,
        rootFile: node.rootFile,
        familyIndex: 0,
      });
    }
  }

  // Pass 1: iterative postorder assigns cross-axis lanes safely for 12,000+ messages.
  const tasks = roots.slice().reverse().map((node) => ({ node, visited: false }));
  let lane = 0;
  while (tasks.length) {
    const { node, visited } = tasks.pop();
    if (!visited && node.children.length) {
      tasks.push({ node, visited: true });
      for (const child of node.children.slice().reverse()) tasks.push({ node: child, visited: false });
      continue;
    }
    node.lane = node.children.length
      ? (node.children[0].lane + node.children.at(-1).lane) / 2
      : lane++;
  }

  // Pass 2: iterative preorder computes exact world coordinates using per-node widths/heights.
  let w = 400;
  let h = 240;
  const placeQueue = roots.slice().reverse().map((root) => ({ node: root, parent: null, visualDepth: 0 }));
  while (placeQueue.length) {
    const { node, parent, visualDepth } = placeQueue.pop();
    const curW = node.width || nodeWidth;
    const curH = node.height || nodeHeight;
    node.visualDepth = visualDepth;
    if (vertical) {
      const colCenterX = 32 + node.lane * (nodeWidth + 24) + nodeWidth / 2;
      node.x = colCenterX - curW / 2;
      node.y = parent
        ? parent.y + (parent.height || nodeHeight) / 2 + 64 + curH / 2
        : 40 + curH / 2;
    } else {
      node.x = parent ? parent.x + (parent.width || nodeWidth) + 96 : 48;
      node.y = 40 + nodeHeight / 2 + node.lane * (nodeHeight + 28);
    }
    w = Math.max(w, node.x + curW + 120);
    h = Math.max(h, node.y + curH / 2 + 96);
    for (let i = node.children.length - 1; i >= 0; i -= 1) {
      placeQueue.push({ node: node.children[i], parent: node, visualDepth: visualDepth + 1 });
    }
  }

  return {
    nodes,
    edges,
    roots,
    byFile,
    orientation,
    bounds: { w, h },
    totalGraphMessages: rawNodes.length,
    collapsibleChainIds,
    collapsibleChainCount: collapsibleChainIds.length,
  };
}

export function getChatMessageTimelinePath(graph, nodeId) {
  const byId = new Map((graph?.nodes || []).map((node) => [node.id, node]));
  const path = [];
  let node = byId.get(nodeId);
  if (!node) throw new Error('Timeline message not found');
  const visited = new Set();
  while (node) {
    if (visited.has(node.id)) throw new Error('Cyclic timeline message path');
    visited.add(node.id);
    path.push({ index: node.index, swipeId: node.swipeId });
    node = node.parentId ? byId.get(node.parentId) : null;
  }
  return path.reverse();
}