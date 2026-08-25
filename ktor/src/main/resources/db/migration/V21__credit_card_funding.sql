alter table account
    add column kind text not null default 'CASH';

alter table account
    add constraint account_kind_valid
        check (kind in ('CASH', 'CARD'));

create table expense_funding (
    expense_id        uuid        primary key references expense(id) on delete restrict,
    funded_on         date        not null,
    marked_at         timestamptz not null default now(),
    marked_by_user_id text        not null,
    constraint expense_funding_marker_not_blank
        check (btrim(marked_by_user_id) <> '')
);
