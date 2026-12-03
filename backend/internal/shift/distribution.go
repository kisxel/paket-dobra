package shift

import (
	"fmt"
	"slices"
	"sort"
	"strings"
)

func (p Product) GroupKey() string {
	if name := strings.Join(strings.Fields(p.Group), " "); name != "" {
		return "group:" + strings.ToLower(name)
	}
	return "product:" + p.LotKey()
}

func (p Product) LotKey() string {
	if p.LotOf != "" {
		return p.LotOf
	}
	return p.ID
}

func (f Family) Excludes(p Product) bool {
	return slices.Contains(f.Excluded, p.LotKey()) || slices.Contains(f.Excluded, p.ID)
}

func (d Draft) UsesGroups() bool {
	for _, p := range d.Products {
		if p.Group != "" || p.ExpiresOn != "" || p.LotOf != "" {
			return true
		}
	}
	legacyPicks := false
	for _, f := range d.Families {
		if len(f.Needs) != 0 || len(f.Excluded) != 0 {
			return true
		}
		legacyPicks = legacyPicks || len(f.Picks) != 0
	}
	return !legacyPicks
}

type supplyGroup struct {
	key          string
	base         int
	products     []Product
	expiredStock bool
}

func (s *State) makeGroupedPlan() error {
	d := s.Draft
	if len(d.Families) == 0 || len(d.Products) == 0 {
		return fmt.Errorf("Добавьте продукты и хотя бы одну семью")
	}

	groupIndex := make(map[string]int)
	var groups []supplyGroup
	productGroups := make(map[string]string)
	date := today()
	for _, product := range d.Products {
		key := product.GroupKey()
		if _, exists := groupIndex[key]; !exists {
			groupIndex[key] = len(groups)
			groups = append(groups, supplyGroup{key: key})
		}
		group := &groups[groupIndex[key]]
		group.base = max(group.base, product.Base)
		if product.expiredOn(date) {
			group.expiredStock = group.expiredStock || product.Stock > 0
			product.Stock = 0
		}
		group.products = append(group.products, product)
		productGroups[product.ID] = key
	}

	packages := make([]Package, len(d.Families))
	overrides := make([]map[string]int, len(d.Families))
	for i, family := range d.Families {
		packages[i] = Package{ID: ID(), Number: i + 1, FamilyID: family.ID, Status: Planned, Lines: []Line{}, Needs: []Need{}}
		overrides[i] = make(map[string]int)
		for _, id := range family.Picks {
			key := productGroups[id]
			group := groups[groupIndex[key]]
			overrides[i][key] = max(1, group.base)
		}
		for _, need := range family.Needs {
			overrides[i][need.Group] = need.Quantity
		}
	}

	var disputes []Dispute
	totalNeeds := 0
	for _, group := range groups {
		slices.SortStableFunc(group.products, func(a, b Product) int {
			if a.ExpiresOn == b.ExpiresOn {
				return 0
			}
			if a.ExpiresOn == "" {
				return 1
			}
			if b.ExpiresOn == "" {
				return -1
			}
			return strings.Compare(a.ExpiresOn, b.ExpiresOn)
		})
		wants := make([]int, len(d.Families))
		for i := range d.Families {
			want := group.base
			if quantity, exists := overrides[i][group.key]; exists {
				want = quantity
			}
			if want > 0 {
				wants[i] = want
				totalNeeds += want
				packages[i].Needs = append(packages[i].Needs, Need{Group: group.key, Quantity: want})
			}
		}
		for _, component := range group.components(d.Families, wants) {
			proposal, total := group.distribute(d.Families, packages, wants, component)
			required := 0
			for _, i := range component {
				required += wants[i]
			}
			if len(component) > 1 && total < required {
				dispute := Dispute{ID: ID(), Group: group.key, Kind: ticketAllocation, Suggested: proposal}
				for _, i := range component {
					dispute.PackageIDs = append(dispute.PackageIDs, packages[i].ID)
				}
				disputes = append(disputes, dispute)
				continue
			}
			for _, allocation := range proposal {
				for _, i := range component {
					if packages[i].ID == allocation.PackageID {
						packages[i].Lines = append(packages[i].Lines, allocation.Line)
						break
					}
				}
			}
			if total < required {
				kind := ticketShortage
				if total == 0 && slices.ContainsFunc(group.products, func(p Product) bool { return p.Stock > 0 }) {
					kind = ticketRestriction
				} else if total == 0 && group.expiredStock {
					kind = ticketExpiry
				}
				for _, i := range component {
					disputes = addTicket(disputes, kind, group.key, packages[i].ID)
				}
			}
		}
	}
	if totalNeeds == 0 {
		return fmt.Errorf("Укажите потребности семей или количество в базовом наборе")
	}
	s.Packages, s.Disputes = packages, disputes
	return nil
}

