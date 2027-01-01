/**
 * Native data contracts shared by HTTP adapters and workspace scenarios.
 * Additional fields are preserved by codecs; these are the fields consumed here.
 * @typedef {Object} StoredChatMessage
 * @property {number} index Zero-based index in the active JSONL continuation.
 * @property {string} mes Native message text, including supported markup.
 * @property {string} name Stored speaker name.
 * @property {boolean} [is_user]
 * @property {boolean} [is_system]
 * @property {number} [swipe_id]
 * @property {number} [swipe_count]
 * @property {Array<Object>} [attachments]
 * @property {Object|null} [checkpoint]
 */

/**
 * @typedef {Object} ChatWindow
 * @property {boolean} found
 * @property {string} fileName Storage filename, not a display title.
 * @property {StoredChatMessage[]} messages
 * @property {number} totalMessages
 * @property {number} startIndex Inclusive visible index.
 * @property {number} endIndex Exclusive visible index.
 * @property {boolean} hasMoreOlder
 * @property {boolean} [hasMoreNewer]
 * @property {Object} [chatMetadata]
 * @property {Array<Object>} [checkpoints]
 * @property {boolean} [continuationChanged]
 */

/**
 * @typedef {Object} CharacterCard
 * @property {string} avatar Native storage identity; never the display name.
 * @property {string} name
 * @property {string} [description]
 * @property {string} [first_mes]
 * @property {string[]} [alternate_greetings]
 * @property {string[]} [group_only_greetings]
 * @property {Object} [extensions] Unknown extension fields must survive edits.
 * @property {Object} [characterMeta] Private metadata outside the native card.
 */

/**
 * Motion callbacks are awaited where required by the scenario. A stale request
 * must be checked again after an awaited callback, before committing messages.
 * @typedef {Object} MessageMutationOptions
 * @property {function(): (void|Promise<void>)} [onStart]
 * @property {function(ChatWindow): (void|Promise<void>)} [onBeforeCommit]
 * @property {function(): (void|Promise<void>)} [onAfterCommit]
 */

/**
 * @typedef {Object} WorkspaceGuardBridge
 * @property {string|null} activeKind Application-owned active editor identity.
 * @property {boolean} isCardDirty The current character editor's dirty state.
 */

/**
 * @typedef {Object} ApiErrorBody
 * @property {false} ok
 * @property {string} code Stable machine-readable error code.
 * @property {string} error Safe human-readable message.
 */

export {};