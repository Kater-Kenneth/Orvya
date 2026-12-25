import { authState, initAuth } from './auth.js';
import { el, emptyState, errorState, toast, confirmDialog, skeleton, openModal } from './ui.js';
import {
  OPPORTUNITY_CATEGORIES, opportunityCategoryLabel, opportunityDateForInput,
  opportunityDateLabel, opportunityDateToIso, validateOpportunity,
} from './opportunities-utils.js';
import { aiReviewReasonLabel } from '../supabase/functions/review-opportunity/review-utils.js';
import {
  createOpportunity, currentUserCanReviewOpportunities, deleteOpportunity, fetchMyOpportunities,
  fetchOpportunityPage, fetchOpportunityReviewQueue, moderateOpportunity, requestHumanOpportunityReview,
  retryOpportunityAiReview, toggleOpportunitySave, updateOpportunity,
} from './data-access/opportunities.js';

const $ = (id) => document.getElementById(id);
const state = {
  user: null,
  filters: { query: '', category: '', location: '', workArrangement: '', sort: 'recent' },
  page: 1,
  pageSize: 12,
  request: 0,
  editingId: null,
  myItems: [],
  canReview: false,
  roleRequest: 0,
  reviewRequest: 0,
  myRequest: 0,
  reviewing: new Set(),
};

function friendlyError(error) {
  const message = String(error?.message || '').toLowerCase();
  if (error?.code === 'unconfigured') return 'Connect this site to Supabase to browse and submit live opportunities.';
  if (error?.code === 'auth_required') return 'Sign in to continue.';
  if (error?.code === '23505') return 'This opportunity was already saved.';
  if (error?.code === '42501' || error?.code === 'PGRST301') return 'Your account cannot make that change.';
  if (error?.code === 'PGRST202' || error?.code === 'PGRST205' || error?.code === '42883'
    || error?.code === '42703' || message.includes('opportunity_feed_page') || message.includes('opportunity_ai_reviews')) {
    return 'Opportunity database setup is incomplete. Apply migrations 0014 and 0015, then reload this page.';
  }
  if (error instanceof TypeError || /fetch|network|connection/i.test(message)) return 'Could not connect to Supabase. Check the connection and try again.';
  return 'Could not complete the request. Please try again.';
}

function signIn() {
  location.href = `login.html?reason=login_required&next=${encodeURIComponent('opportunities.html')}`;
}

function field(name, label, attrs = {}, type = 'text') {
  const controlId = `opportunity-input-${name}`;
  const errorId = `${controlId}-error`;
  const { options = null, ...controlAttrs } = attrs;
  const control = el(type === 'textarea' ? 'textarea' : type === 'select' ? 'select' : 'input', {
    class: 'control',
    id: controlId,
    name,
    ...(type === 'select' ? {} : { type }),
    ...controlAttrs,
    'aria-describedby': errorId,
  });
  if (options) for (const [value, labelText] of options) control.append(el('option', { value }, labelText));
  const wrapper = el('div', { class: 'field' },
    el('label', { class: 'field__label', for: controlId }, label),
    control,
    el('span', { class: 'field__error', id: errorId, hidden: true }));
  return { wrapper, control };
}

