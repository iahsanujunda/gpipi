-- Phase 5 iteration 4: a program can start from its trainer Sheet.
-- Creating a program from a Sheet records which tabs are workouts and which week numbers the
-- Sheet carries. It reads and stores no prescription content.

-- One row per tab of a program's Sheet, decided once when the program is created.
create table sheet_tab_link (
    sheet_link_id   uuid   not null references sheet_link(id) on delete cascade,
    google_sheet_id bigint not null, -- stable numeric tab ID
    tab_title       text   not null, -- display, and carry-over to the next program by title
    decision        text   not null, -- WORKOUT | EXCLUDE
    workout_id      uuid   references workout(id) on delete restrict,
    primary key (sheet_link_id, google_sheet_id),
    constraint sheet_tab_link_decision_valid check (decision in ('WORKOUT', 'EXCLUDE')),
    constraint sheet_tab_link_workout_matches_decision
        check ((decision = 'WORKOUT') = (workout_id is not null)),
    constraint sheet_tab_link_title_not_blank check (btrim(tab_title) <> '')
);

create index sheet_tab_link_workout_idx on sheet_tab_link (workout_id);

-- Week numbers found by the latest member-triggered read: labels only, never ranges or content.
alter table sheet_link
    add column sheet_week_numbers  integer[] not null default '{}',
    add column sheet_weeks_read_at timestamptz;
