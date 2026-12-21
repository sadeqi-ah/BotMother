package server

import (
	"encoding/json"
	"net/http"
	"sync"

	"github.com/sadeqi-ah/botmother/pkg/botsdk"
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
	offset, limit := botsdk.Page(r, 25, 200)

	s.products.mu.RLock()
	all := make([]product, len(s.products.list))
	copy(all, s.products.list)
	s.products.mu.RUnlock()

	var resp productsResp
	resp.Items, resp.NextCursor = botsdk.Slice(all, offset, limit)
	botsdk.WriteJSON(w, http.StatusOK, resp)
}

// createProduct stores the posted values verbatim (mapping-only: no coercion
// beyond JSON decoding).
func (s *Server) createProduct(w http.ResponseWriter, r *http.Request) {
	var p product
	if err := json.NewDecoder(r.Body).Decode(&p); err != nil {
		botsdk.WriteError(w, http.StatusBadRequest, "bad_request", "invalid body", false)
		return
	}
	if p.SKU == "" || p.Title == "" {
		botsdk.WriteError(w, http.StatusBadRequest, "bad_request", "sku and title required", false)
		return
	}
	s.products.mu.Lock()
	s.products.list = append(s.products.list, p)
	s.products.mu.Unlock()
	botsdk.WriteJSON(w, http.StatusOK, p)
}

// updateProduct applies only the provided fields (partial update). Fields absent
// from the body are left unchanged; an explicit null clears via zero value.
func (s *Server) updateProduct(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	var patch map[string]json.RawMessage
	if err := json.NewDecoder(r.Body).Decode(&patch); err != nil {
		botsdk.WriteError(w, http.StatusBadRequest, "bad_request", "invalid body", false)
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
		botsdk.WriteJSON(w, http.StatusOK, s.products.list[i])
		return
	}
	botsdk.WriteError(w, http.StatusNotFound, "not_found", "product not found", false)
}
