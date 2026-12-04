package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/url"
	"strconv"
	"time"
	"unicode/utf8"

	"x5grechka/internal/catalog"
	"x5grechka/internal/shift"
)

type api struct {
	store shiftStore
}

type shiftStore interface {
	Ping(context.Context) error
	Catalog(context.Context) (catalog.Snapshot, error)
	Get(context.Context, string) (shift.State, error)
	Update(context.Context, string, int, func(*shift.State) error) (shift.State, error)
}

type failure struct {
	status  int
	message string
}

func (e failure) Error() string { return e.message }

func Register(router *http.ServeMux, shelf shiftStore) {
	a := api{store: shelf}
	const path = "/api/v1/shifts/{scope}"
	router.HandleFunc("GET /api/v1/address-suggestions", findPlaces)
	router.HandleFunc("GET /api/v1/product-suggestions", func(w http.ResponseWriter, r *http.Request) {
		query := r.URL.Query().Get("q")
		if utf8.RuneCountInString(query) > 100 {
			report(w, failure{400, "Введите до 100 символов для поиска"})
			return
		}
		items, err := shelf.Catalog(r.Context())
		if err != nil {
			report(w, err)
			return
		}
		respond(w, http.StatusOK, items.Search(query))
	})
	router.HandleFunc("GET /healthz", func(w http.ResponseWriter, r *http.Request) {
		ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
		defer cancel()
		if err := shelf.Ping(ctx); err != nil {
			report(w, failure{503, "PostgreSQL недоступна"})
			return
		}
		respond(w, http.StatusOK, map[string]string{"status": "ok"})
	})
	router.HandleFunc("GET "+path, a.read)
	router.HandleFunc("PUT "+path+"/draft", a.draft)
	router.HandleFunc("POST "+path+"/plan", a.plan)
	router.HandleFunc("DELETE "+path+"/plan", a.removePlan)
	router.HandleFunc("PATCH "+path+"/packages/{packageId}", a.pack)
	router.HandleFunc("PUT "+path+"/packages/{packageId}/contents", a.packageContents)
	router.HandleFunc("PUT "+path+"/disputes/{disputeId}", a.resolveDispute)
	router.HandleFunc("POST "+path+"/plan/moves", a.moveProduct)
	router.HandleFunc("POST "+path+"/routes", a.route)
	router.HandleFunc("GET "+path+"/courier/{key}", a.courierRead)
	router.HandleFunc("POST "+path+"/reset", a.reset)
	router.HandleFunc("POST "+path+"/next", a.next)
}

func respond(w http.ResponseWriter, status int, value any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	if err := json.NewEncoder(w).Encode(value); err != nil {
		log.Printf("response: %v", err)
	}
}

func report(w http.ResponseWriter, err error) {
	var apiErr failure
	switch {
	case errors.As(err, &apiErr):
	case errors.Is(err, shift.ErrNotFound):
		apiErr = failure{404, "Смена не найдена"}
	case errors.Is(err, shift.ErrConflict):
		apiErr = failure{412, "Смена изменилась. Обновите страницу и повторите действие"}
	default:
		log.Printf("API: %v", err)
		apiErr = failure{500, "Не удалось выполнить операцию"}
	}
	respond(w, apiErr.status, map[string]string{"message": apiErr.message})
}

func writeState(w http.ResponseWriter, version int, value any) {
	w.Header().Set("ETag", fmt.Sprintf("\"%d\"", version))
	respond(w, http.StatusOK, value)
}

func writeShift(w http.ResponseWriter, state shift.State) {
	state.CourierSheets = nil
	writeState(w, state.Version, state)
}

func readBody(w http.ResponseWriter, r *http.Request, dest any) bool {
	decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<20))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(dest); err != nil || decoder.Decode(new(any)) != io.EOF {
		report(w, failure{400, "Проверьте поля и формат JSON"})
		return false
	}
	return true
}

func requestVersion(r *http.Request) (int, error) {
	if value := r.Header.Get("Origin"); value != "" {
		origin, err := url.Parse(value)
		if err != nil || origin.Host != r.Host {
			return 0, failure{403, "Этот сайт не может менять данные смены"}
		}
	}
	header := r.Header.Get("If-Match")
	if header == "" {
		return 0, failure{428, "Укажите версию смены из ответа GET в заголовке If-Match"}
	}
	if len(header) < 3 || header[0] != '"' || header[len(header)-1] != '"' {
		return 0, failure{400, "Версия в If-Match должна быть в двойных кавычках"}
	}
	version, err := strconv.Atoi(header[1 : len(header)-1])
	if err != nil || version < 1 {
		return 0, failure{400, "Некорректная версия смены"}
	}
	return version, nil
}

func domainError(err error) error {
	if err == nil {
		return nil
	}
	return failure{409, err.Error()}
}

func (a api) update(w http.ResponseWriter, r *http.Request, apply func(*shift.State) error) {
	version, err := requestVersion(r)
	if err != nil {
		report(w, err)
		return
	}
	state, err := a.store.Update(r.Context(), r.PathValue("scope"), version, apply)
	if err != nil {
		report(w, err)
		return
	}
	writeShift(w, state)
}

