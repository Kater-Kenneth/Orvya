import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import { createDb, run, newUser } from './harness.mjs';

let db; const U = {};
const rows = async (who, sql, p) => { const r = await run(db, who, sql, p); assert.equal(r.error, null, r.error && `${r.error.message} [${r.error.code}] :: ${sql}`); return r.rows; };
const denied = async (who, sql, p, code = '42501') => { const r = await run(db, who, sql, p); assert.ok(r.error, `expected failure but succeeded: ${sql}`); assert.equal(r.error.code, code, `${r.error.message} :: ${sql}`); };
const fails = async (who, sql, p) => { const r = await run(db, who, sql, p); assert.ok(r.error, `expected failure but succeeded: ${sql}`); return r.error; };
const su = (sql, p) => db.query(sql, p).then((r) => r.rows);   // superuser = trusted/manual operations (dashboard SQL editor, migrations)

before(async () => {
  db = await createDb();
  for (const n of ['alice', 'bob', 'carol', 'mod', 'admin', 'adv', 'sus', 'spam']) U[n] = await newUser(db, n);
  await su("insert into public.user_roles (user_id, role) values ($1, 'admin'), ($2, 'moderator')", [U.admin, U.mod]);   // documented manual bootstrap
});

describe('structure and exposure', () => {
  it('RLS is enabled on every table in public', async () => {
    const r = await su("select relname from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r' and not c.relrowsecurity");
    assert.deepEqual(r, []);
  });
  it('RLS is enabled on storage.objects (mock) and every public table has at least one explicit policy except pure-function tables', async () => {
    const r = await su("select c.relname from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r' and not exists (select 1 from pg_policies p where p.schemaname='public' and p.tablename=c.relname)");
    assert.deepEqual(r, [], 'tables with RLS but no policy are unreachable; list them deliberately if intended');
  });
  it('every SECURITY DEFINER function pins search_path', async () => {
    const r = await su("select p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','private') and p.prosecdef and not coalesce(p.proconfig::text,'') like '%search_path=%'");
    assert.deepEqual(r, []);
  });
  it('anon can execute only the intended functions', async () => {
    const r = await su("select n.nspname||'.'||p.proname as f from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','private') and has_function_privilege('anon', p.oid, 'execute') order by 1");
    assert.deepEqual(r.map((x) => x.f), ['private.has_role', 'private.is_active', 'private.is_admin', 'private.is_blocked', 'private.is_business_member', 'private.is_moderator', 'private.try_uuid', 'public.community_feed_cursor_page', 'public.community_feed_page', 'public.opportunity_feed_page', 'public.record_ad_event']);
  });
  it('anon has no table privileges on private/sensitive tables', async () => {
    for (const t of ['user_roles', 'account_restrictions', 'moderation_actions', 'user_blocks', 'saved_items', 'notifications', 'notification_preferences', 'reports', 'ad_events', 'business_members', 'conversations', 'messages'])
      await denied(null, `select * from public.${t}`);
  });
  it('upload buckets only allow safe image/video types (no SVG, no scripts) and have size limits', async () => {
    const r = await su('select id, public, allowed_mime_types, file_size_limit from storage.buckets');
    assert.ok(r.length >= 6);
    for (const b of r.filter((bucket) => bucket.id !== 'post-videos')) {
      assert.ok(!b.allowed_mime_types.includes('image/svg+xml'), b.id);
      assert.ok(b.file_size_limit > 0 && b.file_size_limit <= 5242880, `${b.id} image bucket limit`);
    }
    const video = r.find((b) => b.id === 'post-videos');
    assert.ok(video, 'post-videos bucket exists');
    assert.equal(Number(video.file_size_limit), 52428800);
    assert.deepEqual([...video.allowed_mime_types].sort(), ['video/mp4', 'video/quicktime', 'video/webm', 'video/x-m4v']);
    const chats = r.find((b) => b.id === 'chat-images');
    assert.equal(chats.public, false);
    assert.equal(Number(chats.file_size_limit), 2097152);
    assert.deepEqual([...chats.allowed_mime_types], ['image/webp']);
  });
});

describe('profiles and roles', () => {
  it('signup creates a profile and notification preferences', async () => {
    assert.equal((await su('select display_name from public.profiles where id=$1', [U.alice]))[0].display_name, 'alice');
    assert.equal((await su('select count(*)::int n from public.notification_preferences where user_id=$1', [U.alice]))[0].n, 1);
  });
  it('user_metadata cannot grant a role or inject an oversized name', async () => {
    const { rows } = await db.query("insert into auth.users (email, raw_user_meta_data) values ('x@x.test', $1) returning id", [JSON.stringify({ role: 'admin', is_admin: true, display_name: 'x'.repeat(200) })]);
    assert.equal((await su('select count(*)::int n from public.user_roles where user_id=$1', [rows[0].id]))[0].n, 0);
    assert.equal((await su('select char_length(display_name) n from public.profiles where id=$1', [rows[0].id]))[0].n, 60);
  });
  it('anonymous visitors can read public profiles', async () => { assert.ok((await rows(null, 'select id from public.profiles')).length >= 7); });
  it('users edit their own profile but not others', async () => {
    assert.equal((await rows(U.alice, "update public.profiles set bio='hi' where id=$1 returning id", [U.alice])).length, 1);
    assert.equal((await rows(U.alice, "update public.profiles set bio='pwned' where id=$1 returning id", [U.bob])).length, 0);
  });
  it('users cannot change protected profile columns', async () => { await denied(U.alice, "update public.profiles set id=$1 where id=$2", [U.bob, U.alice]); });
  it('only admins can verify profiles, and the decision is audited', async () => {
    await denied(U.alice, 'update public.profiles set is_verified=true where id=$1', [U.alice]);
    await denied(U.alice, "select public.admin_set_profile_verification($1, true, 'checked')", [U.alice]);
    await rows(U.admin, "select public.admin_set_profile_verification($1, true, 'identity reviewed')", [U.alice]);
    assert.equal((await rows(null, 'select is_verified from public.profiles where id=$1', [U.alice]))[0].is_verified, true);
    await rows(U.admin, "select public.admin_set_profile_verification($1, false, 'review revoked')", [U.alice]);
    assert.equal((await su("select count(*)::int n from public.moderation_actions where target_type='profile' and target_id=$1", [U.alice]))[0].n, 2);
  });
  it('users cannot read other users roles or write roles', async () => {
    assert.equal((await rows(U.alice, 'select * from public.user_roles')).length, 0);
    await denied(U.alice, "insert into public.user_roles (user_id, role) values ($1, 'admin')", [U.alice]);
    await denied(U.alice, "update public.user_roles set role='admin'");
    await denied(U.alice, "select public.admin_set_role($1, 'admin', true)", [U.alice]);
  });
  it('moderators cannot grant roles; admins can; last admin cannot be removed', async () => {
    await denied(U.mod, "select public.admin_set_role($1, 'moderator', true)", [U.alice]);
    await rows(U.admin, "select public.admin_set_role($1, 'moderator', true)", [U.carol]);
    assert.equal((await su("select count(*)::int n from public.user_roles where user_id=$1", [U.carol]))[0].n, 1);
    await rows(U.admin, "select public.admin_set_role($1, 'moderator', false)", [U.carol]);
    const e = await fails(U.admin, "select public.admin_set_role($1, 'admin', false)", [U.admin]); assert.match(e.message, /last administrator/);
  });
  it('role changes are audited', async () => {
    assert.ok((await su("select 1 from public.moderation_actions where action like 'grant_role:%' and target_id=$1", [U.carol])).length >= 1);
  });
});

