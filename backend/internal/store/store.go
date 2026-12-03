package store

import (
	"context"
	"embed"
	"encoding/json"
	"errors"
	"fmt"
	"os"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"x5grechka/internal/shift"
)

var (
	ErrNotFound = errors.New("смена не найдена")
	ErrConflict = errors.New("смена изменилась")
)

//go:embed migrations/*.sql
var migrations embed.FS

type Store struct {
	pool *pgxpool.Pool
}

func Open(ctx context.Context, databaseURL, legacyFile string) (*Store, error) {
	pool, err := pgxpool.New(ctx, databaseURL)
	if err != nil {
		return nil, fmt.Errorf("настроить PostgreSQL: %w", err)
	}
	s := &Store{pool: pool}
	if err := s.initialize(ctx, legacyFile); err != nil {
		pool.Close()
		return nil, fmt.Errorf("инициализировать PostgreSQL: %w", err)
	}
	return s, nil
}

func (s *Store) Close() { s.pool.Close() }

func (s *Store) Ping(ctx context.Context) error { return s.pool.Ping(ctx) }

func (s *Store) initialize(ctx context.Context, legacyFile string) error {
	return pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		// Containers starting together must agree on migrations and the first import.
		if _, err := tx.Exec(ctx, "SELECT pg_advisory_xact_lock(58724103)"); err != nil {
			return err
		}
		if err := migrate(ctx, tx); err != nil {
			return err
		}
		if err := seedCatalog(ctx, tx); err != nil {
			return err
		}
		var count int
		if err := tx.QueryRow(ctx, "SELECT count(*) FROM shifts").Scan(&count); err != nil {
			return err
		}
		switch count {
		case 2:
			return nil
		case 0:
			return initializeShifts(ctx, tx, legacyFile)
		default:
			return fmt.Errorf("ожидались обе смены, найдена одна")
		}
	})
}

func migrate(ctx context.Context, tx pgx.Tx) error {
	if _, err := tx.Exec(ctx, `CREATE TABLE IF NOT EXISTS schema_migrations (
		version text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now()
	)`); err != nil {
		return err
	}
	files, err := migrations.ReadDir("migrations")
	if err != nil {
		return err
	}
	for _, file := range files {
		version := file.Name()
		var applied bool
		if err := tx.QueryRow(ctx, "SELECT EXISTS (SELECT 1 FROM schema_migrations WHERE version = $1)", version).Scan(&applied); err != nil {
			return err
		}
		if applied {
			continue
		}
		body, err := migrations.ReadFile("migrations/" + version)
		if err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, string(body)); err != nil {
			return fmt.Errorf("миграция %s: %w", version, err)
		}
		if _, err := tx.Exec(ctx, "INSERT INTO schema_migrations(version) VALUES ($1)", version); err != nil {
			return err
		}
	}
	return nil
}

func initializeShifts(ctx context.Context, tx pgx.Tx, legacyFile string) error {
	states, err := readLegacy(legacyFile)
	if err != nil {
		return err
	}
	if states == nil {
		items, err := readCatalog(ctx, tx)
		if err != nil {
			return err
		}
		demo, err := shift.Demo(items)
		if err != nil {
			return err
		}
		states = map[string]shift.State{"demo": demo, "work": shift.Empty()}
	}
	for _, scope := range []string{"demo", "work"} {
		state := states[scope]
		if state.Version < 1 {
			return fmt.Errorf("в файле данных отсутствует смена %s", scope)
		}
		for i := range state.Packages {
			pack := &state.Packages[i]
			switch pack.Status {
			case "assigned", "delivered", "missed":
				pack.Status = shift.HandedOff
			}
		}
		if state.AddMissingReviewTickets() {
			state.Version++
		}
		if err := writeShift(ctx, tx, scope, state); err != nil {
			return fmt.Errorf("сохранить смену %s: %w", scope, err)
		}
	}
	return nil
}

func readLegacy(path string) (map[string]shift.State, error) {
	if path == "" {
		return nil, nil
	}
	body, err := os.ReadFile(path)
	if errors.Is(err, os.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("открыть файл смен: %w", err)
	}
	var states map[string]shift.State
	if err := json.Unmarshal(body, &states); err != nil {
		return nil, fmt.Errorf("прочитать файл смен: %w", err)
	}
	if states == nil {
		return nil, fmt.Errorf("в файле смен отсутствуют данные")
	}
	return states, nil
}

type querier interface {
	QueryRow(context.Context, string, ...any) pgx.Row
}