// Families that can use the same in-stock product belong to the same decision.
func (g supplyGroup) components(families []Family, wants []int) [][]int {
	parent := make([]int, len(families))
	for i := range parent {
		parent[i] = i
	}
	root := func(i int) int {
		for i != parent[i] {
			i = parent[i]
		}
		return i
	}
	for _, p := range g.products {
		if p.Stock == 0 {
			continue
		}
		first := -1
		for i, family := range families {
			if wants[i] == 0 || family.Excludes(p) {
				continue
			}
			if first < 0 {
				first = i
			} else {
				parent[root(i)] = root(first)
			}
		}
	}
	var components [][]int
	index := make(map[int]int)
	for i, want := range wants {
		if want == 0 {
			continue
		}
		key := root(i)
		if _, ok := index[key]; !ok {
			index[key] = len(components)
			components = append(components, nil)
		}
		components[index[key]] = append(components[index[key]], i)
	}
	return components
}

func (g supplyGroup) distribute(families []Family, packages []Package, wants []int, component []int) ([]Allocation, int) {
	order := slices.Clone(component)
	sort.SliceStable(order, func(a, b int) bool {
		first, second := families[order[a]], families[order[b]]
		if first.PriorityMultiplier() != second.PriorityMultiplier() {
			return first.PriorityMultiplier() > second.PriorityMultiplier()
		}
		return first.Size > second.Size
	})
	owners := make([][]int, len(g.products))
	var assign func(int, []bool) bool
	assign = func(i int, seen []bool) bool {
		for j, p := range g.products {
			if seen[j] || p.Stock == 0 || families[i].Excludes(p) {
				continue
			}
			seen[j] = true
			if len(owners[j]) < p.Stock {
				owners[j] = append(owners[j], i)
				return true
			}
			for slot, owner := range owners[j] {
				if owner != i && assign(owner, seen) {
					owners[j][slot] = i
					return true
				}
			}
		}
		return false
	}
	total := 0
	// Fill the first unit for each family before offering second units.
	for round := 0; ; round++ {
		progress := false
		for _, i := range order {
			if wants[i] > round && assign(i, make([]bool, len(g.products))) {
				total++
				progress = true
			}
		}
		if !progress {
			break
		}
	}

	allocations := []Allocation{}
	for j, p := range g.products {
		counts := make(map[int]int)
		for _, i := range owners[j] {
			counts[i]++
		}
		for _, i := range component {
			if counts[i] != 0 {
				allocations = append(allocations, Allocation{packages[i].ID, Line{p.ID, counts[i]}})
			}
		}
	}
	return allocations, total
}

func (s *State) pendingGroup(packageID, group string) bool {
	for _, dispute := range s.Disputes {
		if !dispute.Resolved && (group == "" || dispute.Group == group) && slices.Contains(dispute.PackageIDs, packageID) {
			return true
		}
	}
	return false
}

func (s *State) ChangePackingStatus(pack *Package, status string) error {
	if status == Approved && pack.Status == Planned && s.pendingGroup(pack.ID, "") {
		return fmt.Errorf("Сначала закройте открытые тикеты этого пакета")
	}
	if status == Packed || (status == Approved && pack.Status == Planned) {
		if err := s.checkPackageExpiry(pack); err != nil {
			return err
		}
	}
	return pack.SetPackingStatus(status)
}

func (s *State) productStock() (map[string]Product, map[string]int) {
	products, available := make(map[string]Product), make(map[string]int)
	for _, product := range s.Draft.Products {
		products[product.ID], available[product.ID] = product, product.Stock
	}
	return products, available
}

