import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";

import { CandleMindLogo } from "../components/CandleMindLogo";
import { useAuth } from "../context/AuthContext";

export function AuthCallbackPage() {
  const { completeOAuthWithRefreshToken } = useAuth();
  const navigate = useNavigate();
  const handledRef = useRef(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (handledRef.current) return;
    handledRef.current = true;

    const hash = window.location.hash.replace(/^#/, "");
    const params = new URLSearchParams(hash);
    const refreshToken = params.get("refresh_token");

    window.history.replaceState(null, "", window.location.pathname);

    if (!refreshToken) {
      setError("Google sign-in did not return a valid session.");
      return;
    }

    completeOAuthWithRefreshToken(refreshToken)
      .then(() => navigate("/dashboard", { replace: true }))
      .catch(() =>
        setError("Could not complete Google sign-in. Please try again.")
      );
  }, [completeOAuthWithRefreshToken, navigate]);

  return (
    <main className="mx-auto flex min-h-screen flex-col items-center justify-center bg-canvas px-6 text-center text-ink">
      <div className="mb-6">
        <CandleMindLogo />
      </div>
      {error ? (
        <div className="w-full max-w-sm rounded-xl border border-rose-500/40 bg-rose-500/10 p-6 text-sm text-rose-500 dark:text-rose-200">
          <p>{error}</p>
          <button
            type="button"
            onClick={() => navigate("/login", { replace: true })}
            className="mt-4 rounded-lg bg-brand px-4 py-2 text-xs font-semibold text-brand-fg transition hover:bg-brand-hover"
          >
            Back to Log in
          </button>
        </div>
      ) : (
        <div className="w-full max-w-sm rounded-2xl border border-subtle bg-surface p-5 text-left shadow-sm">
          <div className="mb-2 flex items-center gap-2 text-xs font-medium text-ink">
            <span className="h-2 w-2 animate-pulse rounded-full bg-brand" />
            Completing Google sign-in...
          </div>
          <div className="screener-scan-bar h-1.5 w-full rounded-full" />
        </div>
      )}
    </main>
  );
}
