import type { SetTiers } from "./setTiers";

export class TierSaver {
  latest: SetTiers;
  private saved: SetTiers;

  constructor(
    initial: SetTiers,
    private write: (tiers: SetTiers, previous: SetTiers) => Promise<void>,
    private onOutcome: (failed: boolean) => void,
  ) {
    this.latest = initial;
    this.saved = initial;
  }

  flush(): Promise<void> {
    if (this.latest !== this.saved) {
      lastSave = lastSave.then(() => this.saveLatest());
    }
    return lastSave;
  }

  private async saveLatest() {
    const next = this.latest;
    if (next === this.saved) {
      return;
    }
    try {
      await this.write(next, this.saved);
      this.saved = next;
      this.onOutcome(false);
    } catch (failure) {
      console.warn((failure as Error).message);
      this.onOutcome(true);
    }
  }
}

export const pendingSave = () => lastSave;

let lastSave: Promise<void> = Promise.resolve();
