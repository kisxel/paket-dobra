package shift

import (
	"fmt"
	"slices"
)

const (
	ticketAllocation  = "allocation"
	ticketShortage    = "shortage"
	ticketRestriction = "restriction"
	ticketExpiry      = "expiry"
)

func (d Dispute) allocates() bool {
	return d.Kind == "" || d.Kind == ticketAllocation
}

func addTicket(tickets []Dispute, kind, group, packageID string) []Dispute {
	for i := range tickets {
		ticket := &tickets[i]
		if !ticket.Resolved && ticket.Kind == kind && ticket.Group == group {
			if !slices.Contains(ticket.PackageIDs, packageID) {
				ticket.PackageIDs = append(ticket.PackageIDs, packageID)
			}
			return tickets
		}
	}
	return append(tickets, Dispute{ID: ID(), Kind: kind, Group: group, PackageIDs: []string{packageID}, Suggested: []Allocation{}})
}

func unitsInGroup(lines []Line, group string, products map[string]Product, date string) int {
	units := 0
	for _, line := range lines {
		if p := products[line.ProductID]; p.GroupKey() == group && !p.expiredOn(date) {
			units += line.Quantity
		}
	}
	return units
}

type ticketClosing struct {
	acceptShortage bool
	comments       map[string]string
}

func (c ticketClosing) checkShortfall(pack *Package, group string, lines []Line, products map[string]Product) error {
	for _, need := range pack.Needs {
		if need.Group != group || unitsInGroup(lines, group, products, today()) >= need.Quantity {
			continue
		}
		if !c.acceptShortage {
			return fmt.Errorf("Подтвердите решение по тикету")
		}
		if c.comments[pack.ID] == "" {
			return fmt.Errorf("Укажите, чем заменили товар или почему оставили недостачу в пакете №%d", pack.Number)
		}
	}
	return nil
}

func (s *State) addNewShortfalls(pack *Package, before []Line) {
	products, _ := s.productStock()
	date := today()
	for _, need := range pack.Needs {
		after := unitsInGroup(pack.Lines, need.Group, products, date)
		if after >= need.Quantity || s.pendingGroup(pack.ID, need.Group) {
			continue
		}
		if after < unitsInGroup(before, need.Group, products, "") {
			kind := ticketShortage
			if unitsInGroup(before, need.Group, products, date) < unitsInGroup(before, need.Group, products, "") {
				kind = ticketExpiry
			}
			s.Disputes = addTicket(s.Disputes, kind, need.Group, pack.ID)
		}
	}
}

// AddMissingReviewTickets brings older plans into manual review without reopening past decisions.
func (s *State) AddMissingReviewTickets() bool {
	products, _ := s.productStock()
	known := make(map[string]map[string]bool)
	for _, ticket := range s.Disputes {
		for _, id := range ticket.PackageIDs {
			if known[id] == nil {
				known[id] = make(map[string]bool)
			}
			known[id][ticket.Group] = true
		}
	}
	changed := false
	date := today()
	for _, pack := range s.Packages {
		if pack.Status != Planned {
			continue
		}
		for _, need := range pack.Needs {
			if known[pack.ID][need.Group] || unitsInGroup(pack.Lines, need.Group, products, date) >= need.Quantity {
				continue
			}
			kind := ticketShortage
			if unitsInGroup(pack.Lines, need.Group, products, date) < unitsInGroup(pack.Lines, need.Group, products, "") {
				kind = ticketExpiry
			}
			s.Disputes = addTicket(s.Disputes, kind, need.Group, pack.ID)
			changed = true
		}
	}
	return changed
}