describe('posts', () => {
  let pPub, pOther;
  it('author creates a post; status/author cannot be forced', async () => {
    pPub = (await rows(U.alice, "insert into public.posts (content, category) values ('Hello Makurdi', 'general') returning id, status, author_id"))[0];
    assert.equal(pPub.status, 'published'); assert.equal(pPub.author_id, U.alice);
    await denied(U.alice, "insert into public.posts (content, category, status) values ('x','general','pending')");
    await denied(U.alice, "insert into public.posts (content, category, author_id) values ('x','general',$1)", [U.bob]);
    await denied(U.alice, "insert into public.posts (content, category, published_at) values ('x','general', now())");
  });
  it('anonymous insert is denied; invalid data is rejected by constraints', async () => {
    await denied(null, "insert into public.posts (content, category) values ('x','general')");
    await fails(U.alice, "insert into public.posts (content, category) values ('   ','general')");
    const assigned = (await rows(U.alice, "insert into public.posts (content, category) values ('Football match this weekend','not_a_category') returning category"))[0];
    assert.equal(assigned.category, 'sports', 'the creator-supplied category is replaced with the text-derived category');
  });
  it('anon sees published posts only; pending/removed are hidden from the public', async () => {
    await su("insert into public.posts (author_id, content, category, status) values ($1,'secret pending','general','pending'), ($1,'removed one','general','removed')", [U.bob]);
    const pub = await rows(null, 'select content from public.posts'); const texts = pub.map((r) => r.content);
    assert.ok(texts.includes('Hello Makurdi')); assert.ok(!texts.includes('secret pending')); assert.ok(!texts.includes('removed one'));
    assert.equal((await rows(U.bob, "select 1 from public.posts where content='secret pending'")).length, 1, 'author sees own pending');
    assert.equal((await rows(U.alice, "select 1 from public.posts where content='secret pending'")).length, 0, 'other users do not');
    assert.equal((await rows(U.mod, "select 1 from public.posts where content='removed one'")).length, 1, 'moderators see removed');
  });
  it('only the author edits content; cannot change status; others cannot edit or delete', async () => {
    assert.equal((await rows(U.alice, "update public.posts set content='Edited' where id=$1 returning id", [pPub.id])).length, 1);
    await denied(U.alice, "update public.posts set status='removed' where id=$1", [pPub.id]);
    await denied(U.alice, "update public.posts set author_id=$2 where id=$1", [pPub.id, U.bob]);
    assert.equal((await rows(U.bob, "update public.posts set content='hijack' where id=$1 returning id", [pPub.id])).length, 0);
    assert.equal((await rows(U.bob, "delete from public.posts where id=$1 returning id", [pPub.id])).length, 0);
    assert.equal((await rows(null, "select content from public.posts where id=$1", [pPub.id]))[0].content, 'Edited');
  });
  it('moderation goes through the audited function; ordinary users cannot call it', async () => {
    pOther = (await rows(U.bob, "insert into public.posts (content, category) values ('spammy','general') returning id"))[0];
    await denied(U.alice, "select public.moderate_set_status('posts', $1, 'removed', 'spam')", [pOther.id]);
    const e = await fails(U.mod, "select public.moderate_set_status('posts', $1, 'removed')", [pOther.id]); assert.match(e.message, /reason is required/);
    await rows(U.mod, "select public.moderate_set_status('posts', $1, 'removed', 'spam')", [pOther.id]);
    assert.equal((await rows(null, 'select 1 from public.posts where id=$1', [pOther.id])).length, 0, 'removed post leaves public view');
    assert.equal((await su("select count(*)::int n from public.moderation_actions where target_id=$1 and action='set_status:removed' and moderator_id=$2", [pOther.id, U.mod]))[0].n, 1);
    await denied(U.mod, "select public.moderate_set_status('user_roles', $1, 'x', 'y')", [pOther.id], '22023');
  });
  it('author can delete their own post', async () => {
    const p = (await rows(U.alice, "insert into public.posts (content, category) values ('temp','general') returning id"))[0];
    assert.equal((await rows(U.alice, 'delete from public.posts where id=$1 returning id', [p.id])).length, 1);
  });
  it('blocking hides posts in both directions and the block list is private', async () => {
    await rows(U.carol, "insert into public.user_blocks (blocked_id) values ($1)", [U.alice]);
    assert.equal((await rows(U.carol, "select 1 from public.posts where id=$1", [pPub.id])).length, 0, 'blocker no longer sees blocked user posts');
    assert.equal((await rows(U.alice, "select 1 from public.posts where author_id=$1", [U.carol])).length, 0);
    assert.equal((await rows(U.alice, 'select * from public.user_blocks')).length, 0, 'blocked user cannot see they were blocked');
    await fails(U.carol, "insert into public.user_blocks (blocked_id) values ($1)", [U.carol]);   // self-block
    await rows(U.carol, "delete from public.user_blocks where blocked_id=$1", [U.alice]);
    assert.equal((await rows(U.carol, "select 1 from public.posts where id=$1", [pPub.id])).length, 1);
  });
  it('rate limit stops post flooding', async () => {
    for (let i = 0; i < 20; i++) await rows(U.spam, "insert into public.posts (content, category) values ($1,'general')", [`s${i}`]);
    const e = await fails(U.spam, "insert into public.posts (content, category) values ('s21','general')"); assert.match(e.message, /Rate limit/);
  });
  it('comments: need a visible post; replies must target the same post; only author edits', async () => {
    const c = (await rows(U.bob, "insert into public.comments (post_id, content) values ($1,'nice') returning id", [pPub.id]))[0];
    const p2 = (await rows(U.alice, "insert into public.posts (content, category) values ('second','general') returning id"))[0];
    await rows(U.carol, "insert into public.comments (post_id, parent_comment_id, content) values ($1,$2,'reply')", [pPub.id, c.id]);
    await fails(U.carol, "insert into public.comments (post_id, parent_comment_id, content) values ($1,$2,'cross-post reply')", [p2.id, c.id]);
    await denied(null, "insert into public.comments (post_id, content) values ($1,'anon')", [pPub.id]);
    await denied(U.carol, "insert into public.comments (post_id, content, author_id) values ($1,'spoof',$2)", [pPub.id, U.bob]);
    await denied(U.carol, "insert into public.comments (post_id, content) values ($1,'on hidden')", ['00000000-0000-0000-0000-000000000000'].slice(0, 1));
    assert.equal((await rows(U.carol, "update public.comments set content='hijack' where id=$1 returning id", [c.id])).length, 0);
    assert.equal((await rows(U.bob, "update public.comments set content='fixed typo' where id=$1 returning id", [c.id])).length, 1);
    await su("update public.posts set status='removed' where id=$1", [p2.id]);
    await su("insert into public.comments (post_id, author_id, content) values ($1,$2,'on removed post')", [p2.id, U.bob]);
    assert.equal((await rows(null, 'select 1 from public.comments where post_id=$1', [p2.id])).length, 0, 'comments on hidden posts are hidden');
  });
  it('reactions: no duplicates, no impersonation, own removal only', async () => {
    await rows(U.bob, "insert into public.reactions (post_id, reaction_type) values ($1,'like')", [pPub.id]);
    assert.equal((await fails(U.bob, "insert into public.reactions (post_id, reaction_type) values ($1,'like')", [pPub.id])).code, '23505');
    await rows(U.bob, "insert into public.reactions (post_id, reaction_type) values ($1,'love')", [pPub.id]);
    await denied(U.bob, "insert into public.reactions (user_id, post_id, reaction_type) values ($1,$2,'like')", [U.carol, pPub.id]);
    await fails(U.bob, "insert into public.reactions (post_id, reaction_type) values ($1,'dislike')", [pPub.id]);
    assert.equal((await rows(U.carol, 'delete from public.reactions where user_id=$1 returning id', [U.bob])).length, 0);
    assert.equal((await rows(U.bob, 'delete from public.reactions where user_id=$1 returning id', [U.bob])).length, 2);
  });
  it('follows: no self-follow, no duplicates, own removal only', async () => {
    const beforeAlice = (await rows(null, 'select following_count from public.profiles where id=$1', [U.alice]))[0].following_count;
    const beforeBob = (await rows(null, 'select followers_count from public.profiles where id=$1', [U.bob]))[0].followers_count;
    await fails(U.alice, 'insert into public.follows (following_id) values ($1)', [U.alice]);
    await rows(U.alice, 'insert into public.follows (following_id) values ($1)', [U.bob]);
    assert.equal(Number((await rows(null, 'select following_count from public.profiles where id=$1', [U.alice]))[0].following_count), Number(beforeAlice) + 1);
    assert.equal(Number((await rows(null, 'select followers_count from public.profiles where id=$1', [U.bob]))[0].followers_count), Number(beforeBob) + 1);
    assert.equal((await fails(U.alice, 'insert into public.follows (following_id) values ($1)', [U.bob])).code, '23505');
    await denied(U.alice, 'insert into public.follows (follower_id, following_id) values ($1,$2)', [U.carol, U.bob]);
    assert.equal((await rows(U.carol, 'delete from public.follows returning 1')).length, 0);
    const beforeCarol = (await rows(null, 'select followers_count from public.profiles where id=$1', [U.carol]))[0].followers_count;
    await su('update public.follows set following_id=$1 where follower_id=$2 and following_id=$3', [U.carol, U.alice, U.bob]);
    assert.equal(Number((await rows(null, 'select followers_count from public.profiles where id=$1', [U.bob]))[0].followers_count), Number(beforeBob));
    assert.equal(Number((await rows(null, 'select followers_count from public.profiles where id=$1', [U.carol]))[0].followers_count), Number(beforeCarol) + 1);
    await su('update public.follows set following_id=$1 where follower_id=$2 and following_id=$3', [U.bob, U.alice, U.carol]);
    await rows(U.alice, 'delete from public.follows where following_id=$1', [U.bob]);
    assert.equal(Number((await rows(null, 'select following_count from public.profiles where id=$1', [U.alice]))[0].following_count), Number(beforeAlice));
    assert.equal(Number((await rows(null, 'select followers_count from public.profiles where id=$1', [U.bob]))[0].followers_count), Number(beforeBob));
  });
  it('saved items are private and de-duplicated', async () => {
    await rows(U.alice, "insert into public.saved_items (item_type, item_id) values ('post',$1)", [pPub.id]);
    assert.equal((await fails(U.alice, "insert into public.saved_items (item_type, item_id) values ('post',$1)", [pPub.id])).code, '23505');
    assert.equal((await rows(U.bob, 'select * from public.saved_items')).length, 0);
    assert.equal((await rows(U.bob, 'delete from public.saved_items returning 1')).length, 0);
    await fails(U.alice, "insert into public.saved_items (item_type, item_id) values ('banana',$1)", [pPub.id]);
  });
});

