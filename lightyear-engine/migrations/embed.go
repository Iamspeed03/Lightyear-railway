package migrations

import _ "embed"

// InitSQL holds the idempotent initial database schema migration.
//
//go:embed 001_init.sql
var InitSQL string
