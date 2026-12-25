import { refuse } from "./answer";
import { toStop, UnansweredCommit } from "./failure";

const HOST = "cluster0-shard-00-01.abcde.example.net";
const COMMANDS = { help: "bin/skkuverse-server --help", history: "bin/skkuverse-server history", redact: (text: string) => text.replaceAll(HOST, "<redacted>") };

const driverError = (name: string, message: string, code?: number | string): Error => Object.assign(new Error(message), { name, ...(code !== undefined && { code }) });

const stopOf = (thrown: unknown) => toStop(thrown, COMMANDS);

describe("toStop", () => {
  it("names the operation and the collection a login has no right to, without the driver's message or a second try", () => {
    const denied = stopOf(driverError("MongoServerError", `user is not allowed to do action [insert] on [content_main.data_changes] at ${HOST}`, 8000));

    expect(denied).toEqual({
      answer: "refused",
      why: 'the database login this command runs with may not do "insert" on the collection data_changes; it takes a login that has that right',
    });
  });

  it("tells a missing right by the server's own code too, whatever its words are", () => {
    const denied = stopOf(driverError("MongoServerError", `not authorized on content_main to execute command { update: "datasets" }`, 13));

    expect(denied).toMatchObject({ answer: "refused", why: expect.stringContaining("may not do this operation on this collection") });
    expect(JSON.stringify(denied)).not.toContain("content_main");
  });

  it.each([
    ["a hosted cluster's wrong password", 8000, "bad auth : authentication failed"],
    ["a server's own wrong password", 18, "Authentication failed."],
  ])("says of %s that the login was refused", (_label, code, message) => {
    expect(stopOf(driverError("MongoServerError", message, code))).toMatchObject({ answer: "refused", why: expect.stringContaining("refused the login") });
  });

  it.each([
    ["an unreachable server", driverError("MongoServerSelectionError", `connect ECONNREFUSED ${HOST}:27017`)],
    ["a name nobody knows", driverError("Error", `querySrv ENOTFOUND _mongodb._tcp.${HOST}`, "ENOTFOUND")],
  ])("says of %s that trying again may help, and never its address", (_label, error) => {
    const failed = stopOf(error);

    expect(failed.answer).toBe("failed");
    expect(JSON.stringify(failed)).not.toContain(HOST);
  });

  it("points to the history when the database never said whether a change is stored", () => {
    const unanswered = stopOf(new UnansweredCommit(driverError("MongoNetworkError", `connection to ${HOST} closed`)));

    expect(unanswered).toEqual({ answer: "failed", why: expect.stringContaining("never said whether it is"), wrote: "unknown", next: [COMMANDS.history] });
    expect(JSON.stringify(unanswered)).not.toContain(HOST);
  });

  it("shows the trace of an error nobody expected without a host in it", () => {
    const bug = stopOf(new TypeError(`cannot read ${HOST}`));

    expect(bug.problems?.[0]?.message).toBe("TypeError: cannot read <redacted>");
  });

  it("passes a refusal on as it is, and calls anything else a bug", () => {
    expect(stopOf(refuse({ why: "no such thing" }))).toEqual({ answer: "refused", why: "no such thing" });
    expect(stopOf(new TypeError("x is undefined"))).toMatchObject({ answer: "failed", why: expect.stringContaining("bug") });
  });
});
