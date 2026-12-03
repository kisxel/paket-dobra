package catalog

import (
	"net/url"
	"strings"
	"testing"
	"unicode/utf8"
)

func TestSnapshotItems(t *testing.T) {
	if len(snapshot.Items) < 100 {
		t.Fatal("expected at least 100 catalog items")
	}
	ids := make(map[string]bool)
	sources := make(map[string]bool)
	for _, item := range snapshot.Items {
		source, err := url.Parse(item.Source)
		if err != nil || source.Scheme != "https" || source.Host != "5ka.ru" || !strings.HasPrefix(source.Path, "/product/") {
			t.Errorf("invalid product source for %q: %s", item.ID, item.Source)
		}
		if item.ID == "" || ids[item.ID] || sources[item.Source] {
			t.Errorf("empty or duplicated product identity: %q, %q", item.ID, item.Source)
		}
		if item.Name == "" || utf8.RuneCountInString(item.Name) > 100 || item.Pack == "" || item.Unit == "" || item.Category == "" {
			t.Errorf("invalid catalog item: %+v", item)
		}
		if item.Image != "/catalog/"+item.ID+".webp" {
			t.Errorf("missing photo for %q: %q", item.ID, item.Image)
		}
		ids[item.ID], sources[item.Source] = true, true
	}
}

func TestSearch(t *testing.T) {
	for _, tt := range []struct {
		query string
		name  string
		pack  string
	}{
		{"450г УВЕЛКА гречка", "Крупа Увелка гречневая ядрица", "450 г"},
		{"макарошки макфа гнезда", "Макароны Makfa гнёзда", "450 г"},
		{"рис глобал 450 г", "Рис Global Village шлифованный", "450 г"},
		{"слобода 1.8л масло", "Масло подсолнечное Слобода рафинированное", "1,8 л"},
		{"чай ричард 25x2г", "Чай Richard Lord Grey черный бергамот-лимон", "25 × 2 г"},
		{"рис 4500 г", "", ""},
	} {
		t.Run(tt.query, func(t *testing.T) {
			items := snapshot.Search(tt.query).Items
			if tt.name == "" {
				if len(items) != 0 {
					t.Fatalf("unexpected match: %+v", items[0])
				}
				return
			}
			if len(items) == 0 || items[0].Name != tt.name || items[0].Pack != tt.pack {
				t.Fatalf("unexpected matches: %+v", items)
			}
		})
	}
}
