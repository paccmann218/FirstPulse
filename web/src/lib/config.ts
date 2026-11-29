export interface Team {
  id: string;
  name: string;
  area: string;
  color: string;
  center: [number, number];
  polygon: [number, number][];
}

export interface AppConfig {
  stage: string;
  apiUrl: string;
  region: string;
  userPoolId: string;
  userPoolClientId: string;
  mapKey: string;
  vapidPublicKey: string;
  teams: Team[];
  /** Public demo responder, present only when the stage ships one (one-click sign-in for judges). */
  demo?: { email: string; password: string };
}

let cached: Promise<AppConfig> | null = null;

/** Runtime config is written next to the site by CDK (config.json); config.dev.json is for local dev. */
export function loadConfig(): Promise<AppConfig> {
  if (!cached) {
    cached = (async () => {
      for (const path of ['/config.json', '/config.dev.json']) {
        try {
          const r = await fetch(path, { cache: 'no-store' });
          if (r.ok && (r.headers.get('content-type') || '').includes('json')) {
            const cfg = (await r.json()) as AppConfig;
            cfg.apiUrl = cfg.apiUrl.replace(/\/$/, '');
            return cfg;
          }
        } catch {
          /* try next */
        }
      }
      throw new Error('FirstSignal config not found');
    })();
  }
  return cached;
}

export function mapStyleUrl(cfg: AppConfig, style: 'Standard' | 'Monochrome' = 'Monochrome') {
  return `https://maps.geo.${cfg.region}.amazonaws.com/v2/styles/${style}/descriptor?key=${cfg.mapKey}&color-scheme=Light`;
}
