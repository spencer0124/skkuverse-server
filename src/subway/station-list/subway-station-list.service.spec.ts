import { stationCoordsFixture, storedStationCoordsRepository, storedStationCoordsService } from "../../../__tests__/helpers/subway/station-coords";
import { SubwayStationsService } from "../stations/subway-stations.service";
import { SubwayStationListService } from "./subway-station-list.service";

const SERVED_ORDER = ["sungkyunkwan", "hyehwa", "jeongja", "jamsil", "dogok", "gangnam", "yangjae", "gwanggyo-jungang", "sadang", "geumjeong", "jongno-5-ga", "migeum", "bokjeong", "garak-market", "songpa"];

const serviceOver = (coordsRepository = storedStationCoordsRepository()) => new SubwayStationListService(new SubwayStationsService(), storedStationCoordsService(coordsRepository));

describe("SubwayStationListService.listStations", () => {
  it("lists every served station in order, each with its own coords, in the request language", async () => {
    const service = serviceOver();

    const { stations } = await service.listStations("en");

    expect(stations.map(({ id, coords }) => [id, coords])).toEqual(SERVED_ORDER.map((id) => [id, stationCoordsFixture().stations[id]]));
    expect(stations[1]?.title).toBe("Hyehwa Station");
  });

  it("lists a station the stored revision lacks with null coords, keeping the others'", async () => {
    const lacking = stationCoordsFixture();
    delete lacking.stations.gangnam;
    const service = serviceOver(storedStationCoordsRepository(lacking));

    const { stations } = await service.listStations("ko");

    expect(stations.map(({ id }) => id)).toEqual(SERVED_ORDER);
    expect(stations.find(({ id }) => id === "gangnam")?.coords).toBeNull();
    expect(stations.find(({ id }) => id === "yangjae")?.coords).toEqual({ lat: 37.484143, lng: 127.034278 });
  });

  it("lists every station with null coords while the stored coords cannot be read", async () => {
    const unreadable = storedStationCoordsRepository();
    unreadable.failWith = new Error("connection reset");
    const service = serviceOver(unreadable);

    const { stations } = await service.listStations("ko");

    expect(stations.map(({ id, coords }) => [id, coords])).toEqual(SERVED_ORDER.map((id) => [id, null]));
  });
});
