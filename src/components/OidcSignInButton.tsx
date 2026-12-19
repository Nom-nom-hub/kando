import { useEffect, useState } from 'react';
import { KeyRound } from 'lucide-react';

interface OidcConfig {
  enabled: boolean;
  displayName: string;
  loginUrl: string;
}

/**
 * Single sign-on button for self-hosted servers. It asks the server whether
 * OIDC is configured and renders nothing when it is not, so hosted mode and
 * plain password installs never see it.
 */
export function OidcSignInButton() {
  const [config, setConfig] = useState<OidcConfig | null>(null);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const res = await fetch('/api/auth/oidc/config', { credentials: 'same-origin' });
        if (!res.ok) return;
        const data = (await res.json()) as Partial<OidcConfig>;
        if (!active) return;
        if (data.enabled && data.loginUrl) {
          setConfig({
            enabled: true,
            displayName: data.displayName || 'Single sign-on',
            loginUrl: data.loginUrl,
          });
        }
      } catch {
        // Older servers have no OIDC route; keep the button hidden.
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  if (!config?.enabled) return null;

  return (
    <div className="mb-5">
      <a
        href={config.loginUrl}
        data-testid="oidc-sign-in"
        className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-full border border-line-strong bg-paper px-5 text-sm font-bold text-ink transition hover:bg-canvas"
      >
        <KeyRound size={16} aria-hidden="true" />
        Sign in with {config.displayName}
      </a>
      <div className="mt-5 flex items-center gap-3" aria-hidden="true">
        <span className="h-px flex-1 bg-line" />
        <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-muted">or use password</span>
        <span className="h-px flex-1 bg-line" />
      </div>
    </div>
  );
}
