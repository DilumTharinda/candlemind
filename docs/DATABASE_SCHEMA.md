# Database Schema

Supabase PostgreSQL (managed via Drizzle ORM). This expands `SRS Document.md` Appendix C with column types, keys, and relationships. Table/column names here are the implementation contract — keep code and this doc in sync as the schema evolves.

## users
| Column | Type | Notes |
|---|---|---|
| id | UUID, PK | |
| email | TEXT, unique, not null | |
| password_hash | TEXT, nullable | null if the account only uses Google Sign-In |
| auth_provider | TEXT | `"email"` or `"google"` |
| google_id | TEXT, nullable | set if signed up/linked via Google |
| is_verified | BOOLEAN, default false | |
| two_factor_enabled | BOOLEAN, default false | |
| two_factor_method | TEXT, nullable | Primary legacy method (`"totp"` or `"email_otp"`) |
| two_factor_secret | TEXT, nullable, encrypted | TOTP secret, if applicable |
| mfa_methods | TEXT[], default `'{}'` | Enabled MFA methods (`"passkey"`, `"totp"`, `"email_otp"`, migration `0010`) |
| mfa_preferred_method | TEXT, default `'auto'` | User-pinned MFA preference or `'auto'` strongest picker (migration `0010`) |
| preferred_ai_model | TEXT, default `"gemini-3.5-flash-lite"` | User's selected Gemini model (FR-22, migration `0006`) |
| default_min_rr | NUMERIC, default `1.5` | User's default minimum Risk/Reward threshold (FR-15, migration `0006`) |
| created_at | TIMESTAMPTZ, default now() | |

## exchange_api_keys
| Column | Type | Notes |
|---|---|---|
| id | UUID, PK | |
| user_id | UUID, FK -> users.id | |
| exchange_name | TEXT | e.g. `"binance"`, `"kucoin"`, `"bybit"` (any major supported exchange) |
| api_key_encrypted | TEXT | encrypted at rest |
| api_secret_encrypted | TEXT | encrypted at rest |
| permission_level | TEXT, default `"read_only"` | the system never requests trade permission |
| created_at | TIMESTAMPTZ, default now() | |

## watchlists
| Column | Type | Notes |
|---|---|---|
| id | UUID, PK | |
| user_id | UUID, FK -> users.id | |
| symbol | TEXT | e.g. `"BTC/USDT"` |
| added_at | TIMESTAMPTZ, default now() | |

## candles  *(time-series indexed on `symbol`, `timeframe`, `timestamp DESC`)*
| Column | Type | Notes |
|---|---|---|
| symbol | TEXT | |
| timeframe | TEXT | e.g. `"1m"`, `"5m"`, `"1h"`, `"4h"`, `"1d"` |
| timestamp | TIMESTAMPTZ | |
| open | NUMERIC | |
| high | NUMERIC | |
| low | NUMERIC | |
| close | NUMERIC | |
| volume | NUMERIC | |

Primary key: composite (`symbol`, `timeframe`, `timestamp`), with an index on (`symbol`, `timeframe`, `timestamp DESC`) for fast range scans.

## predictions
| Column | Type | Notes |
|---|---|---|
| id | UUID, PK | |
| symbol | TEXT | |
| timeframe | TEXT | |
| direction | TEXT | `"buy"` or `"sell"` |
| entry_price | NUMERIC | |
| stop_loss | NUMERIC | |
| risk_reward_ratio | NUMERIC | |
| confidence_score | TEXT or NUMERIC | label or score, per FR-11 |
| explanation_text | TEXT | plain-English explanation |
| ai_model_used | TEXT | which model produced this prediction |
| agent_steps | JSONB, default `[]` | 5-agent reasoning breakdown (Technical, Fundamental, News, Risk Manager, Writer — FR-20, migration `0006`) |
| input_fingerprint | TEXT, nullable | FR-25 pre-check cache fingerprint for 15m TTL reuse (migration `0006`) |
| created_at | TIMESTAMPTZ, default now() | |

