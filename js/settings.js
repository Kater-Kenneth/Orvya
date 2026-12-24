import { el, avatar, setFieldError, withSubmitLock, toast, confirmDialog, initImagePreview } from './ui.js';
import { requireAuth, signOut, updatePassword, refreshProfile, handleApiError } from './auth.js';
import { fetchProfile, updateMyProfile, uploadAvatar, validateProfile } from './data-access/profiles.js';
import { profileCompletion, normaliseUsername } from './auth-utils.js';
import { validate, required, password as passwordRule } from './validation.js';

const $ = (id) => document.getElementById(id);
const user = await requireAuth();
if (user) await start();

async function start() {
  const res = await fetchProfile({ id: user.id });
  if (!res.ok || !res.data) { if (res.sessionLost) await handleApiError({ code: 'session_expired' }); $('profile-error').hidden = false; $('profile-error').textContent = res.message || 'We could not load your profile.'; $('main').hidden = false; return; }
  let profile = res.data;
  const paint = () => {
    $('display_name').value = profile.display_name; $('username').value = profile.username ?? ''; $('headline').value = profile.headline ?? '';
    $('location').value = profile.location ?? ''; $('bio').value = profile.bio ?? '';
    $('avatar-slot').replaceChildren(avatar({ name: profile.display_name, src: profile.avatar_url ?? '', size: '6.5rem' }));
    const c = profileCompletion(profile); $('completion-bar').style.setProperty('width', `${c.percent}%`); $('completion-text').textContent = `${c.percent}% complete`;
    $('completion-hint').textContent = c.missing.length ? `Add ${c.missing.join(', ')} to help people recognise you.` : 'Your profile is complete.';
    $('view-profile').href = profile.username ? `profile.html?u=${encodeURIComponent(profile.username)}` : `profile.html?id=${encodeURIComponent(profile.id)}`;
  };
  paint(); $('account-email').textContent = user.email; $('account-status').textContent = user.emailConfirmed ? 'Email confirmed' : 'Email not confirmed'; $('main').hidden = false;

  $('profile-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = { display_name: $('display_name').value, username: $('username').value, headline: $('headline').value, location: $('location').value, bio: $('bio').value };
    const { valid, errors } = validateProfile(v);
    for (const k of Object.keys(v)) setFieldError($(k), errors[k]);
    if (!valid) { $(Object.keys(errors)[0]).focus(); return; }
    await withSubmitLock(e.submitter ?? $('profile-form').querySelector('[type=submit]'), async () => {
      const r = await updateMyProfile(user.id, v);
      if (!r.ok) { if (r.code === 'username_taken') { setFieldError($('username'), r.message); $('username').focus(); } else if (r.sessionLost) await handleApiError({ code: 'session_expired' }); else toast(r.message, 'error'); return; }
      profile = r.data; paint(); await refreshProfile(); toast('Profile saved.', 'success');
    });
  });
  $('username').addEventListener('blur', () => { $('username').value = normaliseUsername($('username').value); });

  initImagePreview($('avatar-file'), $('avatar-preview'), { maxMB: 5 });
  $('avatar-form').addEventListener('submit', async (e) => {
    e.preventDefault(); const file = $('avatar-file').files?.[0];
    if (!file) { setFieldError($('avatar-file'), 'Choose an image first.'); return; }
    await withSubmitLock($('avatar-form').querySelector('[type=submit]'), async () => {
      const r = await uploadAvatar(user.id, file);
      if (!r.ok) { setFieldError($('avatar-file'), r.message); return; }
      profile = r.data; setFieldError($('avatar-file'), ''); $('avatar-file').value = ''; $('avatar-preview').replaceChildren(); paint(); await refreshProfile(); toast('Profile photo updated.', 'success');
    });
  });

  $('password-form').addEventListener('submit', async (e) => {
    e.preventDefault(); const v = { password: $('new-password').value, confirm: $('confirm-password').value };
    const { valid, errors } = validate(v, { password: [required('New password'), passwordRule()], confirm: [(x) => (x === v.password ? null : 'Passwords do not match.')] });
    setFieldError($('new-password'), errors.password); setFieldError($('confirm-password'), errors.confirm);
    if (!valid) { $(errors.password ? 'new-password' : 'confirm-password').focus(); return; }
    await withSubmitLock($('password-form').querySelector('[type=submit]'), async () => {
      const r = await updatePassword(v.password);
      if (!r.ok) { if (r.code === 'session_expired') await handleApiError({ code: 'session_expired' }); else setFieldError($('new-password'), r.message); return; }
      $('password-form').reset(); toast('Password changed.', 'success');
    });
  });

  $('logout').addEventListener('click', async () => { await signOut(); location.replace('login.html?reason=signed_out'); });
  $('logout-all').addEventListener('click', async () => {
    if (!await confirmDialog({ title: 'Sign out everywhere?', message: 'You will be signed out on every device, including this one.', confirmText: 'Sign out everywhere', danger: true })) return;
    await signOut({ everywhere: true }); location.replace('login.html?reason=signed_out');
  });
}
