package shift

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"x5grechka/internal/catalog"
)

var (
	ErrNotFound = errors.New("смена не найдена")
	ErrConflict = errors.New("смена изменилась")
)

type Point struct {
	Lat float64 `json:"lat"`
	Lng float64 `json:"lng"`
}

type Location struct {
	Address string `json:"address"`
	Point   *Point `json:"point,omitempty"`
}

type Product struct {
	ID        string             `json:"id"`
	Name      string             `json:"name"`
	Unit      string             `json:"unit"`
	Stock     int                `json:"stock"`
	Base      int                `json:"base"`
	Group     string             `json:"group,omitempty"`
	ExpiresOn string             `json:"expiresOn,omitempty"`
	LotOf     string             `json:"lotOf,omitempty"`
	Pack      string             `json:"pack,omitempty"`
	CatalogID string             `json:"catalogId,omitempty"`
	Category  string             `json:"category,omitempty"`
	Source    string             `json:"source,omitempty"`
	Image     string             `json:"image,omitempty"`
	Nutrition *catalog.Nutrition `json:"nutrition,omitempty"`
}

func (p Product) Label() string {
	if p.Pack == "" {
		return p.Name
	}
	return p.Name + " · " + p.Pack
}

func (p *Product) useCatalogItem(item catalog.Item) {
	p.CatalogID = item.ID
	p.Name, p.Unit, p.Pack = item.Name, item.Unit, item.Pack
	p.Category, p.Source, p.Image, p.Nutrition = item.Category, item.Source, item.Image, item.Nutrition
}

type Family struct {
	ID             string   `json:"id"`
	Name           string   `json:"name"`
	Size           int      `json:"size"`
	Place          Location `json:"place"`
	Window         string   `json:"window"`
	Picks          []string `json:"picks"`
	Notes          string   `json:"notes,omitempty"`
	Excluded       []string `json:"excluded,omitempty"`
	Needs          []Need   `json:"needs,omitempty"`
	Priority       float64  `json:"priority,omitempty"`
	PriorityReason string   `json:"priorityReason,omitempty"`
}

func (f Family) PriorityMultiplier() float64 {
	if f.Priority == 0 {
		return 1
	}
	return f.Priority
}

type Draft struct {
	Name      string    `json:"name"`
	Warehouse Location  `json:"warehouse"`
	Products  []Product `json:"products"`
	Families  []Family  `json:"families"`
}

type Line struct {
	ProductID string `json:"productId"`
	Quantity  int    `json:"quantity"`
}

type Package struct {
	ID               string `json:"id"`
	Number           int    `json:"number"`
	FamilyID         string `json:"familyId"`
	Lines            []Line `json:"lines"`
	ExtraID          string `json:"extraId,omitempty"`
	Status           string `json:"status"`
	ApprovedAt       string `json:"approvedAt,omitempty"`
	PackedAt         string `json:"packedAt,omitempty"`
	TimingObservedAt string `json:"timingObservedAt,omitempty"`
	Needs            []Need `json:"needs,omitempty"`
}

type Need struct {
	Group    string `json:"group"`
	Quantity int    `json:"quantity"`
}

type Allocation struct {
	PackageID string `json:"packageId"`
	Line
}

type Dispute struct {
	ID              string            `json:"id"`
	Group           string            `json:"group"`
	PackageIDs      []string          `json:"packageIds"`
	Suggested       []Allocation      `json:"suggested"`
	Pending         []Allocation      `json:"pending,omitempty"`
	Resolved        bool              `json:"resolved"`
	Kind            string            `json:"kind,omitempty"`
	Comment         string            `json:"comment,omitempty"`
	PackageComments map[string]string `json:"packageComments,omitempty"`
}

type Stop struct {
	PackageID string `json:"packageId"`
}

type Route struct {
	ID        string `json:"id"`
	Key       string `json:"key"`
	Volunteer string `json:"volunteer"`
	CreatedAt string `json:"createdAt"`
	Stops     []Stop `json:"stops"`
}

type Summary struct {
	Name        string `json:"name"`
	Families    int    `json:"families"`
	HandedOff   int    `json:"handedOff"`
	CompletedAt string `json:"completedAt"`
}

func (s *Summary) UnmarshalJSON(data []byte) error {
	type summary Summary
	var saved struct {
		summary
		Delivered int `json:"delivered"`
	}
	if err := json.Unmarshal(data, &saved); err != nil {
		return err
	}
	*s = Summary(saved.summary)
	if s.HandedOff == 0 {
		s.HandedOff = saved.Delivered
	}
	return nil
}

