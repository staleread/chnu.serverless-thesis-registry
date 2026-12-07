export interface AppConfig {
  tableName: string;
}

export function loadAppConfig(env: NodeJS.ProcessEnv): AppConfig {
  const tableName = env.TABLE_NAME;

  if (!tableName) {
    throw new Error("TABLE_NAME environment variable is not set");
  }

  return { tableName };
}