## prediction_chat_messages *(Phase 8, migration `0006`)*
| Column | Type | Notes |
|---|---|---|
| id | UUID, PK | |
| prediction_id | UUID, FK -> predictions.id | CASCADE delete |
| user_id | UUID, FK -> users.id | CASCADE delete |
| role | TEXT | `"user"` or `"assistant"` |
| content | TEXT | Message content |
| model_used | TEXT, nullable | Model used for assistant replies |
| revised_prediction_id | UUID, nullable | Linked prediction ID when chat revises a setup |
| created_at | TIMESTAMPTZ, default now() | Indexed on (`prediction_id`, `created_at`) |

## prediction_targets
| Column | Type | Notes |
|---|---|---|
| id | UUID, PK | |
| prediction_id | UUID, FK -> predictions.id | |
| target_order | INTEGER | 1, 2, 3, ... — no fixed cap (FR-11) |
| target_price | NUMERIC | |
| hit | BOOLEAN, default false | Marked true when reached chronologically (FR-42, migration `0007`) |
| hit_at | TIMESTAMPTZ, nullable | Timestamp of candle that hit this target (migration `0007`) |

## prediction_outcomes *(Phase 9, migration `0007`)*
| Column | Type | Notes |
|---|---|---|
| id | UUID, PK | |
| prediction_id | UUID, FK -> predictions.id, unique | one outcome row per prediction |
| outcome_status | TEXT | `"hit_tp"`, `"hit_sl"`, or `"expired"` |
| hit_stop_loss | BOOLEAN, default false | |
| highest_target_hit | INTEGER, default 0 | |
| closed_price | NUMERIC, nullable | |
| realized_r | NUMERIC, nullable | Realized R-multiple (`+2.0`, `-1.0`, partial after TP1) |
| closed_at | TIMESTAMPTZ, default now() | |
| ai_review_text | TEXT, nullable | AI's plain-English post-outcome explanation if the prediction missed (FR-24) |

## news_articles
| Column | Type | Notes |
|---|---|---|
| id | UUID, PK | |
| source | TEXT | e.g. `"cryptopanic"`, `"newsapi"` |
| title | TEXT | |
| url | TEXT | |
| published_at | TIMESTAMPTZ | |
| sentiment_score | NUMERIC | e.g. -1.0 to 1.0 |
| related_symbols | TEXT[] | |
| is_listing_event | BOOLEAN, default false | flags new listing/delisting news (FR-28) |

## alerts *(Phase 9, migration `0007`)*
| Column | Type | Notes |
|---|---|---|
| id | UUID, PK | |
| user_id | UUID, FK -> users.id | CASCADE delete |
| prediction_id | UUID, FK -> predictions.id, nullable | Optional link to a saved prediction |
| symbol | TEXT | e.g. `"BTC/USDT"` |
| market | TEXT, default `"spot"` | |
| condition | TEXT | `"price_near_sl"`, `"price_near_target"`, `"price_above"`, `"price_below"` |
| target_price | NUMERIC | |
| proximity_percent | NUMERIC, default `1.0` | Distance threshold for proximity conditions (FR-44) |
| is_triggered | BOOLEAN, default false | |
| triggered_at | TIMESTAMPTZ, nullable | |
| message | TEXT, nullable | Trigger notification detail |
| created_at | TIMESTAMPTZ, default now() | Indexed on (`user_id`, `created_at`) and (`user_id`, `is_triggered`) |

## sessions / refresh_tokens
| Column | Type | Notes |
|---|---|---|
| id | UUID, PK | |
| user_id | UUID, FK -> users.id | |
| token_hash | TEXT | never store the raw token |
| expires_at | TIMESTAMPTZ | |
| created_at | TIMESTAMPTZ, default now() | |

## email_otp_codes
| Column | Type | Notes |
|---|---|---|
| id | UUID, PK | |
| user_id | UUID, FK -> users.id | |
| code_hash | TEXT | SHA-256 hash of 6-digit OTP; never store raw code |
| purpose | TEXT | `"2fa_setup"`, `"2fa_login"`, `"2fa_disable"`, `"password_reset"`, or `"change_password"` |
| attempts | INTEGER, default `0` | Failed verification counter (5-attempt lockout, migration `0010`) |
| expires_at | TIMESTAMPTZ | 10-minute expiration |
| created_at | TIMESTAMPTZ, default now() | |

