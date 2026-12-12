-- Rewards: daily check-in streak, a daily wheel, missions, badges and a points shop.
-- Points are capped per wallet (see RewardCatalog.WALLET_MAX), so they are spent, not hoarded.
-- Safety actions (reports, help requests) are deliberately NOT rewarded: points must never
-- give anyone a reason to file a false report.

CREATE TABLE reward_wallets (
    user_id         UUID PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
    balance         INT         NOT NULL DEFAULT 0 CHECK (balance >= 0 AND balance <= 2000),
    lifetime_earned INT         NOT NULL DEFAULT 0 CHECK (lifetime_earned >= 0),
    lifetime_spent  INT         NOT NULL DEFAULT 0 CHECK (lifetime_spent >= 0),
    streak          INT         NOT NULL DEFAULT 0,
    best_streak     INT         NOT NULL DEFAULT 0,
    last_check_in   DATE,
    last_free_spin  DATE,
    bonus_spins     INT         NOT NULL DEFAULT 0 CHECK (bonus_spins >= 0),
    streak_shields  INT         NOT NULL DEFAULT 0 CHECK (streak_shields >= 0),
    spins_total     INT         NOT NULL DEFAULT 0,
    equipped_frame  VARCHAR(32),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE reward_ledger (
    id         UUID PRIMARY KEY,
    user_id    UUID        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    delta      INT         NOT NULL,
    reason     VARCHAR(24) NOT NULL,
    detail     VARCHAR(80),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_reward_ledger_user ON reward_ledger (user_id, created_at DESC);

CREATE TABLE reward_badges (
    user_id   UUID        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    badge     VARCHAR(32) NOT NULL,
    earned_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, badge)
);

CREATE TABLE reward_missions (
    user_id      UUID        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    day          DATE        NOT NULL,
    mission      VARCHAR(24) NOT NULL,
    completed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, day, mission)
);

CREATE TABLE reward_purchases (
    id          UUID PRIMARY KEY,
    user_id     UUID        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    item        VARCHAR(32) NOT NULL,
    cost        INT         NOT NULL CHECK (cost >= 0),
    -- Festival vouchers get a short code that staff check at the stand.
    code        VARCHAR(12) UNIQUE,
    status      VARCHAR(12) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'REDEEMED', 'EXPIRED')),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    redeemed_at TIMESTAMPTZ,
    redeemed_by UUID REFERENCES users (id) ON DELETE SET NULL
);
CREATE INDEX idx_reward_purchases_user ON reward_purchases (user_id, created_at DESC);
