package server

import (
	"context"
	"fmt"
	"time"

	"github.com/sadeqi-ah/botmother/pkg/botsdk"
)

// emitEvents posts one job.completed event every EmitEvery.
func (s *Server) emitEvents(ctx context.Context) {
	t := time.NewTicker(s.cfg.EmitEvery)
	defer t.Stop()
	seq := 0
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
			seq++
			res, err := s.bot.Emit(ctx, botsdk.Event{
				Type:           "job.completed",
				IdempotencyKey: fmt.Sprintf("telegram:%s:%d", s.cfg.BotID, seq),
				TelegramUserID: 12345678,
				CorrelationID:  fmt.Sprintf("upd_%d_%s", seq, s.cfg.BotID),
				Payload: botsdk.Payload{
					Title:  fmt.Sprintf("Job %d finished", seq),
					Fields: map[string]any{"source": "youtube", "size_bytes": 91234567},
				},
			})
			if err != nil {
				s.cfg.Logger.Warn("emit events failed", "err", err)
			} else {
				s.cfg.Logger.Info("emitted events", "seq", seq, "accepted", res.Accepted, "duplicates", res.Duplicates)
			}
		}
	}
}

// fakeNodes is the static two-worker fleet the fakebot reports.
func fakeNodes() []botsdk.Node {
	return []botsdk.Node{
		{NodeID: "eu-1", Role: "worker", Region: "de-fra", ActiveJobs: 2, Capacity: 8},
		{NodeID: "eu-2", Role: "worker", Region: "de-fra", ActiveJobs: 3, Capacity: 8},
	}
}
