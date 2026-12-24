package admin

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"mime"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"unicode/utf8"

	"github.com/sadeqi-ah/botmother/panel/internal/httpx"
	"github.com/sadeqi-ah/botmother/panel/internal/store/sqlc"
)

// The chat page: a fixed set of endpoints a bot serves under its declared
// chat.path (docs/07, DECISIONS L52). The panel stores and caches no message.
// Every handler, reads included, is owner/operator only.

const (
	maxChatText   = 4096     // characters; Telegram's own limit
	maxChatDelete = 200      // messages one request may delete
	maxChatFile   = 64 << 20 // bytes streamed for one file
)

var chatIDPattern = regexp.MustCompile(`^[A-Za-z0-9_-]{1,64}$`)

// inlineChatTypes are the media types passed on as they are. Everything else,
// SVG and HTML above all, is sent as plain bytes.
var inlineChatTypes = map[string]bool{
	"image/jpeg": true, "image/png": true, "image/webp": true, "image/gif": true,
	"video/mp4": true, "video/webm": true, "video/quicktime": true,
	"audio/mpeg": true, "audio/mp4": true, "audio/ogg": true, "audio/aac": true,
	"audio/wav": true, "audio/x-wav": true, "audio/flac": true, "application/pdf": true,
}

type chatCall struct {
	bot  sqlc.Bot
	id   httpx.Identity
	base string // chat.path, plus /conversations/{peer} on a conversation route
	peer string
}

// openChat checks the session, the role and the declaration, and the peer id
// when the route has one. ok=false means a response was already written.
func (h *LifecycleHandler) openChat(w http.ResponseWriter, r *http.Request, withPeer bool) (chatCall, bool) {
	id, ok := httpx.IdentityFrom(r.Context())
	if !ok {
		httpx.WriteError(w, http.StatusUnauthorized, "unauthorized", "no session", false)
		return chatCall{}, false
	}
	bot, doc, ok := h.loadActiveDoc(w, r, id)
	if !ok {
		return chatCall{}, false
	}
	if doc.Chat == nil {
		httpx.WriteError(w, http.StatusNotFound, "not_found", "chat not declared in active schema", false)
		return chatCall{}, false
	}
	c := chatCall{bot: bot, id: id, base: doc.Chat.Path}
	if withPeer {
		c.peer = r.PathValue("peer_id")
		if !chatIDPattern.MatchString(c.peer) {
			httpx.WriteError(w, http.StatusBadRequest, "bad_request", "invalid conversation id", false)
			return chatCall{}, false
		}
		c.base += "/conversations/" + c.peer
	}
	return c, true
}

// chatRead forwards a read with its allowed query parameters. It never touches
// the cache: a chat has to be live, and messages must not be copied.
func (h *LifecycleHandler) chatRead(w http.ResponseWriter, r *http.Request, c chatCall, path string, allowed ...string) {
	out := url.Values{}
	for k, vals := range r.URL.Query() {
		known := false
		for _, a := range allowed {
			known = known || a == k
		}
		if !known || len(vals) != 1 {
			httpx.WriteError(w, http.StatusBadRequest, "bad_request", "unexpected query parameter: "+k, false)
			return
		}
		if k == "limit" {
			if n, err := strconv.Atoi(vals[0]); err != nil || n < 1 || n > maxPageSize {
				httpx.WriteError(w, http.StatusBadRequest, "bad_request", fmt.Sprintf("limit must be 1..%d", maxPageSize), false)
				return
			}
		}
		if vals[0] != "" {
			out.Set(k, vals[0])
		}
	}
	if len(out) > 0 {
		path += "?" + out.Encode()
	}
	secret, err := h.decryptSecret(c.bot)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "cannot open bot secret", false)
		return
	}
	resp, err := h.NewClient(c.bot.BaseUrl, c.bot.ID.String(), secret).FetchResource(r.Context(), path)
	if err != nil {
		httpx.WriteError(w, http.StatusBadGateway, "bot_unreachable", "could not reach bot: "+err.Error(), true)
		return
	}
	if resp.Status == http.StatusNotFound {
		httpx.WriteError(w, http.StatusNotFound, "not_found", botErrorMessage(resp.Status, resp.Body), false)
		return
	}
	if resp.Status != http.StatusOK {
		httpx.WriteError(w, http.StatusBadGateway, "bot_error", botErrorMessage(resp.Status, resp.Body), false)
		return
	}
	if !json.Valid(resp.Body) {
		httpx.WriteError(w, http.StatusBadGateway, "invalid_json", "bot returned invalid JSON", false)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	_, _ = w.Write(resp.Body)
}

