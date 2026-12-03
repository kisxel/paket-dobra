package store

import (
	"context"
	"encoding/json"

	"github.com/jackc/pgx/v5"

	"x5grechka/internal/catalog"
)

func seedCatalog(ctx context.Context, tx pgx.Tx) error {
	snapshot := catalog.Bundled()
	var inserted bool
	err := tx.QueryRow(ctx, `
		WITH seed AS (INSERT INTO catalog_snapshot(as_of) VALUES ($1::text::date)
			ON CONFLICT (singleton) DO NOTHING RETURNING singleton)
		SELECT EXISTS (SELECT 1 FROM seed)`, snapshot.AsOf).Scan(&inserted)
	if err != nil || !inserted {
		return err
	}
	items, err := json.Marshal(snapshot.Items)
	if err != nil {
		return err
	}
	_, err = tx.Exec(ctx, `
		INSERT INTO catalog_products(id, position, name, pack, unit, category, source, image, nutrition)
		SELECT v->>'id', n, v->>'name', v->>'pack', v->>'unit', v->>'category', v->>'source', v->>'image', v->'nutrition'
		FROM jsonb_array_elements($1::jsonb) WITH ORDINALITY AS item(v, n)`, items)
	return err
}

func readCatalog(ctx context.Context, db querier) (catalog.Snapshot, error) {
	var result catalog.Snapshot
	var items []byte
	err := db.QueryRow(ctx, `
		SELECT to_char(as_of, 'YYYY-MM-DD'), COALESCE((
			SELECT jsonb_agg(jsonb_build_object(
				'id', id, 'name', name, 'pack', pack, 'unit', unit, 'category', category,
				'source', source, 'image', image, 'nutrition', nutrition
			) ORDER BY position) FROM catalog_products
		), '[]'::jsonb) FROM catalog_snapshot`).Scan(&result.AsOf, &items)
	if err != nil {
		return result, err
	}
	err = json.Unmarshal(items, &result.Items)
	return result, err
}

func (s *Store) Catalog(ctx context.Context) (catalog.Snapshot, error) {
	return readCatalog(ctx, s.pool)
}