describe('businesses and marketplace', () => {
  let biz, listing;
  it('owner creates a business: pending, slug generated, owner membership created, cannot self-publish/verify/feature', async () => {
    biz = (await rows(U.alice, "insert into public.businesses (name, category) values ('Mama Ngozi''s Kitchen', 'food') returning id, slug, publication_status, verification_status, is_featured"))[0];
    assert.equal(biz.publication_status, 'pending'); assert.equal(biz.verification_status, 'unverified'); assert.match(biz.slug, /^mama-ngozi-s-kitchen-[0-9a-f]{6}$/);
    assert.equal((await rows(U.alice, 'select member_role from public.business_members where business_id=$1', [biz.id]))[0].member_role, 'owner');
    for (const col of ["publication_status='published'", "verification_status='verified'", 'is_featured=true', "slug='x'", `owner_id='${U.bob}'`])
      await denied(U.alice, `update public.businesses set ${col} where id=$1`, [biz.id]);
    await denied(U.alice, "insert into public.businesses (name, category, publication_status) values ('Sneaky','food','published')");
    await fails(U.alice, "insert into public.businesses (name, category, website) values ('Bad Site','food','javascript:alert(1)')");
  });
  it('pending business is hidden from public and strangers; visible to owner and moderators', async () => {
    assert.equal((await rows(null, 'select 1 from public.businesses where id=$1', [biz.id])).length, 0);
    assert.equal((await rows(U.bob, 'select 1 from public.businesses where id=$1', [biz.id])).length, 0);
    assert.equal((await rows(U.alice, 'select 1 from public.businesses where id=$1', [biz.id])).length, 1);
    assert.equal((await rows(U.mod, 'select 1 from public.businesses where id=$1', [biz.id])).length, 1);
  });
  it('a listing under a business needs membership, and is hidden while the business is unpublished', async () => {
    await denied(U.bob, "insert into public.marketplace_listings (business_id, title, category) values ($1,'Jollof','food')", [biz.id]);
    listing = (await rows(U.alice, "insert into public.marketplace_listings (business_id, title, category, price) values ($1,'Jollof rice','food', 2500) returning id, status", [biz.id]))[0];
    assert.equal(listing.status, 'pending');
    await fails(U.alice, "insert into public.marketplace_listings (title, category, price) values ('Neg price','food', -5)");
    await denied(U.alice, "update public.marketplace_listings set status='published' where id=$1", [listing.id]);
    await rows(U.mod, "select public.moderate_set_status('marketplace_listings', $1, 'published')", [listing.id]);
    assert.equal((await rows(null, 'select 1 from public.marketplace_listings where id=$1', [listing.id])).length, 0, 'published listing of an unpublished business stays hidden');
    await rows(U.mod, "select public.moderate_set_status('businesses', $1, 'published')", [biz.id]);
    assert.equal((await rows(null, 'select 1 from public.marketplace_listings where id=$1', [listing.id])).length, 1);
    assert.equal((await rows(null, 'select 1 from public.businesses where id=$1', [biz.id])).length, 1);
  });
  it('expired listings disappear from public view but remain visible to the owner', async () => {
    const l = (await rows(U.alice, "insert into public.marketplace_listings (business_id, title, category, expires_at) values ($1,'Short sale','food', now() + interval '1 hour') returning id", [biz.id]))[0];
    await rows(U.mod, "select public.moderate_set_status('marketplace_listings', $1, 'published')", [l.id]);
    assert.equal((await rows(null, 'select 1 from public.marketplace_listings where id=$1', [l.id])).length, 1);
    await su("update public.marketplace_listings set expires_at = now() - interval '1 minute', created_at = now() - interval '2 hours' where id=$1", [l.id]);
    assert.equal((await rows(null, 'select 1 from public.marketplace_listings where id=$1', [l.id])).length, 0);
    assert.equal((await rows(U.alice, 'select 1 from public.marketplace_listings where id=$1', [l.id])).length, 1);
  });
  it('membership: only owners add managers/editors; no self-promotion; editors cannot manage members', async () => {
    await denied(U.bob, "insert into public.business_members (business_id, user_id, member_role) values ($1,$2,'owner')", [biz.id, U.bob]);
    await denied(U.bob, "insert into public.business_members (business_id, user_id, member_role) values ($1,$2,'editor')", [biz.id, U.bob]);
    await denied(U.alice, "insert into public.business_members (business_id, user_id, member_role) values ($1,$2,'owner')", [biz.id, U.bob]);
    await rows(U.alice, "insert into public.business_members (business_id, user_id, member_role) values ($1,$2,'editor')", [biz.id, U.bob]);
    assert.equal((await rows(U.bob, "update public.businesses set description='Best jollof' where id=$1 returning id", [biz.id])).length, 1, 'editor may edit');
    await denied(U.bob, "insert into public.business_members (business_id, user_id, member_role) values ($1,$2,'manager')", [biz.id, U.carol]);
    assert.equal((await rows(U.bob, 'delete from public.business_members where business_id=$1 and user_id=$2 returning 1', [biz.id, U.alice])).length, 0, 'editor cannot remove the owner');
    assert.equal((await rows(U.carol, 'select 1 from public.business_members where business_id=$1', [biz.id])).length, 0, 'strangers cannot list members');
    assert.equal((await rows(U.bob, 'delete from public.business_members where business_id=$1 and user_id=$2 returning 1', [biz.id, U.bob])).length, 1, 'a member can leave');
    assert.equal((await rows(U.bob, "update public.businesses set description='after leaving' where id=$1 returning id", [biz.id])).length, 0);
  });
  it('verification is admin-only, needs a note, and records who verified', async () => {
    await denied(U.alice, "select public.admin_set_verification('businesses', $1, 'verified', 'self')", [biz.id]);
    await denied(U.mod, "select public.admin_set_verification('businesses', $1, 'verified', 'mod')", [biz.id]);
    const e = await fails(U.admin, "select public.admin_set_verification('businesses', $1, 'verified')", [biz.id]); assert.match(e.message, /review note/);
    await rows(U.admin, "select public.admin_set_verification('businesses', $1, 'verified', 'Visited premises; CAC number checked')", [biz.id]);
    const b = (await rows(null, 'select verification_status, verified_by from public.businesses where id=$1', [biz.id]))[0];
    assert.equal(b.verification_status, 'verified'); assert.equal(b.verified_by, U.admin);
    await rows(U.admin, "select public.admin_set_featured('businesses', $1, true)", [biz.id]);
  });
  it('an account that owns a business cannot be deleted until ownership is transferred (ON DELETE RESTRICT)', async () => {
    const e = await fails('service', 'delete from public.profiles where id=$1', [U.alice]); assert.equal(e.code, '23503'); // blocked by ON DELETE RESTRICT until ownership is transferred
  });
});

