import { el, avatar, emptyState, errorState } from './ui.js';
import { authState, initAuth, isAuthConfigured } from './auth.js';
import { timeAgo } from './format.js';
import {
  acceptMessageRequest, fetchConversations, fetchMessages, markConversationRead,
  sendMessage, startDirectConversation, subscribeToConversation, unsubscribeFromConversation,
} from './data-access/messaging.js';

const root = document.getElementById('chats-root');
const params = new URLSearchParams(location.search);
const state = {
  user: null, conversations: [], activeId: null, channel: null,
  channelSequence: 0, messagesEl: null, statusEl: null, requestNotice: null, messages: [],
};
const profileHref = (profile) => profile?.username
  ? `profile.html?u=${encodeURIComponent(profile.username)}`
  : profile?.id ? `profile.html?id=${encodeURIComponent(profile.id)}` : 'profile.html';
const otherMember = (conversation) => conversation.user_a_id === state.user.id ? conversation.user_b : conversation.user_a;
const activeConversation = () => state.conversations.find((conversation) => conversation.id === state.activeId);

function friendlyError(error) {
  if (error?.code === '42501') return 'You cannot message this member right now.';
  if (error?.code === 'P0002') return 'That member could not be found.';
  if (error?.code === '22023') return 'Choose another member to start a conversation.';
  if (/rate limit|request limit|too many/i.test(error?.message || '')) return 'You are sending messages too quickly. Please wait a moment.';
  return 'Something went wrong. Check your connection and try again.';
}

function conversationItem(conversation, kind) {
  const person = otherMember(conversation);
  const label = kind === 'request' ? 'Message request' : kind === 'sent' ? 'Request pending' : '';
  return el('button', {
    class: `chat-list__item ${conversation.id === state.activeId ? 'chat-list__item--active' : ''}`,
    type: 'button',
    'data-conversation-id': conversation.id,
    'aria-current': conversation.id === state.activeId ? 'true' : null,
    onClick: () => selectConversation(conversation.id),
  }, avatar({ name: person?.display_name || 'Member', src: person?.avatar_url || '' }),
  el('span', { class: 'chat-list__name' }, person?.display_name || 'Member'),
  label && el('span', { class: 'badge badge--info' }, label),
  conversation.last_message_at && el('time', { class: 't-caption', datetime: conversation.last_message_at }, timeAgo(conversation.last_message_at)));
}

function conversationSection(title, conversations, kind) {
  const items = el('nav', { class: 'chat-list', 'aria-label': title });
  if (!conversations.length) items.append(el('p', { class: 't-caption t-muted' }, kind === 'request' ? 'No message requests.' : 'No conversations yet.'));
  else conversations.forEach((conversation) => items.append(conversationItem(conversation, kind)));
  return el('section', { class: 'chat-list-section' },
    el('h3', { class: 't-h4' }, title, kind === 'request' && conversations.length ? ` (${conversations.length})` : ''),
    items);
}

function renderSidebar() {
  const accepted = state.conversations.filter((conversation) => conversation.status === 'accepted');
  const requests = state.conversations.filter((conversation) =>
    conversation.status === 'request' && conversation.requester_id !== state.user.id);
  const sent = state.conversations.filter((conversation) =>
    conversation.status === 'request' && conversation.requester_id === state.user.id);
  const sidebar = el('aside', { class: 'chat-sidebar' },
    el('div', { class: 'cluster cluster--between' },
      el('h2', { class: 't-h3' }, 'Chats'),
      el('a', { class: 'icon-btn', href: 'community.html', 'aria-label': 'Find a member to message' }, el('span', { 'aria-hidden': 'true' }, '+'))),
    conversationSection('Conversations', accepted, 'conversation'),
    conversationSection('Message requests', requests, 'request'),
    sent.length ? conversationSection('Sent requests', sent, 'sent') : null);
  root.querySelector('.chat-sidebar')?.replaceWith(sidebar);
}

async function setComposerState(messages) {
  const conversation = activeConversation();
  const form = root.querySelector('.chat-compose');
  if (!form || !conversation) return;
  const requesterCanStart = conversation.status === 'request'
    && conversation.requester_id === state.user.id
    && messages.length === 0;
  const canSend = conversation.status === 'accepted' || requesterCanStart;
  const text = form.querySelector('textarea');
  const image = form.querySelector('input[type=file]');
  const submit = form.querySelector('button[type=submit]');
  text.disabled = !canSend;
  image.disabled = !canSend;
  submit.disabled = !canSend;
  if (conversation.status === 'request' && conversation.requester_id === state.user.id && messages.length) {
    state.statusEl.textContent = 'Request sent. You can message again if it is accepted.';
    state.requestNotice?.querySelector('p')?.replaceChildren('Request sent. Further messages become available if accepted.');
  } else if (conversation.status === 'request' && conversation.requester_id !== state.user.id) {
    state.statusEl.textContent = 'Accept this request to reply.';
  } else {
    state.statusEl.textContent = '';
  }
}

