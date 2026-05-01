export function bindUI(scene) {
  const els = {
    pressure: document.querySelector('#pressure'),
    viscosity: document.querySelector('#viscosity'),
    memory: document.querySelector('#memory'),
    pressureValue: document.querySelector('#pressureValue'),
    viscosityValue: document.querySelector('#viscosityValue'),
    memoryValue: document.querySelector('#memoryValue'),
    pulse: document.querySelector('#pulseBtn'),
    reset: document.querySelector('#resetBtn'),
    energy: document.querySelector('#energyMetric'),
    silt: document.querySelector('#siltMetric'),
    memoryMetric: document.querySelector('#memoryMetric'),
    status: document.querySelector('#statusText'),
  };

  const setStatus = (text) => {
    els.status.textContent = text;
  };

  const bindRange = (name, el, output, label) => {
    output.textContent = Number(el.value).toFixed(2);
    el.addEventListener('input', () => {
      scene.setParam(name, el.value);
      output.textContent = Number(el.value).toFixed(2);
      setStatus(`${label} set to ${Number(el.value).toFixed(2)}`);
    });
  };

  bindRange('pressure', els.pressure, els.pressureValue, 'tide pressure');
  bindRange('viscosity', els.viscosity, els.viscosityValue, 'silt viscosity');
  bindRange('memory', els.memory, els.memoryValue, 'gate memory');

  els.pulse.addEventListener('click', () => {
    scene.releasePulse();
    setStatus('manual tide pulse released');
  });

  els.reset.addEventListener('click', () => {
    scene.reset();
    setStatus('silt field reseeded');
  });

  document.addEventListener('keydown', (event) => {
    if (event.target?.matches?.('input, button')) return;
    if (event.code === 'Space') {
      event.preventDefault();
      els.pulse.click();
    }
    if (event.key.toLowerCase() === 'r') {
      event.preventDefault();
      els.reset.click();
    }
    if (event.key === '1') els.pressure.focus();
    if (event.key === '2') els.viscosity.focus();
    if (event.key === '3') els.memory.focus();
  });

  const updateMetrics = (metrics) => {
    els.energy.textContent = metrics.energy.toFixed(3);
    els.silt.textContent = metrics.silt.toFixed(3);
    els.memoryMetric.textContent = metrics.memory.toFixed(3);
    if (metrics.frame % 120 === 0) {
      setStatus(metrics.fallback ? 'canvas fallback running' : `vault active · height ${metrics.minHeight.toFixed(2)}–${metrics.maxHeight.toFixed(2)}`);
    }
  };

  return { updateMetrics, setStatus };
}
