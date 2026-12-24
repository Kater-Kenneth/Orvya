// Placeholder for search.html until Milestone 13. Shows the query as TEXT only (never as HTML).
const q = (new URLSearchParams(location.search).get('q') || '').slice(0, 100);
document.getElementById('search-summary').textContent = q ? `You searched for “${q}”.` : 'Type something in the search box to begin.';
