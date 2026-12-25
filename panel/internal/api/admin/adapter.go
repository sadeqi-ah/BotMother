package admin

import (
	"context"

	"github.com/sadeqi-ah/botmother/panel/internal/botclient"
)

// clientAdapter bridges *botclient.Client to the BotCaller interface, mapping
// botclient.Response -> admin.CallResponse so the handler package doesn't leak
// the botclient type into its interface.
type clientAdapter struct{ c *botclient.Client }

// WrapClient adapts a *botclient.Client to a BotCaller.
func WrapClient(c *botclient.Client) BotCaller { return clientAdapter{c} }

func (a clientAdapter) Health(ctx context.Context) (*CallResponse, error) {
	return conv(a.c.Health(ctx))
}
func (a clientAdapter) FetchSchema(ctx context.Context) (*CallResponse, error) {
	return conv(a.c.FetchSchema(ctx))
}
func (a clientAdapter) FetchResource(ctx context.Context, pathWithQuery string) (*CallResponse, error) {
	return conv(a.c.FetchResource(ctx, pathWithQuery))
}
func (a clientAdapter) CallWrite(ctx context.Context, method, pathWithQuery string, body []byte, idemKey string) (*CallResponse, error) {
	return conv(a.c.CallWrite(ctx, method, pathWithQuery, body, idemKey))
}

func (a clientAdapter) OpenFile(ctx context.Context, path string) (*botclient.Stream, error) {
	return a.c.OpenFile(ctx, path)
}

func conv(r *botclient.Response, err error) (*CallResponse, error) {
	if err != nil {
		return nil, err
	}
	return &CallResponse{Status: r.Status, Body: r.Body}, nil
}
