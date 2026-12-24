import { sql } from 'drizzle-orm';
import type { DbLike } from '@/db/client';
import { achievements, cosmetics } from '@/db/schema';
import { ACHIEVEMENTS, COSMETICS } from '@/lib/catalog';

/** Insère ou met à jour les catalogues (succès et cosmétiques). Idempotent. */
export async function seedCatalogs(db: DbLike): Promise<void> {
  for (const achievement of ACHIEVEMENTS) {
    await db
      .insert(achievements)
      .values({
        id: achievement.id,
        name: achievement.name,
        description: achievement.description,
        icon: achievement.icon,
        rewardCoins: achievement.rewardCoins,
        target: achievement.target,
      })
      .onConflictDoUpdate({
        target: achievements.id,
        set: {
          name: achievement.name,
          description: achievement.description,
          icon: achievement.icon,
          rewardCoins: achievement.rewardCoins,
          target: achievement.target,
        },
      });
  }

  for (let index = 0; index < COSMETICS.length; index += 1) {
    const item = COSMETICS[index]!;
    await db
      .insert(cosmetics)
      .values({
        id: item.id,
        type: item.type,
        skin: item.skin,
        name: item.name,
        description: item.description,
        cost: item.cost,
        unlockLevel: item.unlockLevel,
        rarity: item.rarity,
        swatch: item.swatch,
        sortOrder: index,
      })
      .onConflictDoUpdate({
        target: cosmetics.id,
        set: {
          type: item.type,
          skin: item.skin,
          name: item.name,
          description: item.description,
          cost: item.cost,
          unlockLevel: item.unlockLevel,
          rarity: item.rarity,
          swatch: item.swatch,
          sortOrder: index,
        },
      });
  }
  // Petit garde-fou : garde la connexion active même si aucun cosmétique n'est modifié.
  await db.execute(sql`select 1`);
}
