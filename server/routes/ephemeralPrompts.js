import { Router } from 'express';
import {
  createChatEphemeralPrompt, deleteChatEphemeralPrompt, EphemeralPromptError,
  listChatEphemeralPrompts, replaceChatEphemeralPrompt,
} from '../services/ephemeralPrompts.js';

export const ephemeralPromptsRouter = Router();
const body = (req) => req.body || {};
const query = (req) => req.query;
const respond = (action, input) => async (req, res) => {
  res.json(await action(input(req), req.params.id));
};

ephemeralPromptsRouter.get('/', respond(listChatEphemeralPrompts, query));
ephemeralPromptsRouter.post('/', respond(createChatEphemeralPrompt, body));
ephemeralPromptsRouter.put('/:id', respond(replaceChatEphemeralPrompt, body));
ephemeralPromptsRouter.delete('/:id', respond(deleteChatEphemeralPrompt, query));
ephemeralPromptsRouter.use((error, _req, res, next) => {
  if (!(error instanceof EphemeralPromptError)) return next(error);
  res.status(error.status).json({ error: error.message });
});