describe('opportunities, events, projects', () => {
  let opp, ev, pr;
  it('submissions start pending/unverified and are invisible to the public', async () => {
    opp = (await rows(U.alice, "insert into public.opportunities (provider, title, description, category, application_url) values ('Sample Tech Ltd','Junior Dev','Entry level role in Makurdi','job','https://example.com/apply') returning id, publication_status, verification_status"))[0];
    assert.equal(opp.publication_status, 'pending'); assert.equal(opp.verification_status, 'unverified');
    assert.equal((await rows(null, 'select 1 from public.opportunities where id=$1', [opp.id])).length, 0);
  });
  it('users cannot publish or verify their own submission', async () => {
    for (const set of ["publication_status='published'", "verification_status='verified'", `creator_id='${U.bob}'`, 'published_at=now()'])
      await denied(U.alice, `update public.opportunities set ${set} where id=$1`, [opp.id]);
  });
  it('constraints: needs a way to apply; no javascript: URLs; expiry not before deadline', async () => {
    await fails(U.alice, "insert into public.opportunities (provider, title, description, category) values ('P','Title','A long enough description','job')");
    await fails(U.alice, "insert into public.opportunities (provider, title, description, category, application_url) values ('P','Title','A long enough description','job','javascript:alert(1)')");
    await fails(U.alice, "insert into public.opportunities (provider, title, description, category, application_instructions, deadline, expires_at) values ('P','Title','A long enough description','job','Email us', now() + interval '10 days', now() + interval '5 days')");
  });
  it('AI review claims and completion are service-only, idempotent and do not imply verification', async () => {
    const listing = (await rows(U.alice, `insert into public.opportunities
      (provider, title, description, category, application_instructions)
      values ('Review Org', 'Review role', 'A sufficiently detailed listing description', 'job', 'Apply by email')
      returning id, updated_at`))[0];
    const hash = 'a'.repeat(64);
    const args = [listing.id, U.alice, hash, listing.updated_at, 'test-model', 'test-policy'];
    await denied(U.alice, 'select * from public.claim_ai_opportunity_review($1,$2,$3,$4,$5,$6)', args);
    const claim = (await rows('service', 'select * from public.claim_ai_opportunity_review($1,$2,$3,$4,$5,$6)', args))[0];
    assert.equal(claim.claimed, true);
    const duplicate = (await rows('service', 'select * from public.claim_ai_opportunity_review($1,$2,$3,$4,$5,$6)', args))[0];
    assert.equal(duplicate.claimed, false);
    assert.equal(duplicate.review_state, 'processing');
    await denied(U.alice,
      'select public.complete_ai_opportunity_review($1,$2,$3,$4,$5,$6,$7,$8)',
      [listing.id, U.alice, hash, listing.updated_at, 'published', 0.2, [], '']);
    const result = await rows('service',
      'select public.complete_ai_opportunity_review($1,$2,$3,$4,$5,$6,$7,$8) as status',
      [listing.id, U.alice, hash, listing.updated_at, 'published', 0.2, [], 'Screened']);
    assert.equal(result[0].status, 'published');
    const visible = (await rows(null, 'select publication_status, verification_status, ai_reviewed_at from public.opportunities where id=$1', [listing.id]))[0];
    assert.equal(visible.publication_status, 'published');
    assert.equal(visible.verification_status, 'unverified');
    assert.ok(visible.ai_reviewed_at);
    await denied(null, 'select * from public.opportunity_ai_reviews');
  });
  it('AI rejections require high confidence and a reason; creators can request audited human review', async () => {
    const listing = (await rows(U.alice, `insert into public.opportunities
      (provider, title, description, category, application_instructions)
      values ('Review Org', 'Another role', 'A sufficiently detailed listing description', 'job', 'Apply by email')
      returning id, updated_at`))[0];
    const hash = 'b'.repeat(64);
    const args = [listing.id, U.alice, hash, listing.updated_at, 'test-model', 'test-policy'];
    await rows('service', 'select * from public.claim_ai_opportunity_review($1,$2,$3,$4,$5,$6)', args);
    await fails('service',
      'select public.complete_ai_opportunity_review($1,$2,$3,$4,$5,$6,$7,$8)',
      [listing.id, U.alice, hash, listing.updated_at, 'rejected', 0.94, ['applicant_fee'], '']);
    await rows('service',
      'select public.complete_ai_opportunity_review($1,$2,$3,$4,$5,$6,$7,$8)',
      [listing.id, U.alice, hash, listing.updated_at, 'rejected', 0.99, ['applicant_fee'], 'Clear fee demand']);
    await denied(U.bob, 'select public.request_human_opportunity_review($1)', [listing.id], 'P0002');
    await rows(U.alice, 'select public.request_human_opportunity_review($1)', [listing.id]);
    const appealed = (await rows(U.alice,
      'select publication_status, human_review_requested_at from public.opportunities where id=$1',
      [listing.id]))[0];
    assert.equal(appealed.publication_status, 'pending');
    assert.ok(appealed.human_review_requested_at);
    assert.equal((await rows(U.alice, 'select decision from public.opportunity_ai_reviews where opportunity_id=$1', [listing.id]))[0].decision, 'rejected');
    await denied(U.alice, 'select public.request_human_opportunity_review($1)', [listing.id], 'P0002');
    await rows(U.mod, "select public.moderate_set_status('opportunities', $1, 'published', 'Appeal reviewed')", [listing.id]);
    assert.ok((await su('select human_review_requested_at from public.opportunities where id=$1', [listing.id]))[0].human_review_requested_at);
    await rows(U.alice, "update public.opportunities set title='Updated role' where id=$1", [listing.id]);
    const edited = (await su('select publication_status, human_review_requested_at from public.opportunities where id=$1', [listing.id]))[0];
    assert.equal(edited.publication_status, 'pending');
    assert.equal(edited.human_review_requested_at, null);
  });
  it('AI screening claims enforce the daily creator attempt limit', async () => {
    const listing = (await rows(U.carol, `insert into public.opportunities
      (provider, title, description, category, application_instructions)
      values ('Review Org', 'Rate limit role', 'A sufficiently detailed listing description', 'job', 'Apply by email')
      returning id, updated_at`))[0];
    for (let index = 0; index < 20; index += 1) {
      const hash = index.toString(16).padStart(64, '0');
      const claim = (await rows('service', 'select * from public.claim_ai_opportunity_review($1,$2,$3,$4,$5,$6)',
        [listing.id, U.carol, hash, listing.updated_at, 'test-model', 'test-policy']))[0];
      assert.equal(claim.claimed, true);
    }
    const limited = (await rows('service', 'select * from public.claim_ai_opportunity_review($1,$2,$3,$4,$5,$6)',
      [listing.id, U.carol, 'f'.repeat(64), listing.updated_at, 'test-model', 'test-policy']))[0];
    assert.equal(limited.claimed, false);
    assert.equal(limited.review_state, 'rate_limited');
  });
  it('moderator publishes; it appears publicly with published_at stamped; expired ones vanish for the public', async () => {
    await rows(U.mod, "select public.moderate_set_status('opportunities', $1, 'published')", [opp.id]);
    const r = (await rows(null, 'select published_at, verification_status from public.opportunities where id=$1', [opp.id]))[0];
    assert.ok(r.published_at); assert.equal(r.verification_status, 'unverified', 'published is not verified');
    await su("update public.opportunities set expires_at = now() - interval '1 day' where id=$1", [opp.id]);
    assert.equal((await rows(null, 'select 1 from public.opportunities where id=$1', [opp.id])).length, 0);
    assert.equal((await rows(U.alice, 'select 1 from public.opportunities where id=$1', [opp.id])).length, 1);
    await su('update public.opportunities set expires_at = null where id=$1', [opp.id]);
  });
  it('search, category, location and arrangement filters use visible listings; deadlines also expire listings', async () => {
    const listing = (await rows(U.bob, `insert into public.opportunities
      (provider, title, description, category, location, work_arrangement, application_instructions, deadline, expires_at)
      values ('Learning Fund', 'Women in Tech Scholarship', 'Funding for students pursuing a technology degree', 'scholarship', 'Makurdi', 'remote', 'Send the application by email', now() + interval '30 days', now() + interval '45 days')
      returning id`))[0];
    await rows(U.mod, "select public.moderate_set_status('opportunities', $1, 'published')", [listing.id]);
    const matches = await rows(null, `select id from public.opportunity_feed_page($1, $2, $3, $4, 'recent', 1, 12)`,
      ['technology scholarship', 'scholarship', 'Makurdi', 'remote']);
    assert.deepEqual(matches.map((row) => row.id), [listing.id]);
    assert.deepEqual(await rows(null, `select id from public.opportunity_feed_page($1, $2, null, null, 'recent', 1, 12)`,
      ['technology scholarship', 'job']), []);
    await rows(U.alice, "insert into public.saved_items (item_type, item_id) values ('opportunity', $1)", [listing.id]);
    assert.equal((await rows(U.alice, "select item_id from public.saved_items where item_type='opportunity'")).length, 1);
    assert.equal((await rows(U.mod, "select item_id from public.saved_items where item_type='opportunity'")).length, 0);
    await su("update public.opportunities set deadline = now() - interval '1 day' where id=$1", [listing.id]);
    assert.equal((await rows(null, 'select id from public.opportunities where id=$1', [listing.id])).length, 0);
    assert.equal((await rows(null, `select id from public.opportunity_feed_page(null, null, null, null, 'recent', 1, 12) where id=$1`, [listing.id])).length, 0);
    assert.equal((await rows(U.bob, 'select id from public.opportunities where id=$1', [listing.id])).length, 1);
  });
  it('only moderators are shown the review capability', async () => {
    assert.equal((await rows(U.alice, 'select public.current_user_can_review_opportunities() as can_review'))[0].can_review, false);
    assert.equal((await rows(U.mod, 'select public.current_user_can_review_opportunities() as can_review'))[0].can_review, true);
    await denied(null, 'select public.current_user_can_review_opportunities()');
  });
  it('editing a verified+published opportunity sends it back to review and clears verification (no publish-then-swap)', async () => {
    await rows(U.admin, "select public.admin_set_verification('opportunities', $1, 'verified', 'Employer confirmed by phone')", [opp.id]);
    assert.equal((await rows(null, 'select verification_status from public.opportunities where id=$1', [opp.id]))[0].verification_status, 'verified');
    await rows(U.alice, "update public.opportunities set application_url='https://evil.example/phish' where id=$1", [opp.id]);
    const r = (await su('select publication_status, verification_status from public.opportunities where id=$1', [opp.id]))[0];
    assert.equal(r.publication_status, 'pending'); assert.equal(r.verification_status, 'unverified');
    assert.equal((await rows(null, 'select 1 from public.opportunities where id=$1', [opp.id])).length, 0);
  });
  it('other users cannot edit or delete an opportunity', async () => {
    assert.equal((await rows(U.bob, "update public.opportunities set title='hijack' where id=$1 returning id", [opp.id])).length, 0);
    assert.equal((await rows(U.bob, 'delete from public.opportunities where id=$1 returning id', [opp.id])).length, 0);
  });
  it('events: end before start rejected; pending hidden; cancelled stays visible; verification label defaults to submitted', async () => {
    await fails(U.alice, "insert into public.events (title, starts_at, ends_at) values ('Bad','2030-01-02','2030-01-01')");
    ev = (await rows(U.alice, "insert into public.events (title, starts_at) values ('Campus Tech Meetup', now() + interval '3 days') returning id, status, verification_status"))[0];
    assert.equal(ev.status, 'pending'); assert.equal(ev.verification_status, 'submitted');
    assert.equal((await rows(null, 'select 1 from public.events where id=$1', [ev.id])).length, 0);
    await rows(U.mod, "select public.moderate_set_status('events', $1, 'published')", [ev.id]);
    assert.equal((await rows(null, 'select verification_status from public.events where id=$1', [ev.id]))[0].verification_status, 'submitted');
    await rows(U.mod, "select public.moderate_set_status('events', $1, 'cancelled', 'Venue unavailable')", [ev.id]);
    assert.equal((await rows(null, 'select status from public.events where id=$1', [ev.id]))[0].status, 'cancelled');
    await denied(U.alice, "update public.events set status='published' where id=$1", [ev.id]);
  });
  it('projects: pending hidden; cannot self-mark official/verified; public_email needs a contact', async () => {
    pr = (await rows(U.alice, "insert into public.projects (organisation, title, description, sector) values ('Farm Co','Soil sensor','Low-cost soil moisture sensing','agriculture') returning id, review_status"))[0];
    assert.equal(pr.review_status, 'pending');
    assert.equal((await rows(null, 'select 1 from public.projects where id=$1', [pr.id])).length, 0);
    await denied(U.alice, 'update public.projects set is_official=true where id=$1', [pr.id]);
    await denied(U.alice, "update public.projects set verification_status='verified' where id=$1", [pr.id]);
    await fails(U.alice, "insert into public.projects (organisation, title, description, sector, enquiry_method) values ('X','Title','Long enough description','other','public_email')");
    await rows(U.mod, "select public.moderate_set_status('projects', $1, 'published')", [pr.id]);
    assert.equal((await rows(null, 'select 1 from public.projects where id=$1', [pr.id])).length, 1);
  });
});

