package botsdk

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"strconv"
	"strings"
	"time"
)

// ErrNotFound makes a ChatStore method answer 404.
var ErrNotFound = errors.New("not found")

// ErrRefused, wrapped with a reason, makes a ChatStore method answer 400.
var ErrRefused = errors.New("refused")

// Conversation is one person's private chat with the bot (docs/07).
type Conversation struct {
	ID       string    `json:"id"` // the Telegram user id
	Name     string    `json:"name"`
	Username string    `json:"username,omitempty"`
	Unread   int       `json:"unread"`
	Last     *ChatLast `json:"last"`
}

// ChatLast previews a conversation's latest message.
type ChatLast struct {
	From string    `json:"from"`
	Kind string    `json:"kind"`
	Text string    `json:"text"`
	At   time.Time `json:"at"`
}

// ChatMessage is one message. From is "user", "bot" or "operator".
type ChatMessage struct {
	ID      string     `json:"id"`
	From    string     `json:"from"`
	Kind    string     `json:"kind"`
	Text    string     `json:"text,omitempty"`
	At      time.Time  `json:"at"`
	Edited  bool       `json:"edited,omitempty"`
	Status  string     `json:"status,omitempty"` // "pending", "failed", or empty once sent
	Error   string     `json:"error,omitempty"`
	ReplyTo *ChatQuote `json:"reply_to,omitempty"`
	File    *ChatFile  `json:"file,omitempty"`
}

// ChatQuote is the message another one replies to.
type ChatQuote struct {
	ID   string `json:"id"`
	From string `json:"from"`
	Kind string `json:"kind"`
	Text string `json:"text"`
}

// ChatFile describes an attachment. Leave ID empty when it cannot be
// downloaded (Telegram serves a bot at most 20 MB).
type ChatFile struct {
	ID       string `json:"id,omitempty"`
	Name     string `json:"name,omitempty"`
	Mime     string `json:"mime,omitempty"`
	Size     int64  `json:"size,omitempty"`
	Duration int    `json:"duration,omitempty"` // seconds
}

// ChatQuery filters the conversation list.
type ChatQuery struct {
	Search     string
	UnreadOnly bool
	Limit      int
	Cursor     string
}

// ChatStore is what a bot implements to get the panel's chat page. Cursors are
// opaque to the panel; return "" on the last page.
type ChatStore interface {
	// Conversations returns a page, latest activity first, and how many
	// conversations have unread messages in all.
	Conversations(ctx context.Context, q ChatQuery) (items []Conversation, next string, unread int, err error)
	Conversation(ctx context.Context, id string) (Conversation, error)
	// Messages returns a page, newest first.
	Messages(ctx context.Context, id string, limit int, cursor string) (items []ChatMessage, next string, err error)
	Send(ctx context.Context, id, text, replyTo string) (ChatMessage, error)
	MarkRead(ctx context.Context, id, upTo string) error
	// DeleteMessages and DeleteConversation remove the bot's own copy.
	DeleteMessages(ctx context.Context, id string, messageIDs []string) error
	DeleteConversation(ctx context.Context, id string) error
	// File opens an attachment. Never put a Telegram file URL in an error: it
	// contains the bot token.
	File(ctx context.Context, fileID string) (contentType string, body io.ReadCloser, err error)
}

