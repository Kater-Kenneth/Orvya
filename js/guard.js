// For pages that need a signed-in user but have no other script. The page body is hidden until the server confirms the session.
import { requireAuth } from './auth.js';
const user = await requireAuth();
if (user) document.getElementById('main').hidden = false;