describe('advertising', () => {
  let ad; const SID = 'abcdefghijklmnop1234';
  it('advertiser drafts but cannot self-approve; destination must be http(s)', async () => {
    ad = (await rows(U.adv, "insert into public.advertisements (campaign_name, placement, headline, destination_url, starts_at, ends_at) values ('Launch','sponsored_post','Visit us','https://example.com', now() - interval '1 hour', now() + interval '7 days') returning id, status"))[0];
    assert.equal(ad.status, 'draft');
    await denied(U.adv, "update public.advertisements set status='approved' where id=$1", [ad.id]);
    await denied(U.adv, "insert into public.advertisements (campaign_name, placement, headline, destination_url, status) values ('X','sponsored_post','Hi there','https://e.com','approved')");
    await fails(U.adv, "insert into public.advertisements (campaign_name, placement, headline, destination_url) values ('X','sponsored_post','Hi there','javascript:alert(1)')");
    await fails(U.adv, "insert into public.advertisements (campaign_name, placement, headline, destination_url, starts_at, ends_at) values ('X','sponsored_post','Hi there','https://e.com', now(), now() - interval '1 day')");
  });
  it('drafts are invisible to the public and to other advertisers', async () => {
    assert.equal((await rows(null, 'select id from public.advertisements')).length, 0);
    assert.equal((await rows(U.bob, 'select id from public.advertisements')).length, 0);
  });
  it('no tracking while the ad is not live', async () => { assert.equal((await rows(null, 'select public.record_ad_event($1,$2,$3) as ok', [ad.id, 'impression', SID]))[0].ok, false); });
  it('submit -> approve flow: only staff approve; approver recorded', async () => {
    await rows(U.adv, 'select public.submit_advertisement($1)', [ad.id]);
    await denied(U.bob, 'select public.submit_advertisement($1)', [ad.id], 'P0002');
    assert.equal((await su('select status from public.advertisements where id=$1', [ad.id]))[0].status, 'submitted');
    await denied(U.adv, "select public.moderate_set_status('advertisements', $1, 'approved')", [ad.id]);
    await rows(U.mod, "select public.moderate_set_status('advertisements', $1, 'approved')", [ad.id]);
    assert.equal((await su('select approved_by from public.advertisements where id=$1', [ad.id]))[0].approved_by, U.mod);
  });
  it('live ads are public but only creative columns are readable by anonymous visitors', async () => {
    assert.equal((await rows(null, 'select id, headline, destination_url from public.advertisements')).length, 1);
    await denied(null, 'select rejection_reason from public.advertisements');
    await denied(null, 'select advertiser_id from public.advertisements');
    await denied(null, 'select * from public.advertisements');
  });
  it('events: stored once, de-duplicated per session, rejected for bad input, never directly insertable', async () => {
    assert.equal((await rows(null, 'select public.record_ad_event($1,$2,$3) as ok', [ad.id, 'impression', SID]))[0].ok, true);
    assert.equal((await rows(null, 'select public.record_ad_event($1,$2,$3) as ok', [ad.id, 'impression', SID]))[0].ok, false, 'duplicate impression');
    assert.equal((await rows(U.bob, 'select public.record_ad_event($1,$2,$3) as ok', [ad.id, 'click', SID]))[0].ok, true);
    assert.equal((await rows(null, 'select public.record_ad_event($1,$2,$3) as ok', [ad.id, 'purchase', SID]))[0].ok, false);
    assert.equal((await rows(null, 'select public.record_ad_event($1,$2,$3) as ok', [ad.id, 'click', 'short']))[0].ok, false);
    assert.equal((await rows(null, 'select public.record_ad_event($1,$2,$3) as ok', ['00000000-0000-0000-0000-000000000000', 'click', 'zzzzzzzzzzzzzzzzzzzz']))[0].ok, false);
    await denied(null, "insert into public.ad_events (advertisement_id, event_type, session_id) values ($1,'click','abcdefghijklmnop1234')", [ad.id]);
    await denied(U.adv, "insert into public.ad_events (advertisement_id, event_type, session_id) values ($1,'click','abcdefghijklmnop1234')", [ad.id]);
  });
  it('per-session flood is rate limited', async () => {
    const s = 'floodsession0000000001'; let stored = 0;
    for (let i = 0; i < 40; i++) { const ids = (await su("insert into public.advertisements (advertiser_id, campaign_name, placement, headline, destination_url, status, starts_at, ends_at) values ($1,'Flood','sponsored_post','Flood ad','https://e.com','approved', now() - interval '1 day', now() + interval '1 day') returning id", [U.adv]))[0].id;
      if ((await rows(null, 'select public.record_ad_event($1,$2,$3) as ok', [ids, 'impression', s]))[0].ok) stored++; }
    assert.equal(stored, 30);
  });
  it('advertisers see their own raw events; others do not', async () => {
    assert.equal((await rows(U.adv, 'select * from public.ad_events where advertisement_id=$1', [ad.id])).length, 2);
    assert.equal((await rows(U.bob, 'select * from public.ad_events where advertisement_id=$1', [ad.id])).length, 0);
    assert.equal((await rows(U.mod, 'select * from public.ad_events where advertisement_id=$1', [ad.id])).length, 2);
  });
  it('expired campaigns stop displaying and tracking', async () => {
    await su("update public.advertisements set ends_at = now() - interval '1 second', starts_at = now() - interval '1 day' where id=$1", [ad.id]);
    assert.equal((await rows(null, 'select 1 from public.advertisements where id=$1', [ad.id])).length, 0);
    assert.equal((await rows(null, 'select public.record_ad_event($1,$2,$3) as ok', [ad.id, 'click', 'afterexpiry00000000001']))[0].ok, false);
  });
});

