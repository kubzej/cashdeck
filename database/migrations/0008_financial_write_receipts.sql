begin;

-- Keep only an opaque resource reference and request hash, never a copy of the
-- financial payload or response. A retry resolves to the same current resource;
-- when explicitly deleted, the API removes the reference and tombstones the key
-- in the same statement so that a late retry cannot silently recreate it.
create table public.financial_write_receipts (
  user_id text not null,
  operation text not null,
  key uuid not null,
  request_hash text not null,
  resource_id uuid,
  outcome text not null default 'pending',
  created_at timestamptz not null default now(),
  primary key (user_id, operation, key),
  constraint financial_write_receipts_user_not_blank
    check (user_id = btrim(user_id) and user_id <> ''),
  constraint financial_write_receipts_operation_not_blank
    check (operation = btrim(operation) and operation <> ''),
  constraint financial_write_receipts_hash_format
    check (request_hash ~ '^[0-9a-f]{64}$'),
  constraint financial_write_receipts_outcome_valid
    check (
      (outcome = 'created' and resource_id is not null)
      or (outcome in ('pending', 'no_change', 'missing', 'deleted') and resource_id is null)
    )
);

create index financial_write_receipts_resource_idx
on public.financial_write_receipts (user_id, operation, resource_id)
where resource_id is not null;

grant select, insert, update on table public.financial_write_receipts to cashdeck_app;

commit;