async function loadMessages(conversationId = state.activeId) {
  if (!conversationId || !state.messagesEl || state.activeId !== conversationId) return [];
  const messages = await fetchMessages(conversationId);
  if (state.activeId !== conversationId || !state.messagesEl) return [];
  state.messages = messages;
  const keepBottom = state.messagesEl.scrollHeight - state.messagesEl.scrollTop - state.messagesEl.clientHeight < 80;
  state.messagesEl.replaceChildren(...messages.map((message) => {
    const mine = message.sender_id === state.user.id;
    return el('article', { class: `chat-message ${mine ? 'chat-message--mine' : ''}` },
      message.body && el('p', { class: 'chat-message__text' }, message.body),
      message.media_url && el('img', { class: 'chat-message__image', src: message.media_url, alt: `Image from ${message.sender?.display_name || 'member'}`, loading: 'lazy' }),
      el('time', { class: 't-caption', datetime: message.created_at },
        mine ? `${message.read_at ? 'Read' : 'You'} · ${timeAgo(message.created_at)}` : `${message.sender?.display_name || 'Member'} · ${timeAgo(message.created_at)}`));
  }));
  if (!messages.length) state.messagesEl.replaceChildren(el('p', { class: 't-muted chat-empty' }, 'Say hello to start this conversation.'));
  if (keepBottom) state.messagesEl.scrollTop = state.messagesEl.scrollHeight;
  if (messages.some((message) => message.sender_id !== state.user.id && !message.read_at)) {
    await markConversationRead(conversationId);
  }
  await setComposerState(messages);
  return messages;
}

async function attachConversationChannel(id) {
  const sequence = ++state.channelSequence;
  const previous = state.channel;
  state.channel = null;
  if (previous) await unsubscribeFromConversation(previous);
  if (sequence !== state.channelSequence || state.activeId !== id) return;
  state.channel = subscribeToConversation(id, {
    onMessage: () => {
      if (state.activeId === id) loadMessages(id).catch(showRefreshError);
    },
    onConversationUpdate: async () => {
      if (state.activeId !== id) return;
      try {
        await refreshConversations();
        const updated = activeConversation();
        if (updated?.status === 'accepted' && state.requestNotice) {
          state.requestNotice.remove();
          state.requestNotice = null;
        }
        await setComposerState(state.messages);
      } catch (error) { showRefreshError(error); }
    },
    onStatus: (status) => {
      if (state.activeId === id && ['CHANNEL_ERROR', 'TIMED_OUT', 'CLOSED'].includes(status) && state.statusEl) {
        state.statusEl.textContent = 'Live updates are unavailable. Reopen this chat to reconnect.';
      }
    },
  });
}

function showRefreshError(error) {
  if (state.statusEl) state.statusEl.textContent = friendlyError(error);
}

