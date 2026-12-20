import type { AxiosRequestConfig } from "axios";
import type { OutboundPolicy, OutboundPurpose } from "../../../../src/perimeter/perimeter.ports";
import type { PublicOf } from "../public-of";

export class FakeOutboundRefusal extends Error {}

export class FakeOutboundPolicy implements PublicOf<OutboundPolicy> {
  readonly refused = new Set<string>();
  config: AxiosRequestConfig = {};
  readonly asked: Array<{ purpose: OutboundPurpose; url: string }> = [];

  allows(purpose: OutboundPurpose, url: string): boolean {
    this.asked.push({ purpose, url });
    return !this.refused.has(url);
  }

  requestConfig(): AxiosRequestConfig {
    return { ...this.config };
  }

  isBlocked(err: unknown): boolean {
    return err instanceof FakeOutboundRefusal;
  }
}
