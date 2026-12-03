package shift

import (
	"slices"
	"strings"
	"testing"

	"x5grechka/internal/catalog"
)

func testPackageComments(packageIDs []string) map[string]string {
	comments := make(map[string]string, len(packageIDs))
	for _, id := range packageIDs {
		comments[id] = "Недостача принята"
	}
	return comments
}

func TestHigherPriorityComesFirstInTicketSuggestion(t *testing.T) {
	s := Empty()
	s.Draft.Products = []Product{{ID: "rice", Name: "Рис", Stock: 2, Base: 1}}
	s.Draft.Families = []Family{
		{ID: "a", Size: 6, Priority: 1.5},
		{ID: "b", Size: 2, Priority: 2},
		{ID: "c", Size: 4, Priority: 1.5},
	}
	if err := s.MakePlan(); err != nil {
		t.Fatal(err)
	}
	want := []Allocation{
		{s.Packages[0].ID, Line{"rice", 1}},
		{s.Packages[1].ID, Line{"rice", 1}},
	}
	if len(s.Disputes) != 1 || !slices.Equal(s.Disputes[0].Suggested, want) {
		t.Fatalf("want the high-priority family and the largest of the tied families, got %+v", s.Disputes)
	}
}

func TestNeedsRoundRobinAndAlternatives(t *testing.T) {
	s := Empty()
	s.Draft.Products = []Product{
		{ID: "spaghetti", Name: "Спагетти", Group: "Макароны", Stock: 1, Base: 1},
		{ID: "shells", Name: "Рожки", Group: "макароны", Stock: 1},
	}
	s.Draft.Families = []Family{
		{ID: "a", Size: 4, Needs: []Need{{"group:макароны", 2}}},
		{ID: "b", Size: 2, Excluded: []string{"shells"}},
	}
	if err := s.MakePlan(); err != nil {
		t.Fatal(err)
	}
	if len(s.Disputes) != 1 {
		t.Fatalf("want one dispute, got %+v", s.Disputes)
	}
	dispute := s.Disputes[0]
	proposal := []Allocation{
		{s.Packages[1].ID, Line{"spaghetti", 1}},
		{s.Packages[0].ID, Line{"shells", 1}},
	}
	if !slices.Equal(dispute.Suggested, proposal) {
		t.Fatalf("want both families covered, got %+v", dispute.Suggested)
	}
	if len(s.Packages[0].Lines)+len(s.Packages[1].Lines) != 0 {
		t.Fatal("allocated disputed stock without confirmation")
	}
	if err := s.ChangePackingStatus(&s.Packages[0], Approved); err == nil {
		t.Fatal("approved an unresolved package")
	}
	if err := s.ResolveDispute(dispute.ID, proposal, true, testPackageComments(dispute.PackageIDs)); err != nil {
		t.Fatal(err)
	}
	if err := s.ChangePackingStatus(&s.Packages[0], Approved); err != nil {
		t.Fatal(err)
	}
	if err := s.ResolveDispute(dispute.ID, []Allocation{}, true, testPackageComments(dispute.PackageIDs)); err == nil {
		t.Fatal("overwrote an approved package")
	}
}

