import { type Db, MongoClient } from "mongodb";
import { type Checkout, DATABASES, makeCheckout } from "../helpers/cli/checkout";
import { Shortcut } from "../helpers/cli/shortcut";
import { MONGOD_STOP_TIMEOUT_MS, startThreeMembers } from "../helpers/mongod";

type StoredData = typeof import("../helpers/cli/stored-data");
type ThreeMembers = Awaited<ReturnType<typeof startThreeMembers>>;

const SLOW_MS = 180_000;
jest.setTimeout(SLOW_MS);

let members: ThreeMembers;
let client: MongoClient;
let checkout: Checkout;
let env: Record<string, string>;

const onMember = async <T>(port: number, ask: (admin: Db) => Promise<T>): Promise<T> => {
  const direct = await MongoClient.connect(`mongodb://127.0.0.1:${port}/?directConnection=true`);
  try {
    return await ask(direct.db("admin"));
  } finally {
    await direct.close();
  }
};

const isPrimary = (port: number): Promise<boolean> => onMember(port, async (admin) => (await admin.command({ hello: 1 })).isWritablePrimary === true);

/** The members still vote, but take nothing over any more, as when replication stalls. */
const copying = (port: number, isOn: boolean): Promise<unknown> => onMember(port, (admin) => admin.command({ configureFailPoint: "stopReplProducer", mode: isOn ? "off" : "alwaysOn" }));

beforeAll(async () => {
  members = await startThreeMembers();
  client = await MongoClient.connect(members.uri);
  const { storeEveryDataset } = require("../helpers/cli/stored-data") as StoredData;
  await storeEveryDataset(client);
  checkout = makeCheckout();
  env = { ...DATABASES, MONGO_URL: members.uri };
}, SLOW_MS);

afterAll(async () => {
  checkout?.remove();
  await client?.close();
  await members?.stop();
}, MONGOD_STOP_TIMEOUT_MS * 2);

it("a change that only the primary holds is not told as stored, by the command or by the history, until a majority holds it", async () => {
  const shortcut = new Shortcut({ checkout, client, env });
  const words = await shortcut.previewed("apply", await shortcut.open({ "stop/jeongja-exit3": (stop) => void (stop.name.en = "Mine") }));
  const primaries = await Promise.all(members.ports.map(isPrimary));
  const others = members.ports.filter((_, i) => !primaries[i]);

  for (const port of others) await copying(port, false);
  const unknown = await checkout.run(words, env);
  const meanwhile = await checkout.run(["history"], env);
  for (const port of others) await copying(port, true);
  await client.db("content").command({ insert: "written_by_all", documents: [{ _id: 1 }], writeConcern: { w: 3 } });
  const afterwards = await checkout.run(["history"], env);

  expect(others).toHaveLength(2);
  expect(unknown).toMatchObject({ code: 2, out: "", err: expect.stringMatching(/^FAILED .*The change may have been stored\.\nnext .* history\n$/) });
  expect(meanwhile.out).toBe("No change is recorded in production.\n");
  expect(afterwards.out).toMatch(/^change 1 /);
});
