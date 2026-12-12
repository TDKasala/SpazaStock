/**
 * POST /api/auth/delete-account: the signed-in person deletes their own account (Google Play's
 * account deletion requirement). The password is asked again; an account made by emailed code
 * must have signed in within the last few minutes.
 *
 * Shops the account owns go with it: their pictures in R2 and their Durable Object first, then
 * the D1 rows in one transaction. If a step fails, nothing in D1 has changed yet and the person
 * can try again; the earlier steps are safe to repeat.
 */
import type { Auth } from '../auth/service';
import type { AccessClaims } from '../auth/crypto';
import type { Env } from '../env';

/** Deletes every object under `<shop id>/` in the pictures bucket. */
export async function deleteShopImages(bucket: R2Bucket, shopId: string): Promise<number> {
  let deleted = 0;
  let cursor: string | undefined;
  do {
    const page = await bucket.list({ prefix: `${shopId}/`, cursor, limit: 1000 });
    const keys = page.objects.map((o) => o.key);
    if (keys.length) {
      await bucket.delete(keys);
      deleted += keys.length;
    }
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return deleted;
}

export async function deleteAccount(env: Env, auth: Auth, claims: AccessClaims, password: unknown): Promise<void> {
  const { userId, email, ownedShopIds } = await auth.checkAccountDeletion(claims, password);
  for (const shopId of ownedShopIds) {
    await deleteShopImages(env.IMAGES, shopId);
    await (env.SHOP.getByName(shopId) as unknown as { wipe(): Promise<void> }).wipe();
  }
  await auth.deleteAccount(userId, email, ownedShopIds);
}
