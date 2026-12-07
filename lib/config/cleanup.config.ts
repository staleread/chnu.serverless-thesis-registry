export interface CleanupConfig {
  /** Delete exactly these customer-managed policies instead of the discovered / saved ones. */
  policyArns?: string[];
}

export function loadCleanupConfig(env: NodeJS.ProcessEnv): CleanupConfig {
  const raw = env.POLICY_ARNS?.trim();

  return raw ? { policyArns: raw.split(/\s+/) } : {};
}