func (a api) read(w http.ResponseWriter, r *http.Request) {
	state, err := a.store.Get(r.Context(), r.PathValue("scope"))
	if err != nil {
		report(w, err)
		return
	}
	writeShift(w, state)
}

func (a api) draft(w http.ResponseWriter, r *http.Request) {
	var draft shift.Draft
	if !readBody(w, r, &draft) {
		return
	}
	items, err := a.store.Catalog(r.Context())
	if err != nil {
		report(w, err)
		return
	}
	if err := shift.ValidateDraft(&draft, items); err != nil {
		report(w, failure{422, err.Error()})
		return
	}
	a.update(w, r, func(s *shift.State) error {
		if len(s.Packages) != 0 {
			return failure{409, "Снимите план фасовки, чтобы изменить остатки или семьи"}
		}
		s.Draft = draft
		return nil
	})
}

func (a api) plan(w http.ResponseWriter, r *http.Request) {
	a.update(w, r, func(s *shift.State) error { return domainError(s.MakePlan()) })
}

func (a api) removePlan(w http.ResponseWriter, r *http.Request) {
	a.update(w, r, func(s *shift.State) error { return domainError(s.RemovePlan()) })
}

func (a api) pack(w http.ResponseWriter, r *http.Request) {
	var command struct {
		Status string `json:"status"`
	}
	if !readBody(w, r, &command) {
		return
	}
	if command.Status != shift.Planned && command.Status != shift.Approved && command.Status != shift.Packed {
		report(w, failure{422, "Допустимые статусы фасовки: planned, approved и packed"})
		return
	}
	a.update(w, r, func(s *shift.State) error {
		pack := s.FindPackage(r.PathValue("packageId"))
		if pack == nil {
			return failure{404, "Пакет не найден"}
		}
		return domainError(s.ChangePackingStatus(pack, command.Status))
	})
}

func (a api) packageContents(w http.ResponseWriter, r *http.Request) {
	var command struct {
		Lines []shift.Line `json:"lines"`
	}
	if !readBody(w, r, &command) {
		return
	}
	if command.Lines == nil {
		report(w, failure{422, "Передайте состав пакета списком"})
		return
	}
	a.update(w, r, func(s *shift.State) error {
		pack := s.FindPackage(r.PathValue("packageId"))
		if pack == nil {
			return failure{404, "Пакет не найден"}
		}
		return domainError(s.EditPackage(pack, command.Lines))
	})
}

func (a api) resolveDispute(w http.ResponseWriter, r *http.Request) {
	var command struct {
		Allocations     []shift.Allocation `json:"allocations"`
		AcceptShortage  bool               `json:"acceptShortage"`
		PackageComments map[string]string  `json:"packageComments"`
	}
	if !readBody(w, r, &command) {
		return
	}
	if command.Allocations == nil {
		report(w, failure{422, "Передайте решение списком"})
		return
	}
	a.update(w, r, func(s *shift.State) error {
		return domainError(s.ResolveDispute(r.PathValue("disputeId"), command.Allocations, command.AcceptShortage, command.PackageComments))
	})
}

func (a api) moveProduct(w http.ResponseWriter, r *http.Request) {
	var command shift.ProductMove
	if !readBody(w, r, &command) {
		return
	}
	a.update(w, r, func(s *shift.State) error {
		return domainError(s.MoveProduct(command))
	})
}

func (a api) route(w http.ResponseWriter, r *http.Request) {
	var command struct {
		Volunteer  string   `json:"volunteer"`
		PackageIDs []string `json:"packageIds"`
	}
	if !readBody(w, r, &command) {
		return
	}
	a.update(w, r, func(s *shift.State) error {
		return domainError(s.HandOff(command.Volunteer, command.PackageIDs))
	})
}

func (a api) courierRead(w http.ResponseWriter, r *http.Request) {
	state, err := a.store.Get(r.Context(), r.PathValue("scope"))
	if err != nil {
		report(w, err)
		return
	}
	sheet, found := state.FindCourierSheet(r.PathValue("key"))
	if !found {
		report(w, failure{404, "Маршрут по этой ссылке не найден"})
		return
	}
	writeState(w, state.Version, struct {
		Version int `json:"version"`
		shift.CourierSheet
	}{state.Version, sheet})
}

func (a api) reset(w http.ResponseWriter, r *http.Request) {
	if r.PathValue("scope") != "demo" {
		report(w, failure{404, "Сброс доступен в учебной смене"})
		return
	}
	items, err := a.store.Catalog(r.Context())
	if err != nil {
		report(w, err)
		return
	}
	demo, err := shift.Demo(items)
	if err != nil {
		report(w, err)
		return
	}
	a.update(w, r, func(s *shift.State) error {
		*s = demo
		return nil
	})
}

func (a api) next(w http.ResponseWriter, r *http.Request) {
	if r.PathValue("scope") != "work" {
		report(w, failure{404, "Создание следующей смены доступно в рабочей смене"})
		return
	}
	a.update(w, r, func(s *shift.State) error { return domainError(s.Next()) })
}