func (s *State) validateContents(pack *Package, lines []Line, products map[string]Product, available map[string]int, dispute bool) error {
	family := s.FindFamily(pack.FamilyID)
	demand := make(map[string]int)
	for _, need := range pack.Needs {
		demand[need.Group] = need.Quantity
	}
	seen := make(map[string]bool)
	date := today()
	previous := make(map[string]int)
	for _, line := range pack.Lines {
		previous[line.ProductID] = line.Quantity
	}
	for _, line := range lines {
		p, exists := products[line.ProductID]
		if !exists || seen[p.ID] || line.Quantity <= 0 || line.Quantity > 100 {
			return fmt.Errorf("Проверьте товары и количество в пакете №%d", pack.Number)
		}
		if family.Excludes(p) {
			return fmt.Errorf("«%s» исключён для семьи «%s»", p.Label(), family.Name)
		}
		key := p.GroupKey()
		if p.expiredOn(date) && (dispute || line.Quantity > previous[p.ID]) {
			return fmt.Errorf("«%s»: срок годности истёк", p.Label())
		}
		if dispute && line.Quantity > demand[key] {
			return fmt.Errorf("«%s» превышает потребность семьи «%s»", p.Label(), family.Name)
		}
		if line.Quantity > available[p.ID] {
			return fmt.Errorf("«%s»: не хватает свободного остатка", p.Label())
		}
		seen[p.ID] = true
		demand[key] -= line.Quantity
		available[p.ID] -= line.Quantity
	}
	return nil
}

func (s *State) EditPackage(pack *Package, lines []Line) error {
	before := pack.Lines
	if err := s.setPackageContents(pack, lines); err != nil {
		return err
	}
	s.addNewShortfalls(pack, before)
	return nil
}

func (s *State) setPackageContents(pack *Package, lines []Line) error {
	if pack.Status != Planned || !s.Draft.UsesGroups() {
		return fmt.Errorf("Состав можно менять в продвинутом плане на этапе проверки")
	}
	products, available := s.productStock()
	for _, other := range s.Packages {
		if other.ID == pack.ID {
			continue
		}
		for _, line := range other.Lines {
			available[line.ProductID] -= line.Quantity
		}
	}
	if err := s.validateContents(pack, lines, products, available, false); err != nil {
		return err
	}
	previous := make(map[string]int)
	for _, line := range pack.Lines {
		previous[line.ProductID] = line.Quantity
	}
	for _, line := range lines {
		if line.Quantity > previous[line.ProductID] && s.reservedForDispute(products[line.ProductID]) {
			return fmt.Errorf("Распределите этот товар через тикет фасовки")
		}
	}
	pack.Lines = append([]Line{}, lines...)
	return nil
}

func (s *State) reservedForDispute(product Product) bool {
	for _, dispute := range s.Disputes {
		if dispute.Resolved || !dispute.allocates() || dispute.Group != product.GroupKey() {
			continue
		}
		for _, id := range dispute.PackageIDs {
			if !s.FindFamily(s.FindPackage(id).FamilyID).Excludes(product) {
				return true
			}
		}
	}
	return false
}

