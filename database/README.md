# Cashdeck Database Migrations

Cashdeck uses ordered, manual PostgreSQL migrations. The Cashdeck API connects
only as the restricted `cashdeck_app` role; it never applies schema changes.

## Workflow

1. Review the next numbered SQL file in `database/migrations/`.
2. Back up or inspect the target Neon branch as appropriate for the change.
3. In Neon Console, connect as the schema owner and paste the complete SQL
   file into the SQL Editor.
4. Run the file once and inspect the Console result before moving on.
5. Record the reviewed and applied migration in the associated Git change or
   pull request. Neon Console query history remains the operational record.

## Applied Migrations

| Migration | Neon branch | Applied |
| --- | --- | --- |
| `0001_initial_schema.sql` | `production` | 2026-08-20 |
| `0002_recurring_rules.sql` | `production` | 2026-08-20 |
| `0003_recurring_rule_status.sql` | `production` | 2026-08-21 |

## Rules

- Migrations are ordered as `NNNN_short_description.sql`.
- Never edit a migration after it has been applied. Add a new forward migration
  for every schema correction.
- Do not add database URLs, credentials, a migration runner, or a CI database
  job to this repository.
- Prepare rollback as a separately reviewed forward migration. Do not attempt
  an unreviewed destructive rollback directly in production.

## Release note: 0008 financial write receipts (pending review)

Before deploying a release that sends idempotency keys, apply
`0008_financial_write_receipts.sql` as schema owner using the manual workflow
above, then deploy the compatible API, then the frontend. The migration is
additive; older clients that omit a key retain the existing request behavior.
No production database was modified as part of this change.

Receipts are scoped to one user and operation, contain the hash of the parsed
request and the opaque resource UUID, and are committed atomically with the
financial write. No financial response, amount, note or label is copied into
the receipt: a repeated request resolves to the same current resource. An
explicit record deletion atomically removes the resource reference and marks
the receipt as deleted. A late retry returns a conflict rather than silently
recreating the deleted record.

Keys and hashes are retained indefinitely for safe late retries. Do not purge
receipts without an explicit retention/retry policy. No automated migration or
receipt cleanup job is added.
