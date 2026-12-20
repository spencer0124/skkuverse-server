import { FakeSubwaySeoulApiClient } from "../../../__tests__/helpers/fakes/subway/subway-seoul-api.client.fake";
import { asReal } from "../../../__tests__/helpers/fakes/public-of";
import { SubwaySeoulApiError } from "./subway-seoul-api.error";
import type { SubwaySeoulApiClient } from "./subway-seoul-api.client";
import { SubwaySeoulApiService } from "./subway-seoul-api.service";

const LINE_1_PLATFORM_IDS = { platformIdByStatnId: new Map([["1001080153", "KR-1-P153"]]), platformIdByName: new Map([["화서", "KR-1-P154"]]) };
const PLATFORM_BY_STATN_ID = new Map([["1001080153", { platformId: "KR-1-P153", trainNumbers: "timetable" as const }]]);

function setup() {
  const client = new FakeSubwaySeoulApiClient();
  return { client, service: new SubwaySeoulApiService(asReal<SubwaySeoulApiClient>(client)) };
}

describe("SubwaySeoulApiService.listLineEvents", () => {
  it("asks for the line's positions once and maps them to train events", async () => {
    // Arrange
    const { client, service } = setup();
    client.positions.set("1호선", [
      { trainNo: "0493", statnId: "1001080153", statnNm: "성균관대", statnTnm: "서동탄", updnLine: "1", trainSttus: "1", recptnDt: "2026-10-16 20:44:10" },
      { trainNo: "0509", statnId: "1001000132", statnNm: "시청", statnTnm: "서동탄", updnLine: "1", trainSttus: "1", recptnDt: "2026-10-16 20:44:11" },
    ]);

    // Act
    const events = await service.listLineEvents("1호선", LINE_1_PLATFORM_IDS, "timetable");

    // Assert
    expect(client.calls).toEqual(["realtimePosition 1호선"]);
    expect(events).toEqual([
      { trainNo: "0493", platformId: "KR-1-P153", state: "arrived", stateChangedAt: new Date("2026-10-16T11:44:10Z"), destination: "서동탄" },
    ]);
  });

  it("rejects with the client's error", async () => {
    // Arrange
    const { client, service } = setup();
    client.positions.set("1호선", new SubwaySeoulApiError("realtimePosition: HTTP 500", 500, "ERR_BAD_RESPONSE"));

    // Act & Assert
    await expect(service.listLineEvents("1호선", LINE_1_PLATFORM_IDS, "timetable")).rejects.toMatchObject({ status: 500, code: "ERR_BAD_RESPONSE" });
  });
});

describe("SubwaySeoulApiService.listStationCountdownRows", () => {
  it("asks for the station's arrivals once and maps them to countdown rows", async () => {
    // Arrange
    const { client, service } = setup();
    client.arrivals.set("성균관대", [{ subwayId: "1001", btrainNo: "0493", statnId: "1001080153", statnNm: "성균관대", barvlDt: "120", recptnDt: "2026-10-16 20:44:10" }]);

    // Act
    const countdownRows = await service.listStationCountdownRows("성균관대", PLATFORM_BY_STATN_ID, new Date("2026-10-16T11:44:30Z"));

    // Assert
    expect(client.calls).toEqual(["realtimeStationArrival 성균관대"]);
    expect(countdownRows).toEqual([
      { trainNo: "0493", platformId: "KR-1-P153", generatedAt: new Date("2026-10-16T11:44:10Z"), remainingSec: 120 },
    ]);
  });
});