function buildOpportunityForm(item = null) {
  if (!state.user) {
    return el('div', { class: 'stack opportunity-auth-prompt' },
      el('p', { class: 't-muted' }, 'Sign in to submit an opportunity for moderator review.'),
      el('button', { class: 'btn', type: 'button', onClick: signIn }, 'Sign in'));
  }

  const fields = {};
  const categoryOptions = [['', 'Choose a type'], ...OPPORTUNITY_CATEGORIES];
  const specs = [
    field('provider', 'Provider or organisation', { required: true, minlength: '2', maxlength: '120', autocomplete: 'organization' }),
    field('title', 'Opportunity title', { required: true, minlength: '3', maxlength: '150' }),
    field('description', 'Description', { required: true, minlength: '10', maxlength: '5000', rows: '5' }, 'textarea'),
    field('category', 'Type', { required: true, options: categoryOptions }, 'select'),
    field('location', 'Location', { maxlength: '150', placeholder: 'For example, Makurdi or Anywhere' }),
    field('work_arrangement', 'Work arrangement', { options: [['', 'Not specified'], ['onsite', 'On-site'], ['remote', 'Remote'], ['hybrid', 'Hybrid']] }, 'select'),
    field('qualifications', 'Qualifications (optional)', { maxlength: '2000', rows: '3' }, 'textarea'),
    field('deadline', 'Application deadline (optional)', {}, 'date'),
    field('expires_at', 'Listing expiry (optional)', {}, 'date'),
    field('application_url', 'Application link (optional)', { maxlength: '2000', placeholder: 'https://…', inputmode: 'url' }, 'url'),
    field('application_instructions', 'How to apply (optional)', { maxlength: '1000', rows: '3' }, 'textarea'),
  ];
  for (const result of specs) fields[result.control.name] = result.control;

  if (item) {
    for (const [name, control] of Object.entries(fields)) {
      const value = item[name];
      control.value = name === 'deadline' || name === 'expires_at' ? opportunityDateForInput(value) : value || '';
    }
  }

  const errorSummary = el('p', { class: 'alert alert--error opportunity-form__summary', role: 'alert', hidden: true });
  const consentError = el('span', { class: 'field__error', id: 'opportunity-ai-consent-error', hidden: true }, 'Consent is required to submit this listing.');
  const consent = el('input', {
    class: 'control',
    id: 'opportunity-ai-consent',
    name: 'ai_review_consent',
    type: 'checkbox',
    required: true,
    'aria-describedby': 'opportunity-ai-consent-error',
    onInvalid: () => { consentError.hidden = false; },
    onChange: () => { consentError.hidden = true; consent.setAttribute('aria-invalid', 'false'); },
  });
  const form = el('form', { class: 'opportunity-form stack', onSubmit: async (event) => {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(form).entries());
    const validation = validateOpportunity(values);
    for (const [name, control] of Object.entries(fields)) {
      const target = control.parentElement.querySelector('.field__error');
      const message = validation.errors[name] || '';
      target.textContent = message;
      target.hidden = !message;
      control.setAttribute('aria-invalid', String(!!message));
    }
    if (!validation.valid) {
      errorSummary.textContent = 'Check the highlighted fields and try again.';
      errorSummary.hidden = false;
      return;
    }
    if (!consent.checked) {
      consentError.hidden = false;
      consent.setAttribute('aria-invalid', 'true');
      consent.focus();
      errorSummary.textContent = 'Confirm the automated review disclosure before submitting.';
      errorSummary.hidden = false;
      return;
    }
    consentError.hidden = true;
    consent.setAttribute('aria-invalid', 'false');
    errorSummary.hidden = true;
    const submitButton = form.querySelector('[type="submit"]');
    submitButton.disabled = true;
    try {
      const payload = {
        ...values,
        deadline: opportunityDateToIso(values.deadline),
        expires_at: opportunityDateToIso(values.expires_at),
      };
      let aiReview;
      if (state.editingId) {
        ({ aiReview } = await updateOpportunity(state.editingId, payload));
      } else {
        ({ aiReview } = await createOpportunity(payload));
      }
      toast(aiReview?.message || 'Submission saved; it remains pending review.', aiReview?.status === 'rejected' ? 'error' : 'success');
      state.editingId = null;
      $('opportunity-submission').open = false;
      renderSubmissionForm();
      await Promise.all([loadPage(), loadMyOpportunities()]);
    } catch (error) {
      errorSummary.textContent = friendlyError(error);
      errorSummary.hidden = false;
      if (error?.code === 'auth_required') signIn();
    } finally {
      submitButton.disabled = false;
    }
  } });
  form.append(
    errorSummary,
    el('div', { class: 'opportunity-form__grid' }, ...specs.slice(0, 6).map((result) => result.wrapper)),
    el('div', { class: 'opportunity-form__grid' }, ...specs.slice(6, 9).map((result) => result.wrapper)),
    el('div', { class: 'opportunity-form__grid' }, ...specs.slice(9).map((result) => result.wrapper)),
    el('p', { class: 't-caption' }, 'Submissions are private until approved. Verification is separate and never automatic. Provide a real application link or clear instructions.'),
    el('label', { class: 'opportunity-ai-consent', for: 'opportunity-ai-consent' },
      consent,
      el('span', {}, 'I understand that the listing text and application URL will be sent to OpenAI for automated screening. No profile details are sent, links are not opened, and screening does not verify the provider.')),
    consentError,
    el('div', { class: 'cluster' },
      el('button', { class: 'btn', type: 'submit' }, item ? 'Save changes' : 'Submit for review'),
      item && el('button', { class: 'btn btn--ghost', type: 'button', onClick: () => { state.editingId = null; renderSubmissionForm(); } }, 'Cancel edit')));
  return form;
}

