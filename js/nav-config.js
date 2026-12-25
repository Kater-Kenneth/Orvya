// Single source of truth for navigation. Pure data (no DOM); each module has a brand tone so tests can verify every destination exists.
export const HOME = { id: 'home', label: 'Home', href: 'index.html', icon: 'home' };
export const MODULES = [
  { id: 'community', label: 'Community', href: 'community.html', icon: 'community', tone: 'lime' },
  { id: 'opportunities', label: 'Opportunities', href: 'opportunities.html', icon: 'briefcase', tone: 'amber' },
  { id: 'marketplace', label: 'Marketplace', href: 'marketplace.html', icon: 'store', tone: 'cyan' },
  { id: 'campus', label: 'Campus', href: 'campus.html', icon: 'campus', tone: 'pink' },
  { id: 'innovation', label: 'Innovation', href: 'innovation.html', icon: 'bulb', tone: 'violet' },
  { id: 'politics', label: 'Politics', href: 'politics.html', icon: 'politics', tone: 'sky' },
];
export const AUTH = { login: 'login.html', register: 'register.html', forgot: 'forgot-password.html', reset: 'reset-password.html', callback: 'auth-callback.html',
  notifications: 'notifications.html', search: 'search.html', settings: 'settings.html', profile: 'profile.html', chats: 'chats.html', followers: 'followers.html' };
export const FOOTER_LINKS = [
  { label: 'About', href: 'about.html' }, { label: 'Contact', href: 'contact.html' }, { label: 'Guidelines', href: 'guidelines.html' },
  { label: 'Privacy Policy', href: 'privacy.html' }, { label: 'Terms', href: 'terms.html' },
  { label: 'Politics', href: 'politics.html' }, { label: 'Report Abuse', href: 'report.html' },
];
export const BOTTOM_NAV = [
  { id: 'chats', label: 'Chats', href: AUTH.chats, icon: 'chat' },
  { id: 'post', label: 'Post', href: 'community.html#composer', icon: 'plus' },
  { id: 'followers', label: 'Followers', href: AUTH.followers, icon: 'users' },
];
