-- SafeWave core schema.
-- Conventions: UUID primary keys (non-enumerable), timestamptz in UTC,
-- enums stored as varchar + CHECK constraints so they stay readable in SQL.

CREATE TABLE roles (
    id   SMALLINT PRIMARY KEY,
    name VARCHAR(32) NOT NULL UNIQUE
);
INSERT INTO roles (id, name) VALUES (1, 'PARTICIPANT'), (2, 'STAFF'), (3, 'MANAGER'), (4, 'ADMIN');

CREATE TABLE festivals (
    id             UUID PRIMARY KEY,
    slug           VARCHAR(80)  NOT NULL UNIQUE,
    name           VARCHAR(120) NOT NULL,
    tagline        VARCHAR(200),
    location_name  VARCHAR(120) NOT NULL,
    starts_at      TIMESTAMPTZ  NOT NULL,
    ends_at        TIMESTAMPTZ  NOT NULL,
    status         VARCHAR(16)  NOT NULL CHECK (status IN ('UPCOMING', 'LIVE', 'ENDED')),
    center_lat     DOUBLE PRECISION NOT NULL,
    center_lng     DOUBLE PRECISION NOT NULL,
    default_zoom   DOUBLE PRECISION NOT NULL DEFAULT 16,
    bearing        DOUBLE PRECISION NOT NULL DEFAULT 0,
    emergency_info TEXT         NOT NULL,
    created_at     TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE TABLE users (
    id                   UUID PRIMARY KEY,
    email                VARCHAR(254) NOT NULL UNIQUE,
    password_hash        VARCHAR(100) NOT NULL,
    display_name         VARCHAR(80)  NOT NULL,
    avatar_file_id       UUID,
    role_id              SMALLINT     NOT NULL REFERENCES roles (id),
    selected_festival_id UUID REFERENCES festivals (id) ON DELETE SET NULL,
    failed_logins        INT          NOT NULL DEFAULT 0,
    locked_until         TIMESTAMPTZ,
    created_at           TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at           TIMESTAMPTZ  NOT NULL DEFAULT now()
);

-- Uploaded images live in the database: re-encoded, metadata-free, small.
-- Keeps deploys stateless (no local disk) and access always goes through authorization.
CREATE TABLE stored_files (
    id           UUID PRIMARY KEY,
    owner_id     UUID        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    content_type VARCHAR(40) NOT NULL,
    size_bytes   INT         NOT NULL,
    sha256       VARCHAR(64) NOT NULL,
    data         BYTEA       NOT NULL,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE users ADD CONSTRAINT fk_users_avatar FOREIGN KEY (avatar_file_id) REFERENCES stored_files (id) ON DELETE SET NULL;

CREATE TABLE refresh_tokens (
    id          UUID PRIMARY KEY,
    user_id     UUID        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    family_id   UUID        NOT NULL,
    client_app  VARCHAR(16) NOT NULL,
    token_hash  VARCHAR(64) NOT NULL UNIQUE,
    expires_at  TIMESTAMPTZ NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    revoked_at  TIMESTAMPTZ,
    replaced_by UUID
);
CREATE INDEX idx_refresh_family ON refresh_tokens (family_id);
CREATE INDEX idx_refresh_user ON refresh_tokens (user_id);

CREATE TABLE zones (
    id          UUID PRIMARY KEY,
    festival_id UUID         NOT NULL REFERENCES festivals (id) ON DELETE CASCADE,
    code        VARCHAR(40)  NOT NULL,
    name        VARCHAR(80)  NOT NULL,
    kind        VARCHAR(24)  NOT NULL CHECK (kind IN ('STAGE', 'BEACH', 'ENTRANCE', 'CAMPING', 'FOOD', 'CHILL', 'SERVICE')),
    description VARCHAR(300),
    capacity    INT          NOT NULL CHECK (capacity > 0),
    polygon     JSONB        NOT NULL,
    center_lat  DOUBLE PRECISION NOT NULL,
    center_lng  DOUBLE PRECISION NOT NULL,
    sort_order  INT          NOT NULL DEFAULT 0,
    UNIQUE (festival_id, code)
);

CREATE TABLE venues (
    id          UUID PRIMARY KEY,
    festival_id UUID        NOT NULL REFERENCES festivals (id) ON DELETE CASCADE,
    zone_id     UUID REFERENCES zones (id) ON DELETE SET NULL,
    kind        VARCHAR(24) NOT NULL CHECK (kind IN ('STAGE', 'MEDICAL', 'INFO', 'WATER', 'TOILET', 'FOOD', 'BAR', 'ENTRANCE', 'EXIT', 'CHARGING', 'LOCKER', 'SECURITY')),
    name        VARCHAR(80) NOT NULL,
    description VARCHAR(300),
    lat         DOUBLE PRECISION NOT NULL,
    lng         DOUBLE PRECISION NOT NULL,
    footprint   JSONB,
    height_m    INT         NOT NULL DEFAULT 0,
    open_hours  VARCHAR(60)
);
CREATE INDEX idx_venues_festival ON venues (festival_id);

CREATE TABLE crowd_metrics (
    id              BIGSERIAL PRIMARY KEY,
    zone_id         UUID        NOT NULL REFERENCES zones (id) ON DELETE CASCADE,
    density_pct     SMALLINT    NOT NULL CHECK (density_pct BETWEEN 0 AND 100),
    people_estimate INT         NOT NULL CHECK (people_estimate >= 0),
    source          VARCHAR(16) NOT NULL CHECK (source IN ('SIMULATED', 'SENSOR', 'MANUAL')),
    recorded_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_crowd_zone_time ON crowd_metrics (zone_id, recorded_at DESC);

CREATE TABLE teams (
    id          UUID PRIMARY KEY,
    festival_id UUID        NOT NULL REFERENCES festivals (id) ON DELETE CASCADE,
    name        VARCHAR(80) NOT NULL,
    kind        VARCHAR(24) NOT NULL CHECK (kind IN ('COMMAND', 'MEDICAL', 'SECURITY', 'OPERATIONS', 'INFO')),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (festival_id, name)
);

-- Team membership is also what grants an organizer access to a festival.
CREATE TABLE team_members (
    id         UUID PRIMARY KEY,
    team_id    UUID        NOT NULL REFERENCES teams (id) ON DELETE CASCADE,
    user_id    UUID        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    title      VARCHAR(80),
    status     VARCHAR(16) NOT NULL DEFAULT 'AVAILABLE' CHECK (status IN ('AVAILABLE', 'BUSY', 'OFF_DUTY')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (team_id, user_id)
);
CREATE INDEX idx_team_members_user ON team_members (user_id);

CREATE TABLE reports (
    id              UUID PRIMARY KEY,
    festival_id     UUID        NOT NULL REFERENCES festivals (id) ON DELETE CASCADE,
    zone_id         UUID REFERENCES zones (id) ON DELETE SET NULL,
    reporter_id     UUID        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    category        VARCHAR(32) NOT NULL CHECK (category IN ('CROWDED_AREA', 'LONG_QUEUE', 'LOST_ITEM', 'INFRASTRUCTURE', 'MEDICAL', 'OTHER')),
    description     VARCHAR(1000),
    photo_file_id   UUID REFERENCES stored_files (id) ON DELETE SET NULL,
    lat             DOUBLE PRECISION,
    lng             DOUBLE PRECISION,
    status          VARCHAR(16) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'IN_PROGRESS', 'RESOLVED', 'DISMISSED')),
    priority        VARCHAR(16) NOT NULL DEFAULT 'MEDIUM' CHECK (priority IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
    ai_status       VARCHAR(16) NOT NULL DEFAULT 'PENDING' CHECK (ai_status IN ('PENDING', 'DONE', 'FALLBACK', 'FAILED')),
    ai_category     VARCHAR(32),
    ai_priority     VARCHAR(16),
    ai_confidence   NUMERIC(3, 2),
    ai_reasoning    VARCHAR(800),
    ai_provider     VARCHAR(40),
    ai_analyzed_at  TIMESTAMPTZ,
    duplicate_of_id UUID REFERENCES reports (id) ON DELETE SET NULL,
    assignee_id     UUID REFERENCES team_members (id) ON DELETE SET NULL,
    demo_data       BOOLEAN     NOT NULL DEFAULT FALSE,
    resolved_at     TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_reports_festival_status ON reports (festival_id, status, created_at DESC);
CREATE INDEX idx_reports_zone_time ON reports (zone_id, created_at DESC);
CREATE INDEX idx_reports_reporter ON reports (reporter_id, created_at DESC);

-- Activity history, internal notes and public updates for a report.
CREATE TABLE report_events (
    id         BIGSERIAL PRIMARY KEY,
    report_id  UUID        NOT NULL REFERENCES reports (id) ON DELETE CASCADE,
    actor_id   UUID REFERENCES users (id) ON DELETE SET NULL,
    kind       VARCHAR(24) NOT NULL CHECK (kind IN ('CREATED', 'STATUS_CHANGED', 'PRIORITY_CHANGED', 'ASSIGNED', 'NOTE', 'PUBLIC_UPDATE', 'AI_ANALYZED')),
    message    VARCHAR(1000),
    internal   BOOLEAN     NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_report_events_report ON report_events (report_id, created_at);

CREATE TABLE help_requests (
    id               UUID PRIMARY KEY,
    festival_id      UUID        NOT NULL REFERENCES festivals (id) ON DELETE CASCADE,
    requester_id     UUID        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    zone_id          UUID REFERENCES zones (id) ON DELETE SET NULL,
    kind             VARCHAR(24) NOT NULL CHECK (kind IN ('UNWELL', 'INJURY', 'LOST_PERSON', 'UNSAFE', 'ACCESSIBILITY', 'OTHER')),
    description      VARCHAR(1000),
    location_consent BOOLEAN     NOT NULL DEFAULT FALSE,
    lat              DOUBLE PRECISION,
    lng              DOUBLE PRECISION,
    status           VARCHAR(16) NOT NULL DEFAULT 'RECEIVED' CHECK (status IN ('RECEIVED', 'ASSIGNED', 'RESOLVED')),
    priority         VARCHAR(16) NOT NULL DEFAULT 'HIGH' CHECK (priority IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
    assigned_team_id UUID REFERENCES teams (id) ON DELETE SET NULL,
    assignee_id      UUID REFERENCES team_members (id) ON DELETE SET NULL,
    resolution_note  VARCHAR(1000),
    demo_data        BOOLEAN     NOT NULL DEFAULT FALSE,
    resolved_at      TIMESTAMPTZ,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    -- Precise location is only ever stored with explicit consent.
    CONSTRAINT chk_help_location_consent CHECK (location_consent OR (lat IS NULL AND lng IS NULL))
);
CREATE INDEX idx_help_festival_status ON help_requests (festival_id, status, created_at DESC);
CREATE INDEX idx_help_requester ON help_requests (requester_id, created_at DESC);

CREATE TABLE interventions (
    id              UUID PRIMARY KEY,
    team_member_id  UUID        NOT NULL REFERENCES team_members (id) ON DELETE CASCADE,
    report_id       UUID REFERENCES reports (id) ON DELETE CASCADE,
    help_request_id UUID REFERENCES help_requests (id) ON DELETE CASCADE,
    status          VARCHAR(16) NOT NULL DEFAULT 'ASSIGNED' CHECK (status IN ('ASSIGNED', 'EN_ROUTE', 'ON_SITE', 'COMPLETED', 'CANCELLED')),
    assigned_by     UUID REFERENCES users (id) ON DELETE SET NULL,
    assigned_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    completed_at    TIMESTAMPTZ,
    CONSTRAINT chk_intervention_target CHECK (num_nonnulls(report_id, help_request_id) = 1)
);
CREATE INDEX idx_interventions_member ON interventions (team_member_id, assigned_at DESC);

CREATE TABLE alerts (
    id          UUID PRIMARY KEY,
    festival_id UUID         NOT NULL REFERENCES festivals (id) ON DELETE CASCADE,
    zone_id     UUID REFERENCES zones (id) ON DELETE SET NULL,
    title       VARCHAR(120) NOT NULL,
    message     VARCHAR(600) NOT NULL,
    priority    VARCHAR(16)  NOT NULL CHECK (priority IN ('INFO', 'WARNING', 'CRITICAL')),
    source      VARCHAR(16)  NOT NULL CHECK (source IN ('MANUAL', 'AI_ASSISTED', 'SYSTEM')),
    created_by  UUID REFERENCES users (id) ON DELETE SET NULL,
    published_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at  TIMESTAMPTZ,
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE INDEX idx_alerts_festival ON alerts (festival_id, published_at DESC);

-- AI findings surfaced to organizers. Always advisory, always with evidence.
CREATE TABLE ai_insights (
    id              UUID PRIMARY KEY,
    festival_id     UUID         NOT NULL REFERENCES festivals (id) ON DELETE CASCADE,
    zone_id         UUID REFERENCES zones (id) ON DELETE SET NULL,
    kind            VARCHAR(24)  NOT NULL CHECK (kind IN ('ATTENTION', 'DUPLICATE_CLUSTER', 'CROWD_RISK')),
    severity        VARCHAR(16)  NOT NULL CHECK (severity IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
    title           VARCHAR(160) NOT NULL,
    summary         VARCHAR(1200) NOT NULL,
    recommendation  VARCHAR(1200),
    evidence        JSONB        NOT NULL,
    provider        VARCHAR(40)  NOT NULL,
    status          VARCHAR(16)  NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'ACKNOWLEDGED', 'DISMISSED')),
    acknowledged_by UUID REFERENCES users (id) ON DELETE SET NULL,
    created_at      TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE INDEX idx_ai_insights_festival ON ai_insights (festival_id, status, created_at DESC);

CREATE TABLE notifications (
    id         UUID PRIMARY KEY,
    user_id    UUID         NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    kind       VARCHAR(24)  NOT NULL CHECK (kind IN ('REPORT_UPDATE', 'HELP_UPDATE', 'ALERT', 'CROWD', 'SYSTEM')),
    title      VARCHAR(120) NOT NULL,
    body       VARCHAR(500) NOT NULL,
    ref_type   VARCHAR(24),
    ref_id     UUID,
    read_at    TIMESTAMPTZ,
    created_at TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE INDEX idx_notifications_user ON notifications (user_id, created_at DESC);

CREATE TABLE feedback (
    id          UUID PRIMARY KEY,
    festival_id UUID        NOT NULL REFERENCES festivals (id) ON DELETE CASCADE,
    user_id     UUID        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    rating      SMALLINT    NOT NULL CHECK (rating BETWEEN 1 AND 5),
    safety_rating SMALLINT  CHECK (safety_rating BETWEEN 1 AND 5),
    comment     VARCHAR(1000),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (festival_id, user_id)
);

CREATE TABLE lost_found_items (
    id              UUID PRIMARY KEY,
    festival_id     UUID         NOT NULL REFERENCES festivals (id) ON DELETE CASCADE,
    reporter_id     UUID         NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    kind            VARCHAR(8)   NOT NULL CHECK (kind IN ('LOST', 'FOUND')),
    title           VARCHAR(120) NOT NULL,
    description     VARCHAR(1000),
    zone_id         UUID REFERENCES zones (id) ON DELETE SET NULL,
    photo_file_id   UUID REFERENCES stored_files (id) ON DELETE SET NULL,
    status          VARCHAR(16)  NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'MATCHED', 'CLAIMED', 'CLOSED')),
    matched_item_id UUID REFERENCES lost_found_items (id) ON DELETE SET NULL,
    created_at      TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE INDEX idx_lost_found_festival ON lost_found_items (festival_id, kind, status);

CREATE TABLE audit_events (
    id          BIGSERIAL PRIMARY KEY,
    actor_id    UUID,
    action      VARCHAR(48) NOT NULL,
    entity_type VARCHAR(32),
    entity_id   UUID,
    detail      VARCHAR(500),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_audit_time ON audit_events (created_at DESC);
