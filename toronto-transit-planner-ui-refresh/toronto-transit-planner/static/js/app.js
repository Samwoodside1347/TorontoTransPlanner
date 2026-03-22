const state = {
  cities: {},
  currentCityId: 'toronto',
  currentCity: null,
  map: null,
  baseLayers: {
    bounds: null,
    pois: null,
    transit: {},
  },
  proposedRouteLayer: null,
  stopLayerGroup: null,
  drawControl: null,
  stopMode: false,
  stops: [],
};

async function fetchJSON(url, options = {}) {
  const response = await fetch(url, options);
  if (!response.ok) {
    const error = await response.json().catch(() => ({ error: 'Request failed.' }));
    throw new Error(error.error || 'Request failed.');
  }
  return response.json();
}

function buildMap() {
  state.map = L.map('map', {
    zoomControl: true,
    preferCanvas: true,
  }).setView([43.7001, -79.4163], 12);

  L.tileLayer('https://{s}.basemaps.cartocdn.com/light_nolabels/{z}/{x}/{y}{r}.png', {
    maxZoom: 20,
    attribution: '&copy; OpenStreetMap contributors &copy; CARTO',
  }).addTo(state.map);

  L.tileLayer('https://{s}.basemaps.cartocdn.com/light_only_labels/{z}/{x}/{y}{r}.png', {
    maxZoom: 20,
    attribution: '&copy; OpenStreetMap contributors &copy; CARTO',
    pane: 'overlayPane',
  }).addTo(state.map);

  state.stopLayerGroup = L.layerGroup().addTo(state.map);

  state.map.on('click', (event) => {
    if (!state.stopMode) return;
    addStop(event.latlng);
  });
}

function populateCitySelect() {
  const citySelect = document.getElementById('citySelect');
  citySelect.innerHTML = '';

  Object.values(state.cities).forEach((city) => {
    const option = document.createElement('option');
    option.value = city.id;
    option.textContent = city.name;
    citySelect.appendChild(option);
  });

  citySelect.value = state.currentCityId;
}

function populateModeSelect(modes) {
  const modeSelect = document.getElementById('modeSelect');
  modeSelect.innerHTML = '';

  modes.forEach((mode) => {
    const option = document.createElement('option');
    option.value = mode;
    option.textContent = mode;
    modeSelect.appendChild(option);
  });
}

function clearBaseLayers() {
  if (state.baseLayers.bounds) {
    state.map.removeLayer(state.baseLayers.bounds);
    state.baseLayers.bounds = null;
  }

  if (state.baseLayers.pois) {
    state.map.removeLayer(state.baseLayers.pois);
    state.baseLayers.pois = null;
  }

  Object.values(state.baseLayers.transit).forEach((layer) => {
    if (layer.leafletLayer && state.map.hasLayer(layer.leafletLayer)) {
      state.map.removeLayer(layer.leafletLayer);
    }
  });
  state.baseLayers.transit = {};
}

function clearProposedRoute() {
  if (state.proposedRouteLayer) {
    state.map.removeLayer(state.proposedRouteLayer);
    state.proposedRouteLayer = null;
  }
}

function clearStops() {
  state.stops = [];
  state.stopLayerGroup.clearLayers();
}

function renderBounds(boundsGeoJSON) {
  state.baseLayers.bounds = L.geoJSON(boundsGeoJSON, {
    style: {
      color: '#243b53',
      weight: 3,
      fillColor: '#d9eef7',
      fillOpacity: 0.08,
      dashArray: '10 8',
    },
  }).addTo(state.map);

  state.map.fitBounds(state.baseLayers.bounds.getBounds(), { padding: [60, 60] });
  state.map.setMaxBounds(state.baseLayers.bounds.getBounds().pad(0.18));
}