async function selectConversation(id) {
  state.activeId = id;
  const conversation = activeConversation();
  if (!conversation) return;
  const person = otherMember(conversation);
  const messageList = el('div', { class: 'chat-messages', role: 'log', 'aria-live': 'polite', 'aria-label': `Messages with ${person?.display_name || 'member'}` });
  const status = el('p', { class: 't-caption', role: 'status', 'aria-live': 'polite' });
  const acceptButton = conversation.status === 'request' && conversation.requester_id !== state.user.id
    ? el('button', {
      class: 'btn btn--sm',
      type: 'button',
      onClick: async (event) => {
        const button = event.currentTarget;
        button.disabled = true;
        try {
          await acceptMessageRequest(id);
          await refreshConversations();
          await selectConversation(id);
        } catch (error) {
          status.textContent = friendlyError(error);
          button.disabled = false;
        }
      },
    }, 'Accept request')
    : null;
  const imageLabel = el('label', { class: 'chat-image-label', for: 'chat-image-input' }, 'Attach image');
  const form = el('form', {
    class: 'chat-compose',
    onSubmit: async (event) => {
      event.preventDefault();
      const input = event.currentTarget.querySelector('textarea');
      const imageInput = event.currentTarget.querySelector('input[type=file]');
      const content = input.value.trim();
      const image = imageInput.files[0] || null;
      if (!content && !image) { input.focus(); return; }
      const button = event.currentTarget.querySelector('button[type=submit]');
      button.disabled = true;
      status.textContent = 'Sending…';
      try {
        await sendMessage(id, { body: content, image });
        input.value = '';
        imageInput.value = '';
        imageLabel.textContent = 'Attach image';
        await Promise.all([loadMessages(id), refreshConversations()]);
      } catch (error) {
        status.textContent = error?.message && !error?.code ? error.message : friendlyError(error);
        if (state.activeId === id) button.disabled = false;
      }
    },
  },
  el('label', { class: 'sr-only', for: 'chat-message-input' }, 'Write a message'),
  el('textarea', { class: 'control', id: 'chat-message-input', rows: '2', maxlength: '5000', placeholder: 'Write a message…', disabled: conversation.status === 'request' }),
  el('input', {
    class: 'chat-image-input',
    id: 'chat-image-input',
    type: 'file',
    accept: 'image/jpeg,image/png,image/webp',
    'aria-label': 'Attach an image',
    disabled: conversation.status === 'request',
    onChange: (event) => { imageLabel.textContent = event.currentTarget.files[0]?.name || 'Attach image'; },
  }),
  imageLabel,
  el('button', { class: 'btn btn--sm', type: 'submit', disabled: conversation.status === 'request' }, 'Send'));
  state.messagesEl = messageList;
  state.statusEl = status;
  state.messages = [];
  state.requestNotice = conversation.status === 'request'
    ? el('div', { class: 'alert alert--info chat-request-notice' },
      el('p', {}, conversation.requester_id === state.user.id
        ? 'This is a message request. You can send one message while it is pending.'
        : 'This message is from someone outside your mutual verified connections. Review it before accepting.'),
      acceptButton)
    : null;
  root.querySelector('.chat-thread').replaceChildren(
    el('header', { class: 'chat-thread__head' }, avatar({ name: person?.display_name || 'Member', src: person?.avatar_url || '' }),
      el('div', { class: 'stack' }, el('a', { class: 'post__author', href: profileHref(person) }, person?.display_name || 'Member'),
        person?.username && el('span', { class: 't-caption' }, `@${person.username}`))),
    state.requestNotice, messageList, status, form);
  renderSidebar();
  history.replaceState(null, '', `chats.html?conversation=${encodeURIComponent(id)}`);
  attachConversationChannel(id).catch(showRefreshError);
  loadMessages(id).catch(showRefreshError);
}

async function refreshConversations() {
  state.conversations = await fetchConversations();
  renderSidebar();
}

async function render() {
  if (!isAuthConfigured()) {
    root.replaceChildren(emptyState({ title: 'Chats are unavailable', message: 'Connect Orvya to its database to use private messages.' }));
    return;
  }
  await initAuth();
  state.user = authState().user;
  if (!state.user) {
    const next = `chats.html${location.search}`;
    location.replace(`login.html?reason=login_required&next=${encodeURIComponent(next)}`);
    return;
  }
  try {
    const recipient = params.get('to');
    if (recipient) {
      if (!/^[0-9a-f-]{36}$/i.test(recipient)) throw Object.assign(new Error('Invalid member id'), { code: 'P0002' });
      state.activeId = await startDirectConversation(recipient);
    }
    state.conversations = await fetchConversations();
    if (!state.activeId) state.activeId = params.get('conversation');
    if (!state.activeId) {
      state.activeId = state.conversations.find((conversation) => conversation.status === 'accepted')?.id
        || state.conversations[0]?.id
        || null;
    }
    if (state.activeId && !state.conversations.some((conversation) => conversation.id === state.activeId)) {
      throw Object.assign(new Error('Conversation not found'), { code: 'P0002' });
    }
    root.replaceChildren(el('section', { class: 'chat-layout glass', 'aria-label': 'Private chats' },
      el('aside', { class: 'chat-sidebar' }),
      el('section', { class: 'chat-thread', 'aria-label': 'Selected conversation' },
        state.activeId ? null : emptyState({ title: 'No chats yet', message: 'Open a member profile and choose Message to start a private conversation.', action: el('a', { class: 'btn', href: 'community.html' }, 'Explore the community') }))));
    renderSidebar();
    if (state.activeId) await selectConversation(state.activeId);
    window.addEventListener('pagehide', () => {
      if (state.channel) unsubscribeFromConversation(state.channel).catch((error) => console.error('Could not close the active chat channel.', error));
    }, { once: true });
  } catch (error) {
    root.replaceChildren(errorState({ message: friendlyError(error), onRetry: render }));
  }
}

render();