type State struct {
	Version           int                     `json:"version"`
	HasCalculatedPlan bool                    `json:"hasCalculatedPlan,omitempty"`
	Draft             Draft                   `json:"draft"`
	Packages          []Package               `json:"packages"`
	Routes            []Route                 `json:"routes"`
	History           []Summary               `json:"history"`
	Disputes          []Dispute               `json:"disputes,omitempty"`
	CourierSheets     map[string]CourierSheet `json:"courierSheets,omitempty"`
}

const (
	Planned   = "planned"
	Approved  = "approved"
	Packed    = "packed"
	HandedOff = "handedOff"
)

func ID() string {
	var bytes [16]byte
	rand.Read(bytes[:])
	return hex.EncodeToString(bytes[:])
}

func Empty() State {
	return State{
		Version:  1,
		Draft:    Draft{Name: "Рабочая смена", Products: []Product{}, Families: []Family{}},
		Packages: []Package{}, Routes: []Route{}, History: []Summary{},
	}
}

func validText(value string, max int) bool {
	return len([]rune(strings.TrimSpace(value))) <= max
}

func validateLocation(loc Location) bool {
	return validText(loc.Address, 200) && (loc.Point == nil ||
		(loc.Point.Lat >= -90 && loc.Point.Lat <= 90 && loc.Point.Lng >= -180 && loc.Point.Lng <= 180))
}

func ValidateDraft(d *Draft, items catalog.Snapshot) error {
	d.Name = strings.TrimSpace(d.Name)
	d.Warehouse.Address = strings.TrimSpace(d.Warehouse.Address)
	if d.Name == "" || !validText(d.Name, 80) || !validateLocation(d.Warehouse) {
		return fmt.Errorf("Укажите название смены и проверьте данные пункта фасовки")
	}
	if len(d.Products) > 100 || len(d.Families) > 100 {
		return fmt.Errorf("В одной смене поддерживается до 100 продуктов и 100 семей")
	}
	if d.Products == nil {
		d.Products = []Product{}
	}
	if d.Families == nil {
		d.Families = []Family{}
	}
	products := make(map[string]Product, len(d.Products))
	catalogIDs := make(map[string]bool)
	for i := range d.Products {
		p := &d.Products[i]
		p.Name = strings.TrimSpace(p.Name)
		p.Unit = strings.TrimSpace(p.Unit)
		p.Pack = strings.TrimSpace(p.Pack)
		p.Group = strings.Join(strings.Fields(p.Group), " ")
		if p.ExpiresOn != "" {
			if _, err := time.Parse(time.DateOnly, p.ExpiresOn); err != nil {
				return fmt.Errorf("Укажите дату срока годности продукта №%d", i+1)
			}
		}
		p.Category, p.Source, p.Image, p.Nutrition = "", "", "", nil
		if p.CatalogID != "" {
			item, found := items.Find(p.CatalogID)
			if !found {
				return fmt.Errorf("Выберите позицию из каталога заново")
			}
			lotKey := item.ID + "/" + p.ExpiresOn
			if catalogIDs[lotKey] {
				return fmt.Errorf("«%s, %s» с этим сроком уже есть в остатках", item.Name, item.Pack)
			}
			catalogIDs[lotKey] = true
			p.useCatalogItem(item)
		}
		if p.ID == "" || !validText(p.ID, 64) || p.Name == "" || !validText(p.Name, 100) ||
			p.Unit == "" || !validText(p.Unit, 30) || !validText(p.Pack, 30) || !validText(p.Group, 60) || !validText(p.LotOf, 64) ||
			p.Stock < 0 || p.Stock > 10000 || p.Base < 0 || p.Base > 100 {
			return fmt.Errorf("Проверьте название, единицы и количество продукта №%d", i+1)
		}
		if _, exists := products[p.ID]; exists {
			return fmt.Errorf("В списке повторяется идентификатор продукта")
		}
		products[p.ID] = *p
	}
	families := make(map[string]bool, len(d.Families))
	groups := make(map[string]bool, len(products))
	lotKeys := make(map[string]bool, len(products))
	for _, p := range products {
		groups[p.GroupKey()] = true
		lotKeys[p.LotKey()] = true
	}
	for i := range d.Families {
		f := &d.Families[i]
		f.Name = strings.TrimSpace(f.Name)
		f.Place.Address = strings.TrimSpace(f.Place.Address)
		f.Window = strings.TrimSpace(f.Window)
		f.Notes = strings.TrimSpace(f.Notes)
		f.PriorityReason = strings.TrimSpace(f.PriorityReason)
		switch f.Priority {
		case 0, 1:
			f.Priority = 0
		case 1.25, 1.5, 2:
		default:
			return fmt.Errorf("Проверьте коэффициент приоритета семьи №%d", i+1)
		}
		if !validText(f.PriorityReason, 240) {
			return fmt.Errorf("Причина приоритета семьи №%d должна быть не длиннее 240 символов", i+1)
		}
		if f.ID == "" || !validText(f.ID, 64) || families[f.ID] || f.Name == "" || !validText(f.Name, 100) ||
			f.Size < 1 || f.Size > 30 || !validText(f.Window, 80) || !validText(f.Notes, 500) || !validateLocation(f.Place) {
			return fmt.Errorf("Проверьте название, размер и адрес семьи №%d", i+1)
		}
		families[f.ID] = true
		if f.Picks == nil {
			f.Picks = []string{}
		}
		seen := map[string]bool{}
		for _, id := range f.Picks {
			p, exists := products[id]
			if !exists || p.Base != 0 || seen[id] {
				return fmt.Errorf("Проверьте дополнительные продукты для семьи «%s»", f.Name)
			}
			seen[id] = true
		}
		clear(seen)
		for _, id := range f.Excluded {
			if _, exists := products[id]; (!exists && !lotKeys[id]) || seen[id] {
				return fmt.Errorf("Проверьте исключения для семьи «%s»", f.Name)
			}
			seen[id] = true
		}
		clear(seen)
		for _, need := range f.Needs {
			if !groups[need.Group] || seen[need.Group] || need.Quantity < 0 || need.Quantity > 100 {
				return fmt.Errorf("Проверьте потребности семьи «%s»", f.Name)
			}
			seen[need.Group] = true
		}
	}
	return nil
}