function renderSubmissionForm(item = null) {
  $('opportunity-form-host').replaceChildren(buildOpportunityForm(item));
}

function arrangementLabel(value) {
  return ({ onsite: 'On-site', remote: 'Remote', hybrid: 'Hybrid' })[value] || '';
}

function expired(item) {
  const now = Date.now();
  return (item.deadline && new Date(item.deadline).getTime() <= now)
    || (item.expires_at && new Date(item.expires_at).getTime() <= now);
}

function statusBadge(item, mine) {
  if (expired(item)) return el('span', { class: 'badge badge--warning' }, 'Expired');
  if (item.publication_status === 'pending') return mine
    ? el('span', { class: 'badge badge--warning' }, item.human_review_requested_at
      ? 'Human review requested'
      : item.latestAiReview?.state === 'processing' ? 'Automated review' : 'Awaiting review')
    : null;
  if (item.publication_status === 'rejected') return mine
    ? el('span', { class: 'badge badge--danger' }, item.latestAiReview?.decision === 'rejected' ? 'AI screening rejected' : 'Needs edits')
    : null;
  if (item.publication_status === 'removed') return mine ? el('span', { class: 'badge badge--danger' }, 'Removed') : null;
  return item.verification_status === 'verified'
    ? el('span', { class: 'badge badge--success' }, 'Listing verified')
    : el('span', { class: 'badge' }, 'Unverified');
}

function renderOpportunity(item, { ownList = false } = {}) {
  const mine = ownList || item.isOwn;
  const meta = [
    item.location,
    arrangementLabel(item.work_arrangement),
    item.deadline ? `Apply by ${opportunityDateLabel(item.deadline)}` : '',
  ].filter(Boolean);
  const actions = [];
  if (state.user) {
    const saveButton = el('button', {
      class: `btn btn--sm ${item.saved ? 'btn--ghost' : ''}`,
      type: 'button',
      'aria-pressed': String(!!item.saved),
      onClick: async (event) => {
        const button = event.currentTarget;
        const wasSaved = !!item.saved;
        button.disabled = true;
        item.saved = !wasSaved;
        button.textContent = item.saved ? 'Saved' : 'Save';
        button.setAttribute('aria-pressed', String(item.saved));
        try {
          item.saved = await toggleOpportunitySave(item.id, wasSaved);
        } catch (error) {
          item.saved = wasSaved;
          toast(friendlyError(error), 'error');
        } finally {
          button.disabled = false;
          button.textContent = item.saved ? 'Saved' : 'Save';
          button.setAttribute('aria-pressed', String(item.saved));
        }
      },
    }, item.saved ? 'Saved' : 'Save');
    actions.push(saveButton);
  }
  if (mine) {
    actions.push(
      el('button', { class: 'btn btn--ghost btn--sm', type: 'button', onClick: () => beginEdit(item) }, 'Edit'),
      el('button', { class: 'btn btn--danger btn--sm', type: 'button', onClick: () => removeOpportunity(item) }, 'Delete'));
  }

  const application = item.application_url
    ? el('a', { class: 'btn btn--sm', href: item.application_url, target: '_blank', rel: 'noopener noreferrer' }, 'Apply')
    : el('span', { class: 'badge badge--info' }, 'Application instructions provided');
  if (item.application_instructions) actions.push(el('span', { class: 'opportunity-apply-note' }, item.application_instructions));
  if (item.application_url && !expired(item)) actions.push(application);
  const aiReview = item.latestAiReview;
  const reviewInfo = mine && item.publication_status === 'pending'
    ? el('div', { class: 'opportunity-ai-status' },
      el('p', { class: 't-caption' }, item.human_review_requested_at
        ? 'A human moderator has been asked to review the automated decision.'
        : aiReview?.status_message || 'Your submission is private while it awaits automated screening.'),
      !item.human_review_requested_at && el('button', {
        class: 'btn btn--ghost btn--sm',
        type: 'button',
        disabled: state.reviewing.has(item.id),
        onClick: () => retryAiReview(item),
      }, 'Retry automated review'))
    : null;
  const rejectionInfo = mine && item.publication_status === 'rejected' && aiReview?.decision === 'rejected'
    ? el('div', { class: 'opportunity-ai-status' },
      el('p', { class: 't-caption' }, aiReview.reason_codes.map(aiReviewReasonLabel).join(' ')),
      el('button', {
        class: 'btn btn--ghost btn--sm',
        type: 'button',
        disabled: state.reviewing.has(item.id),
        onClick: () => appealAiRejection(item),
      }, 'Request human review'))
    : null;

  return el('article', { class: `opportunity-card glass ${mine ? 'opportunity-card--mine' : ''}` },
    el('div', { class: 'opportunity-card__top' },
      el('div', { class: 'stack opportunity-card__heading' },
        el('span', { class: 'tag tone-opportunities' }, opportunityCategoryLabel(item.category)),
        el('h3', { class: 't-h3' }, item.title),
        el('p', { class: 'opportunity-card__provider' }, item.provider)),
      statusBadge(item, mine)),
    meta.length ? el('p', { class: 't-caption opportunity-card__meta' }, meta.join(' · ')) : null,
    el('p', { class: 'opportunity-card__description' }, item.description),
    item.qualifications && el('details', { class: 'opportunity-card__details' },
      el('summary', {}, 'Qualifications'),
      el('p', {}, item.qualifications)),
    item.expires_at && el('p', { class: 't-caption' }, `Listing closes ${opportunityDateLabel(item.expires_at)}`),
    mine && item.publication_status === 'pending' && el('p', { class: 't-caption' }, 'Only you and moderators can see this until it is approved.'),
    reviewInfo,
    rejectionInfo,
    el('div', { class: 'opportunity-card__actions' }, ...actions));
}

