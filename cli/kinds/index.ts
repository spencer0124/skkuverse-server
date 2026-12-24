import appVersion from "./app-version";
import busLanePath from "./bus-lane-path";
import campusBanners from "./campus-banners";
import festival from "./festival";
import festivalPlaces from "./festival-places";
import festivalWindow from "./festival-window";
import game from "./game";
import homeBanners from "./home-banners";
import homeSections from "./home-sections";
import hsscPath from "./hssc-path";
import hsscStations from "./hssc-stations";
import jongroRoute from "./jongro-route";
import jongroStop from "./jongro-stop";
import journeyRoutes from "./journey-routes";
import type { Kind } from "./kind";
import miniApp from "./mini-app";
import restDay from "./rest-day";
import shuttleException from "./shuttle-exception";
import shuttleNotice from "./shuttle-notice";
import shuttleRoute from "./shuttle-route";
import stationPin from "./station-pin";
import stop from "./stop";
import stopArea from "./stop-area";
import subwayTimetable from "./subway-timetable";
import subwayTopology from "./subway-topology";
import taxiPlace from "./taxi-place";
import taxiPlaceOrder from "./taxi-place-order";
import transitTab from "./transit-tab";

/** Every kind, in the order `list` prints them. Kinds that share a dataset are written in this order too. */
export const KINDS: readonly Kind[] = [
  homeBanners,
  homeSections,
  campusBanners,
  transitTab,
  shuttleException,
  shuttleNotice,
  shuttleRoute,
  restDay,
  stop,
  stopArea,
  hsscStations,
  jongroRoute,
  jongroStop,
  hsscPath,
  busLanePath,
  stationPin,
  subwayTimetable,
  subwayTopology,
  journeyRoutes,
  festival,
  festivalPlaces,
  festivalWindow,
  miniApp,
  game,
  taxiPlace,
  taxiPlaceOrder,
  appVersion,
];