func (s *State) FindPackage(id string) *Package {
	for i := range s.Packages {
		if s.Packages[i].ID == id {
			return &s.Packages[i]
		}
	}
	return nil
}

func (s *State) FindFamily(id string) *Family {
	for i := range s.Draft.Families {
		if s.Draft.Families[i].ID == id {
			return &s.Draft.Families[i]
		}
	}
	return nil
}

type CourierStop struct {
	PackageID string   `json:"packageId"`
	Number    int      `json:"number"`
	Name      string   `json:"name"`
	Place     Location `json:"place"`
	Window    string   `json:"window"`
	Priority  float64  `json:"priority,omitempty"`
}

type CourierSheet struct {
	Volunteer string        `json:"volunteer"`
	Origin    Location      `json:"origin"`
	Stops     []CourierStop `json:"stops"`
}

func (s *State) courierSheet(route Route) CourierSheet {
	sheet := CourierSheet{Volunteer: route.Volunteer, Origin: s.Draft.Warehouse, Stops: make([]CourierStop, 0, len(route.Stops))}
	for _, stop := range route.Stops {
		p := s.FindPackage(stop.PackageID)
		f := s.FindFamily(p.FamilyID)
		sheet.Stops = append(sheet.Stops, CourierStop{PackageID: p.ID, Number: p.Number, Name: f.Name, Place: f.Place, Window: f.Window, Priority: f.Priority})
	}
	return sheet
}

func (s *State) FindCourierSheet(key string) (CourierSheet, bool) {
	for _, route := range s.Routes {
		if route.Key == key {
			return s.courierSheet(route), true
		}
	}
	sheet, ok := s.CourierSheets[key]
	return sheet, ok
}

func (s *State) Next() error {
	if len(s.Packages) == 0 {
		return fmt.Errorf("Сначала завершите текущую смену")
	}
	for _, p := range s.Packages {
		if p.Status != HandedOff {
			return fmt.Errorf("Завершить смену можно после передачи всех пакетов курьеру")
		}
	}
	history := append(s.History, Summary{
		Name: s.Draft.Name, Families: len(s.Draft.Families), HandedOff: len(s.Packages),
		CompletedAt: time.Now().UTC().Format(time.RFC3339),
	})
	sheets := s.CourierSheets
	if sheets == nil {
		sheets = make(map[string]CourierSheet, len(s.Routes))
	}
	for _, route := range s.Routes {
		sheets[route.Key] = s.courierSheet(route)
	}
	warehouse, version := s.Draft.Warehouse, s.Version
	*s = Empty()
	s.Version, s.History, s.Draft.Warehouse = version, history, warehouse
	s.CourierSheets = sheets
	return nil
}