function renderPois(poiGeoJSON) {
  state.baseLayers.pois = L.geoJSON(poiGeoJSON, {
    pointToLayer: (feature, latlng) => L.circleMarker(latlng, {
      radius: 7,
      color: '#243b53',
      weight: 2,
      fillColor: '#ffcf33',
      fillOpacity: 0.95,
    }),
    onEachFeature: (feature, layer) => {
      layer.bindPopup(`<strong>${feature.properties.name}</strong><br>${feature.properties.type}`);
    },
  }).addTo(state.map);
}

function formatRouteColor(feature, fallback) {
  const raw = feature?.properties?.ROUTE_COLOR || feature?.properties?.route_color || '';
  const clean = String(raw).replace('#', '').trim();
  if (/^[0-9A-Fa-f]{6}$/.test(clean)) {
    return `#${clean}`;
  }
  return fallback;
}

function getRouteLabel(feature) {
  const shortName = feature?.properties?.ROUTE_SHORT_NAME || feature?.properties?.route_short_name || '';
  const longName = feature?.properties?.ROUTE_LONG_NAME || feature?.properties?.route_long_name || '';
  if (shortName && longName) return `${shortName} — ${longName}`;
  return shortName || longName || 'Transit route';
}

function setTransitStatus(message, isError = false) {
  const status = document.getElementById('transitLayerStatus');
  status.textContent = message;
  status.classList.toggle('error-text', isError);
}

function buildTransitLayerToggles(layerConfigs) {
  const container = document.getElementById('transitLayerToggles');
  container.innerHTML = '';

  layerConfigs.forEach((layerConfig) => {
    const row = document.createElement('label');
    row.className = 'layer-toggle-item';
    row.innerHTML = `
      <input type="checkbox" data-layer-id="${layerConfig.id}" ${layerConfig.default_visible ? 'checked' : ''} />
      <span>
        <strong>${layerConfig.name}</strong>
        <small>${layerConfig.description || ''}</small>
      </span>
    `;
    container.appendChild(row);
  });

  container.querySelectorAll('input[type="checkbox"]').forEach((checkbox) => {
    checkbox.addEventListener('change', (event) => {
      const layerId = event.target.dataset.layerId;
      const layerRef = state.baseLayers.transit[layerId];
      if (!layerRef?.leafletLayer) return;

      if (event.target.checked) {
        layerRef.leafletLayer.addTo(state.map);
      } else if (state.map.hasLayer(layerRef.leafletLayer)) {
        state.map.removeLayer(layerRef.leafletLayer);
      }
    });
  });
}

function getLayerFallbackColor(layerConfig) {
  const name = String(layerConfig.name || '').toLowerCase();
  if (name.includes('subway') || name.includes('lrt')) return '#2a9d8f';
  if (name.includes('streetcar')) return '#f4a261';
  if (name.includes('bus')) return '#1d3557';
  return layerConfig.fallback_color || '#1565c0';
}

