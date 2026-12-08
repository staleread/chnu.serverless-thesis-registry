export interface PolicySources {
  attached: string[];
  saved: string[];
  override?: string[];
}

/** Decides which managed policies the cleanup may delete. */
export class PolicyCandidates {
  constructor(private readonly account: string) {}

  /** Customer-managed policies of this account only; AWS-managed ones are never candidates. */
  isOwn(arn: string): boolean {
    return arn.startsWith(`arn:aws:iam::${this.account}:policy/`);
  }

  resolve({ attached, saved, override }: PolicySources): string[] {
    if (override) {
      const foreign = override.find((arn) => !this.isOwn(arn));

      if (foreign !== undefined) {
        throw new Error(`POLICY_ARNS: '${foreign}' is not a customer-managed policy of account ${this.account}`);
      }

      return [...new Set(override)];
    }

    return [...new Set([...attached, ...saved].filter((arn) => this.isOwn(arn)))];
  }
}