## user_passkeys *(migration `0010`)*
| Column | Type | Notes |
|---|---|---|
| id | UUID, PK | |
| user_id | UUID, FK -> users.id | CASCADE delete; indexed on `user_id` |
| credential_id | TEXT, unique, not null | Base64URL WebAuthn credential ID |
| public_key | TEXT, not null | Encoded SPKI public key (ES256 / RS256) |
| algorithm | INTEGER, default `-7` | COSE algorithm ID (`-7` ES256, `-257` RS256) |
| counter | BIGINT, default `0` | Signature clone-detection counter |
| transports | TEXT[], default `'{}'` | Authenticator transport hints |
| device_name | TEXT, default `'Passkey'` | User-friendly authenticator label |
| backed_up | BOOLEAN, default false | Passkey sync/backup flag |
| last_used_at | TIMESTAMPTZ, nullable | Last verified assertion timestamp |
| created_at | TIMESTAMPTZ, default now() | |

## mfa_challenges *(migration `0010`)*
| Column | Type | Notes |
|---|---|---|
| id | UUID, PK | |
| user_id | UUID, FK -> users.id, nullable | CASCADE delete; indexed on `user_id` |
| challenge | TEXT, unique, not null | Single-use WebAuthn challenge string |
| purpose | TEXT, not null | `"register"` or `"login"` |
| expires_at | TIMESTAMPTZ, not null | Short TTL challenge expiration |
| created_at | TIMESTAMPTZ, default now() | |

## user_preferences *(migrations `0008`–`0009`)*
| Column | Type | Notes |
|---|---|---|
| user_id | UUID, PK, FK -> users.id | CASCADE delete |
| preferred_ai_model | TEXT, default `"gemini-3.5-flash-lite"` | |
| default_min_rr | NUMERIC, default `1.5` | |
| default_market | TEXT, default `"spot"` | |
| default_exchange | TEXT, default `"auto"` | |
| default_timeframe | TEXT, default `"1h"` | |
| news_retention_days | INTEGER, default `14` | Storage cleanup policy |
| candles_retention_days | INTEGER, default `30` | Storage cleanup policy |
| risk_account_balance | NUMERIC, default `10000` | FlameGuard sizing default |
| risk_per_trade_percent | NUMERIC, default `1.0` | |
| daily_loss_limit_percent | NUMERIC, default `3.0` | |
| theme | TEXT, default `"dark"` | `"dark"` or `"light"` |
| timezone | TEXT, default `"auto"` | |
| chart_auto_zoom_ai | BOOLEAN, default true | |
| show_entry_checklist | BOOLEAN, default true | GreenLight HUD visibility toggle |
| email_alerts_enabled | BOOLEAN, default true | |
| alert_default_proximity_pct | NUMERIC, default `1.0` | |
| notify_on_tp_sl_hit | BOOLEAN, default true | |
| dashboard_config | JSONB, nullable | Customizable dashboard widgets & layout (migration `0009`) |
| updated_at | TIMESTAMPTZ, default now() | |

## Relationships

```mermaid
erDiagram
    users ||--o{ exchange_api_keys : "links"
    users ||--o{ watchlists : "has"
    users ||--o{ alerts : "sets"
    users ||--o{ sessions_refresh_tokens : "has"
    predictions ||--o{ prediction_targets : "has"
    predictions ||--|| prediction_outcomes : "has"

    users {
        uuid id PK
        text email
        text auth_provider
        bool two_factor_enabled
    }
    exchange_api_keys {
        uuid id PK
        uuid user_id FK
        text exchange_name
        text permission_level
    }
    watchlists {
        uuid id PK
        uuid user_id FK
        text symbol
    }
    alerts {
        uuid id PK
        uuid user_id FK
        text condition
    }
    sessions_refresh_tokens {
        uuid id PK
        uuid user_id FK
        text token_hash
    }
    predictions {
        uuid id PK
        text symbol
        text direction
        numeric risk_reward_ratio
    }
    prediction_targets {
        uuid id PK
        uuid prediction_id FK
        int target_order
        numeric target_price
    }
    prediction_outcomes {
        uuid id PK
        uuid prediction_id FK
        bool hit_stop_loss
        text ai_review_text
    }
```

`candles` and `news_articles` are not tied to a specific user — they are shared market/news data the whole platform draws on, so they're left off the diagram above (no foreign key to `users`).
