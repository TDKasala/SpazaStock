// @vitest-environment node
import { describe, it, expect, beforeEach } from 'vitest';
import { Auth, AuthError, DELETE_REAUTH_MINUTES } from '../../../worker/auth/service';
import { verifyAccessToken, type AccessClaims } from '../../../worker/auth/crypto';
import { deleteAccount, deleteShopImages } from '../../../worker/api/deleteAccount';
import type { Env } from '../../../worker/env';
import { freshD1 } from './nodeD1';

const SECRET = 'test-secret-that-is-long-enough-1234567890';
let clock = Date.parse('2026-12-12T10:00:00Z');
let sent: { to: string; subject: string; text: string }[] = [];
let d1: ReturnType<typeof freshD1>;
let auth: Auth;

const lastCode = () => /\b(\d{6})\b/.exec(sent[sent.length - 1].text)![1];
async function code<T>(p: Promise<T>): Promise<string | undefined> {
  try {
    await p;
    return undefined;
  } catch (err) {
    return (err as AuthError).code;
  }
}
const count = (sql: string, ...params: string[]) => (d1.db.prepare(sql).get(...params) as { n: number }).n;

/** A confirmed account with a password; returns its session claims. */
async function passwordUser(email: string): Promise<AccessClaims> {
  await auth.signUp(email, 'spaza2026');
  const session = await auth.verifyOtp(email, lastCode(), 'email');
  return (await verifyAccessToken(session.access_token, SECRET, clock))!;
}

function addShop(id: string, ownerId: string) {
  d1.db.prepare('INSERT INTO shops (id, owner_id, name) VALUES (?, ?, ?)').run(id, ownerId, `Shop ${id}`);
  d1.db.prepare(`INSERT INTO shop_members (id, shop_id, user_id, role) VALUES (?, ?, ?, 'owner')`).run(`m-${id}`, id, ownerId);
}

/** In-memory stand-ins for the R2 bucket and the shop Durable Objects. */
function fakeEnv(keys: string[]) {
  const objects = new Set(keys);
  const wiped: string[] = [];
  const bucket = {
    async list({ prefix, cursor, limit }: { prefix: string; cursor?: string; limit: number }) {
      // Two keys a page, so paging is exercised; like R2, the cursor is a position in key order.
      const after = [...objects].filter((k) => k.startsWith(prefix) && (!cursor || k > cursor)).sort();
      const page = after.slice(0, Math.min(limit, 2));
      const truncated = page.length < after.length;
      return { objects: page.map((key) => ({ key })), truncated, cursor: truncated ? page[page.length - 1] : undefined };
    },
    async delete(k: string[]) {
      for (const key of k) objects.delete(key);
    },
  };
  const env = {
    DB: d1,
    IMAGES: bucket,
    SHOP: { getByName: (id: string) => ({ wipe: async () => void wiped.push(id) }) },
  } as unknown as Env;
  return { env, objects, wiped };
}

beforeEach(() => {
  clock = Date.parse('2026-12-12T10:00:00Z');
  sent = [];
  d1 = freshD1();
  auth = new Auth({ db: d1, mailer: { send: async (m) => void sent.push(m) }, secret: SECRET, now: () => clock });
});