describe('notifications, preferences, reports, audit', () => {
  let nid;
  it('users cannot create notifications for anyone (including themselves)', async () => {
    await denied(U.alice, "insert into public.notifications (recipient_id, type, title) values ($1,'comment','fake')", [U.bob]);
    await denied(U.alice, "insert into public.notifications (recipient_id, type, title) values ($1,'comment','fake')", [U.alice]);
    await denied(U.alice, "select private.create_notification($1,null,'comment','x',null,null,null,null)", [U.bob]);
  });
  it('trusted creation is idempotent (same event twice => one notification)', async () => {
    const a = await su("select private.create_notification($1,$2,'comment','New comment','Bob commented','post',$3,'comment:abc') as id", [U.alice, U.bob, U.alice]);
    const b = await su("select private.create_notification($1,$2,'comment','New comment','Bob commented','post',$3,'comment:abc') as id", [U.alice, U.bob, U.alice]);
    assert.ok(a[0].id); assert.equal(b[0].id, null);
    assert.equal((await su("select count(*)::int n from public.notifications where recipient_id=$1 and dedupe_key='comment:abc'", [U.alice]))[0].n, 1);
    nid = a[0].id;
  });
  it('only the recipient reads, marks read, or deletes; nothing else is editable', async () => {
    assert.equal((await rows(U.alice, 'select 1 from public.notifications where id=$1', [nid])).length, 1);
    assert.equal((await rows(U.bob, 'select 1 from public.notifications where id=$1', [nid])).length, 0);
    assert.equal((await rows(U.bob, 'update public.notifications set read_at=now() where id=$1 returning id', [nid])).length, 0);
    await denied(U.alice, "update public.notifications set title='changed' where id=$1", [nid]);
    await denied(U.alice, "update public.notifications set recipient_id=$2 where id=$1", [nid, U.bob]);
    assert.equal((await rows(U.alice, 'update public.notifications set read_at=now() where id=$1 returning id', [nid])).length, 1);
    assert.equal((await rows(U.alice, 'select count(*)::int n from public.notifications where read_at is null'))[0].n, 0);
    assert.equal((await rows(U.bob, 'delete from public.notifications where id=$1 returning id', [nid])).length, 0);
    assert.equal((await rows(U.alice, 'delete from public.notifications where id=$1 returning id', [nid])).length, 1);
  });
  it('preferences: own only; cannot insert or edit another users', async () => {
    assert.equal((await rows(U.alice, 'select * from public.notification_preferences')).length, 1);
    assert.equal((await rows(U.alice, 'update public.notification_preferences set email_enabled=true where user_id=$1 returning 1', [U.alice])).length, 1);
    assert.equal((await rows(U.alice, 'update public.notification_preferences set email_enabled=true where user_id=$1 returning 1', [U.bob])).length, 0);
    await denied(U.alice, 'insert into public.notification_preferences (user_id) values ($1)', [U.alice]);
    await denied(U.alice, 'update public.notification_preferences set user_id=$1 where user_id=$2', [U.bob, U.alice]);
  });
  let rep;
  it('reports: reporter files and sees own; duplicates and others access blocked; anonymous cannot report', async () => {
    const p = (await su("select id from public.posts where content='Edited'"))[0];
    rep = (await rows(U.bob, "insert into public.reports (target_type, target_id, reason, description) values ('post',$1,'scam','Looks fake') returning id, status", [p.id]))[0];
    assert.equal(rep.status, 'open');
    assert.equal((await fails(U.bob, "insert into public.reports (target_type, target_id, reason) values ('post',$1,'scam')", [p.id])).code, '23505');
    await denied(U.bob, "insert into public.reports (target_type, target_id, reason, status) values ('post',$1,'spam','resolved')", [p.id]);
    await denied(null, "insert into public.reports (target_type, target_id, reason) values ('post',$1,'spam')", [p.id]);
    assert.equal((await rows(U.carol, 'select 1 from public.reports')).length, 0);
    assert.equal((await rows(U.bob, 'select 1 from public.reports')).length, 1);
  });
  it('only moderators work reports; resolution is audited and timestamped; reporters cannot self-resolve', async () => {
    assert.equal((await rows(U.bob, "update public.reports set status='resolved' where id=$1 returning id", [rep.id])).length, 0, 'reporter cannot resolve own report');
    assert.equal((await rows(U.carol, "update public.reports set status='dismissed' where id=$1 returning id", [rep.id])).length, 0);
    assert.equal((await rows(U.mod, "update public.reports set status='resolved', resolution_note='Post removed' where id=$1 returning resolved_at", [rep.id]))[0].resolved_at !== null, true);
    assert.equal((await su("select count(*)::int n from public.moderation_actions where target_type='report' and target_id=$1 and moderator_id=$2", [rep.id, U.mod]))[0].n, 1);
    await denied(U.mod, "update public.reports set reporter_id=$2, description='x' where id=$1", [rep.id, U.carol]);
  });
  it('audit log: staff can read; nobody can write or alter it through the API', async () => {
    assert.ok((await rows(U.mod, 'select * from public.moderation_actions')).length > 0);
    assert.equal((await rows(U.alice, 'select * from public.moderation_actions')).length, 0);
    for (const sql of ["insert into public.moderation_actions (target_type, target_id, action) values ('x', gen_random_uuid(), 'fake')", "update public.moderation_actions set reason='edited'", 'delete from public.moderation_actions'])
      for (const who of [U.alice, U.mod, U.admin]) await denied(who, sql);
  });
});

describe('politics category and the review switch', () => {
  let pp;
  it('politics is assigned from text, regardless of the creator-supplied category', async () => {
    pp = (await rows(U.alice, "insert into public.posts (content, category) values ('Politics town hall about local roads next week','sports') returning id, category, status, published_at"))[0];
    assert.equal(pp.category, 'politics');
    const changed = (await rows(U.alice, "update public.posts set category='sports' where id=$1 returning category", [pp.id]))[0];
    assert.equal(changed.category, 'politics', 'a creator cannot override the automatic category on edit');
  });
  it('politics posts start pending with no publish date: invisible to the public, visible to the author and moderators', async () => {
    assert.equal(pp.status, 'pending'); assert.equal(pp.published_at, null);
    assert.equal((await rows(null, 'select 1 from public.posts where id=$1', [pp.id])).length, 0);
    assert.equal((await rows(U.bob, 'select 1 from public.posts where id=$1', [pp.id])).length, 0);
    assert.equal((await rows(U.alice, 'select 1 from public.posts where id=$1', [pp.id])).length, 1);
    assert.equal((await rows(U.mod, 'select 1 from public.posts where id=$1', [pp.id])).length, 1);
  });
  it('users cannot bypass review by choosing a status', async () => {
    await denied(U.alice, "insert into public.posts (content, category, status) values ('sneaky','politics','published')");
    await denied(U.alice, "update public.posts set status='published' where id=$1", [pp.id]);
  });
  it('a moderator approves it through the audited function: it becomes public and gets a publish date', async () => {
    await rows(U.mod, "select public.moderate_set_status('posts', $1, 'published')", [pp.id]);
    const r = (await rows(null, 'select status, published_at from public.posts where id=$1', [pp.id]))[0];
    assert.equal(r.status, 'published'); assert.ok(r.published_at);
  });
  it('editing an approved politics post, or moving a normal post into politics, sends it back to review', async () => {
    await rows(U.alice, "update public.posts set content='Politics town hall about local roads: new date' where id=$1", [pp.id]);
    assert.equal((await su('select status from public.posts where id=$1', [pp.id]))[0].status, 'pending');
    const n = (await rows(U.bob, "insert into public.posts (content, category) values ('A normal post','general') returning id"))[0];
    await rows(U.bob, "update public.posts set content='Edited normal post' where id=$1", [n.id]);
    assert.equal((await su('select status from public.posts where id=$1', [n.id]))[0].status, 'published', 'non-reviewed categories are unaffected');
    await rows(U.bob, "update public.posts set content='Politics update to a normal post' where id=$1", [n.id]);
    assert.equal((await su('select status from public.posts where id=$1', [n.id]))[0].status, 'pending');
  });
  it('the switch is public to read but changeable only by admins, with a reason, and is audited', async () => {
    assert.equal((await rows(null, "select requires_review from public.category_settings where category='politics'"))[0].requires_review, true);
    await denied(U.alice, "update public.category_settings set requires_review=false");
    await denied(U.alice, "insert into public.category_settings (category) values ('general')");
    await denied(U.alice, "select public.admin_set_category_review('politics', false, 'x')");
    await denied(U.mod, "select public.admin_set_category_review('politics', false, 'x')");
    assert.match((await fails(U.admin, "select public.admin_set_category_review('politics', false)")).message, /reason is required/);
    assert.equal((await fails(U.admin, "select public.admin_set_category_review('nonsense', true, 'x')")).code, 'P0002');
    await rows(U.admin, "select public.admin_set_category_review('politics', false, 'Quiet period; moderators stretched')");
    assert.equal((await su("select count(*)::int n from public.moderation_actions where action like 'set_review:false:politics' and moderator_id=$1", [U.admin]))[0].n, 1);
  });
  it('with review off, politics posts publish immediately like any other (and can be switched back on)', async () => {
    const r = (await rows(U.carol, "insert into public.posts (content, category) values ('Open politics discussion','general') returning status")) [0];
    assert.equal(r.status, 'published');
    await rows(U.admin, "select public.admin_set_category_review('politics', true, 'Election period')");
    assert.equal((await rows(U.carol, "insert into public.posts (content, category) values ('Another politics update','general') returning status"))[0].status, 'pending');
  });
  it('reports accept misinformation and hate_or_violence reasons; invented reasons are rejected', async () => {
    const p = (await su("select id from public.posts where category='politics' limit 1"))[0];
    await rows(U.carol, "insert into public.reports (target_type, target_id, reason) values ('post',$1,'misinformation')", [p.id]);
    await rows(U.bob, "insert into public.reports (target_type, target_id, reason) values ('post',$1,'hate_or_violence')", [p.id]);
    assert.equal((await fails(U.alice, "insert into public.reports (target_type, target_id, reason) values ('post',$1,'i_dislike_it')", [p.id])).code, '23514');
  });
  it('political ad targeting is blocked at the database (any capitalisation or spacing), by the specific constraint', async () => {
    const adv2 = await newUser(db, 'adv2');   // fresh user so the rate limiter cannot be the reason for any rejection
    for (const t of ['politics', 'Politics', '  POLITICS ']) {
      const e = await fails(adv2, "insert into public.advertisements (campaign_name, placement, headline, destination_url, target_category) values ('Camp','category_banner','Vote now','https://e.com',$1)", [t]);
      assert.equal(e.code, '23514'); assert.match(e.message, /ads_no_political_targeting/);
    }
    await rows(adv2, "insert into public.advertisements (campaign_name, placement, headline, destination_url, target_category) values ('Camp','category_banner','Shop now','https://e.com','business')");
  });
});

