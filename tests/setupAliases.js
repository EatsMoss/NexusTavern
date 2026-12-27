import { register } from 'node:module';
import '../server/utils/paths.js';

register('./aliasLoader.js', import.meta.url);