describe('account deletion', () => {
  it('asks for the password again', async () => {
    const claims = await passwordUser('thandi@example.com');
    expect(await code(auth.checkAccountDeletion(claims, 'wrong2026'))).toBe('invalid_credentials');
    expect(await code(auth.checkAccountDeletion(claims, undefined))).toBe('invalid_credentials');
    const ok = await auth.checkAccountDeletion(claims, 'spaza2026');
    expect(ok).toEqual({ userId: claims.sub, email: 'thandi@example.com', ownedShopIds: [] });
  });

  it('lets an account without a password delete only soon after signing in by code', async () => {
    await auth.signInWithOtp('sipho@example.com');
    const session = await auth.verifyOtp('sipho@example.com', lastCode(), 'email');
    const claims = (await verifyAccessToken(session.access_token, SECRET, clock))!;
    await auth.checkAccountDeletion(claims, '');
    clock += (DELETE_REAUTH_MINUTES + 1) * 60_000;
    expect(await code(auth.checkAccountDeletion(claims, ''))).toBe('reauthentication_needed');
  });

  it('refuses a password-reset session and an active platform admin', async () => {
    const claims = await passwordUser('admin@example.com');
    expect(await code(auth.checkAccountDeletion({ ...claims, recovery: true }, 'spaza2026'))).toBe('reauthentication_needed');
    d1.db.prepare(`INSERT INTO platform_admins (user_id, role) VALUES (?, 'support')`).run(claims.sub);
    expect(await code(auth.checkAccountDeletion(claims, 'spaza2026'))).toBe('platform_admin_account');
  });

  it('deletes the account, the shops it owns with their pictures and ledgers, and leaves other shops alone', async () => {
    const owner = await passwordUser('owner@example.com');
    clock += 120_000;
    const other = await passwordUser('other@example.com');
    addShop('shop-a', owner.sub);
    addShop('shop-b', other.sub);
    // The owner also works in someone else's shop, and has a pending invite to another.
    d1.db.prepare(`INSERT INTO shop_members (id, shop_id, user_id, role) VALUES ('m-x', 'shop-b', ?, 'staff')`).run(owner.sub);
    d1.db.prepare(`INSERT INTO membership_events (id, shop_id, member_id, actor_id, target_user_id, target_email, action)
      VALUES ('e1', 'shop-a', 'm-shop-a', ?, ?, 'owner@example.com', 'joined'),
             ('e2', 'shop-b', 'm-x', ?, ?, 'owner@example.com', 'joined')`).run(owner.sub, owner.sub, other.sub, owner.sub);

    const { env, objects, wiped } = fakeEnv(['shop-a/1.webp', 'shop-a/2.webp', 'shop-a/3.webp', 'shop-b/1.webp', 'catalog/x.webp']);
    await deleteAccount(env, auth, owner, 'spaza2026');

    expect(wiped).toEqual(['shop-a']);
    expect([...objects].sort()).toEqual(['catalog/x.webp', 'shop-b/1.webp']);
    expect(count('SELECT count(*) AS n FROM users WHERE id = ?', owner.sub)).toBe(0);
    expect(count('SELECT count(*) AS n FROM profiles WHERE id = ?', owner.sub)).toBe(0);
    expect(count('SELECT count(*) AS n FROM sessions WHERE user_id = ?', owner.sub)).toBe(0);
    expect(count(`SELECT count(*) AS n FROM shops WHERE id = 'shop-a'`)).toBe(0);
    expect(count(`SELECT count(*) AS n FROM membership_events WHERE shop_id = 'shop-a'`)).toBe(0);
    expect(count('SELECT count(*) AS n FROM shop_members WHERE user_id = ?', owner.sub)).toBe(0);
    expect(count('SELECT count(*) AS n FROM auth_codes WHERE email = ?', 'owner@example.com')).toBe(0);
    // Someone else's shop keeps its records, without the deleted person's email.
    expect(count(`SELECT count(*) AS n FROM shops WHERE id = 'shop-b'`)).toBe(1);
    expect(count(`SELECT count(*) AS n FROM membership_events WHERE id = 'e2' AND target_email IS NULL`)).toBe(1);
    expect(await auth.userForToken(null)).toBeNull();
    expect(await code(auth.signInWithPassword('owner@example.com', 'spaza2026'))).toBe('invalid_credentials');
  });

  it('changes nothing when the password is wrong', async () => {
    const owner = await passwordUser('owner@example.com');
    addShop('shop-a', owner.sub);
    const { env, objects, wiped } = fakeEnv(['shop-a/1.webp']);
    expect(await code(deleteAccount(env, auth, owner, 'wrong2026'))).toBe('invalid_credentials');
    expect(wiped).toEqual([]);
    expect(objects.size).toBe(1);
    expect(count('SELECT count(*) AS n FROM users WHERE id = ?', owner.sub)).toBe(1);
  });

  it('pages through a shop prefix when deleting pictures', async () => {
    const { env, objects } = fakeEnv(['s/1', 's/2', 's/3', 's/4', 's/5', 't/1']);
    expect(await deleteShopImages(env.IMAGES, 's')).toBe(5);
    expect([...objects]).toEqual(['t/1']);
  });
});
