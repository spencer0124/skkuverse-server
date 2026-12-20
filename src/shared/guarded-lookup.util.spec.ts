import { createGuardedLookup } from "./guarded-lookup.util";
import { OutboundBlockedError } from "./outbound-blocked.error";

describe("createGuardedLookup", () => {
  function fakeResolver(addresses: { address: string; family: number }[]) {
    return jest.fn((_host: string, _opts: unknown, cb: (err: null, a: typeof addresses) => void) =>
      cb(null, addresses),
    );
  }

  it("passes through when every address is public (single-address form)", (done) => {
    const lookup = createGuardedLookup(fakeResolver([{ address: "115.145.129.35", family: 4 }]));

    lookup("www.skku.edu", {}, (err, address, family) => {
      expect(err).toBeNull();
      expect(address).toBe("115.145.129.35");
      expect(family).toBe(4);
      done();
    });
  });

  it("returns the full list when the caller asks for all addresses", (done) => {
    const list = [
      { address: "115.145.129.35", family: 4 },
      { address: "2001:4860:4860::8888", family: 6 },
    ];

    const lookup = createGuardedLookup(fakeResolver(list));

    lookup("www.skku.edu", { all: true }, (err, address) => {
      expect(err).toBeNull();
      expect(address).toEqual(list);
      done();
    });
  });

  it.each(["127.0.0.1", "172.18.0.3", "169.254.169.254", "::1"])(
    "rejects a hostname resolving to %s",
    (ip, done: jest.DoneCallback) => {
      const lookup = createGuardedLookup(fakeResolver([{ address: ip, family: ip.includes(":") ? 6 : 4 }]));

      lookup("rebound.skku.edu", {}, (err) => {
        expect(err).toBeInstanceOf(OutboundBlockedError);
        done();
      });
    },
  );

  it("rejects when any one of several addresses is private", (done) => {
    const lookup = createGuardedLookup(
      fakeResolver([
        { address: "115.145.129.35", family: 4 },
        { address: "10.0.0.1", family: 4 },
      ]),
    );

    lookup("mixed.skku.edu", {}, (err) => {
      expect(err).toBeInstanceOf(OutboundBlockedError);
      done();
    });
  });
});
