// Starts the game. Module evaluation order follows the imports below: each module only depends on earlier ones.
import "./renderer";
import "./materials";
import "./terrain";
import "./machines";
import "./environment";
import "./fleet";
import "./terrainAdherence";
import "./particles";
import "./actions";
import "./input";
import "./scada";
import { registerController } from "../state/controller";
import { setState } from "../state/store";
import { camera, renderer } from "./renderer";
import { cycleCamera, loadGlb, selectUnit, toggleWeather, unstuckActive, updateActionBar } from "./actions";
import { drawMap } from "./scada";
import { startLoop } from "./simulation";
import { units } from "./fleet";

registerController({
  selectUnit,
  cycleCamera,
  unstuck: unstuckActive,
  toggleWeather,
  drawMap,
  loadGlb
});

setState({ units: units.map((u) => ({ code: u.code, name: u.name, role: u.role, fuel: u.fuel, wear: u.wear })) });
selectUnit(0);
updateActionBar();

window.addEventListener("resize", () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

startLoop();
