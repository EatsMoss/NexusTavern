import { Router } from 'express';
import {
  createChatEphemeralPrompt,
  deleteChatEphemeralPrompt,
  EphemeralPromptError,
  listChatEphemeralPrompts,
  replaceChatEphemeralPrompt,
} from '../services/ephemeralPrompts.js';

export const ephemeralPromptsRouter = Router();

function respond(action) {
  return async (req, res, next) => {
    try {
      res.json(await action(req));
    } catch (error) {
      if (!(error instanceof EphemeralPromptError)) return next(error);
      res.status(error.status).json({ error: error.message });
    }
  };
}

ephemeralPromptsRouter.get('/', respond((req) => listChatEphemeralPrompts(req.query)));
ephemeralPromptsRouter.post('/', respond((req) => createChatEphemeralPrompt(req.body || {})));
ephemeralPromptsRouter.put('/:id', respond((req) =>
  replaceChatEphemeralPrompt(req.body || {}, req.params.id),
));
ephemeralPromptsRouter.delete('/:id', respond((req) =>
  deleteChatEphemeralPrompt(req.query, req.params.id),
));
