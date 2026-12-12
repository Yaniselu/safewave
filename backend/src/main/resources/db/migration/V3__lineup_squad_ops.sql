-- Line-up, friends ("Squad") with live location, organizer closures, evacuation mode and account control.

-- 1. Line-up: one row per set. starts_at/ends_at are the current times (after any delay);
--    original_starts_at keeps the published time so the app can show "+20 min".
CREATE TABLE performances (
    id                 UUID PRIMARY KEY,
    festival_id        UUID         NOT NULL REFERENCES festivals (id) ON DELETE CASCADE,
    stage_venue_id     UUID         NOT NULL REFERENCES venues (id) ON DELETE CASCADE,
    artist             VARCHAR(80)  NOT NULL,
    genre              VARCHAR(40),
    description        VARCHAR(300),
    starts_at          TIMESTAMPTZ  NOT NULL,
    ends_at            TIMESTAMPTZ  NOT NULL,
    original_starts_at TIMESTAMPTZ  NOT NULL,
    status             VARCHAR(16)  NOT NULL CHECK (status IN ('SCHEDULED', 'DELAYED', 'CANCELLED')),
    note               VARCHAR(200),
    updated_at         TIMESTAMPTZ  NOT NULL DEFAULT now(),
    CONSTRAINT chk_performance_time CHECK (ends_at > starts_at)
);
CREATE INDEX idx_performances_festival ON performances (festival_id, starts_at);

CREATE TABLE performance_favorites (
    user_id        UUID        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    performance_id UUID        NOT NULL REFERENCES performances (id) ON DELETE CASCADE,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, performance_id)
);
CREATE INDEX idx_favorites_performance ON performance_favorites (performance_id);

-- 2. Festival-wide status line (e.g. "Gates open 30 min late") and evacuation mode.
ALTER TABLE festivals
    ADD COLUMN notice                VARCHAR(200),
    ADD COLUMN notice_level          VARCHAR(16) CHECK (notice_level IN ('INFO', 'DELAY', 'WARNING')),
    ADD COLUMN evacuation_active     BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN evacuation_message    VARCHAR(300),
    ADD COLUMN evacuation_started_at TIMESTAMPTZ;

-- 3. Squad: mutual friendships, added with a personal friend code.
ALTER TABLE users
    ADD COLUMN friend_code VARCHAR(8),
    ADD COLUMN disabled    BOOLEAN NOT NULL DEFAULT false;
CREATE UNIQUE INDEX uq_users_friend_code ON users (friend_code) WHERE friend_code IS NOT NULL;

CREATE TABLE friendships (
    id           UUID PRIMARY KEY,
    requester_id UUID        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    addressee_id UUID        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    status       VARCHAR(16) NOT NULL CHECK (status IN ('PENDING', 'ACCEPTED')),
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    accepted_at  TIMESTAMPTZ,
    CONSTRAINT uq_friend_pair UNIQUE (requester_id, addressee_id),
    CONSTRAINT chk_friend_self CHECK (requester_id <> addressee_id)
);
CREATE INDEX idx_friendships_addressee ON friendships (addressee_id);

-- Only the latest position is kept (no history). Visible to accepted friends while sharing_until
-- is in the future; the row is wiped when sharing stops or expires.
CREATE TABLE location_shares (
    user_id       UUID PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
    festival_id   UUID             NOT NULL REFERENCES festivals (id) ON DELETE CASCADE,
    sharing_until TIMESTAMPTZ      NOT NULL,
    lat           DOUBLE PRECISION,
    lng           DOUBLE PRECISION,
    accuracy_m    REAL,
    heading       REAL,
    simulated     BOOLEAN          NOT NULL DEFAULT false,
    updated_at    TIMESTAMPTZ
);

CREATE TABLE meetups (
    id          UUID PRIMARY KEY,
    festival_id UUID             NOT NULL REFERENCES festivals (id) ON DELETE CASCADE,
    created_by  UUID             NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    label       VARCHAR(60)      NOT NULL,
    lat         DOUBLE PRECISION NOT NULL,
    lng         DOUBLE PRECISION NOT NULL,
    meet_at     TIMESTAMPTZ,
    expires_at  TIMESTAMPTZ      NOT NULL,
    created_at  TIMESTAMPTZ      NOT NULL DEFAULT now()
);
CREATE INDEX idx_meetups_creator ON meetups (created_by, expires_at);

-- 4. Closures: a zone or a walkway segment the organizers closed. Navigation routes around them.
CREATE TABLE closures (
    id          UUID PRIMARY KEY,
    festival_id UUID        NOT NULL REFERENCES festivals (id) ON DELETE CASCADE,
    zone_id     UUID REFERENCES zones (id) ON DELETE CASCADE,
    path        JSONB,
    reason      VARCHAR(200) NOT NULL,
    created_by  UUID,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    ended_at    TIMESTAMPTZ,
    CONSTRAINT chk_closure_target CHECK ((zone_id IS NULL) <> (path IS NULL))
);
CREATE INDEX idx_closures_festival ON closures (festival_id) WHERE ended_at IS NULL;

-- 5. New notification kinds.
ALTER TABLE notifications DROP CONSTRAINT notifications_kind_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_kind_check
    CHECK (kind IN ('REPORT_UPDATE', 'HELP_UPDATE', 'ALERT', 'CROWD', 'SYSTEM', 'LINEUP', 'FRIEND'));
