import { clampZoom, fitWidth } from "./viewport-controls.js";

const unit = (n) => Math.max(0, Math.min(1, n));

export function linkedViewportPose(area, paper) {
  return {
    x: unit((area.left + area.width / 2 - paper.left) / paper.width),
    y: unit((area.top + area.height / 2 - paper.top) / paper.height),
    zoom: paper.width / fitWidth(area.width),
  };
}

export function linkedViewportScale(pose, viewportWidth, pageWidth) {
  return clampZoom(pose.zoom * fitWidth(viewportWidth) / pageWidth);
}
