import { IntegrationsWebhooks } from './IntegrationsWebhooks';

/**
 * Workspace Admin → Integrations. Each integration is its own section so new
 * integrations can be added without touching the others.
 */
export function IntegrationsPanel() {
  return (
    <div className="space-y-4">
      <IntegrationsWebhooks />
    </div>
  );
}