// ChatConversations handles GET /admin/bots/{id}/chat/conversations.
func (h *LifecycleHandler) ChatConversations(w http.ResponseWriter, r *http.Request) {
	if c, ok := h.openChat(w, r, false); ok {
		h.chatRead(w, r, c, c.base+"/conversations", "limit", "cursor", "q", "unread")
	}
}

// ChatConversation handles GET .../chat/conversations/{peer_id}.
func (h *LifecycleHandler) ChatConversation(w http.ResponseWriter, r *http.Request) {
	if c, ok := h.openChat(w, r, true); ok {
		h.chatRead(w, r, c, c.base)
	}
}

// ChatMessages handles GET .../chat/conversations/{peer_id}/messages.
func (h *LifecycleHandler) ChatMessages(w http.ResponseWriter, r *http.Request) {
	if c, ok := h.openChat(w, r, true); ok {
		h.chatRead(w, r, c, c.base+"/messages", "limit", "cursor")
	}
}

// chatWrite reads the body into in, which rejects unknown fields, runs check,
// and forwards the body as it came. record is what the audit log keeps; the
// text of a message is never part of it. A nil record leaves no audit row.
func (h *LifecycleHandler) chatWrite(w http.ResponseWriter, r *http.Request, verb, suffix string, in any, check func() string, record func() any) {
	c, ok := h.openChat(w, r, true)
	if !ok {
		return
	}
	body, ok := readWriteBody(w, r, true)
	if !ok {
		return
	}
	dec := json.NewDecoder(bytes.NewReader(body))
	dec.DisallowUnknownFields()
	msg := ""
	if err := dec.Decode(in); err != nil {
		msg = "invalid request body"
	} else {
		msg = check()
	}
	if msg != "" {
		httpx.WriteError(w, http.StatusBadRequest, "bad_request", msg, false)
		return
	}
	key, ok := writeIdemKey(w, r)
	if !ok {
		return
	}
	status, ok := h.forwardWrite(w, r, c.bot, http.MethodPost, c.base+suffix, body, key)
	if record != nil {
		h.audit(r.Context(), c.id.TenantID, c.bot.ID, c.id.UserID, "action.execute", "chat/"+verb+"/"+c.peer,
			record(), writeResult(status, ok, key))
	}
}

// ChatSend handles POST .../chat/conversations/{peer_id}/messages.
func (h *LifecycleHandler) ChatSend(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Text    string `json:"text"`
		ReplyTo string `json:"reply_to"`
	}
	h.chatWrite(w, r, "send", "/messages", &in, func() string {
		if strings.TrimSpace(in.Text) == "" || utf8.RuneCountInString(in.Text) > maxChatText {
			return fmt.Sprintf("text must be 1..%d characters", maxChatText)
		}
		if in.ReplyTo != "" && !chatIDPattern.MatchString(in.ReplyTo) {
			return "invalid reply_to"
		}
		return ""
	}, func() any {
		return map[string]any{"reply_to": in.ReplyTo, "characters": utf8.RuneCountInString(in.Text)}
	})
}

