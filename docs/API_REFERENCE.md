# API Reference

Backend REST endpoints, grouped to match `backend/src/routes/`. All REST endpoints are served under `/api/v1`. All authenticated endpoints require a valid JWT access token in the `Authorization: Bearer <token>` header unless noted.

## Health (`/api/v1/health`)
| Method & Path | Purpose | Auth required |
|---|---|---|
| GET `/health` | Service health and Supabase PostgreSQL connectivity status | No |

## Auth (`/api/v1/auth`)
| Method & Path | Purpose | Auth required |
|---|---|---|
| POST `/auth/signup` | Create an account (email + password) | No |
| POST `/auth/login` | Log in, returns in-memory access token + `HttpOnly` `cm_refresh_token` cookie (or sets `HttpOnly` `cm_mfa_challenge` cookie when MFA is required) | No |
| POST `/auth/forgot-password` | Request a password-reset OTP email (anti-enumeration, strict rate limit) | No |
| POST `/auth/reset-password` | Reset password with emailed OTP code (5-attempt lockout, revokes all refresh tokens) | No |
| POST `/auth/change-password/send-code` | Send OTP verification code to change/set account password | Yes |
| POST `/auth/change-password` | Change existing password or set a password for OAuth accounts | Yes |
| POST `/auth/refresh` | Exchange `HttpOnly` refresh cookie for a new access token | No (`HttpOnly` cookie) |
| POST `/auth/logout` | Invalidate the current refresh token and clear cookies | Yes |
| GET `/auth/google` | Start Google OAuth sign-in | No |
| GET `/auth/google/callback` | Google OAuth callback (uses `HttpOnly` cookies; no tokens in URL) | No |
| GET `/auth/mfa/challenge` | Inspect active `cm_mfa_challenge` cookie (available methods + selected strongest method) | No (`HttpOnly` cookie) |
| POST `/auth/mfa/send-email-otp` | Send Email OTP during MFA login challenge | No (`HttpOnly` cookie) |
| PATCH `/auth/mfa/preference` | Update preferred MFA method (`auto`, `passkey`, `totp`, `email_otp`) | Yes |
| POST `/auth/2fa/enable` | Start TOTP or Email OTP MFA setup | Yes |
| POST `/auth/2fa/confirm` | Confirm initial 6-digit code to activate TOTP or Email OTP | Yes |
| POST `/auth/2fa/verify` | Verify a TOTP or Email OTP code during MFA login | No (`HttpOnly` cookie) |
| POST `/auth/2fa/disable` | Disable a specific MFA method after verifying a current 6-digit code | Yes |
| GET `/auth/passkeys` | List registered WebAuthn passkeys for the current user | Yes |
| POST `/auth/passkeys/register/options` | Generate WebAuthn passkey registration challenge (stored in `mfa_challenges`) | Yes |
| POST `/auth/passkeys/register/verify` | Verify attestation and persist new passkey in `user_passkeys` | Yes |
| DELETE `/auth/passkeys/:id` | Remove a registered passkey | Yes |
| POST `/auth/mfa/passkey/options` | Generate WebAuthn assertion challenge for MFA login | No (`HttpOnly` cookie) |
| POST `/auth/mfa/passkey/verify` | Verify passkey assertion, check clone counter, and issue session | No (`HttpOnly` cookie) |

## Users (`/api/v1/users`)
| Method & Path | Purpose |
|---|---|
| GET `/users/me` | Get the current user's profile, `preferred_ai_model`, `default_min_rr`, and `available_models` catalog (FR-22) |
| PATCH `/users/me` | Update AI preferences (`preferred_ai_model`, `default_min_rr`) (Phase 8, FR-22/FR-15) |

## Exchange Keys (`/api/v1/exchange_keys`)
| Method & Path | Purpose |
|---|---|
| GET `/exchange_keys` | List the user's linked exchange accounts |
| POST `/exchange_keys` | Link a new exchange account (read-only); requires 2FA enabled |
| DELETE `/exchange_keys/{id}` | Unlink an exchange account |
| GET `/exchange_keys/{id}/positions` | Read the user's currently open positions (for monitoring/alerts, FR-40) |