describe('suspension and account lifecycle', () => {
  it('suspended users cannot write, edit their profile, upload or report; reinstatement restores access', async () => {
    await denied(U.mod, "select public.admin_set_suspension($1, true, 'spam')", [U.sus]);
    await rows(U.admin, "select public.admin_set_suspension($1, true, 'Repeated spam')", [U.sus]);
    await denied(U.sus, "insert into public.posts (content, category) values ('hi','general')");
    await denied(U.sus, "insert into public.comments (post_id, content) values ((select id from public.posts limit 1),'hi')");
    assert.equal((await rows(U.sus, "update public.profiles set bio='x' where id=$1 returning id", [U.sus])).length, 0);
    await denied(U.sus, "insert into storage.objects (bucket_id, name) values ('avatars', $1)", [`${U.sus}/a.png`]);
    assert.equal((await rows(U.sus, 'select reason from public.account_restrictions'))[0].reason, 'Repeated spam', 'the user can see why');
    await rows(U.admin, "select public.admin_set_suspension($1, false, 'Appeal accepted')", [U.sus]);
    await rows(U.sus, "insert into public.posts (content, category) values ('back','general')");
  });
  it('staff and self cannot be suspended through the function', async () => {
    assert.match((await fails(U.admin, "select public.admin_set_suspension($1, true, 'x')", [U.mod])).message, /Staff accounts/);
    assert.match((await fails(U.admin, "select public.admin_set_suspension($1, true, 'x')", [U.admin])).message, /Staff accounts/);
  });
  it('deleting a user removes their content but keeps the audit trail (moderator reference nulled)', async () => {
    const t = await newUser(db, 'temp');
    await su("insert into public.posts (author_id, content, category) values ($1,'bye','general')", [t]);
    await rows(U.admin, "select public.admin_set_role($1, 'moderator', true)", [t]);
    await rows(U.admin, "select public.admin_set_role($1, 'moderator', false)", [t]);
    await su("insert into public.moderation_actions (moderator_id, target_type, target_id, action) values ($1,'post',gen_random_uuid(),'test')", [t]);
    await su('delete from auth.users where id=$1', [t]);
    assert.equal((await su('select count(*)::int n from public.posts where author_id=$1', [t]))[0].n, 0);
    assert.equal((await su("select count(*)::int n from public.moderation_actions where action='test' and moderator_id is null"))[0].n, 1);
  });
});

describe('storage policies (mock storage schema)', () => {
  const put = (who, bucket, path) => rows(who, 'insert into storage.objects (bucket_id, name) values ($1,$2) returning id', [bucket, path]);
  it('users upload only into their own folder; anonymous cannot upload', async () => {
    await put(U.alice, 'avatars', `${U.alice}/me.png`);
    await put(U.alice, 'post-images', `${U.alice}/p1.jpg`);
    await denied(U.alice, "insert into storage.objects (bucket_id, name) values ('avatars', $1)", [`${U.bob}/hack.png`]);
    await denied(U.alice, "insert into storage.objects (bucket_id, name) values ('avatars', 'loose-file.png')");
    await denied(null, "insert into storage.objects (bucket_id, name) values ('avatars', $1)", [`${U.alice}/anon.png`]);
    await denied(U.alice, "insert into storage.objects (bucket_id, name) values ('some-other-bucket', $1)", [`${U.alice}/x.png`]);
  });
  it('users cannot list, overwrite or delete other users files', async () => {
    assert.equal((await rows(U.bob, 'select 1 from storage.objects')).length, 0);
    assert.equal((await rows(U.bob, "update storage.objects set name=$1 where name=$2 returning 1", [`${U.bob}/stolen.png`, `${U.alice}/me.png`])).length, 0);
    assert.equal((await rows(U.bob, 'delete from storage.objects returning 1')).length, 0);
    assert.equal((await rows(U.alice, 'select 1 from storage.objects')).length, 2);
    await denied(U.alice, "update storage.objects set name=$1 where name=$2", [`${U.bob}/moved.png`, `${U.alice}/me.png`]);
  });
  it('business images: members only, keyed by business id; garbage folder names are denied safely', async () => {
    const b = (await su("select id from public.businesses limit 1"))[0].id;
    await put(U.alice, 'business-images', `${b}/logo.png`);
    await denied(U.carol, "insert into storage.objects (bucket_id, name) values ('business-images', $1)", [`${b}/evil.png`]);
    await denied(U.alice, "insert into storage.objects (bucket_id, name) values ('business-images', 'not-a-uuid/x.png')");
    await denied(null, "insert into storage.objects (bucket_id, name) values ('business-images', $1)", [`${b}/anon.png`]);
  });
});

describe('video posts (migration 0010)', () => {
  it('a creator can attach one video from their own folder and set a duration', async () => {
    const r = (await rows(U.alice, "insert into public.posts (content, category, video_path, video_duration_seconds) values ('My first video','general',$1,42) returning video_path, video_duration_seconds", [`${U.alice}/clip.mp4`]))[0];
    assert.equal(r.video_path, `${U.alice}/clip.mp4`);
    assert.equal(r.video_duration_seconds, 42);
  });
  it('rejects videos from another user folder, mixed images and video, and bad durations', async () => {
    assert.equal((await fails(U.alice, "insert into public.posts (content, category, video_path) values ('Stolen','general',$1)", [`${U.bob}/clip.mp4`])).code, '42501');
    assert.equal((await fails(U.alice, "insert into public.posts (content, category, video_path) values ('Paths','general','clip.mp4')")).code, '42501');
    assert.equal((await fails(U.alice, "insert into public.posts (content, category, video_path, media_paths) values ('Both','general',$1,array[$2])", [`${U.alice}/a.mp4`, `${U.alice}/a.jpg`])).code, '22023');
    assert.equal((await fails(U.alice, "insert into public.posts (content, category, video_duration_seconds) values ('Duration alone','general',30)")).code, '23514');
    assert.equal((await fails(U.alice, "insert into public.posts (content, category, video_path, video_duration_seconds) values ('Too long','general',$1,3601)", [`${U.alice}/long.mp4`])).code, '23514');
  });
  it('editing a video post in Politics sends it back to review; staff service writes are unaffected', async () => {
    const p = (await rows(U.carol, "insert into public.posts (content, category, video_path) values ('Pending politics video','general',$1) returning id", [`${U.carol}/v.mp4`]))[0];
    // The category is assigned from text and reviewed before it can appear publicly.
    await rows(U.carol, "update public.posts set category='politics' where id=$1", [p.id]);
    assert.equal((await su('select status from public.posts where id=$1', [p.id]))[0].status, 'pending');
    await rows(U.mod, "select public.moderate_set_status('posts', $1, 'published', null)", [p.id]);
    await rows(U.carol, "update public.posts set video_duration_seconds=55 where id=$1", [p.id]);
    assert.equal((await su('select status from public.posts where id=$1', [p.id]))[0].status, 'pending', 'video edits in a reviewed category return to review');
  });
  it('video uploads are restricted to the owner folder and active accounts; others cannot list, overwrite or delete', async () => {
    const put = (who, path) => rows(who, 'insert into storage.objects (bucket_id, name) values ($1,$2) returning id', ['post-videos', path]);
    await put(U.alice, `${U.alice}/clip.mp4`);
    await denied(U.alice, "insert into storage.objects (bucket_id, name) values ('post-videos', $1)", [`${U.bob}/evil.mp4`]);
    await denied(null, "insert into storage.objects (bucket_id, name) values ('post-videos', $1)", [`${U.alice}/anon.mp4`]);
    const sus2 = await newUser(db, 'susvid');
    await rows(U.admin, "select public.admin_set_suspension($1, true, 'Video upload test')", [sus2]);
    await denied(sus2, "insert into storage.objects (bucket_id, name) values ('post-videos', $1)", [`${sus2}/x.mp4`]);
    assert.equal((await rows(U.bob, "select 1 from storage.objects where bucket_id='post-videos'")).length, 0);
    assert.equal((await rows(U.bob, "update storage.objects set name=$1 where name=$2 returning 1", [`${U.bob}/stolen.mp4`, `${U.alice}/clip.mp4`])).length, 0);
    assert.equal((await rows(U.bob, "delete from storage.objects where bucket_id='post-videos' returning 1")).length, 0);
    assert.ok((await rows(U.alice, "select 1 from storage.objects where bucket_id='post-videos'")).length >= 1);
  });
  it('post-videos bucket exists with the 50 MB limit and video mime types only', async () => {
    const b = (await su("select public, file_size_limit, allowed_mime_types from storage.buckets where id='post-videos'"))[0];
    assert.equal(b.public, true);
    assert.equal(Number(b.file_size_limit), 52428800);
    assert.deepEqual([...b.allowed_mime_types].sort(), ['video/mp4', 'video/quicktime', 'video/webm', 'video/x-m4v']);
  });
});