// ChatRead handles POST .../chat/conversations/{peer_id}/read.
func (h *LifecycleHandler) ChatRead(w http.ResponseWriter, r *http.Request) {
	var in struct {
		UpTo string `json:"up_to"`
	}
	h.chatWrite(w, r, "read", "/read", &in, func() string {
		if !chatIDPattern.MatchString(in.UpTo) {
			return "up_to must be a message id"
		}
		return ""
	}, nil)
}

// ChatDeleteMessages handles POST .../chat/conversations/{peer_id}/messages/delete.
func (h *LifecycleHandler) ChatDeleteMessages(w http.ResponseWriter, r *http.Request) {
	var in struct {
		IDs []string `json:"ids"`
	}
	h.chatWrite(w, r, "delete_messages", "/messages/delete", &in, func() string {
		// An empty list must never reach a bot that could read it as "all".
		if len(in.IDs) == 0 || len(in.IDs) > maxChatDelete {
			return fmt.Sprintf("ids must list 1..%d messages", maxChatDelete)
		}
		for _, id := range in.IDs {
			if !chatIDPattern.MatchString(id) {
				return "invalid message id"
			}
		}
		return ""
	}, func() any { return in })
}

// ChatDeleteConversation handles POST .../chat/conversations/{peer_id}/delete.
func (h *LifecycleHandler) ChatDeleteConversation(w http.ResponseWriter, r *http.Request) {
	var in struct{}
	h.chatWrite(w, r, "delete_conversation", "/delete", &in,
		func() string { return "" }, func() any { return in })
}

// ChatFile handles GET /admin/bots/{id}/chat/files/{file_id}: it streams a file
// a user sent. The bytes are untrusted and come from the panel's own origin, so
// the browser is told to download them, never to sniff or render a document;
// <img>, <video> and <audio> still work.
func (h *LifecycleHandler) ChatFile(w http.ResponseWriter, r *http.Request) {
	c, ok := h.openChat(w, r, false)
	if !ok {
		return
	}
	fileID := r.PathValue("file_id")
	if !chatIDPattern.MatchString(fileID) {
		httpx.WriteError(w, http.StatusBadRequest, "bad_request", "invalid file id", false)
		return
	}
	secret, err := h.decryptSecret(c.bot)
	if err != nil {
		httpx.WriteError(w, http.StatusInternalServerError, "internal", "cannot open bot secret", false)
		return
	}
	file, err := h.NewClient(c.bot.BaseUrl, c.bot.ID.String(), secret).OpenFile(r.Context(), c.base+"/files/"+fileID)
	if err != nil {
		httpx.WriteError(w, http.StatusBadGateway, "bot_unreachable", "could not reach bot: "+err.Error(), true)
		return
	}
	defer file.Body.Close()
	if file.Status != http.StatusOK {
		body, _ := io.ReadAll(io.LimitReader(file.Body, 64<<10))
		httpx.WriteError(w, http.StatusBadGateway, "bot_error", botErrorMessage(file.Status, body), false)
		return
	}
	if file.ContentLength > maxChatFile {
		httpx.WriteError(w, http.StatusBadGateway, "too_large", "file is too large", false)
		return
	}
	contentType := "application/octet-stream"
	if t, _, err := mime.ParseMediaType(file.ContentType); err == nil && inlineChatTypes[t] {
		contentType = t
	}
	w.Header().Set("Content-Type", contentType)
	w.Header().Set("Content-Disposition", "attachment")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Content-Security-Policy", "sandbox; default-src 'none'")
	w.Header().Set("Cache-Control", "private, max-age=3600")
	if file.ContentLength >= 0 {
		w.Header().Set("Content-Length", strconv.FormatInt(file.ContentLength, 10))
	}
	n, err := io.Copy(w, io.LimitReader(file.Body, maxChatFile+1))
	if err != nil || n > maxChatFile {
		if r.Context().Err() == nil {
			slog.Warn("chat file cut short", "bot_id", c.bot.ID, "bytes", n, "err", err)
		}
		// The status is already sent; drop the connection so the browser
		// does not take a partial file for a whole one.
		panic(http.ErrAbortHandler)
	}
}