## Market (`/api/v1/market`)
| Method & Path | Purpose |
|---|---|
| GET `/market/candles?symbol=&timeframe=&limit=&market=` | Historical + recent OHLCV candles across all 9 market categories (`spot`, `futures`, `margin`, `stocks`, `indices`, `forex`, `commodities`, `etfs`, `bonds`) cached in Supabase `candles` |
| GET `/market/symbols?market=&q=` | Searchable catalog across all 9 market categories with live crypto 24h prices and supported timeframes |
| GET `/market/signals?symbol=&timeframe=&market=` | Deterministic technical signals report (indicators, divergences, patterns, SMC/Wyckoff, Fibonacci, market regime, structural SL/TP candidates — Phase 5) |
| GET `/market/mtf-alignment?symbol=&market=` | Multi-timeframe trend & momentum alignment across `15m`, `1h`, `4h`, and `1d` (Phase 5 / FR-18 prep) |
| GET `/market/supporting?symbol=` | Order book imbalance, perpetual funding rate, open interest, Fear & Greed Index, BTC.D, DXY, S&P 500, WTI Crude Oil (`CL=F`), and BTC on-chain metrics (FR-29 to FR-34) |
| GET `/market/heatmap?symbol=` | Leveraged liquidation heat map clusters modeled from live price, open interest, and funding rate (FR-35) |
| GET `/market/community-opinion?symbol=` | Aggregated community/market opinion combining Fear & Greed, news sentiment, and funding positioning (FR-36) |

## Watchlist (`/api/v1/watchlist`)
| Method & Path | Purpose |
|---|---|
| GET `/watchlist` | List the current user's pinned symbols (authenticated) |
| POST `/watchlist` | Add a market-scoped symbol (e.g. `BTC/USDT:SPOT`, `BTC/USDT:FUTURES`, `BTC/USDT:MARGIN`, or plain `BTC/USDT`) to the user's watchlist (authenticated) |
| DELETE `/watchlist/{symbol}` | Remove a market-scoped symbol (`BTC-USDT:SPOT` or URL-encoded `BTC%2FUSDT%3ASPOT`) from the watchlist (authenticated) |

