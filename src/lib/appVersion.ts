import packageJson from '../../package.json';

/** Version of the running web app, read from package.json at build time. */
export const APP_VERSION: string = packageJson.version;

/** Demo builds can show the footer reset shortcut. Normal app builds cannot. */
export function isDemoBuild(): boolean {
  return import.meta.env.VITE_KANDO_DEMO === '1';
}
