package server

import (
	"encoding/base64"
	"encoding/json"
	"net/http"
	"strconv"
	"sync"
)

type product struct {
	SKU       string `json:"sku"`
	Title     string `json:"title"`
	PriceRial int64  `json:"price_rial"`
	Active    bool   `json:"active"`
}

type productStore struct {
	mu   sync.RWMutex
	list []product
}

func newProductStore() *productStore {
	return &productStore{list: []product{
		{SKU: "sku-1", Title: "Alpha", PriceRial: 250000, Active: true},
		{SKU: "sku-2", Title: "Beta", PriceRial: 990000, Active: false},
		{SKU: "sku-3", Title: "Gamma", PriceRial: 120000, Active: true},
	}}
}

type productsResp struct {
	Items      []product `json:"items"`
	NextCursor *string   `json:"next_cursor"`
}

func (s *Server) listProducts(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	limit := 25
	if l := q.Get("limit"); l != "" {
		if n, err := strconv.Atoi(l); err == nil && n > 0 && n <= 200 {
			limit = n
		}
	}
	offset := 0
	if cur := q.Get("cursor"); cur != "" {
		if dec, err := base64.RawURLEncoding.DecodeString(cur); err == nil {
			if n, err := strconv.Atoi(string(dec)); err == nil && n >= 0 {
				offset = n
			}
		}
	}

	s.products.mu.RLock()
	all := make([]product, len(s.products.list))
	copy(all, s.products.list)
	s.products.mu.RUnlock()

	var resp productsResp
	end := offset + limit
	if offset < len(all) {
		if end > len(all) {
			end = len(all)
		}
		resp.Items = all[offset:end]
		if end < len(all) {
			next := base64.RawURLEncoding.EncodeToString([]byte(strconv.Itoa(end)))
			resp.NextCursor = &next
		}
	} else {
		resp.Items = []product{}
	}
	writeJSON(w, http.StatusOK, resp)
}

// createProduct stores the posted values verbatim (mapping-only: no coercion
// beyond JSON decoding).
func (s *Server) createProduct(w http.ResponseWriter, r *http.Request) {
	var p product
	if err := json.NewDecoder(r.Body).Decode(&p); err != nil {
		writeErr(w, http.StatusBadRequest, "bad_request", "invalid body")
		return
	}
	if p.SKU == "" || p.Title == "" {
		writeErr(w, http.StatusBadRequest, "bad_request", "sku and title required")
		return
	}
	s.products.mu.Lock()
	s.products.list = append(s.products.list, p)
	s.products.mu.Unlock()
	writeJSON(w, http.StatusOK, p)
}

// updateProduct applies only the provided fields (partial update). Fields absent
// from the body are left unchanged; an explicit null clears via zero value.
func (s *Server) updateProduct(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	var patch map[string]json.RawMessage
	if err := json.NewDecoder(r.Body).Decode(&patch); err != nil {
		writeErr(w, http.StatusBadRequest, "bad_request", "invalid body")
		return
	}
	s.products.mu.Lock()
	defer s.products.mu.Unlock()
	for i := range s.products.list {
		if s.products.list[i].SKU != id {
			continue
		}
		if v, ok := patch["title"]; ok {
			_ = json.Unmarshal(v, &s.products.list[i].Title)
		}
		if v, ok := patch["price_rial"]; ok {
			_ = json.Unmarshal(v, &s.products.list[i].PriceRial)
		}
		if v, ok := patch["active"]; ok {
			_ = json.Unmarshal(v, &s.products.list[i].Active)
		}
		writeJSON(w, http.StatusOK, s.products.list[i])
		return
	}
	writeErr(w, http.StatusNotFound, "not_found", "product not found")
}
