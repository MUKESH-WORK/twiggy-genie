import fs from 'node:fs/promises';
import path from 'node:path';
import {
  DatasetDishSchema,
  DatasetRestaurantSchema,
  detectPromptInjection,
  type DatasetDish,
  type DatasetRestaurant,
} from '@twiggy/shared';
import { getRepoRoot } from '../apps/api/src/config/env.js';
import { createPool } from '../apps/api/src/db/pool.js';

interface ImportCounts {
  inserted: number;
  updated: number;
  skipped: number;
  failed: number;
}

interface FailureDetail {
  table: 'restaurants' | 'dishes';
  index: number;
  id?: string;
  reason: string;
}

async function main(): Promise<void> {
  const repoRoot = getRepoRoot();
  const defaultDatasetDir = path.join(
    repoRoot,
    'data',
    'raw',
    'twiggy_genie_v1',
    'extracted',
    'twiggy_genie_v1'
  );
  const datasetDir = process.env.DATASET_DIR ?? defaultDatasetDir;

  const restRaw = JSON.parse(
    await fs.readFile(path.join(datasetDir, 'restaurants.json'), 'utf8')
  ) as unknown[];
  const dishRaw = JSON.parse(
    await fs.readFile(path.join(datasetDir, 'dishes.json'), 'utf8')
  ) as unknown[];

  const failures: FailureDetail[] = [];
  const validRestaurants: Array<DatasetRestaurant & { injection_suspected: boolean }> = [];
  const seenRestIds = new Set<string>();

  const restCounts: ImportCounts = { inserted: 0, updated: 0, skipped: 0, failed: 0 };
  const dishCounts: ImportCounts = { inserted: 0, updated: 0, skipped: 0, failed: 0 };

  for (let i = 0; i < restRaw.length; i++) {
    const parsed = DatasetRestaurantSchema.safeParse(restRaw[i]);
    if (!parsed.success) {
      restCounts.failed++;
      failures.push({
        table: 'restaurants',
        index: i,
        id: (restRaw[i] as { id?: string })?.id,
        reason: parsed.error.issues.map((x) => `${x.path.join('.')}: ${x.message}`).join('; '),
      });
      continue;
    }
    if (seenRestIds.has(parsed.data.id)) {
      restCounts.failed++;
      failures.push({
        table: 'restaurants',
        index: i,
        id: parsed.data.id,
        reason: 'Duplicate restaurant ID in input file',
      });
      continue;
    }
    seenRestIds.add(parsed.data.id);
    validRestaurants.push({
      ...parsed.data,
      injection_suspected: detectPromptInjection(parsed.data.description),
    });
  }

  const validDishes: DatasetDish[] = [];
  const seenDishIds = new Set<string>();

  for (let i = 0; i < dishRaw.length; i++) {
    const parsed = DatasetDishSchema.safeParse(dishRaw[i]);
    if (!parsed.success) {
      dishCounts.failed++;
      failures.push({
        table: 'dishes',
        index: i,
        id: (dishRaw[i] as { id?: string })?.id,
        reason: parsed.error.issues.map((x) => `${x.path.join('.')}: ${x.message}`).join('; '),
      });
      continue;
    }
    if (seenDishIds.has(parsed.data.id)) {
      dishCounts.failed++;
      failures.push({
        table: 'dishes',
        index: i,
        id: parsed.data.id,
        reason: 'Duplicate dish ID in input file',
      });
      continue;
    }
    if (!seenRestIds.has(parsed.data.restaurant_id)) {
      dishCounts.failed++;
      failures.push({
        table: 'dishes',
        index: i,
        id: parsed.data.id,
        reason: `Unknown restaurant_id reference: ${parsed.data.restaurant_id}`,
      });
      continue;
    }
    seenDishIds.add(parsed.data.id);
    validDishes.push(parsed.data);
  }

  if (failures.length > 0) {
    console.error(`VALIDATION_FAILURES (${failures.length}):`);
    for (const f of failures.slice(0, 20)) {
      console.error(`  [${f.table}#${f.index} id=${f.id ?? 'unknown'}] ${f.reason}`);
    }
    throw new Error(`Aborting import: ${failures.length} invalid record(s) found (none silently discarded).`);
  }

  const pool = createPool();
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    for (const r of validRestaurants) {
      const res = await client.query<{ action: 'inserted' | 'updated' }>(
        `INSERT INTO restaurants (
          id, name, city, cuisine, description, lat, lng, rating, open_hours, is_open, price_band, injection_suspected, updated_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, now())
        ON CONFLICT (id) DO UPDATE SET
          name = EXCLUDED.name,
          city = EXCLUDED.city,
          cuisine = EXCLUDED.cuisine,
          description = EXCLUDED.description,
          lat = EXCLUDED.lat,
          lng = EXCLUDED.lng,
          rating = EXCLUDED.rating,
          open_hours = EXCLUDED.open_hours,
          is_open = EXCLUDED.is_open,
          price_band = EXCLUDED.price_band,
          injection_suspected = EXCLUDED.injection_suspected,
          updated_at = now()
        WHERE (
          restaurants.name, restaurants.city, restaurants.cuisine, restaurants.description,
          restaurants.lat, restaurants.lng, restaurants.rating, restaurants.open_hours,
          restaurants.is_open, restaurants.price_band, restaurants.injection_suspected
        ) IS DISTINCT FROM (
          EXCLUDED.name, EXCLUDED.city, EXCLUDED.cuisine, EXCLUDED.description,
          EXCLUDED.lat, EXCLUDED.lng, EXCLUDED.rating, EXCLUDED.open_hours,
          EXCLUDED.is_open, EXCLUDED.price_band, EXCLUDED.injection_suspected
        )
        RETURNING CASE WHEN xmax = 0 THEN 'inserted' ELSE 'updated' END AS action`,
        [
          r.id,
          r.name,
          r.city,
          r.cuisine,
          r.description,
          r.lat,
          r.lng,
          r.rating,
          r.open_hours,
          r.is_open,
          r.price_band,
          r.injection_suspected,
        ]
      );

      if (res.rowCount === 0) {
        restCounts.skipped++;
      } else if (res.rows[0].action === 'inserted') {
        restCounts.inserted++;
      } else {
        restCounts.updated++;
      }
    }

    for (const d of validDishes) {
      const res = await client.query<{ action: 'inserted' | 'updated' }>(
        `INSERT INTO dishes (
          id, restaurant_id, name, veg_type, jain_friendly, spice_level, allergens, price, prep_minutes, rating, updated_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, now())
        ON CONFLICT (id) DO UPDATE SET
          restaurant_id = EXCLUDED.restaurant_id,
          name = EXCLUDED.name,
          veg_type = EXCLUDED.veg_type,
          jain_friendly = EXCLUDED.jain_friendly,
          spice_level = EXCLUDED.spice_level,
          allergens = EXCLUDED.allergens,
          price = EXCLUDED.price,
          prep_minutes = EXCLUDED.prep_minutes,
          rating = EXCLUDED.rating,
          updated_at = now()
        WHERE (
          dishes.restaurant_id, dishes.name, dishes.veg_type, dishes.jain_friendly,
          dishes.spice_level, dishes.allergens, dishes.price, dishes.prep_minutes, dishes.rating
        ) IS DISTINCT FROM (
          EXCLUDED.restaurant_id, EXCLUDED.name, EXCLUDED.veg_type, EXCLUDED.jain_friendly,
          EXCLUDED.spice_level, EXCLUDED.allergens, EXCLUDED.price, EXCLUDED.prep_minutes, EXCLUDED.rating
        )
        RETURNING CASE WHEN xmax = 0 THEN 'inserted' ELSE 'updated' END AS action`,
        [
          d.id,
          d.restaurant_id,
          d.name,
          d.veg_type,
          d.jain_friendly,
          d.spice_level,
          d.allergens,
          d.price,
          d.prep_minutes,
          d.rating,
        ]
      );

      if (res.rowCount === 0) {
        dishCounts.skipped++;
      } else if (res.rows[0].action === 'inserted') {
        dishCounts.inserted++;
      } else {
        dishCounts.updated++;
      }
    }

    await client.query('COMMIT');
    console.log('IMPORT_SUMMARY:', JSON.stringify({
      restaurants: restCounts,
      dishes: dishCounts,
      injection_flagged: validRestaurants.filter((r) => r.injection_suspected).map((r) => r.id),
    }));
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((err) => {
  console.error('IMPORT_ERROR:', err instanceof Error ? err.message : err);
  process.exit(1);
});
