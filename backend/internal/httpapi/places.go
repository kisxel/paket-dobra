package httpapi

import (
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"x5grechka/internal/shift"
)

var geocoder = &http.Client{Timeout: 5 * time.Second}

type suggestion struct {
	Label   string       `json:"label"`
	Address string       `json:"address"`
	Point   *shift.Point `json:"point,omitempty"`
}

func findPlaces(w http.ResponseWriter, r *http.Request) {
	query := strings.TrimSpace(r.URL.Query().Get("q"))
	if n := utf8.RuneCountInString(query); n < 3 || n > 200 {
		report(w, failure{400, "Введите от 3 до 200 символов адреса"})
		return
	}

	params := url.Values{"q": {query}, "limit": {"10"}, "countrycode": {"RU"}}
	lat, latErr := strconv.ParseFloat(r.URL.Query().Get("lat"), 64)
	lng, lngErr := strconv.ParseFloat(r.URL.Query().Get("lng"), 64)
	if latErr == nil && lngErr == nil && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180 {
		params.Set("lat", strconv.FormatFloat(lat, 'f', 6, 64))
		params.Set("lon", strconv.FormatFloat(lng, 'f', 6, 64))
	}
	request, err := http.NewRequestWithContext(r.Context(), http.MethodGet, "https://photon.komoot.io/api/?"+params.Encode(), nil)
	if err != nil {
		report(w, failure{502, "Поиск адресов временно недоступен"})
		return
	}
	request.Header.Set("Accept", "application/json")
	request.Header.Set("User-Agent", "VolunteerAddressSearch/1.0")
	response, err := geocoder.Do(request)
	if err != nil {
		report(w, failure{502, "Поиск адресов временно недоступен"})
		return
	}
	defer response.Body.Close()

	var result struct {
		Features []struct {
			Geometry struct {
				Coordinates []float64 `json:"coordinates"`
			} `json:"geometry"`
			Properties struct {
				Type   string `json:"type"`
				Street string `json:"street"`
				Name   string `json:"name"`
				House  string `json:"housenumber"`
				City   string `json:"city"`
				State  string `json:"state"`
			} `json:"properties"`
		} `json:"features"`
	}
	if response.StatusCode != 200 || json.NewDecoder(io.LimitReader(response.Body, 1<<20)).Decode(&result) != nil {
		report(w, failure{502, "Поиск адресов временно недоступен"})
		return
	}
	items := []suggestion{}
	seen := map[string]bool{}
	for _, feature := range result.Features {
		p := feature.Properties
		street := p.Street
		if street == "" && p.Type == "street" {
			street = p.Name
		}
		if street == "" || (p.House == "" && p.Type != "street") {
			continue
		}
		address := street
		if p.House != "" {
			address += ", " + p.House
		}
		parts := []string{address}
		for _, place := range []string{p.City, p.State} {
			if place != "" && !strings.EqualFold(parts[len(parts)-1], place) {
				parts = append(parts, place)
			}
		}
		label := strings.Join(parts, ", ")
		if seen[label] {
			continue
		}
		seen[label] = true
		item := suggestion{Label: label, Address: label}
		coordinates := feature.Geometry.Coordinates
		if p.House != "" && len(coordinates) >= 2 {
			item.Point = &shift.Point{Lat: coordinates[1], Lng: coordinates[0]}
		}
		items = append(items, item)
		if len(items) == 7 {
			break
		}
	}
	respond(w, http.StatusOK, items)
}
