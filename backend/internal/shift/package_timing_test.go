package shift

import (
	"testing"
	"time"
)

func TestPackageTimingFollowsPackingStatus(t *testing.T) {
	pack := Package{Status: Planned}
	change := func(status string) {
		t.Helper()
		if err := pack.SetPackingStatus(status); err != nil {
			t.Fatal(err)
		}
	}

	change(Approved)
	if _, err := time.Parse(time.RFC3339, pack.ApprovedAt); err != nil {
		t.Fatalf("approval time was not recorded: %v", err)
	}
	const earlier = "2026-01-02T10:00:00Z"
	pack.ApprovedAt = earlier
	change(Approved)
	change(Packed)
	if _, err := time.Parse(time.RFC3339, pack.PackedAt); err != nil || pack.ApprovedAt != earlier {
		t.Fatalf("packing must record its own time and keep approval time: %+v", pack)
	}
	pack.PackedAt = earlier
	change(Packed)
	if pack.PackedAt != earlier {
		t.Fatal("retrying a packing update changed its original time")
	}
	change(Approved)
	if pack.PackedAt != "" || pack.ApprovedAt != earlier {
		t.Fatal("returning to assembly must clear the courier wait and keep approval time")
	}
	change(Planned)
	if pack.ApprovedAt != "" || pack.PackedAt != "" {
		t.Fatal("revoking approval must clear the package timing")
	}
	change(Approved)
	if pack.ApprovedAt == "" || pack.ApprovedAt == earlier {
		t.Fatal("reapproval must record a new time")
	}

	pack = Package{Status: Packed, TimingObservedAt: earlier}
	change(Approved)
	if pack.ApprovedAt != "" || pack.TimingObservedAt == earlier || pack.TimingObservedAt == "" {
		t.Fatal("returning a legacy package to assembly must start a new observation without inventing approval time")
	}
	change(Packed)
	if pack.PackedAt == "" || pack.TimingObservedAt != "" {
		t.Fatal("packing a legacy package must switch to the exact time")
	}
}