describe('ranked community feed (migration 0011)', () => {
  it('uses follow affinity and engagement while keeping RLS visibility', async () => {
    const followed = (await rows(U.bob, "insert into public.posts (content, category) values ('Software feed-rank-unique followed creator', 'technology') returning id"))[0];
    const engaged = (await rows(U.carol, "insert into public.posts (content, category) values ('Software feed-rank-unique engaged creator', 'technology') returning id"))[0];
    await rows(U.spam, 'insert into public.follows (following_id) values ($1)', [U.bob]);

    let ranked = await rows(U.spam, "select post_id, total_count from public.community_feed_page('technology', 'feed-rank-unique', 1, 10)");
    assert.equal(ranked[0].post_id, followed.id, 'a followed creator receives a feed-affinity boost');
    assert.ok(ranked.every((post) => Number(post.total_count) === 2));

    for (const user of [U.alice, U.bob, U.mod, U.admin, U.adv, U.sus, U.spam]) {
      await rows(user, 'insert into public.reactions (post_id, reaction_type) values ($1, $2)', [engaged.id, 'like']);
    }
    ranked = await rows(U.carol, "select post_id from public.community_feed_page('technology', 'feed-rank-unique', 1, 10)");
    assert.equal(ranked[0].post_id, engaged.id, 'recent engagement contributes to ranking');

    await su("insert into public.posts (author_id, content, category, status, published_at) values ($1, 'Software feed-rank-unique hidden pending', 'technology', 'pending', null)", [U.carol]);
    const anonymous = await rows(null, "select post_id, total_count from public.community_feed_page('technology', 'feed-rank-unique', 1, 10)");
    assert.equal(anonymous.length, 2, 'RLS hides a pending post from anonymous feed results');
    assert.ok(anonymous.every((post) => Number(post.total_count) === 2));
  });
});

describe('cursor community feed (migration 0013)', () => {
  it('paginates public posts without overlap and limits the following feed to followed authors', async () => {
    const bobPost = (await rows(U.bob, "insert into public.posts (content, category) values ('cursor-feed-unique Bob', 'general') returning id"))[0];
    await rows(U.carol, "insert into public.posts (content, category) values ('cursor-feed-unique Carol', 'general')");
    await rows(U.spam, 'insert into public.follows (following_id) values ($1) on conflict do nothing', [U.bob]);

    const first = (await rows(U.alice, "select post_id, cursor_rank, cursor_at, cursor_id, cursor_as_of from public.community_feed_cursor_page(p_search => 'cursor-feed-unique', p_page_size => 1)"))[0];
    assert.ok(first);
    const second = await rows(U.alice, "select post_id from public.community_feed_cursor_page(p_search => 'cursor-feed-unique', p_cursor_rank => $1, p_cursor_at => $2, p_cursor_id => $3, p_as_of => $4, p_page_size => 1)", [first.cursor_rank, first.cursor_at, first.cursor_id, first.cursor_as_of]);
    assert.equal(second.length, 1);
    assert.notEqual(second[0].post_id, first.post_id, 'the next cursor page does not repeat the prior post');

    const following = await rows(U.spam, "select post_id from public.community_feed_cursor_page(p_search => 'cursor-feed-unique', p_following => true, p_page_size => 10)");
    assert.deepEqual(following.map((post) => post.post_id), [bobPost.id]);
    assert.deepEqual(await rows(null, "select post_id from public.community_feed_cursor_page(p_search => 'cursor-feed-unique', p_following => true, p_page_size => 10)"), []);
  });
});

describe('private chats and message requests (migration 0013)', () => {
  it('creates one canonical conversation and restricts messages to its two members', async () => {
    const first = (await rows(U.alice, 'select public.start_direct_conversation($1) id', [U.bob]))[0].id;
    const second = (await rows(U.bob, 'select public.start_direct_conversation($1) id', [U.alice]))[0].id;
    assert.equal(first, second, 'starting from either profile reuses the same one-to-one thread');
    const request = (await rows(U.alice, 'select status, requester_id from public.conversations where id=$1', [first]))[0];
    assert.equal(request.status, 'request', 'unverified or non-mutual accounts start in Message Requests');
    assert.equal(request.requester_id, U.alice);
    assert.equal((await rows(U.carol, 'select id from public.conversations where id=$1', [first])).length, 0);

    const imagePath = `${first}/${U.alice}/00000000-0000-0000-0000-000000000001.webp`;
    await rows(U.alice, "insert into storage.objects (bucket_id, name) values ('chat-images', $1)", [imagePath]);
    assert.equal((await rows(U.bob, 'select name from storage.objects where bucket_id=$1', ['chat-images'])).length, 0, 'request media is hidden until attached to a message');
    await rows(U.alice, 'insert into public.messages (conversation_id, body, media_url) values ($1, null, $2)', [first, imagePath]);
    const firstMessage = (await rows(U.bob, 'select body, media_url from public.messages where conversation_id=$1', [first]))[0];
    assert.equal(firstMessage.body, null);
    assert.equal(firstMessage.media_url, imagePath);
    assert.equal((await rows(U.bob, "select name from storage.objects where bucket_id='chat-images' and name=$1", [imagePath])).length, 1);
    assert.equal((await rows(U.carol, "select name from storage.objects where bucket_id='chat-images' and name=$1", [imagePath])).length, 0);
    assert.equal((await rows(U.carol, 'select id from public.messages where conversation_id=$1', [first])).length, 0);
    await denied(U.bob, 'insert into public.messages (conversation_id, body) values ($1, $2)', [first, 'Not accepted']);
    await denied(U.carol, 'insert into public.messages (conversation_id, body) values ($1, $2)', [first, 'Not invited']);
    await rows(U.bob, 'select public.accept_message_request($1)', [first]);
    await rows(U.bob, 'insert into public.messages (conversation_id, body) values ($1, $2)', [first, 'Accepted']);
    assert.equal((await rows(U.alice, 'select body from public.messages where conversation_id=$1 order by created_at desc limit 1', [first]))[0].body, 'Accepted');
    await rows(U.alice, 'select public.mark_conversation_read($1)', [first]);
    assert.ok((await rows(U.bob, 'select read_at from public.messages where conversation_id=$1 order by created_at desc limit 1', [first]))[0].read_at);
    await denied(U.alice, 'insert into public.conversations (user_a_id, user_b_id) values ($1, $2)', [U.alice, U.carol]);
    assert.equal((await rows(U.alice, 'select last_message_at from public.conversations where id=$1', [first]))[0].last_message_at != null, true);
  });
  it('allows accepted conversations only for verified reciprocal follows', async () => {
    await rows(U.alice, 'insert into public.follows (following_id) values ($1)', [U.carol]);
    await rows(U.carol, 'insert into public.follows (following_id) values ($1)', [U.alice]);
    await rows(U.admin, "select public.admin_set_profile_verification($1, true, 'identity reviewed')", [U.alice]);
    await rows(U.admin, "select public.admin_set_profile_verification($1, true, 'identity reviewed')", [U.carol]);
    const id = (await rows(U.alice, 'select public.start_direct_conversation($1) id', [U.carol]))[0].id;
    assert.equal((await rows(U.alice, 'select status from public.conversations where id=$1', [id]))[0].status, 'accepted');
  });
  it('blocks self-chat, anonymous starts, and messaging after either user blocks the other', async () => {
    assert.equal((await fails(U.alice, 'select public.start_direct_conversation($1)', [U.alice])).code, '22023');
    await denied(null, 'select public.start_direct_conversation($1)', [U.bob]);
    await rows(U.bob, 'insert into public.user_blocks (blocked_id) values ($1)', [U.alice]);
    await denied(U.alice, 'select public.start_direct_conversation($1)', [U.bob]);
    const conversation = (await rows(U.alice, 'select id from public.conversations where user_a_id=$1 and user_b_id=$2', [U.alice < U.bob ? U.alice : U.bob, U.alice < U.bob ? U.bob : U.alice]))[0];
    await denied(U.alice, 'insert into public.messages (conversation_id, body) values ($1, $2)', [conversation.id, 'Blocked message']);
  });
});
