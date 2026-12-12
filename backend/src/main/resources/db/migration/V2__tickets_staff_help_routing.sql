-- 1. Help requests say who the participant needs (medics, security, operations, info).
ALTER TABLE help_requests
    ADD COLUMN requested_team VARCHAR(16)
        CHECK (requested_team IN ('MEDICAL', 'SECURITY', 'OPERATIONS', 'INFO'));
UPDATE help_requests SET requested_team = CASE kind
    WHEN 'UNWELL' THEN 'MEDICAL' WHEN 'INJURY' THEN 'MEDICAL'
    WHEN 'UNSAFE' THEN 'SECURITY' WHEN 'LOST_PERSON' THEN 'SECURITY'
    WHEN 'ACCESSIBILITY' THEN 'OPERATIONS' ELSE 'INFO' END;

-- 2. Festival tickets: participants prove they attend by linking a ticket to their account.
--    Only a salted SHA-256 of each ticket code is stored, never the code itself.
CREATE TABLE festival_tickets (
    id          UUID PRIMARY KEY,
    festival_id UUID        NOT NULL REFERENCES festivals (id) ON DELETE CASCADE,
    code_hash   VARCHAR(64) NOT NULL,
    ticket_type VARCHAR(60) NOT NULL DEFAULT 'General admission',
    user_id     UUID REFERENCES users (id) ON DELETE SET NULL,
    claimed_at  TIMESTAMPTZ,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_ticket_code UNIQUE (festival_id, code_hash),
    CONSTRAINT chk_ticket_claim CHECK ((user_id IS NULL) = (claimed_at IS NULL) OR user_id IS NULL)
);
CREATE INDEX idx_tickets_user ON festival_tickets (user_id);

-- 3. Sign in with Apple / Google: the provider's stable subject id, linked to one account.
ALTER TABLE users
    ADD COLUMN oauth_provider VARCHAR(16) CHECK (oauth_provider IN ('GOOGLE', 'APPLE')),
    ADD COLUMN oauth_subject  VARCHAR(255);
CREATE UNIQUE INDEX uq_users_oauth ON users (oauth_provider, oauth_subject) WHERE oauth_provider IS NOT NULL;
