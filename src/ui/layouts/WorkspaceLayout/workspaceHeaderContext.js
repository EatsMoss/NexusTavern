import { createContext } from 'react';

// Lets header edge actions use workspace geometry without depending on app composition.
export const WorkspaceHeaderContext = createContext(null);