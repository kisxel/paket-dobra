package store

import (
	"context"
	"encoding/json"
	"errors"
	"net/url"
	"os"
	"path/filepath"
	"reflect"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"

	"x5grechka/internal/catalog"
	"x5grechka/internal/shift"
)

func TestPostgresStorage(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("set TEST_DATABASE_URL to run PostgreSQL integration tests")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 25*time.Second)
	defer cancel()
	connection, err := pgx.Connect(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer connection.Close(context.Background())
	schema := "test_" + shift.ID()
	schemaSQL := pgx.Identifier{schema}.Sanitize()
	if _, err := connection.Exec(ctx, "CREATE SCHEMA "+schemaSQL); err != nil {
		t.Fatal(err)
	}
	defer func() {
		if _, err := connection.Exec(context.Background(), "DROP SCHEMA "+schemaSQL+" CASCADE"); err != nil {
			t.Error(err)
		}
	}()
	if strings.HasPrefix(dsn, "postgres://") || strings.HasPrefix(dsn, "postgresql://") {
		databaseURL, err := url.Parse(dsn)
		if err != nil {
			t.Fatal(err)
		}
		query := databaseURL.Query()
		query.Set("search_path", schema)
		databaseURL.RawQuery = query.Encode()
		dsn = databaseURL.String()
	} else {
		dsn += " search_path=" + schema
	}

	demo, err := shift.Demo(catalog.Bundled())
	if err != nil {
		t.Fatal(err)
	}
	if err := demo.MakePlan(); err != nil {
		t.Fatal(err)
	}
	for _, ticket := range demo.Disputes {
		answers := make(map[string]string)
		for _, id := range ticket.PackageIDs {
			answers[id] = "Ответ по пакету №" + strconv.Itoa(demo.FindPackage(id).Number)
		}
		if err := demo.ResolveDispute(ticket.ID, ticket.Suggested, true, answers); err != nil {
			t.Fatal(err)
		}
	}
	demo.Disputes[0].Comment = "Общий комментарий до обновления"
	for i := range demo.Packages {
		pack := &demo.Packages[i]
		for _, status := range []string{shift.Approved, shift.Packed} {
			if err := demo.ChangePackingStatus(pack, status); err != nil {
				t.Fatal(err)
			}
		}
	}
	if err := demo.HandOff("Курьер", []string{demo.Packages[0].ID}); err != nil {
		t.Fatal(err)
	}
	demo.Version = 12

	work := shift.Empty()
	work.Version = 7
	work.History = []shift.Summary{{Name: "Прошлая смена", Families: 1, HandedOff: 1, CompletedAt: "2026-01-02T15:04:05Z"}}
	key := demo.Routes[0].Key
	sheet, _ := demo.FindCourierSheet(key)
	work.CourierSheets = map[string]shift.CourierSheet{key: sheet}
	legacy := filepath.Join(t.TempDir(), "shifts.json")
	raw, err := json.Marshal(map[string]shift.State{"demo": demo, "work": work})
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(legacy, raw, 0600); err != nil {
		t.Fatal(err)
	}

	shelf, err := Open(ctx, dsn, legacy)
	if err != nil {
		t.Fatal(err)
	}
	shelf.Close()
	if err := os.WriteFile(legacy, []byte("не актуален"), 0600); err != nil {
		t.Fatal(err)
	}
	shelf, err = Open(ctx, dsn, legacy)
	if err != nil {
		t.Fatal(err)
	}
	defer shelf.Close()

	for scope, expected := range map[string]shift.State{"demo": demo, "work": work} {
		got, err := shelf.Get(ctx, scope)
		if err != nil {
			t.Fatal(err)
		}
		encoded, err := json.Marshal(got)
		if err != nil {
			t.Fatal(err)
		}
		want, err := json.Marshal(expected)
		if err != nil {
			t.Fatal(err)
		}
		if string(encoded) != string(want) {
			t.Errorf("%s differs after import (got %d bytes, want %d)", scope, len(encoded), len(want))
		}
	}
	items, err := shelf.Catalog(ctx)
	if err != nil || !reflect.DeepEqual(items, catalog.Bundled()) {
		t.Fatalf("catalog did not survive the round trip: %v", err)
	}

	results := make(chan error, 2)
	for _, name := range []string{"Склад 1", "Склад 2"} {
		go func() {
			_, err := shelf.Update(ctx, "work", 7, func(s *shift.State) error {
				s.Draft.Name = name
				return nil
			})
			results <- err
		}()
	}
	first, second := <-results, <-results
	if !(first == nil && errors.Is(second, ErrConflict) || second == nil && errors.Is(first, ErrConflict)) {
		t.Fatalf("one write must win and one must fail on the version: %v, %v", first, second)
	}
	_, err = shelf.Update(ctx, "demo", demo.Version, func(s *shift.State) error {
		s.Packages[0].Lines = append(s.Packages[0].Lines, shift.Line{ProductID: "missing", Quantity: 1})
		return nil
	})
	if err == nil {
		t.Fatal("foreign key should reject a line with an unknown product")
	}
	got, err := shelf.Get(ctx, "demo")
	if err != nil || got.Version != demo.Version || !reflect.DeepEqual(got.Packages, demo.Packages) {
		t.Fatalf("failed transaction changed the saved plan: %v", err)
	}
	got, err = shelf.Get(ctx, "work")
	archived, found := got.FindCourierSheet(key)
	if err != nil || got.Version != work.Version+1 || !found || !reflect.DeepEqual(archived, sheet) {
		t.Fatalf("concurrent update lost the archived courier sheet or changed the version incorrectly: %v", err)
	}
}