async function renderTransitLayers(layerConfigs, fallbackGeoJSON) {
  buildTransitLayerToggles(layerConfigs);
  setTransitStatus('Loading TTC base network...');

  const failures = [];

  await Promise.all(layerConfigs.map(async (layerConfig) => {
    try {
      const geojson = await fetchJSON(layerConfig.url);
      const leafletLayer = L.geoJSON(geojson, {
        style: (feature) => ({
          color: formatRouteColor(feature, getLayerFallbackColor(layerConfig)),
          weight: layerConfig.style?.weight ?? 4,
          opacity: layerConfig.style?.opacity ?? 0.9,
          dashArray: layerConfig.style?.dashArray || null,
          lineCap: 'round',
          lineJoin: 'round',
        }),
        onEachFeature: (feature, layer) => {
          const label = getRouteLabel(feature);
          const color = formatRouteColor(feature, getLayerFallbackColor(layerConfig));
          const popupHtml = `
            <strong>${label}</strong><br>
            ${layerConfig.name}<br>
            <span style="display:inline-block;width:12px;height:12px;background:${color};border:1px solid #333;margin-right:6px;vertical-align:middle;"></span>
            ${feature?.properties?.ROUTE_COLOR || feature?.properties?.route_color || 'default color'}
          `;
          layer.bindPopup(popupHtml);
        },
      });

      state.baseLayers.transit[layerConfig.id] = {
        config: layerConfig,
        leafletLayer,
      };

      if (layerConfig.default_visible) {
        leafletLayer.addTo(state.map);
      }
    } catch (error) {
      console.error(`Failed to load ${layerConfig.name}:`, error);
      failures.push(layerConfig.name);
    }
  }));

  if (failures.length && fallbackGeoJSON) {
    const fallbackLayer = L.geoJSON(fallbackGeoJSON, {
      style: { color: '#1565c0', weight: 5, opacity: 0.7, lineCap: 'round' },
      onEachFeature: (feature, layer) => {
        layer.bindPopup(`<strong>${feature.properties.name}</strong><br>${feature.properties.mode}`);
      },
    }).addTo(state.map);

    state.baseLayers.transit.fallback = {
      config: { id: 'fallback', name: 'Fallback network' },
      leafletLayer: fallbackLayer,
    };

    setTransitStatus(`Some official layers failed to load: ${failures.join(', ')}. Showing fallback network instead.`, true);
    return;
  }

  if (failures.length) {
    setTransitStatus(`Some official layers failed to load: ${failures.join(', ')}.`, true);
    return;
  }

  setTransitStatus('Official TTC base network loaded.');
}

function createStopMarker(latlng) {
  return L.circleMarker(latlng, {
    radius: 7,
    color: '#243b53',
    weight: 3,
    fillColor: '#ffcf33',
    fillOpacity: 1,
  });
}

function addStop(latlng) {
  state.stops.push([latlng.lng, latlng.lat]);
  createStopMarker(latlng).addTo(state.stopLayerGroup);
  updateMetrics();
}

function enableRouteDrawing() {
  if (state.drawControl) {
    state.map.removeControl(state.drawControl);
  }

  state.drawControl = new L.Control.Draw({
    draw: {
      polyline: {
        shapeOptions: {
          color: '#d62828',
          weight: 6,
          opacity: 0.95,
          lineCap: 'round',
          lineJoin: 'round',
        },
        guidelineDistance: 16,
      },
      polygon: false,
      rectangle: false,
      circle: false,
      marker: false,
      circlemarker: false,
    },
    edit: false,
  });

  state.map.addControl(state.drawControl);
}

function setStopMode(isEnabled) {
  state.stopMode = isEnabled;
  const button = document.getElementById('addStopBtn');
  button.textContent = isEnabled ? 'Stop Mode: ON' : 'Add Stops';
  button.classList.toggle('active', isEnabled);
}

function getRouteGeoJSON() {
  if (!state.proposedRouteLayer) return null;
  const route = state.proposedRouteLayer.toGeoJSON();
  route.properties = {
    mode: document.getElementById('modeSelect').value,
    city_id: state.currentCityId,
  };
  return route;
}

function updateMetrics() {
  const routeGeoJSON = getRouteGeoJSON();

  let routeLengthKm = 0;
  if (routeGeoJSON) {
    routeLengthKm = turf.length(routeGeoJSON, { units: 'kilometers' });
  }

  let avgStopSpacingKm = 0;
  if (state.stops.length > 1) {
    let spacingSum = 0;
    for (let i = 1; i < state.stops.length; i += 1) {
      const segment = turf.lineString([state.stops[i - 1], state.stops[i]]);
      spacingSum += turf.length(segment, { units: 'kilometers' });
    }
    avgStopSpacingKm = spacingSum / (state.stops.length - 1);
  }

  document.getElementById('routeLength').textContent = `${routeLengthKm.toFixed(2)} km`;
  document.getElementById('stopCount').textContent = String(state.stops.length);
  document.getElementById('stopSpacing').textContent = `${avgStopSpacingKm.toFixed(2)} km`;

  return {
    route_length_km: Number(routeLengthKm.toFixed(2)),
    stop_count: state.stops.length,
    average_stop_spacing_km: Number(avgStopSpacingKm.toFixed(2)),
    mode: document.getElementById('modeSelect').value,
  };
}

