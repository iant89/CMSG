import { ActionBar } from "./ActionBar";
import { BootErrorOverlay } from "./BootErrorOverlay";
import { FleetDrawer } from "./FleetDrawer";
import { GlbModal } from "./GlbModal";
import { Hud } from "./Hud";
import { MapModal } from "./MapModal";
import { Toast } from "./Toast";

export function App() {
  return (
    <>
      <canvas id="webgl-canvas" tabIndex={0} />
      <Hud />
      <ActionBar />
      <Toast />
      <FleetDrawer />
      <MapModal />
      <GlbModal />
      <BootErrorOverlay />
    </>
  );
}