## Predictions (`/api/v1/predictions`)
| Method & Path | Purpose |
|---|---|
| POST `/predictions/analyze` | Generate a 5-agent grounded AI prediction (Technical, Fundamental, News, Risk Manager → Writer) with FR-25 `input_fingerprint` pre-check caching (`forceRefresh?: boolean` to bypass), FR-15 R:R gate, `mtf_agreement`, `agent_steps`, plain-English explanation, cited `sources_used`, `chart_tools`, and risk warnings (authenticated, Phases 7–8) |
| POST `/predictions/chat` | Interactive full-market AI analyst chat supporting any coin/stock/commodity, live market screening, macro/fundamental Q&A, and active prediction revisions (authenticated, Phase 7 / FR-23 MVP) |
| GET `/predictions` | List the authenticated user's recent saved AI predictions with targets (Phase 7) |
| GET `/predictions/best-coins?market=&timeframe=&minRiskReward=&forceRefresh=` | Zero-LLM-cost deterministic market screener synced with AI Engine v2 (`evaluateUnifiedAssetDecision`), returning 3-tier `top_picks`, `watchlist` (with `trigger_condition`), and `not_selected` with `why_not_reasons[]`, `setup_quality`, `relative_strength_pct`, and `macro_summary` (`forceRefresh=1` bypasses the 3-minute scan cache) |
| POST `/predictions/why-not` | Generate a structured + plain-English "Why Not?" explanation for any symbol not selected by the screener (FR-17, Phase 8) |
| GET `/predictions/{id}/chat` | Fetch persisted chat thread messages for a saved prediction (FR-23, Phase 8) |
| POST `/predictions/{id}/chat` | Send a follow-up message on a saved prediction's persisted thread; saves & links any revised prediction passing FR-15 (FR-23, Phase 8) |
| DELETE `/predictions/{id}/chat` | Clear persisted chat messages for a saved prediction (FR-23, Phase 8) |
| GET `/predictions/history?status=&symbol=&limit=` | Track record stats (`win_rate_percent`, `avg_realized_r`, counts) and full prediction history joined with `prediction_targets` and `prediction_outcomes` (FR-41/FR-43, Phase 9) |
| POST `/predictions/evaluate` | Evaluate the user's open predictions against live candles, mark hit targets, close outcomes, and trigger FR-24 reviews on misses (FR-42, Phase 9) |
| POST `/predictions/{id}/review` | Generate or refresh the plain-English FR-24 AI post-outcome review for a missed prediction (Phase 9) |
| GET `/predictions/backtest?symbol=&market=&timeframe=&minRiskReward=` | Zero-look-ahead historical replay and confidence calibration report (Win Rate, Avg R, Expectancy, Profit Factor, Max Drawdown, regime breakdown, calibration bands) vs. EMA20/50 trend baseline |
| POST `/predictions/drawing` | Save a manual Drawing Mode trade setup into **Watcher** for live tracking & real-money journaling (authenticated) |
| PATCH `/predictions/{id}/tracking` | Toggle live outcome tracking (`tracking_enabled`) on a prediction or drawing setup (authenticated) |
| PATCH `/predictions/{id}/trade-journal` | Mark real-money trade entry/exit (`entered_real_money`, `trade_state`, `actual_entry_price`, `actual_exit_price`, `position_size_usd`, `notes`) for daily/weekly/monthly real-money PnL stats (authenticated) |
| PATCH `/predictions/{id}/notifications` | Update per-prediction **Watcher** web/email notification settings stored in `signals_snapshot.notification_settings` (authenticated) |
| GET `/predictions/{id}` | Fetch a single saved AI prediction and its targets (authenticated, Phase 7) |
| DELETE `/predictions/{id}` | Delete a saved AI prediction owned by the authenticated user (Phase 7) |

## News (`/api/v1/news`)
| Method & Path | Purpose |
|---|---|
| GET `/news?symbol=` | News feed, optionally filtered by coin |
| GET `/news/listings` | New listing/delisting news (FR-28) |

## Alerts (`/api/v1/alerts`)
| Method & Path | Purpose |
|---|---|
| GET `/alerts` | List the user's active and triggered SL/target proximity alerts + `triggered_count` (FR-44, Phase 9; uses an in-memory fallback when migration `0007` is pending) |
| POST `/alerts` | Create an alert (`price_near_sl`, `price_near_target`, `price_above`, `price_below` with `proximity_percent`, FR-44, Phase 9) |
| POST `/alerts/check` | Check the user's active alerts against live market prices and trigger matching ones (FR-44, Phase 9) |
| POST `/alerts/test-email` | Send a test notification email via Brevo (or log preview in local dev) to verify notification preferences (authenticated) |
| DELETE `/alerts/{id}` | Remove an alert (Phase 9) |

## Learn (`/api/v1/learn`)
| Method & Path | Purpose |
|---|---|
| GET `/learn` | Full curriculum index |
| GET `/learn/{lesson_slug}` | A single lesson's content |

## Real-Time Updates (Exchange WebSockets & SSE/Polling)
| Channel / Event | Direction | Purpose |
|---|---|---|
| Exchange public WebSocket (`kline`) | exchange -> client | Live 1–2s price/candle ticks directly in the browser for the active symbol/timeframe |
| `prediction_update` | server -> client | A new or revised prediction for a subscribed symbol (via SSE/polling) |
| `alert_triggered` | server -> client | An alert condition has fired |

Authenticated backend streams/polls pass the JWT access token in the `Authorization: Bearer <token>` header.

## Conventions
- All timestamps are ISO 8601 UTC.
- All monetary/price values are returned as strings to avoid floating-point precision issues (parse as `Decimal` client-side).
- Error responses follow `{ "error": { "code": "...", "message": "..." } }`.
- Every prediction response includes a disclaimer field stating it is not financial advice (NFR-7).
