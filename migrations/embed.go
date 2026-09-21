// Package migrations embeds the goose SQL migration files so they ship inside
// the binary and run at start. The .sql files also stay usable by the goose CLI
// (make migrate) for manual operations.
package migrations

import "embed"

//go:embed *.sql
var FS embed.FS