func TestDemoDecisionAndEdits(t *testing.T) {
	s, err := Demo(catalog.Bundled())
	if err != nil {
		t.Fatal(err)
	}
	if err := ValidateDraft(&s.Draft, catalog.Bundled()); err != nil {
		t.Fatal(err)
	}
	if err := s.MakePlan(); err != nil {
		t.Fatal(err)
	}
	if len(s.Draft.Products) != 60 || len(s.Packages) != 9 {
		t.Fatalf("unexpected demo size: %d items and %d packages", len(s.Draft.Products), len(s.Packages))
	}
	kinds := make(map[string]int)
	for _, ticket := range s.Disputes {
		kinds[ticket.Kind]++
	}
	if kinds[ticketAllocation] != 4 || kinds[ticketExpiry] != 2 || kinds[ticketShortage] != 2 || kinds[ticketRestriction] != 1 {
		t.Fatalf("unexpected demo ticket counts: %+v", kinds)
	}
	dispute := s.Disputes[0]
	if err := s.EditPackage(&s.Packages[3], []Line{{"fish", 1}}); err == nil || !strings.Contains(err.Error(), "исключён") {
		t.Fatalf("want explicit exclusion for fish, got %v", err)
	}
	if err := s.ChangePackingStatus(&s.Packages[3], Approved); err != nil {
		t.Fatalf("unrelated package was blocked: %v", err)
	}
	if slices.ContainsFunc(s.Packages[1].Lines, func(line Line) bool {
		return line.ProductID == "rice" || line.ProductID == "buckwheat"
	}) {
		t.Fatal("allocated something a family already had")
	}
	chosen := []Allocation{
		{s.Packages[0].ID, Line{"pasta", 1}},
		{s.Packages[1].ID, Line{"pasta-backup", 1}},
	}
	if err := s.ResolveDispute(dispute.ID, chosen, true, map[string]string{s.Packages[2].ID: "Заменили рисом"}); err == nil {
		t.Fatal("one reply covered several missing packages")
	}
	if err := s.ResolveDispute(dispute.ID, chosen, true, testPackageComments(dispute.PackageIDs)); err != nil {
		t.Fatal(err)
	}
	if err := s.EditPackage(&s.Packages[2], []Line{{"pasta", 1}}); err == nil {
		t.Fatal("allocated stock already used by another package")
	}
	newContents := slices.DeleteFunc(slices.Clone(s.Packages[0].Lines), func(line Line) bool { return line.ProductID == "pasta" })
	if err := s.EditPackage(&s.Packages[0], newContents); err != nil {
		t.Fatal(err)
	}
	newContents = append(slices.Clone(s.Packages[2].Lines), Line{"pasta", 1})
	if err := s.EditPackage(&s.Packages[2], newContents); err != nil {
		t.Fatal(err)
	}
}

func TestReservedProductMovesOnlyThroughDecision(t *testing.T) {
	s, err := Demo(catalog.Bundled())
	if err != nil {
		t.Fatal(err)
	}
	if err := s.MakePlan(); err != nil {
		t.Fatal(err)
	}
	pack := &s.Packages[0]
	dispute := &s.Disputes[0]
	// A plan saved by an older version can already contain staged items.
	dispute.Pending = []Allocation{{pack.ID, Line{"pasta", 1}}}
	for _, move := range []ProductMove{
		{ProductID: "pasta", To: pack.ID, DisputeID: dispute.ID, Quantity: 1},
		{ProductID: "pasta", From: pack.ID, DisputeID: dispute.ID, Quantity: 1},
		{ProductID: "pasta", To: pack.ID, Quantity: 1},
	} {
		if err := s.MoveProduct(move); err == nil {
			t.Fatalf("moved reserved stock outside the decision: %+v", move)
		}
	}
	if len(dispute.Pending) != 1 || dispute.Pending[0].Quantity != 1 {
		t.Fatalf("an invalid move changed the saved allocation: %+v", dispute.Pending)
	}
	if err := s.ChangePackingStatus(pack, Approved); err == nil {
		t.Fatal("approved a package even though its allocation was staged")
	}
	if err := s.ResolveDispute(dispute.ID, dispute.Pending, true, testPackageComments(dispute.PackageIDs)); err != nil {
		t.Fatal(err)
	}
	if !dispute.Resolved || len(dispute.Pending) != 0 {
		t.Fatalf("did not confirm and clear staged allocation: %+v", dispute)
	}
	before := slices.Clone(pack.Lines)
	if err := s.MoveProduct(ProductMove{ProductID: "fish", From: pack.ID, To: s.Packages[3].ID, Quantity: 1}); err == nil {
		t.Fatal("moved an excluded item")
	}
	if !slices.Equal(pack.Lines, before) {
		t.Fatal("lost items when a destination rejected the move")
	}
}
