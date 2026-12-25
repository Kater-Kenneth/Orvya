import { getClient } from '../supabase.js';

const PROFILE_COLUMNS = 'id, display_name, username, avatar_url';
const MESSAGE_COLUMNS = `id, conversation_id, sender_id, body, media_url, created_at, read_at,
  sender:profiles!messages_sender_id_fkey(${PROFILE_COLUMNS})`;
const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_SOURCE_BYTES = 10 * 1024 * 1024;
const MAX_COMPRESSED_BYTES = 2 * 1024 * 1024;

function client() {
  const sb = getClient();
  if (!sb) { const error = new Error('Messaging is not connected to Supabase yet.'); error.code = 'unconfigured'; throw error; }
  return sb;
}

export async function startDirectConversation(otherUserId) {
  const { data, error } = await client().rpc('start_direct_conversation', { p_other_user_id: otherUserId });
  if (error) throw error;
  return data;
}

export async function acceptMessageRequest(conversationId) {
  const { error } = await client().rpc('accept_message_request', { p_conversation_id: conversationId });
  if (error) throw error;
}

export async function markConversationRead(conversationId) {
  const { error } = await client().rpc('mark_conversation_read', { p_conversation_id: conversationId });
  if (error) throw error;
}

export async function fetchConversations() {
  const { data, error } = await client().from('conversations')
    .select(`id, user_a_id, user_b_id, status, requester_id, created_at, last_message_at,
      user_a:profiles!conversations_user_a_id_fkey(${PROFILE_COLUMNS}),
      user_b:profiles!conversations_user_b_id_fkey(${PROFILE_COLUMNS})`)
    .order('last_message_at', { ascending: false, nullsFirst: false })
    .order('created_at', { ascending: false })
    .limit(100);
  if (error) throw error;
  return data || [];
}

export async function fetchMessages(conversationId) {
  const { data, error } = await client().from('messages')
    .select(MESSAGE_COLUMNS)
    .eq('conversation_id', conversationId)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(100);
  if (error) throw error;
  const messages = (data || []).reverse();
  for (const message of messages) {
    if (!message.media_url) continue;
    const { data: signed, error: signedError } = await client().storage.from('chat-images').createSignedUrl(message.media_url, 3600);
    if (signedError) throw signedError;
    message.media_url = signed.signedUrl;
  }
  return messages;
}

export async function prepareMessageImage(file) {
  if (!IMAGE_TYPES.has(file.type)) throw new Error('Choose a JPEG, PNG or WebP image.');
  if (file.size > MAX_SOURCE_BYTES) throw new Error('Choose an image smaller than 10 MB.');
  let bitmap;
  try { bitmap = await createImageBitmap(file); }
  catch { throw new Error('That image could not be opened. Try another image.'); }
  try {
    const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
    for (const factor of [1, 0.8, 0.64]) {
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bitmap.width * scale * factor));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale * factor));
      const context = canvas.getContext('2d');
      if (!context) throw new Error('This browser could not process the image.');
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      for (const quality of [0.84, 0.72, 0.6]) {
        const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', quality));
        if (!blob || blob.type !== 'image/webp') throw new Error('This browser could not compress the image to WebP.');
        if (blob.size <= MAX_COMPRESSED_BYTES) return blob;
      }
    }
  } finally { bitmap.close(); }
  throw new Error('That image is too large to compress for a message.');
}

export async function sendMessage(conversationId, { body = '', image = null } = {}) {
  const sb = client();
  const text = body.trim();
  if (!text && !image) throw new Error('Write a message or attach an image.');
  const { data: userData, error: userError } = await sb.auth.getUser();
  if (userError) throw userError;
  if (!userData?.user) throw new Error('Sign in to continue.');

  let mediaPath = null;
  let signedMediaUrl = null;
  if (image) {
    const compressed = await prepareMessageImage(image);
    mediaPath = `${conversationId}/${userData.user.id}/${crypto.randomUUID()}.webp`;
    const { error } = await sb.storage.from('chat-images').upload(mediaPath, compressed, {
      contentType: 'image/webp',
      upsert: false,
    });
    if (error) throw error;
    const { data: signed, error: signedError } = await sb.storage.from('chat-images').createSignedUrl(mediaPath, 3600);
    if (signedError) {
      await sb.storage.from('chat-images').remove([mediaPath]);
      throw signedError;
    }
    signedMediaUrl = signed.signedUrl;
  }
  const { data, error } = await sb.from('messages')
    .insert({ conversation_id: conversationId, body: text || null, media_url: mediaPath })
    .select(MESSAGE_COLUMNS)
    .single();
  if (error) {
    if (mediaPath) await sb.storage.from('chat-images').remove([mediaPath]);
    throw error;
  }
  if (data.media_url) data.media_url = signedMediaUrl;
  return data;
}

export function subscribeToConversation(conversationId, { onMessage, onConversationUpdate, onStatus }) {
  return client().channel(`conversation:${conversationId}`)
    .on('postgres_changes', {
      event: 'INSERT',
      schema: 'public',
      table: 'messages',
      filter: `conversation_id=eq.${conversationId}`,
    }, (payload) => onMessage(payload.new))
    .on('postgres_changes', {
      event: 'UPDATE',
      schema: 'public',
      table: 'messages',
      filter: `conversation_id=eq.${conversationId}`,
    }, (payload) => onMessage(payload.new))
    .on('postgres_changes', {
      event: 'UPDATE',
      schema: 'public',
      table: 'conversations',
      filter: `id=eq.${conversationId}`,
    }, (payload) => onConversationUpdate(payload.new))
    .subscribe(onStatus);
}

export async function unsubscribeFromConversation(channel) {
  if (channel) {
    const result = await client().removeChannel(channel);
    if (result !== 'ok') throw new Error(`Realtime channel did not close cleanly (${result}).`);
  }
}
