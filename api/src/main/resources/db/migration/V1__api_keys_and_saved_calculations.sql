-- API keys: only a SHA-256 hash of the secret part is stored; the key is shown once, at creation.
create table api_keys (
    id           uuid primary key,
    prefix       varchar(16)  not null unique,
    key_hash     varchar(64)  not null,
    label        varchar(80)  not null,
    created_at   timestamptz  not null,
    last_used_at timestamptz,
    revoked      boolean      not null default false
);

-- Calculations saved for sharing: the full input and a snapshot of the result, so a shared link
-- keeps showing what was calculated even after the rules change for a new tax year.
create table saved_calculations (
    id         varchar(16) primary key,
    api_key_id uuid        not null references api_keys (id),
    input      jsonb       not null,
    result     jsonb       not null,
    created_at timestamptz not null
);

create index saved_calculations_api_key_id on saved_calculations (api_key_id);
