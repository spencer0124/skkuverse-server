import type { PollerRegistryService } from "../../../scheduling/poller-registry.service";
import { BusRealtimeHsscPoller } from "./bus-realtime-hssc.poller";
import type { BusRealtimeHsscService } from "./bus-realtime-hssc.service";

const refresh = jest.fn();
const registerPoller = jest.fn();
const registry = { registerPoller } as unknown as PollerRegistryService;
const hssc = { refresh } as unknown as BusRealtimeHsscService;

beforeEach(() => {
  jest.clearAllMocks();
});

describe("BusRealtimeHsscPoller.onModuleInit", () => {
  it("registers a 10s 'hssc' poller", () => {
    new BusRealtimeHsscPoller(registry, hssc).onModuleInit();

    expect(registerPoller).toHaveBeenCalledWith(expect.any(Function), 10000, "hssc");
  });

  it("rejects a tick when the refresh rejects", async () => {
    refresh.mockRejectedValue(new Error("Network error"));
    new BusRealtimeHsscPoller(registry, hssc).onModuleInit();
    const tick = registerPoller.mock.calls[0]![0] as () => Promise<void>;

    await expect(tick()).rejects.toThrow("Network error");
  });
});
