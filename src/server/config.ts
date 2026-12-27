import path from "node:path";

export const DEFAULT_PRODUCTION_PASSPHRASE = "purple phoenix";

export interface AppConfig {
  port: number;
  dataDir: string;
  audioDir: string;
  imageDir: string;
  dbPath: string;
  appPassword: string | null;
  geminiApiKey: string | null;
  clientDistDir: string;
  encryptionSeed: string;
}

export function loadConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  const port = overrides.port ?? (Number(process.env.PORT) || 3000);
  const isRailway = Boolean(process.env.RAILWAY_ENVIRONMENT_ID);
  const defaultDataDir = isRailway ? "/data" : path.resolve("./data");
  const dataDir = overrides.dataDir ?? (process.env.DATA_DIR || defaultDataDir);
  const audioDir = overrides.audioDir ?? path.join(dataDir, "audio");
  const imageDir = overrides.imageDir ?? path.join(dataDir, "images");
  const dbPath = overrides.dbPath ?? path.join(dataDir, "resonare.db");

  const envPassphrase = (process.env.APP_PASSPHRASE ?? process.env.APP_PASSWORD ?? "").trim();
  const rawPassword =
    overrides.appPassword !== undefined
      ? overrides.appPassword
      : envPassphrase || (isRailway ? DEFAULT_PRODUCTION_PASSPHRASE : "");
  const appPassword =
    rawPassword && rawPassword.trim().length > 0 ? rawPassword.trim() : null;

  const rawKey =
    overrides.geminiApiKey !== undefined
      ? overrides.geminiApiKey
      : (process.env.GEMINI_API_KEY ?? "");
  const geminiApiKey = rawKey && rawKey.trim().length > 0 ? rawKey.trim() : null;
  const clientDistDir = overrides.clientDistDir ?? path.resolve("./dist/client");
  const encryptionSeed =
    overrides.encryptionSeed ??
    (process.env.SESSION_SECRET || appPassword || "resonare-local-encryption-seed");

  return {
    port,
    dataDir,
    audioDir,
    imageDir,
    dbPath,
    appPassword,
    geminiApiKey,
    clientDistDir,
    encryptionSeed,
  };
}
