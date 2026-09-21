package server

import (
	"encoding/base64"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"
)

type job struct {
	ID        string  `json:"id"`
	Source    string  `json:"source"`
	Progress  float64 `json:"progress"`
	SizeBytes int64   `json:"size_bytes"`
	TookMs    int64   `json:"took_ms"`
	Status    string  `json:"status"`
	User      struct {
		TgID int64 `json:"tg_id"`
	} `json:"user"`
	CreatedAt time.Time `json:"created_at"`
}

type jobStore struct {
	mu   sync.RWMutex
	list []job
}

func newJobStore() *jobStore {
	s := &jobStore{}
	sources := []string{"youtube", "spotify", "instagram"}
	statuses := []string{"queued", "running", "done", "failed"}
	base := time.Now().Add(-2 * time.Hour)
	for i := 0; i < 57; i++ {
		var j job
		j.ID = "job_" + strconv.Itoa(1000+i)
		j.Source = sources[i%len(sources)]
		j.Status = statuses[i%len(statuses)]
		j.Progress = float64((i * 7) % 101)
		j.SizeBytes = int64((i + 1) * 1_500_000)
		j.TookMs = int64((i + 1) * 1234)
		j.User.TgID = int64(10_000_000 + i)
		j.CreatedAt = base.Add(time.Duration(i) * time.Minute)
		s.list = append(s.list, j)
	}
	return s
}

type jobsResp struct {
	Data struct {
		Items []job `json:"items"`
	} `json:"data"`
	NextCursor *string `json:"next_cursor"`
}

// listJobs implements cursor pagination + the status and q filters. The cursor
// is an opaque base64 offset (opaque to the panel; echoed verbatim).
func (s *Server) listJobs(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	limit := 50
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

	statusFilter := q.Get("status")
	search := strings.ToLower(q.Get("q"))

	s.jobs.mu.RLock()
	all := make([]job, len(s.jobs.list))
	copy(all, s.jobs.list)
	s.jobs.mu.RUnlock()

	filtered := all[:0:0]
	for _, j := range all {
		if statusFilter != "" && j.Status != statusFilter {
			continue
		}
		if search != "" && !strings.Contains(strings.ToLower(j.ID), search) &&
			!strings.Contains(strings.ToLower(j.Source), search) {
			continue
		}
		filtered = append(filtered, j)
	}

	var resp jobsResp
	end := offset + limit
	if offset < len(filtered) {
		if end > len(filtered) {
			end = len(filtered)
		}
		resp.Data.Items = filtered[offset:end]
		if end < len(filtered) {
			next := base64.RawURLEncoding.EncodeToString([]byte(strconv.Itoa(end)))
			resp.NextCursor = &next
		}
	} else {
		resp.Data.Items = []job{}
	}
	writeJSON(w, http.StatusOK, resp)
}

func (s *Server) getJob(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	s.jobs.mu.RLock()
	defer s.jobs.mu.RUnlock()
	for _, j := range s.jobs.list {
		if j.ID == id {
			writeJSON(w, http.StatusOK, j)
			return
		}
	}
	writeErr(w, http.StatusNotFound, "not_found", "job not found")
}

func (s *Server) retryJob(w http.ResponseWriter, r *http.Request) {
	s.mutateJob(w, r.PathValue("id"), "queued")
}

func (s *Server) cancelJob(w http.ResponseWriter, r *http.Request) {
	s.mutateJob(w, r.PathValue("id"), "failed")
}

func (s *Server) mutateJob(w http.ResponseWriter, id, status string) {
	s.jobs.mu.Lock()
	defer s.jobs.mu.Unlock()
	for i := range s.jobs.list {
		if s.jobs.list[i].ID == id {
			s.jobs.list[i].Status = status
			writeJSON(w, http.StatusOK, s.jobs.list[i])
			return
		}
	}
	writeErr(w, http.StatusNotFound, "not_found", "job not found")
}
