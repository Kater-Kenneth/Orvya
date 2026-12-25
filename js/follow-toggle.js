import { authState } from './auth.js';
import { el, toast } from './ui.js';
import { fetchFollowStats, followCreator, unfollowCreator } from './data-access/profiles.js';

function syncButtons(profileId, following, disabled = false) {
  document.querySelectorAll('[data-follow-user]').forEach((button) => {
    if (button.dataset.followUser !== profileId) return;
    button.textContent = following ? 'Following' : 'Follow';
    button.setAttribute('aria-pressed', String(following));
    button.setAttribute('aria-label', `${following ? 'Unfollow' : 'Follow'} ${button.dataset.followLabel}`);
    button.classList.toggle('btn--ghost', following);
    button.disabled = disabled;
  });
}

function emit(profileId, following, previous, stats = null) {
  document.dispatchEvent(new CustomEvent('orvya:follow', {
    detail: { profileId, following, previous, stats },
  }));
}

export function followToggle(profile, initiallyFollowing = false) {
  let following = initiallyFollowing;
  const label = profile.username ? `@${profile.username}` : profile.display_name || 'this member';
  return el('button', {
    class: `btn btn--sm ${following ? 'btn--ghost' : ''}`,
    type: 'button',
    'data-follow-user': profile.id,
    'data-follow-label': label,
    'aria-pressed': String(following),
    'aria-label': `${following ? 'Unfollow' : 'Follow'} ${label}`,
    onClick: async (event) => {
      const user = authState().user;
      if (!user) {
        location.href = `login.html?reason=login_required&next=${encodeURIComponent(location.pathname + location.search)}`;
        return;
      }
      if (user.id === profile.id || event.currentTarget.disabled) return;
      const previous = following;
      following = !previous;
      syncButtons(profile.id, following, true);
      emit(profile.id, following, previous);
      try {
        if (following) await followCreator(profile.id);
        else await unfollowCreator(profile.id);
      } catch {
        following = previous;
        syncButtons(profile.id, following);
        emit(profile.id, following, !previous);
        toast('Could not update your follow. Please try again.', 'error');
        return;
      }
      try {
        const stats = await fetchFollowStats(profile.id, user.id);
        following = stats.isFollowing;
        syncButtons(profile.id, following);
        emit(profile.id, following, previous, stats);
      } catch {
        toast('Your follow was saved, but the latest count did not load.', 'info');
      } finally {
        syncButtons(profile.id, following);
      }
    },
  }, following ? 'Following' : 'Follow');
}
