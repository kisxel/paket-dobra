package shift

import (
	"slices"
	"strings"
	"testing"

	"x5grechka/internal/catalog"
)

func TestCloseTicketsWithoutRequestedStock(t *testing.T) {
	s := Empty()
	s.Draft.Products = []Product{
		{ID: "beans", Name: "Фасоль", Stock: 0, Base: 1},
		{ID: "fish", Name: "Рыба", Stock: 1, Base: 1},
		{ID: "rice", Name: "Рис", Stock: 1},
	}
	s.Draft.Families = []Family{{ID: "a", Name: "А", Size: 2, Excluded: []string{"fish"}}}
	if err := s.MakePlan(); err != nil {
		t.Fatal(err)
	}
	if len(s.Disputes) != 2 || s.Disputes[0].Kind != ticketShortage || s.Disputes[1].Kind != ticketRestriction {
		t.Fatalf("want independent shortage and restriction tickets, got %+v", s.Disputes)
	}
	pack := &s.Packages[0]
	if err := s.ChangePackingStatus(pack, Approved); err == nil {
		t.Fatal("approved a package with open tickets")
	}
	if err := s.MoveProduct(ProductMove{ProductID: "rice", To: pack.ID, Quantity: 1}); err != nil {
		t.Fatal(err)
	}
	id := s.Disputes[0].ID
	if err := s.ResolveDispute(id, nil, false, map[string]string{pack.ID: "Положили рис"}); err == nil {
		t.Fatal("closed a shortage without confirmation")
	}
	if err := s.ResolveDispute(id, nil, true, map[string]string{pack.ID: "  "}); err == nil {
		t.Fatal("closed a shortage without a comment")
	}
	if s.Disputes[0].Resolved {
		t.Fatal("invalid confirmation closed the ticket")
	}
	if err := s.ResolveDispute(id, nil, true, map[string]string{pack.ID: " Положили рис "}); err != nil {
		t.Fatal(err)
	}
	if s.Disputes[0].PackageComments[pack.ID] != "Положили рис" || !slices.Equal(pack.Lines, []Line{{"rice", 1}}) {
		t.Fatalf("closing lost note or substitute: %+v %+v", s.Disputes[0], pack.Lines)
	}
	if err := s.ChangePackingStatus(pack, Approved); err == nil {
		t.Fatal("approved a package before its other ticket was closed")
	}
	if err := s.ResolveDispute(s.Disputes[1].ID, nil, true, map[string]string{pack.ID: "Рыба исключена по просьбе семьи"}); err != nil {
		t.Fatal(err)
	}
	if s.AddMissingReviewTickets() {
		t.Fatal("reopened accepted shortfalls")
	}
	if err := s.ChangePackingStatus(pack, Approved); err != nil {
		t.Fatal(err)
	}
}

func TestUpdatesToAnOlderPlan(t *testing.T) {
	s, err := Demo(catalog.Bundled())
	if err != nil {
		t.Fatal(err)
	}
	if err := s.MakePlan(); err != nil {
		t.Fatal(err)
	}
	expected := len(s.Disputes)
	s.Disputes = s.Disputes[:1]
	s.Disputes[0].Kind = ""
	if !s.AddMissingReviewTickets() || s.AddMissingReviewTickets() || len(s.Disputes) != expected {
		t.Fatalf("expected old plans to gain one ticket per uncovered demand: %+v", s.Disputes)
	}
	if err := s.ResolveDispute(s.Disputes[0].ID, nil, false, nil); err == nil || !strings.Contains(err.Error(), "Подтвердите") {
		t.Fatalf("legacy allocation must require acknowledgment: %v", err)
	}
}