func readShift(ctx context.Context, db querier, scope string) (shift.State, error) {
	var raw, responses, priorities, packageTimes []byte
	var hasCalculatedPlan bool
	if err := db.QueryRow(ctx, `
		SELECT read_shift($1), (
			SELECT jsonb_object_agg(ticket_id, comments)
			FROM (
				SELECT ticket_id, jsonb_object_agg(package_id, response) AS comments
				FROM ticket_packages WHERE scope = $1 AND response IS NOT NULL GROUP BY ticket_id
			) AS ticket_responses
		), (
			SELECT jsonb_object_agg(id, jsonb_build_object('priority', NULLIF(priority, 1), 'priorityReason', priority_reason))
			FROM families WHERE scope = $1 AND (priority <> 1 OR priority_reason <> '')
		), COALESCE((SELECT has_calculated_plan FROM shifts WHERE scope = $1), false), (
			SELECT jsonb_object_agg(id, jsonb_build_object(
				'approvedAt', to_char(approved_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
				'packedAt', to_char(packed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
				'timingObservedAt', to_char(timing_observed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')))
			FROM packages WHERE scope = $1 AND (approved_at IS NOT NULL OR packed_at IS NOT NULL OR timing_observed_at IS NOT NULL)
		)
		`, scope).Scan(&raw, &responses, &priorities, &hasCalculatedPlan, &packageTimes); err != nil {
		return shift.State{}, err
	}
	if raw == nil {
		return shift.State{}, ErrNotFound
	}
	var out shift.State
	if err := json.Unmarshal(raw, &out); err != nil {
		return shift.State{}, err
	}
	out.HasCalculatedPlan = hasCalculatedPlan
	if packageTimes != nil {
		var values map[string]struct {
			ApprovedAt       string
			PackedAt         string
			TimingObservedAt string
		}
		if err := json.Unmarshal(packageTimes, &values); err != nil {
			return shift.State{}, err
		}
		for i := range out.Packages {
			pack := &out.Packages[i]
			timing := values[pack.ID]
			pack.ApprovedAt, pack.PackedAt = timing.ApprovedAt, timing.PackedAt
			pack.TimingObservedAt = timing.TimingObservedAt
		}
	}
	if responses != nil {
		var comments map[string]map[string]string
		if err := json.Unmarshal(responses, &comments); err != nil {
			return shift.State{}, err
		}
		for i := range out.Disputes {
			out.Disputes[i].PackageComments = comments[out.Disputes[i].ID]
		}
	}
	if priorities != nil {
		var values map[string]struct {
			Priority       float64
			PriorityReason string
		}
		if err := json.Unmarshal(priorities, &values); err != nil {
			return shift.State{}, err
		}
		for i := range out.Draft.Families {
			family := &out.Draft.Families[i]
			value := values[family.ID]
			family.Priority, family.PriorityReason = value.Priority, value.PriorityReason
		}
	}
	return out, nil
}

func writeShift(ctx context.Context, tx pgx.Tx, scope string, state shift.State) error {
	raw, err := json.Marshal(state)
	if err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, "SELECT write_shift($1, $2)", scope, raw); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, "UPDATE shifts SET has_calculated_plan = $2 WHERE scope = $1", scope,
		state.HasCalculatedPlan || len(state.Packages) > 0); err != nil {
		return err
	}
	if len(state.Packages) > 0 {
		if _, err := tx.Exec(ctx, `
			UPDATE packages AS p
			SET approved_at = (item->>'approvedAt')::timestamptz, packed_at = (item->>'packedAt')::timestamptz,
			    timing_observed_at = CASE
			        WHEN (p.status = 'approved' AND item->>'approvedAt' IS NULL)
			          OR (p.status = 'packed' AND item->>'packedAt' IS NULL)
			        THEN COALESCE((item->>'timingObservedAt')::timestamptz, date_trunc('second', CURRENT_TIMESTAMP))
			    END
			FROM jsonb_array_elements($2::jsonb->'packages') AS item
			WHERE p.scope = $1 AND p.id = item->>'id'
			  AND (item ? 'approvedAt' OR item ? 'packedAt' OR p.status IN ('approved', 'packed'))
		`, scope, raw); err != nil {
			return err
		}
	}
	if len(state.Draft.Families) > 0 {
		if _, err := tx.Exec(ctx, `
			UPDATE families AS f
			SET priority = COALESCE((family->>'priority')::numeric, 1),
			    priority_reason = COALESCE(family->>'priorityReason', '')
			FROM jsonb_array_elements($2::jsonb#>'{draft,families}') AS family
			WHERE f.scope = $1 AND f.id = family->>'id'
			  AND (family ? 'priority' OR family ? 'priorityReason')
		`, scope, raw); err != nil {
			return err
		}
	}
	if len(state.Disputes) == 0 {
		return nil
	}
	_, err = tx.Exec(ctx, `
		UPDATE ticket_packages AS p SET response = c.value
		FROM jsonb_array_elements($2::jsonb->'disputes') AS ticket
		CROSS JOIN LATERAL jsonb_each_text(ticket->'packageComments') AS c
		WHERE p.scope = $1 AND p.ticket_id = ticket->>'id' AND p.package_id = c.key
	`, scope, raw)
	return err
}

func (s *Store) Get(ctx context.Context, scope string) (shift.State, error) {
	return readShift(ctx, s.pool, scope)
}

func (s *Store) Update(ctx context.Context, scope string, version int, apply func(*shift.State) error) (shift.State, error) {
	var next shift.State
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		var currentVersion int
		err := tx.QueryRow(ctx, "SELECT version FROM shifts WHERE scope = $1 FOR UPDATE", scope).Scan(&currentVersion)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		}
		if err != nil {
			return err
		}
		if currentVersion != version {
			return ErrConflict
		}
		next, err = readShift(ctx, tx, scope)
		if err != nil {
			return err
		}
		if err := apply(&next); err != nil {
			return err
		}
		next.Version = version + 1
		return writeShift(ctx, tx, scope, next)
	})
	if err != nil {
		return shift.State{}, err
	}
	return next, nil
}
