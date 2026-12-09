/* MDCP frontend entry (Vite). Imports the stylesheet and the app modules,
   exposes the names the inline onclick/onsubmit handlers in the templates
   resolve against `window`, registers shell events, then renders.
   The legacy ux.js enhancement runs last, exactly as the second <script>
   in the single-file build did. */
import '../styles/main.css';
import * as state from './state.js';
import * as apiMod from './api.js';
import * as components from './components.js';
import * as views from './views.js';
import * as motion from './motion.js';
import { theme } from './components.js';
import { render, bindShellEvents, startLiveRefresh } from './views.js';

// Inline handlers (onclick="go('home')", onsubmit="signInAs(...)", ...) run
// in global scope, so every module export the templates can name is
// published on window. This keeps the templates byte-identical to before.
Object.assign(window, state, apiMod, components, views, motion);

bindShellEvents();
motion.initMotion(); // workstream C: microinteractions (delegated + observer-driven)
startLiveRefresh(); // ff-features: 60s notifications/tickets poll, paused when tab hidden
const _savedTheme = (() => { try { return localStorage.getItem('mdcp-theme'); } catch (e) { return null; } })();
render();
theme(_savedTheme || 'system');

// The legacy UX script ran after the main script in the single-file build;
// keep that order (it shows the landing page when signed out). The import
// is async, so it is evaluated after the synchronous render()/theme() above.
import('./ux.js');