async function loadCity(cityId) {
  const payload = await fetchJSON(`/api/cities/${cityId}/map-data`);
  state.currentCityId = cityId;
  state.currentCity = payload.city;

  clearBaseLayers();
  clearProposedRoute();
  clearStops();
  setStopMode(false);
  populateModeSelect(payload.city.modes);

  renderBounds(payload.bounds);
  renderPois(payload.points_of_interest);
  await renderTransitLayers(payload.city.transit_layers || [], payload.existing_routes);
  updateMetrics();
  await loadScenarios();
}

async function loadScenarios() {
  const scenarios = await fetchJSON(`/api/scenarios?city=${state.currentCityId}`);
  const container = document.getElementById('scenarioList');
  container.innerHTML = '';

  if (!scenarios.length) {
    container.textContent = 'No saved scenarios yet.';
    return;
  }

  [...scenarios].reverse().forEach((scenario) => {
    const item = document.createElement('div');
    item.className = 'scenario-item';
    item.innerHTML = `
      <strong>${scenario.name}</strong>
      <div class="meta">${scenario.metrics.mode} · ${scenario.metrics.route_length_km} km · ${scenario.metrics.stop_count} stops</div>
    `;

    item.addEventListener('click', () => {
      clearProposedRoute();
      clearStops();
      state.proposedRouteLayer = L.geoJSON(scenario.geometry, {
        style: { color: '#d62828', weight: 6, opacity: 0.95 },
      }).addTo(state.map);

      scenario.stops.forEach(([lng, lat]) => {
        state.stops.push([lng, lat]);
        createStopMarker([lat, lng]).addTo(state.stopLayerGroup);
      });

      updateMetrics();
      state.map.fitBounds(state.proposedRouteLayer.getBounds(), { padding: [50, 50] });
    });

    container.appendChild(item);
  });
}

function registerEvents() {
  document.getElementById('citySelect').addEventListener('change', async (event) => {
    await loadCity(event.target.value);
  });

  document.getElementById('drawRouteBtn').addEventListener('click', () => {
    enableRouteDrawing();
    setStopMode(false);
  });

  document.getElementById('addStopBtn').addEventListener('click', () => {
    setStopMode(!state.stopMode);
  });

  document.getElementById('clearBtn').addEventListener('click', () => {
    clearProposedRoute();
    clearStops();
    updateMetrics();
    setStopMode(false);
  });

  document.getElementById('saveScenarioBtn').addEventListener('click', async () => {
    const name = document.getElementById('scenarioName').value.trim();
    const geometry = getRouteGeoJSON();
    const metrics = updateMetrics();

    if (!name) {
      alert('Enter a scenario name.');
      return;
    }

    if (!geometry) {
      alert('Draw a route first.');
      return;
    }

    await fetchJSON('/api/scenarios', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        city_id: state.currentCityId,
        name,
        geometry,
        stops: state.stops,
        metrics,
      }),
    });

    document.getElementById('scenarioName').value = '';
    await loadScenarios();
  });

  state.map.on(L.Draw.Event.CREATED, (event) => {
    clearProposedRoute();
    clearStops();
    state.proposedRouteLayer = event.layer.addTo(state.map);
    updateMetrics();
    setStopMode(false);
  });
}

async function init() {
  buildMap();
  state.cities = await fetchJSON('/api/cities');
  populateCitySelect();
  registerEvents();
  await loadCity(state.currentCityId);
}

init().catch((error) => {
  console.error(error);
  alert(error.message);
});
