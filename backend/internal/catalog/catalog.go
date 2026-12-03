package catalog

import (
	_ "embed"
	"encoding/json"
	"slices"
	"strings"
	"unicode"
)

type Nutrition struct {
	Protein float64 `json:"protein"`
	Fat     float64 `json:"fat"`
	Carbs   float64 `json:"carbs"`
	Kcal    float64 `json:"kcal"`
}

type Item struct {
	ID        string     `json:"id"`
	Name      string     `json:"name"`
	Pack      string     `json:"pack"`
	Unit      string     `json:"unit"`
	Category  string     `json:"category"`
	Source    string     `json:"source"`
	Image     string     `json:"image,omitempty"`
	Nutrition *Nutrition `json:"nutrition,omitempty"`
}

type Results struct {
	AsOf  string `json:"asOf"`
	Total int    `json:"total"`
	Items []Item `json:"items"`
}

//go:embed 5ka.json
var data []byte

type Snapshot struct {
	AsOf  string `json:"asOf"`
	Items []Item `json:"items"`
}

var snapshot = loadSnapshot()

func Bundled() Snapshot { return snapshot }

func loadSnapshot() Snapshot {
	var out Snapshot
	if err := json.Unmarshal(data, &out); err != nil {
		panic(err)
	}
	return out
}

func (s Snapshot) Find(id string) (Item, bool) {
	for _, item := range s.Items {
		if item.ID == id {
			return item, true
		}
	}
	return Item{}, false
}

var aliases = map[string]string{
	"макароны":           "макарошки паста макаронные изделия",
	"гречка":             "греча гречневая крупа",
	"рис":                "рисовая крупа",
	"хлопья и каши":      "овсянка геркулес овсяные хлопья каша",
	"прочие крупы":       "бакалея",
	"растительное масло": "подсолнечное масло",
	"консервы":           "консервированные",
	"бобовые консервы":   "бобы консервированные",
}

var brandNames = strings.NewReplacer(
	"makfa", "makfa макфа", "global village", "global village глобал вилладж виладж",
	"fish house", "fish house фиш хаус", "pasteroni", "pasteroni пастерони",
	"barilla", "barilla барилла", "parmalat", "parmalat пармалат",
	"richard", "richard ричард", "greenfield", "greenfield гринфилд",
)

func words(value string) []string {
	value = strings.ToLower(value)
	runes := []rune(strings.ReplaceAll(value, "ё", "е"))
	var normalized strings.Builder
	for i, r := range runes {
		switch {
		case (r == 'х' || r == 'x') && i > 0 && i < len(runes)-1 &&
			unicode.IsDigit(runes[i-1]) && unicode.IsDigit(runes[i+1]):
			normalized.WriteByte(' ')
		case unicode.IsLetter(r), unicode.IsDigit(r):
			if i > 0 && ((unicode.IsLetter(r) && unicode.IsDigit(runes[i-1])) ||
				(unicode.IsDigit(r) && unicode.IsLetter(runes[i-1]))) {
				normalized.WriteByte(' ')
			}
			normalized.WriteRune(r)
		case (r == '.' || r == ',') && i > 0 && i < len(runes)-1 &&
			unicode.IsDigit(runes[i-1]) && unicode.IsDigit(runes[i+1]):
			normalized.WriteByte('.')
		default:
			normalized.WriteByte(' ')
		}
	}
	return strings.Fields(normalized.String())
}

type hit struct {
	item  Item
	score int
}

func score(needle string, choices []string) int {
	best := 0
	for _, choice := range choices {
		if choice == needle {
			return 4
		}
		if !unicode.IsDigit([]rune(needle)[0]) && strings.HasPrefix(choice, needle) {
			best = 2
		}
	}
	return best
}

func (s Snapshot) Search(query string) Results {
	tokens := words(query)
	matches := make([]hit, 0)
	for _, item := range s.Items {
		expanded := brandNames.Replace(strings.ToLower(item.Name))
		names := words(item.Name + " " + expanded + " " + item.Pack)
		category := words(item.Category + " " + aliases[strings.ToLower(item.Category)])
		rank := 0
		for _, token := range tokens {
			points := max(score(token, names)*2, score(token, category))
			if points == 0 {
				rank = -1
				break
			}
			rank += points
		}
		if rank >= 0 {
			matches = append(matches, hit{item, rank})
		}
	}
	slices.SortStableFunc(matches, func(a, b hit) int { return b.score - a.score })
	out := Results{AsOf: s.AsOf, Total: len(matches), Items: []Item{}}
	for _, result := range matches[:min(len(matches), 12)] {
		out.Items = append(out.Items, result.item)
	}
	return out
}
