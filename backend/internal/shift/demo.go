package shift

import (
	"fmt"
	"time"

	"x5grechka/internal/catalog"
)

func Demo(items catalog.Snapshot) (State, error) {
	var missing string
	demoProduct := func(id, catalogID string, stock, base int, group ...string) Product {
		item, ok := items.Find(catalogID)
		if !ok {
			missing = catalogID
		}
		product := Product{ID: id, Stock: stock, Base: base}
		if len(group) > 0 {
			product.Group = group[0]
		}
		product.useCatalogItem(item)
		return product
	}

	s := Empty()
	s.Draft = Draft{
		Name:      "Учебная смена",
		Warehouse: Location{Address: "Пункт фасовки · центр Москвы", Point: &Point{55.7518, 37.6204}},
		Products: []Product{
			demoProduct("rice", "5ka-3593e532", 11, 1),
			demoProduct("oil", "5ka-3a19b9f9", 14, 1),
			demoProduct("pasta", "5ka-4208483", 1, 1, "Макароны"),
			demoProduct("buckwheat", "5ka-247842c7", 12, 1),
			demoProduct("oats", "5ka-41c7cb26", 15, 1),
			demoProduct("sugar", "5ka-3230933", 13, 1),
			demoProduct("flour", "5ka-3bc1f9f2", 12, 1),
			demoProduct("tea", "5ka-c769edb6", 14, 1),
			demoProduct("fish", "5ka-cd2dbd0c", 1, 0),
			demoProduct("beans", "5ka-94203772", 1, 0),
			demoProduct("corn", "5ka-583489e5", 1, 0),
			demoProduct("beef", "5ka-3e8a22e5", 1, 0),
			demoProduct("milk", "5ka-da201805", 1, 0, "Молоко длительного хранения"),
			demoProduct("peas", "5ka-a069a5c4", 1, 0),
			demoProduct("salt", "5ka-3255026", 4, 0),
			demoProduct("millet", "5ka-61b23623", 6, 0),
			demoProduct("barley", "5ka-f3cdbbbc", 3, 0),
			demoProduct("semolina", "5ka-a4501461", 4, 0),
			demoProduct("split-peas", "5ka-49406676", 3, 0),
			demoProduct("beans-backup", "5ka-29068eec", 0, 0),
			demoProduct("corn-backup", "5ka-4c187c23", 5, 0),
			demoProduct("pasta-backup", "5ka-a1bdf478", 1, 0, "Макароны"),
			demoProduct("pasta-pipe", "5ka-f81e2d6f", 2, 0, "Макароны"),
			demoProduct("rice-soon", "5ka-3593e532", 3, 1),
			demoProduct("rice-mistral", "5ka-b3f6f391", 7, 0),
			demoProduct("rice-plov", "5ka-8709675c", 5, 0),
			demoProduct("rice-sachets", "5ka-ef247289", 8, 0),
			demoProduct("buckwheat-green", "5ka-246a1296", 4, 0),
			demoProduct("buckwheat-mistral", "5ka-148b403a", 9, 0),
			demoProduct("buckwheat-propar", "5ka-40feba93", 6, 0),
			demoProduct("oats-whole", "5ka-640e614b", 6, 0),
			demoProduct("oats-fine", "5ka-48b93ced", 8, 0),
			demoProduct("oil-sloboda", "5ka-bd17640c", 7, 0),
			demoProduct("oil-sunflower", "5ka-c16538a8", 5, 0),
			demoProduct("sugar-small", "5ka-f2ce7c97", 8, 0),
			demoProduct("salt-sea", "5ka-2f3929c6", 7, 0),
			demoProduct("beans-red", "5ka-78322b86", 2, 0, "Красная фасоль"),
			demoProduct("beans-red-backup", "5ka-d5b0f757", 1, 0, "Красная фасоль"),
			demoProduct("beans-white", "5ka-40e2b679", 7, 0),
			demoProduct("beans-tomato", "5ka-f37e3cd2", 6, 0),
			demoProduct("beans-serbian", "5ka-39b1e46f", 4, 0),
			demoProduct("corn-sweet", "5ka-b4b577f0", 8, 0),
			demoProduct("peas-spare", "5ka-d62ad9b0", 7, 0),
			demoProduct("eggplant", "5ka-53dde28e", 3, 0),
			demoProduct("tuna", "5ka-be19df7b", 4, 0),
			demoProduct("turkey", "5ka-af71d3fe", 0, 0, "Мясные консервы"),
			demoProduct("pork", "5ka-99e4e680", 4, 0, "Мясные консервы"),
			demoProduct("millet-small", "5ka-76d8d455", 6, 0),
			demoProduct("barley-sachets", "5ka-2264efe6", 7, 0),
			demoProduct("cornmeal", "5ka-5c6f0b48", 0, 0),
			demoProduct("wheat", "5ka-23a3bccd", 5, 0),
			demoProduct("oat-groats", "5ka-55453de0", 5, 0),
			demoProduct("barley-crushed", "5ka-2b1cd139", 8, 0),
			demoProduct("flour-small", "5ka-f716fada", 10, 0),
			demoProduct("flour-makfa", "5ka-1c87b73e", 7, 0),
			demoProduct("tea-ceylon", "5ka-ceac2cb8", 1, 0, "Листовой чай"),
			demoProduct("tea-earl-grey", "5ka-5d9f012e", 1, 0, "Листовой чай"),
			demoProduct("tea-bags", "5ka-a624e6d5", 12, 0),
			demoProduct("milk-uht", "5ka-d8110a45", 2, 0, "Молоко длительного хранения"),
			demoProduct("milk-past", "5ka-379c7e0", 4, 0, "Молоко длительного хранения"),
		},
		Families: []Family{
			{ID: "a", Name: "Семья А", Size: 3, Place: Location{"Точка А · район Арбата", &Point{55.7511, 37.5951}}, Window: "16:00–18:00", Needs: []Need{{"product:fish", 1}, {"product:beans-backup", 1}}},
			{ID: "b", Name: "Семья Б", Size: 2, Place: Location{"Точка Б · Чистые пруды", &Point{55.7637, 37.6403}}, Window: "16:00–19:00", Notes: "Рис и гречка дома есть.", Priority: 1.5, PriorityReason: "Пропустили прошлую выдачу.", Needs: []Need{{"product:rice", 0}, {"product:buckwheat", 0}, {"product:beans", 1}}},
			{ID: "c", Name: "Семья В", Size: 4, Place: Location{"Точка В · Замоскворечье", &Point{55.7358, 37.6294}}, Window: "17:00–20:00", Needs: []Need{{"product:corn", 1}, {"product:peas", 1}}},
			{ID: "d", Name: "Семья Г", Size: 5, Place: Location{"Точка Г · Хамовники", &Point{55.7245, 37.5773}}, Window: "17:00–19:00", Notes: "Аллергия на рыбу. Макароны уже есть дома.", Excluded: []string{"fish"}, Needs: []Need{{"group:макароны", 0}, {"product:beef", 1}}},
			{ID: "e", Name: "Семья Д", Size: 6, Place: Location{"Точка Д · район Сокольников", &Point{55.7912, 37.6795}}, Window: "17:00–20:00",
				Needs: []Need{{"group:макароны", 3}, {"group:молоко длительного хранения", 2}, {"group:красная фасоль", 2}, {"group:листовой чай", 1}}},
			{ID: "f", Name: "Семья Е", Size: 3, Place: Location{"Точка Е · район Измайлова", &Point{55.7856, 37.7834}}, Window: "16:00–19:00",
				Notes: "Открытые упаковки молока хранить негде.", Priority: 2, PriorityReason: "Срочная заявка координатора.", Needs: []Need{{"group:макароны", 0}, {"group:молоко длительного хранения", 1}, {"group:красная фасоль", 1}, {"product:eggplant", 1}}},
			{ID: "g", Name: "Семья Ж", Size: 2, Place: Location{"Точка Ж · район Лефортова", &Point{55.7626, 37.6984}}, Window: "17:00–20:00",
				Notes: "Рис дома есть.", Needs: []Need{{"product:rice", 0}, {"group:красная фасоль", 1}, {"product:cornmeal", 1}, {"group:листовой чай", 1}}},
			{ID: "h", Name: "Семья З", Size: 5, Place: Location{"Точка З · район Марьиной Рощи", &Point{55.7950, 37.6168}}, Window: "18:00–21:00",
				Notes: "Семья не ест свинину.", Excluded: []string{"pork"},
				Needs: []Need{{"group:макароны", 0}, {"group:молоко длительного хранения", 1}, {"group:мясные консервы", 1}, {"product:peas", 1}}},
			{ID: "i", Name: "Семья И", Size: 4, Place: Location{"Точка И · район Даниловского", &Point{55.7075, 37.6307}}, Window: "16:00–19:00",
				Needs: []Need{{"group:макароны", 2}, {"group:красная фасоль", 1}, {"group:листовой чай", 1}, {"product:beans-backup", 1}}},
		},
	}
	for i := range s.Draft.Families {
		s.Draft.Families[i].Picks = []string{}
	}
	dates := map[string]int{
		"rice": 10, "rice-soon": 3, "oil": 120, "milk": 2, "milk-uht": 30, "milk-past": -2,
		"corn-backup": 3, "peas": -1, "eggplant": -1, "corn-sweet": 2, "beans-white": 3,
		"oats-fine": 1, "tuna": 36,
	}
	date := time.Now().In(moscow)
	for i := range s.Draft.Products {
		p := &s.Draft.Products[i]
		if p.ID == "rice-soon" {
			p.LotOf = "rice"
		}
		if days, ok := dates[p.ID]; ok {
			p.ExpiresOn = date.AddDate(0, 0, days).Format(time.DateOnly)
		}
	}
	if missing != "" {
		return State{}, fmt.Errorf("в каталоге нет товара для учебной смены: %s", missing)
	}
	return s, nil
}
