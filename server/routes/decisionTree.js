import { Router } from 'express';
import {
  DecisionTreeConfigError, readDecisionTree, saveDecisionTree,
} from '../services/decisionTree.js';

export const decisionTreeRouter = Router();

decisionTreeRouter.get('/', (_req, res) => res.json(readDecisionTree()));

decisionTreeRouter.put('/', async (req, res) => {
  try {
    res.json(await saveDecisionTree(req.body));
  } catch (error) {
    if (error instanceof DecisionTreeConfigError) {
      return res.status(400).json({ error: error.message });
    }
    return res.status(500).json({ error: 'Could not save the decision tree.' });
  }
});