async function retryAiReview(item) {
  if (state.reviewing.has(item.id)) return;
  state.reviewing.add(item.id);
  try {
    const result = await retryOpportunityAiReview(item.id);
    toast(result.message || 'Automated review started; the listing remains private until complete.', result.status === 'rejected' ? 'error' : 'success');
    state.reviewing.delete(item.id);
    await Promise.all([loadMyOpportunities(), loadPage()]);
  } catch (error) {
    toast(friendlyError(error), 'error');
  } finally {
    state.reviewing.delete(item.id);
  }
}

async function appealAiRejection(item) {
  if (state.reviewing.has(item.id)) return;
  state.reviewing.add(item.id);
  try {
    await requestHumanOpportunityReview(item.id);
    toast('Human review requested. The listing remains private while a moderator reviews the decision.', 'success');
    state.reviewing.delete(item.id);
    await Promise.all([loadMyOpportunities(), loadReviewQueue()]);
  } catch (error) {
    toast(friendlyError(error), 'error');
  } finally {
    state.reviewing.delete(item.id);
  }
}

function beginEdit(item) {
  state.editingId = item.id;
  $('opportunity-submission').open = true;
  renderSubmissionForm(item);
  $('submit-opportunity').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

async function removeOpportunity(item) {
  if (!await confirmDialog({
    title: 'Delete this opportunity?',
    message: 'This will permanently remove your submission.',
    confirmText: 'Delete',
    danger: true,
  })) return;
  try {
    await deleteOpportunity(item.id);
    toast('Opportunity deleted.', 'success');
    await Promise.all([loadPage(), loadMyOpportunities()]);
  } catch (error) {
    toast(friendlyError(error), 'error');
  }
}

async function setReviewStatus(item, nextStatus, reason = null) {
  if (state.reviewing.has(item.id)) return;
  state.reviewing.add(item.id);
  try {
    await moderateOpportunity(item.id, nextStatus, reason);
    toast(nextStatus === 'published' ? 'Opportunity approved and published.' : 'Opportunity rejected.', 'success');
    await Promise.all([loadPage(), loadMyOpportunities(), loadReviewQueue()]);
  } catch (error) {
    toast(friendlyError(error), 'error');
  } finally {
    state.reviewing.delete(item.id);
  }
}

function rejectOpportunity(item) {
  const reason = el('textarea', { class: 'control opportunity-review__reason', id: 'opportunity-rejection-reason', rows: '4', maxlength: '1000', required: true });
  const modal = openModal({
    title: 'Reject opportunity',
    body: el('div', { class: 'field' },
      el('label', { class: 'field__label', for: 'opportunity-rejection-reason' }, 'Reason (required)'),
      reason),
    actions: [
      { label: 'Cancel', class: 'btn--ghost', onClick: (close) => close() },
      { label: 'Reject listing', class: 'btn--danger', onClick: async (close) => {
        const text = reason.value.trim();
        if (!text) { reason.setAttribute('aria-invalid', 'true'); reason.focus(); return; }
        await setReviewStatus(item, 'rejected', text);
        close();
      } },
    ],
  });
  return modal;
}

function renderReviewQueue(items) {
  const host = $('opportunity-review-list');
  if (!items.length) {
    host.replaceChildren(emptyState({ title: 'Nothing waiting for review', message: 'New submissions will appear here.' }));
    return;
  }
  host.replaceChildren(...items.map((item) => el('article', { class: 'opportunity-card glass' },
    el('div', { class: 'opportunity-card__top' },
      el('div', { class: 'stack opportunity-card__heading' },
        el('span', { class: 'tag tone-opportunities' }, opportunityCategoryLabel(item.category)),
        el('h3', { class: 't-h3' }, item.title),
        el('p', { class: 'opportunity-card__provider' }, `${item.provider} · Submitted by ${item.creator?.display_name || 'Member'}`)),
      el('span', { class: 'badge badge--warning' }, item.human_review_requested_at ? 'Human appeal' : 'Pending review')),
    item.latestAiReview?.decision === 'rejected' && el('p', { class: 't-caption' },
      `AI appeal: ${item.latestAiReview.reason_codes.map(aiReviewReasonLabel).join(' ')}`),
    el('p', { class: 'opportunity-card__description' }, item.description),
    item.application_url && el('p', {}, el('a', { href: item.application_url, target: '_blank', rel: 'noopener noreferrer' }, 'Open application link')),
    item.application_instructions && el('p', { class: 't-small' }, item.application_instructions),
    el('div', { class: 'opportunity-card__actions' },
      el('button', { class: 'btn btn--sm', type: 'button', onClick: () => setReviewStatus(item, 'published') }, 'Approve and publish'),
      el('button', { class: 'btn btn--danger btn--sm', type: 'button', onClick: () => rejectOpportunity(item) }, 'Reject')))));
}

async function loadReviewQueue() {
  if (!state.canReview) return;
  const request = ++state.reviewRequest;
  try {
    const items = await fetchOpportunityReviewQueue();
    if (request === state.reviewRequest && state.canReview) renderReviewQueue(items);
  } catch (error) {
    if (request === state.reviewRequest && state.canReview) {
      $('opportunity-review-list').replaceChildren(errorState({ message: friendlyError(error), onRetry: loadReviewQueue }));
    }
  }
}

async function refreshReviewAccess() {
  const request = ++state.roleRequest;
  const userId = state.user?.id;
  if (!state.user) {
    state.canReview = false;
    state.reviewRequest += 1;
    $('opportunity-review-section').hidden = true;
    return;
  }
  try {
    const allowed = await currentUserCanReviewOpportunities();
    if (request !== state.roleRequest || userId !== state.user?.id) return;
    state.canReview = allowed;
    $('opportunity-review-section').hidden = !state.canReview;
    if (state.canReview) await loadReviewQueue();
    else {
      state.reviewRequest += 1;
      $('opportunity-review-list').replaceChildren();
    }
  } catch (error) {
    if (request !== state.roleRequest || userId !== state.user?.id) return;
    state.canReview = false;
    $('opportunity-review-section').hidden = true;
    $('opportunity-review-list').replaceChildren();
    toast(`Could not check review access: ${friendlyError(error)}`, 'error');
  }
}

async function loadMyOpportunities() {
  if (!state.user) return;
  const request = ++state.myRequest;
  const userId = state.user.id;
  try {
    const items = await fetchMyOpportunities(userId);
    if (request !== state.myRequest || userId !== state.user?.id) return;
    state.myItems = items;
    renderMyOpportunities();
  } catch (error) {
    if (request === state.myRequest && userId === state.user?.id) {
      $('my-opportunities-list').replaceChildren(errorState({ message: friendlyError(error), onRetry: loadMyOpportunities }));
    }
  }
}

function renderMyOpportunities() {
  const host = $('my-opportunities-list');
  if (!state.myItems.length) {
    host.replaceChildren(emptyState({ title: 'No submissions yet', message: 'Your opportunity listings will appear here after you submit them.' }));
    return;
  }
  host.replaceChildren(...state.myItems.map((item) => renderOpportunity(item, { ownList: true })));
}

function renderPagination(hasMore) {
  const host = $('opportunity-pagination');
  const controls = [];
  if (state.page > 1) controls.push(el('button', {
    class: 'btn btn--ghost btn--sm',
    type: 'button',
    onClick: () => { state.page -= 1; loadPage(); },
  }, 'Previous'));
  controls.push(el('span', { class: 't-caption', 'aria-current': 'page' }, `Page ${state.page}`));
  if (hasMore) controls.push(el('button', {
    class: 'btn btn--ghost btn--sm',
    type: 'button',
    onClick: () => { state.page += 1; loadPage(); },
  }, 'Next'));
  host.replaceChildren(...controls);
}

async function loadPage() {
  const request = ++state.request;
  const host = $('opportunity-list');
  host.setAttribute('aria-busy', 'true');
  host.replaceChildren(skeleton(4));
  try {
    const result = await fetchOpportunityPage({
      ...state.filters,
      page: state.page,
      pageSize: state.pageSize,
      userId: state.user?.id || null,
    });
    if (request !== state.request) return;
    host.removeAttribute('aria-busy');
    $('opportunity-results-status').textContent = `${result.items.length} ${result.items.length === 1 ? 'opportunity' : 'opportunities'} on this page`;
    host.replaceChildren(...(result.items.length
      ? result.items.map((item) => renderOpportunity(item))
      : [emptyState({ title: 'No opportunities found', message: 'Try a different search or check back later.' })]));
    renderPagination(result.hasMore);
  } catch (error) {
    if (request !== state.request) return;
    host.removeAttribute('aria-busy');
    $('opportunity-results-status').textContent = '';
    host.replaceChildren(errorState({ message: friendlyError(error), onRetry: loadPage }));
    $('opportunity-pagination').replaceChildren();
  }
}

function setUser(user, reloadFeed = true) {
  const changed = state.user?.id !== user?.id;
  state.user = user;
  $('toggle-my-opportunities').hidden = !user;
  if (changed) {
    state.canReview = false;
    state.reviewRequest += 1;
    state.myRequest += 1;
    $('opportunity-review-section').hidden = true;
    $('opportunity-review-list').replaceChildren();
    $('my-opportunities-section').hidden = true;
    $('my-opportunities-list').replaceChildren();
    state.myItems = [];
  }
  renderSubmissionForm();
  if (changed && reloadFeed) loadPage();
  refreshReviewAccess();
  if (user && $('my-opportunities-section').hidden === false) loadMyOpportunities();
}

async function init() {
  $('opportunity-category').append(...OPPORTUNITY_CATEGORIES.map(([id, label]) => el('option', { value: id }, label)));
  renderSubmissionForm();
  $('opportunity-filters').addEventListener('submit', (event) => {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    state.filters = {
      query: String(values.get('query') || '').trim(),
      category: String(values.get('category') || ''),
      location: String(values.get('location') || '').trim(),
      workArrangement: String(values.get('work_arrangement') || ''),
      sort: String(values.get('sort') || 'recent'),
    };
    state.page = 1;
    loadPage();
  });
  $('toggle-my-opportunities').addEventListener('click', async (event) => {
    const section = $('my-opportunities-section');
    section.hidden = !section.hidden;
    event.currentTarget.textContent = section.hidden ? 'My submissions' : 'Hide my submissions';
    if (!section.hidden) await loadMyOpportunities();
  });
  document.addEventListener('orvya:auth', (event) => setUser(event.detail.user));
  const auth = await initAuth();
  setUser(auth.user, false);
  await loadPage();
}

document.addEventListener('DOMContentLoaded', init, { once: true });
