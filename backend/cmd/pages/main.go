//go:build js && wasm

package main

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"syscall/js"

	"x5grechka/internal/catalog"
	"x5grechka/internal/httpapi"
	"x5grechka/internal/shift"
)

type browserStore struct {
	state shift.State
	dirty bool
}

func (*browserStore) Ping(context.Context) error { return nil }

func (*browserStore) Catalog(context.Context) (catalog.Snapshot, error) {
	return catalog.Bundled(), nil
}

func (s *browserStore) Get(_ context.Context, scope string) (shift.State, error) {
	if scope != "demo" {
		return shift.State{}, shift.ErrNotFound
	}
	return s.state, nil
}

func (s *browserStore) Update(_ context.Context, scope string, version int, apply func(*shift.State) error) (shift.State, error) {
	if scope != "demo" {
		return shift.State{}, shift.ErrNotFound
	}
	if s.state.Version != version {
		return shift.State{}, shift.ErrConflict
	}
	if err := apply(&s.state); err != nil {
		return shift.State{}, err
	}
	s.state.Version++
	s.dirty = true
	return s.state, nil
}

func addressSuggestions(w http.ResponseWriter, r *http.Request, draft shift.Draft) {
	type suggestion struct {
		Label   string       `json:"label"`
		Address string       `json:"address"`
		Point   *shift.Point `json:"point,omitempty"`
	}
	items := []suggestion{}
	places := []shift.Location{draft.Warehouse}
	for _, family := range draft.Families {
		places = append(places, family.Place)
	}
	query := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("q")))
	seen := map[string]bool{}
	for _, place := range places {
		if query == "" || !strings.Contains(strings.ToLower(place.Address), query) || seen[place.Address] {
			continue
		}
		seen[place.Address] = true
		items = append(items, suggestion{place.Address, place.Address, place.Point})
		if len(items) == 7 {
			break
		}
	}
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(items)
}

func main() {
	shelf := &browserStore{}
	router := http.NewServeMux()
	httpapi.Register(router, shelf)
	handle := js.FuncOf(func(_ js.Value, args []js.Value) any {
		shelf.state, shelf.dirty = shift.State{}, false
		saved := args[4].String()
		if saved == "" || json.Unmarshal([]byte(saved), &shelf.state) != nil || shelf.state.Version < 1 {
			var err error
			shelf.state, err = shift.Demo(catalog.Bundled())
			if err != nil {
				return map[string]any{"status": 500, "body": `{"message":"Не удалось создать учебную смену"}`}
			}
			shelf.dirty = true
		}
		request := httptest.NewRequest(args[0].String(), args[1].String(), strings.NewReader(args[3].String()))
		if version := args[2].String(); version != "" {
			request.Header.Set("If-Match", version)
		}
		response := httptest.NewRecorder()
		if request.URL.Path == "/api/v1/address-suggestions" {
			addressSuggestions(response, request, shelf.state.Draft)
		} else {
			router.ServeHTTP(response, request)
		}
		result := map[string]any{"status": response.Code, "body": response.Body.String()}
		if shelf.dirty && response.Code < 400 {
			updated, err := json.Marshal(shelf.state)
			if err == nil {
				result["state"] = string(updated)
			}
		}
		return result
	})
	js.Global().Set("paketDobraDemoRequest", handle)
	select {}
}
