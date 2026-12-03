package shift

import (
	"slices"
	"testing"
	"time"

	"x5grechka/internal/catalog"
)

func TestLotsAndExpiringStock(t *testing.T) {
	s := Empty()
	date := time.Now().In(moscow)
	s.Draft.Products = []Product{
		{ID: "rice", Name: "Рис", Unit: "пачка", Stock: 4, Base: 1, ExpiresOn: date.AddDate(0, 0, 10).Format(time.DateOnly)},
		{ID: "rice-soon", LotOf: "rice", Name: "Рис", Unit: "пачка", Stock: 2, ExpiresOn: date.AddDate(0, 0, 2).Format(time.DateOnly)},
		{ID: "rice-expired", LotOf: "rice", Name: "Рис", Unit: "пачка", Stock: 9, ExpiresOn: date.Format(time.DateOnly)},
		{ID: "extra", Name: "Молоко", Unit: "упаковка", Stock: 2, ExpiresOn: date.AddDate(0, 0, 3).Format(time.DateOnly)},
	}
	s.Draft.Families = []Family{{ID: "a", Name: "А", Size: 2}, {ID: "b", Name: "Б", Size: 3}}
	if err := ValidateDraft(&s.Draft, catalog.Bundled()); err != nil {
		t.Fatal(err)
	}
	if err := s.MakePlan(); err != nil {
		t.Fatal(err)
	}
	for _, pack := range s.Packages {
		if !slices.Equal(pack.Lines, []Line{{"rice-soon", 1}}) {
			t.Fatalf("want the earliest usable lot, got %+v", pack.Lines)
		}
	}
	pack := &s.Packages[0]
	if err := s.MoveProduct(ProductMove{ProductID: "extra", To: pack.ID, Quantity: 2}); err != nil {
		t.Fatalf("expected to add free stock beyond needs: %v", err)
	}
	if err := s.MoveProduct(ProductMove{ProductID: "rice-expired", To: pack.ID, Quantity: 1}); err == nil {
		t.Fatal("allocated stock with expired date")
	}

	// Simulate a date boundary after the plan was made.
	s.Draft.Products[1].ExpiresOn = today()
	if err := s.ChangePackingStatus(pack, Approved); err == nil {
		t.Fatal("approved a package after its lot had expired")
	}
	if err := s.MoveProduct(ProductMove{ProductID: "rice-soon", From: pack.ID, Quantity: 1}); err != nil {
		t.Fatal(err)
	}
	if len(s.Disputes) != 1 || s.Disputes[0].Kind != ticketExpiry {
		t.Fatalf("want an expiry ticket after removal, got %+v", s.Disputes)
	}
	if err := s.MoveProduct(ProductMove{ProductID: "rice", To: pack.ID, Quantity: 1}); err != nil {
		t.Fatal(err)
	}
	if err := s.ResolveDispute(s.Disputes[0].ID, nil, false, nil); err != nil {
		t.Fatal(err)
	}
	if err := s.ChangePackingStatus(pack, Approved); err != nil {
		t.Fatal(err)
	}
}
