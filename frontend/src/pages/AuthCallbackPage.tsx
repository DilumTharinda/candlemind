import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";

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

    // Clear token from URL hash immediately after capturing it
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
    <main className="mx-auto flex min-h-screen max-w-md flex-col items-center justify-center px-6 text-center">
      {error ? (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-6 text-sm text-rose-200">
          <p>{error}</p>
          <button
            type="button"
            onClick={() => navigate("/login", { replace: true })}
            className="mt-4 rounded-lg bg-slate-800 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-700"
          >
            Back to Sign In
          </button>
        </div>
      ) : (
        <p className="text-sm text-slate-300">Completing Google sign-in...</p>
      )}
    </main>
  );
}