func (s *State) ResolveDispute(id string, allocations []Allocation, acceptShortage bool, packageComments map[string]string) error {
	index := slices.IndexFunc(s.Disputes, func(dispute Dispute) bool { return dispute.ID == id })
	if index < 0 {
		return fmt.Errorf("Тикет не найден")
	}
	dispute := &s.Disputes[index]
	members := make(map[string]*Package)
	for _, id := range dispute.PackageIDs {
		pack := s.FindPackage(id)
		if pack == nil || pack.Status != Planned {
			return fmt.Errorf("Сначала верните затронутые пакеты на проверку")
		}
		members[id] = pack
	}
	comments := make(map[string]string, len(packageComments))
	for packageID, comment := range packageComments {
		packageForComment := members[packageID]
		if packageForComment == nil {
			return fmt.Errorf("Пакет из ответа не участвует в этом тикете")
		}
		comment = strings.TrimSpace(comment)
		if !validText(comment, 500) {
			return fmt.Errorf("Ответ по пакету №%d должен быть не длиннее 500 символов", packageForComment.Number)
		}
		if comment != "" {
			comments[packageID] = comment
		}
	}
	closing := ticketClosing{acceptShortage, comments}
	products, available := s.productStock()
	if !dispute.allocates() {
		if len(allocations) != 0 {
			return fmt.Errorf("Для этого тикета проверьте состав пакетов и подтвердите решение")
		}
		for _, id := range dispute.PackageIDs {
			if err := closing.checkShortfall(members[id], dispute.Group, members[id].Lines, products); err != nil {
				return err
			}
		}
		dispute.Resolved, dispute.PackageComments = true, comments
		return nil
	}
	for _, pack := range s.Packages {
		for _, line := range pack.Lines {
			if members[pack.ID] == nil || products[line.ProductID].GroupKey() != dispute.Group {
				available[line.ProductID] -= line.Quantity
			}
		}
	}

	chosen := make(map[string][]Line)
	for _, allocation := range allocations {
		p, exists := products[allocation.ProductID]
		if !exists || p.GroupKey() != dispute.Group || members[allocation.PackageID] == nil {
			return fmt.Errorf("Выберите товар и получателя из этой спорной группы")
		}
		chosen[allocation.PackageID] = append(chosen[allocation.PackageID], allocation.Line)
	}
	for _, id := range dispute.PackageIDs {
		if err := s.validateContents(members[id], chosen[id], products, available, true); err != nil {
			return err
		}
	}

	for _, id := range dispute.PackageIDs {
		if err := closing.checkShortfall(members[id], dispute.Group, chosen[id], products); err != nil {
			return err
		}
	}
	for _, id := range dispute.PackageIDs {
		pack := members[id]
		lines := slices.DeleteFunc(pack.Lines, func(line Line) bool {
			return products[line.ProductID].GroupKey() == dispute.Group
		})
		pack.Lines = append(lines, chosen[id]...)
	}
	dispute.Resolved = true
	dispute.PackageComments = comments
	dispute.Pending = nil
	return nil
}

type ProductMove struct {
	ProductID string `json:"productId"`
	From      string `json:"from"`
	To        string `json:"to"`
	Quantity  int    `json:"quantity"`
	DisputeID string `json:"disputeId,omitempty"`
}

func shiftQuantity(lines []Line, productID string, delta int) ([]Line, error) {
	updated := slices.Clone(lines)
	for i := range updated {
		if updated[i].ProductID != productID {
			continue
		}
		updated[i].Quantity += delta
		switch {
		case updated[i].Quantity < 0:
			return nil, fmt.Errorf("В пакете не хватает упаковок для переноса")
		case updated[i].Quantity == 0:
			return slices.Delete(updated, i, i+1), nil
		default:
			return updated, nil
		}
	}
	if delta < 0 {
		return nil, fmt.Errorf("Товара больше нет в этом пакете")
	}
	return append(updated, Line{ProductID: productID, Quantity: delta}), nil
}

func (s *State) MoveProduct(move ProductMove) error {
	if move.ProductID == "" || move.Quantity < 1 || move.Quantity > 100 || move.From == move.To {
		return fmt.Errorf("Укажите товар, получателя и количество упаковок")
	}
	if move.DisputeID != "" {
		return fmt.Errorf("Спорный товар распределяется при закрытии тикета")
	}
	from, to := s.FindPackage(move.From), s.FindPackage(move.To)
	if (move.From != "" && from == nil) || (move.To != "" && to == nil) {
		return fmt.Errorf("Пакет не найден")
	}
	var before []Line
	if from != nil {
		before = from.Lines
		lines, err := shiftQuantity(from.Lines, move.ProductID, -move.Quantity)
		if err != nil {
			return err
		}
		if err := s.setPackageContents(from, lines); err != nil {
			return err
		}
	}
	if to != nil {
		lines, err := shiftQuantity(to.Lines, move.ProductID, move.Quantity)
		if err == nil {
			err = s.setPackageContents(to, lines)
		}
		if err != nil {
			if from != nil {
				from.Lines = before
			}
			return err
		}
	}
	if from != nil {
		s.addNewShortfalls(from, before)
	}
	return nil
}
