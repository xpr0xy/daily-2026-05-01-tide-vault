import './style.css';
import { TideVaultScene } from './scene.js';
import { bindUI } from './ui.js';

const canvas = document.querySelector('#scene');
const fallbackCanvas = document.querySelector('#fallback');
let ui;

const scene = new TideVaultScene({
  canvas,
  fallbackCanvas,
  onMetrics: (metrics) => ui?.updateMetrics(metrics),
});
ui = bindUI(scene);

window.addEventListener('resize', () => scene.resize(), { passive: true });
window.addEventListener('orientationchange', () => setTimeout(() => scene.resize(), 80), { passive: true });

window.__tideVault = {
  getMetrics: () => scene.getMetrics(),
  pulse: () => scene.releasePulse(),
  reset: () => scene.reset(),
  setParam: (name, value) => scene.setParam(name, value),
};

ui.setStatus('hydraulic memory online');
