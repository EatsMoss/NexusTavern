import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createApp } from '../../server/app.js';
import { DEFAULT_USER_DIR } from '../../server/utils/paths.js';

assert.equal(fs.existsSync(DEFAULT_USER_DIR), false);
createApp();
assert.equal(fs.existsSync(DEFAULT_USER_DIR), false);
console.log('App import and configuration are side-effect free.');