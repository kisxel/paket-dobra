package shift

import (
	"fmt"
	"sort"
	"strings"
	"time"
)

func (s *State) MakePlan() error {
	if len(s.Packages) != 0 {
		return fmt.Errorf("В смене уже есть план фасовки")
	}
	if s.Draft.UsesGroups() {
		if err := s.makeGroupedPlan(); err != nil {
			return err
		}
		s.HasCalculatedPlan = true
		return nil
	}
	d := s.Draft
	if len(d.Families) == 0 || len(d.Products) == 0 {
		return fmt.Errorf("Добавьте продукты и хотя бы одну семью")
	}

	base := []Line{}
	units := []string{}
	shortages := []string{}
	for _, product := range d.Products {
		if product.Base > 0 {
			missing := len(d.Families)*product.Base - product.Stock
			if missing > 0 {
				shortages = append(shortages, fmt.Sprintf("%s — %d", product.Label(), missing))
			}
			base = append(base, Line{product.ID, product.Base})
			continue
		}
		for i := 0; i < min(product.Stock, len(d.Families)); i++ {
			units = append(units, product.ID)
		}
	}
	if len(shortages) > 0 {
		return fmt.Errorf("Не хватает для базовых наборов: %s", strings.Join(shortages, ", "))
	}
	if len(base) == 0 {
		return fmt.Errorf("Укажите хотя бы один продукт базового набора")
	}

	choices := make([]map[string]bool, len(d.Families))
	for i, f := range d.Families {
		choices[i] = make(map[string]bool, len(f.Picks))
		for _, p := range f.Picks {
			choices[i][p] = true
		}
	}
	owners := make([]int, len(units))
	for i := range owners {
		owners[i] = -1
	}

	// An augmenting path can move an earlier family to an equivalent choice.
	var assign func(int, []bool) bool
	assign = func(family int, seen []bool) bool {
		for i, id := range units {
			if seen[i] || !choices[family][id] {
				continue
			}
			seen[i] = true
			if owners[i] == -1 || assign(owners[i], seen) {
				owners[i] = family
				return true
			}
		}
		return false
	}
	order := make([]int, len(d.Families))
	for i := range order {
		order[i] = i
	}
	sort.SliceStable(order, func(a, b int) bool {
		return d.Families[order[a]].PriorityMultiplier() > d.Families[order[b]].PriorityMultiplier()
	})
	for _, i := range order {
		assign(i, make([]bool, len(units)))
	}

	packages := make([]Package, len(d.Families))
	for i, f := range d.Families {
		packages[i] = Package{ID: ID(), Number: i + 1, FamilyID: f.ID, Status: Planned, Lines: append([]Line(nil), base...)}
	}
	for i, owner := range owners {
		if owner >= 0 {
			packages[owner].ExtraID = units[i]
			packages[owner].Lines = append(packages[owner].Lines, Line{units[i], 1})
		}
	}
	s.Packages = packages
	s.HasCalculatedPlan = true
	return nil
}

func (s *State) RemovePlan() error {
	for _, p := range s.Packages {
		if p.Status != Planned {
			return fmt.Errorf("Верните все пакеты на проверку, чтобы изменить план")
		}
	}
	// Older saved plans predate the flag.
	s.HasCalculatedPlan = s.HasCalculatedPlan || len(s.Packages) > 0
	s.Packages = []Package{}
	s.Disputes = nil
	return nil
}

func (p *Package) SetPackingStatus(status string) error {
	if p.Status == HandedOff {
		return fmt.Errorf("Пакет уже передан курьеру")
	}
	if p.Status == status {
		return nil
	}
	switch status {
	case Approved:
		if p.Status != Planned && p.Status != Packed {
			return fmt.Errorf("Проверьте текущий этап фасовки")
		}
		if p.Status == Planned {
			p.ApprovedAt = time.Now().UTC().Format(time.RFC3339)
		}
		p.PackedAt = ""
		p.TimingObservedAt = ""
		if p.ApprovedAt == "" {
			p.TimingObservedAt = time.Now().UTC().Format(time.RFC3339)
		}
	case Packed:
		if p.Status != Approved {
			return fmt.Errorf("Сначала утвердите пакет к сборке")
		}
		p.PackedAt = time.Now().UTC().Format(time.RFC3339)
		p.TimingObservedAt = ""
	case Planned:
		if p.Status != Approved {
			return fmt.Errorf("Сначала верните пакет к сборке")
		}
		p.ApprovedAt, p.PackedAt, p.TimingObservedAt = "", "", ""
	default:
		return fmt.Errorf("Некорректный этап фасовки")
	}
	p.Status = status
	return nil
}

func (s *State) HandOff(volunteer string, packageIDs []string) error {
	volunteer = strings.TrimSpace(volunteer)
	if volunteer == "" || !validText(volunteer, 100) || len(packageIDs) != 1 {
		return fmt.Errorf("Укажите имя курьера и выберите один пакет")
	}
	if s.Draft.Warehouse.Address == "" && s.Draft.Warehouse.Point == nil {
		return fmt.Errorf("Укажите адрес или точку пункта фасовки")
	}
	p := s.FindPackage(packageIDs[0])
	if p == nil || p.Status != Packed {
		return fmt.Errorf("Выберите собранный пакет, ожидающий курьера")
	}
	if err := s.checkPackageExpiry(p); err != nil {
		return err
	}
	f := s.FindFamily(p.FamilyID)
	if f == nil || (f.Place.Address == "" && f.Place.Point == nil) {
		return fmt.Errorf("У пакета отсутствует адрес доставки")
	}
	p.Status = HandedOff
	p.TimingObservedAt = ""
	r := Route{ID: ID(), Key: ID(), Volunteer: volunteer, CreatedAt: time.Now().UTC().Format(time.RFC3339), Stops: []Stop{{PackageID: p.ID}}}
	s.Routes = append(s.Routes, r)
	return nil
}