// HandleChat serves the chat endpoints under path, which is the "chat.path" of
// the schema document.
func (b *Bot) HandleChat(path string, store ChatStore) {
	conv := path + "/conversations"
	b.HandleFunc("GET "+conv, func(w http.ResponseWriter, r *http.Request) {
		q := r.URL.Query()
		items, next, unread, err := store.Conversations(r.Context(), ChatQuery{
			Search: q.Get("q"), UnreadOnly: q.Get("unread") == "1", Limit: chatLimit(r), Cursor: q.Get("cursor"),
		})
		if items == nil {
			items = []Conversation{}
		}
		chatReply(w, map[string]any{"items": items, "next_cursor": cursorOrNil(next), "unread": unread}, err)
	})
	b.HandleFunc("GET "+conv+"/{id}", func(w http.ResponseWriter, r *http.Request) {
		c, err := store.Conversation(r.Context(), r.PathValue("id"))
		chatReply(w, c, err)
	})
	b.HandleFunc("GET "+conv+"/{id}/messages", func(w http.ResponseWriter, r *http.Request) {
		items, next, err := store.Messages(r.Context(), r.PathValue("id"), chatLimit(r), r.URL.Query().Get("cursor"))
		if items == nil {
			items = []ChatMessage{}
		}
		chatReply(w, map[string]any{"items": items, "next_cursor": cursorOrNil(next)}, err)
	})
	b.HandleWriteFunc("POST "+conv+"/{id}/messages", func(w http.ResponseWriter, r *http.Request) {
		var in struct {
			Text    string `json:"text"`
			ReplyTo string `json:"reply_to"`
		}
		if json.NewDecoder(r.Body).Decode(&in) != nil || strings.TrimSpace(in.Text) == "" {
			WriteError(w, http.StatusBadRequest, "bad_request", "text is required", false)
			return
		}
		m, err := store.Send(r.Context(), r.PathValue("id"), in.Text, in.ReplyTo)
		chatReply(w, map[string]any{"message": m}, err)
	})
	b.HandleWriteFunc("POST "+conv+"/{id}/read", func(w http.ResponseWriter, r *http.Request) {
		var in struct {
			UpTo string `json:"up_to"`
		}
		if json.NewDecoder(r.Body).Decode(&in) != nil || in.UpTo == "" {
			WriteError(w, http.StatusBadRequest, "bad_request", "up_to is required", false)
			return
		}
		chatReply(w, struct{}{}, store.MarkRead(r.Context(), r.PathValue("id"), in.UpTo))
	})
	b.HandleWriteFunc("POST "+conv+"/{id}/messages/delete", func(w http.ResponseWriter, r *http.Request) {
		var in struct {
			IDs []string `json:"ids"`
		}
		if json.NewDecoder(r.Body).Decode(&in) != nil || len(in.IDs) == 0 {
			WriteError(w, http.StatusBadRequest, "bad_request", "ids must not be empty", false)
			return
		}
		chatReply(w, struct{}{}, store.DeleteMessages(r.Context(), r.PathValue("id"), in.IDs))
	})
	b.HandleWriteFunc("POST "+conv+"/{id}/delete", func(w http.ResponseWriter, r *http.Request) {
		chatReply(w, struct{}{}, store.DeleteConversation(r.Context(), r.PathValue("id")))
	})
	b.HandleFunc("GET "+path+"/files/{id}", func(w http.ResponseWriter, r *http.Request) {
		contentType, body, err := store.File(r.Context(), r.PathValue("id"))
		if err != nil {
			chatReply(w, nil, err)
			return
		}
		defer body.Close()
		w.Header().Set("Content-Type", contentType)
		if _, err := io.Copy(w, body); err != nil {
			panic(http.ErrAbortHandler) // never pass a partial file off as whole
		}
	})
}

func chatLimit(r *http.Request) int {
	_, limit := Page(r, 50, 200)
	return limit
}

func cursorOrNil(c string) *string {
	if c == "" {
		return nil
	}
	return &c
}

func chatReply(w http.ResponseWriter, v any, err error) {
	switch {
	case err == nil:
		WriteJSON(w, http.StatusOK, v)
	case errors.Is(err, ErrNotFound):
		WriteError(w, http.StatusNotFound, "not_found", "not found", false)
	case errors.Is(err, ErrRefused):
		WriteError(w, http.StatusBadRequest, "bad_request", err.Error(), false)
	default:
		slog.Error("chat request failed", "err", err)
		WriteError(w, http.StatusInternalServerError, "internal", "chat request failed", true)
	}
}

// ChatCursor and ParseChatCursor are a cursor for stores that page by offset.
func ChatCursor(offset, total int) string {
	if offset >= total {
		return ""
	}
	return strconv.Itoa(offset)
}

// ParseChatCursor reads a cursor made by ChatCursor; garbage starts over.
func ParseChatCursor(c string) int {
	n, err := strconv.Atoi(c)
	if err != nil || n < 0 {
		return 0
	}
	return n
}
