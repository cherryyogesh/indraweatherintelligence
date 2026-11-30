/**
 * INDRA Interactive Weather Map
 * Powered by Leaflet, RainViewer Public Radar API, and window.IndraWeather.
 */
(function () {
    'use strict';

    const TILE_PROVIDERS = {
        dark: {
            url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
            options: {
                attribution: '&copy; OpenStreetMap contributors',
                className: 'indra-dark-osm-tiles',
                maxZoom: 19
            }
        },
        light: {
            url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
            options: {
                attribution: '&copy; OpenStreetMap contributors',
                maxZoom: 19
            }
        },
        satellite: {
            url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
            options: {
                attribution: 'Tiles &copy; Esri &mdash; Source: Esri, Maxar, Earthstar Geographics',
                maxZoom: 19
            }
        },
        terrain: {
            url: 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',
            options: {
                attribution: 'Map data: &copy; OpenStreetMap, SRTM | Style: &copy; OpenTopoMap',
                maxZoom: 17
            }
        }
    };

    const RAINVIEWER_API = 'https://api.rainviewer.com/public/weather-maps.json';

    const state = {
        map: null,
        baseLayer: null,
        baseMode: 'auto', // 'auto' | 'satellite' | 'terrain'
        radarLayer: null,
        radarVisible: true,
        radarHost: 'https://tilecache.rainviewer.com',
        radarFrames: [],
        radarFrameIndex: 0,
        radarPlaying: false,
        radarTimer: null,
        markersLayer: null,
        markersVisible: true,
        activeBundle: null,
        cityWeatherCache: new Map(),
        searchResults: [],
        searchHighlightIdx: -1,
        feedbackTimer: null,
        hasCenteredInitial: false
    };

    function escapeHtml(str) {
        return String(str ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function showFeedback(message, durationMs = 4000) {
        const el = document.getElementById('mapFeedbackMsg');
        if (!el) return;
        el.textContent = message || '';
        if (state.feedbackTimer) {
            clearTimeout(state.feedbackTimer);
            state.feedbackTimer = null;
        }
        if (message && durationMs > 0) {
            state.feedbackTimer = setTimeout(() => {
                el.textContent = '';
            }, durationMs);
        }
    }

    function updateClock() {
        const dateEl = document.getElementById('current-date');
        const clockEl = document.getElementById('live-clock');
        const settings = window.IndraWeather.getSettings();
        const now = new Date();

        if (dateEl) {
            dateEl.textContent = now.toLocaleDateString('en-US', {
                weekday: 'short',
                month: 'short',
                day: 'numeric',
                year: 'numeric'
            });
        }
        if (clockEl) {
            clockEl.textContent = now.toLocaleTimeString('en-US', {
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit',
                hour12: settings.timeFormat !== '24h'
            });
        }
    }

    function updateThemeAndUnitUI() {
        const settings = window.IndraWeather.getSettings();
        const themeIcon = document.getElementById('themeIcon');
        if (themeIcon) {
            themeIcon.className = settings.theme === 'dark' ? 'fa-solid fa-moon' : 'fa-solid fa-sun';
        }
        const unitLabel = document.getElementById('unitToggleLabel');
        if (unitLabel) {
            unitLabel.textContent = `°${settings.tempUnit}`;
        }
    }

    function setupMobileDrawer() {
        const sidebar = document.getElementById('sidebar');
        const backdrop = document.getElementById('sidebarBackdrop');
        const openBtn = document.getElementById('mobileMenuBtn');
        const closeBtn = document.getElementById('sidebarCloseBtn');

        function setOpen(isOpen) {
            if (!sidebar || !backdrop) return;
            sidebar.classList.toggle('open', isOpen);
            backdrop.classList.toggle('open', isOpen);
            if (openBtn) openBtn.setAttribute('aria-expanded', String(isOpen));
        }

        if (openBtn) openBtn.addEventListener('click', () => setOpen(true));
        if (closeBtn) closeBtn.addEventListener('click', () => setOpen(false));
        if (backdrop) backdrop.addEventListener('click', () => setOpen(false));

        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && sidebar && sidebar.classList.contains('open')) {
                setOpen(false);
            }
        });
    }

    function applyBaseTileLayer() {
        if (!state.map) return;
        const theme = window.IndraWeather.getSettings().theme;
        const providerKey = state.baseMode === 'auto' ? (theme === 'light' ? 'light' : 'dark') : state.baseMode;
        const provider = TILE_PROVIDERS[providerKey] || TILE_PROVIDERS.dark;

        if (state.baseLayer) {
            state.map.removeLayer(state.baseLayer);
        }
        state.baseLayer = L.tileLayer(provider.url, provider.options).addTo(state.map);
        state.baseLayer.bringToBack();
    }

    function renderRadarFrame(index) {
        if (!state.map || !state.radarFrames.length) return;
        const clamped = Math.max(0, Math.min(index, state.radarFrames.length - 1));
        state.radarFrameIndex = clamped;
        const frame = state.radarFrames[clamped];

        const slider = document.getElementById('radarSlider');
        const timestampEl = document.getElementById('radarTimestamp');
        if (slider) slider.value = String(clamped);

        if (timestampEl && frame?.time) {
            const formatted = window.IndraWeather.formatTime(new Date(frame.time * 1000));
            timestampEl.textContent = frame.isNowcast ? `${formatted} (Fcst)` : formatted;
        }

        if (!state.radarVisible) {
            if (state.radarLayer && state.map.hasLayer(state.radarLayer)) {
                state.map.removeLayer(state.radarLayer);
            }
            return;
        }

        const tileUrl = `${state.radarHost}${frame.path}/256/{z}/{x}/{y}/2/1_1.png`;
        if (state.radarLayer) {
            state.map.removeLayer(state.radarLayer);
        }
        state.radarLayer = L.tileLayer(tileUrl, {
            opacity: 0.65,
            maxNativeZoom: 7,
            maxZoom: 20,
            zIndex: 400,
            attribution: 'Radar &copy; RainViewer'
        }).addTo(state.map);
    }

    function stopRadarAnimation() {
        state.radarPlaying = false;
        if (state.radarTimer) {
            clearInterval(state.radarTimer);
            state.radarTimer = null;
        }
        const playBtn = document.getElementById('btnRadarPlay');
        const playIcon = document.getElementById('radarPlayIcon');
        if (playBtn) playBtn.classList.remove('playing');
        if (playIcon) playIcon.className = 'fa-solid fa-play';
    }

    function startRadarAnimation() {
        if (!state.radarFrames.length || !state.radarVisible) return;
        stopRadarAnimation();
        state.radarPlaying = true;
        const playBtn = document.getElementById('btnRadarPlay');
        const playIcon = document.getElementById('radarPlayIcon');
        if (playBtn) playBtn.classList.add('playing');
        if (playIcon) playIcon.className = 'fa-solid fa-pause';

        state.radarTimer = setInterval(() => {
            const next = (state.radarFrameIndex + 1) % state.radarFrames.length;
            renderRadarFrame(next);
        }, 850);
    }

    async function loadRainViewerRadar() {
        const dot = document.getElementById('radarStatusDot');
        const statusText = document.getElementById('radarStatusText');
        const slider = document.getElementById('radarSlider');

        try {
            const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
            const timer = controller ? setTimeout(() => controller.abort(), 8000) : null;
            const res = await fetch(RAINVIEWER_API, { signal: controller ? controller.signal : undefined });
            if (timer) clearTimeout(timer);
            if (!res.ok) throw new Error(`HTTP ${res.status}`);

            const data = await res.json();
            const past = Array.isArray(data?.radar?.past)
                ? data.radar.past.map((f) => ({ ...f, isNowcast: false }))
                : [];
            const nowcast = Array.isArray(data?.radar?.nowcast)
                ? data.radar.nowcast.map((f) => ({ ...f, isNowcast: true }))
                : [];

            state.radarHost = data?.host || 'https://tilecache.rainviewer.com';
            state.radarFrames = [...past, ...nowcast];

            if (!state.radarFrames.length) {
                throw new Error('No radar frames available');
            }

            const defaultIdx = Math.max(0, past.length - 1);
            if (slider) {
                slider.min = '0';
                slider.max = String(state.radarFrames.length - 1);
                slider.disabled = false;
            }

            if (dot) dot.classList.remove('offline');
            if (statusText) {
                statusText.innerHTML = 'Live Layer: <strong>RainViewer Precipitation Radar</strong>';
            }
            renderRadarFrame(defaultIdx);
        } catch (_) {
            stopRadarAnimation();
            state.radarFrames = [];
            if (slider) {
                slider.min = '0';
                slider.max = '0';
                slider.value = '0';
                slider.disabled = true;
            }
            if (dot) dot.classList.add('offline');
            if (statusText) {
                statusText.textContent = 'Radar overlay unavailable offline — base map & cached station data active';
            }
            const tsEl = document.getElementById('radarTimestamp');
            if (tsEl) tsEl.textContent = 'Offline';
        }
    }

    function updateOverlayCard(bundle, statusMessage) {
        const IW = window.IndraWeather;
        const loc = bundle?.location || IW.getLocation();
        const card = document.getElementById('weatherOverlayCard');
        if (card) card.classList.remove('is-loading');

        const sidebarCity = document.getElementById('sidebarCityName');
        const recenterLabel = document.getElementById('recenterLabel');
        if (sidebarCity) sidebarCity.textContent = loc ? loc.name : 'No city selected';
        if (recenterLabel) recenterLabel.textContent = loc ? `Recenter ${loc.name}` : 'Recenter';

        const cityEl = document.getElementById('overlayCityName');
        const regionEl = document.getElementById('overlayRegionLabel');
        const staleBadge = document.getElementById('overlayStaleBadge');
        const iconEl = document.getElementById('overlayWeatherIcon');
        const tempEl = document.getElementById('overlayTemp');
        const condEl = document.getElementById('overlayCondition');
        const feelsEl = document.getElementById('overlayFeelsLike');
        const windEl = document.getElementById('overlayWind');
        const precipEl = document.getElementById('overlayPrecip');
        const humidityEl = document.getElementById('overlayHumidity');
        const aqiEl = document.getElementById('overlayAqi');

        if (!loc) {
            if (cityEl) cityEl.textContent = 'Location Needed';
            if (regionEl) regionEl.textContent = statusMessage || 'Search a city or click My Location';
            if (staleBadge) staleBadge.hidden = true;
            if (iconEl) iconEl.className = 'fa-solid fa-location-crosshairs overlay-weather-icon';
            if (tempEl) tempEl.textContent = '--°';
            if (condEl) condEl.textContent = 'Awaiting location';
            if (feelsEl) feelsEl.textContent = 'Search or enable GPS';
            if (windEl) windEl.textContent = '--';
            if (precipEl) precipEl.textContent = '--';
            if (humidityEl) humidityEl.textContent = '--';
            if (aqiEl) aqiEl.textContent = '--';
            updateOverlaySaveButton(null);
            return;
        }

        const cur = bundle?.current || null;
        const aqi = bundle?.airQuality || null;

        if (cityEl) cityEl.textContent = loc.name;
        if (regionEl) {
            const parts = [loc.admin1, loc.country].filter(Boolean);
            regionEl.textContent = parts.length ? parts.join(', ') : `${loc.latitude}°, ${loc.longitude}°`;
        }
        if (staleBadge) {
            staleBadge.hidden = !bundle?.isStale;
            staleBadge.textContent = bundle?.offline ? 'Offline Cache' : 'Cached';
        }

        if (cur) {
            if (iconEl) iconEl.className = `${cur.condition?.icon || 'fa-solid fa-cloud'} overlay-weather-icon`;
            if (tempEl) tempEl.textContent = IW.formatTemp(cur.temp);
            if (condEl) condEl.textContent = cur.condition?.label || '--';
            if (feelsEl) feelsEl.textContent = `Feels like ${IW.formatTemp(cur.feelsLike)}`;
            if (windEl) windEl.textContent = `${IW.formatWind(cur.windSpeed)} ${cur.windCompass || ''}`.trim();
            if (precipEl) {
                const prob = cur.precipitationProbability ?? 0;
                precipEl.textContent = `${IW.formatPrecipitation(cur.precipitation)} (${prob}%)`;
            }
            if (humidityEl) humidityEl.textContent = cur.humidity !== null && cur.humidity !== undefined ? `${cur.humidity}%` : '--';
        } else {
            if (tempEl) tempEl.textContent = '--°';
            if (condEl) condEl.textContent = statusMessage || 'Telemetry unavailable';
            if (feelsEl) feelsEl.textContent = 'Check connection';
            if (windEl) windEl.textContent = '--';
            if (precipEl) precipEl.textContent = '--';
            if (humidityEl) humidityEl.textContent = '--';
        }

        if (aqiEl) {
            if (aqi && Number.isFinite(Number(aqi.usAqi))) {
                aqiEl.textContent = `${Math.round(aqi.usAqi)} (${aqi.category?.status || ''})`.trim();
            } else {
                aqiEl.textContent = '--';
            }
        }

        updateOverlaySaveButton(loc);
    }

    function updateOverlaySaveButton(loc) {
        const btn = document.getElementById('overlaySaveBtn');
        if (!btn) return;
        if (!loc) {
            btn.disabled = true;
            btn.classList.remove('saved');
            btn.innerHTML = '<i class="fa-regular fa-bookmark"></i> <span>Save City</span>';
            return;
        }
        btn.disabled = false;
        const saved = window.IndraWeather.isCitySaved(loc);
        btn.classList.toggle('saved', saved);
        btn.innerHTML = saved
            ? '<i class="fa-solid fa-bookmark"></i> <span>Saved City</span>'
            : '<i class="fa-regular fa-bookmark"></i> <span>Save City</span>';
    }

    function sameCoords(a, b) {
        if (!a || !b) return false;
        return Math.abs(Number(a.latitude) - Number(b.latitude)) < 0.05 &&
            Math.abs(Number(a.longitude) - Number(b.longitude)) < 0.05;
    }

    async function buildMarkerList() {
        const IW = window.IndraWeather;
        const active = IW.getLocation();
        const watchlist = IW.getWatchlistCities();
        const list = [];

        if (active) {
            list.push({ city: active, role: 'active' });
        }

        watchlist.forEach((city) => {
            if (active && sameCoords(active, city)) return;
            if (!list.some((item) => sameCoords(item.city, city))) {
                const role = IW.isCitySaved(city) ? 'saved' : 'watchlist';
                list.push({ city, role });
            }
        });

        if (active && list.length < 8) {
            try {
                const nearby = await IW.discoverNearbyCities(active.latitude, active.longitude, {
                    count: 8 - list.length,
                    excludeName: active.name
                });
                for (const city of nearby) {
                    if (list.length >= 9) break;
                    if (!list.some((item) => sameCoords(item.city, city))) {
                        list.push({ city, role: 'nearby' });
                    }
                }
            } catch (_) {
                // Nearby discovery is best-effort
            }
        }

        return list;
    }

    function createCityMarkerIcon(city, forecast, role) {
        const IW = window.IndraWeather;
        const cur = forecast?.current;
        const tempStr = cur ? IW.formatTemp(cur.temp) : '--';
        const iconClass = cur?.condition?.icon || 'fa-solid fa-location-dot';
        const roleClass = role === 'active' ? 'active-city' : (role === 'saved' ? 'saved-city' : '');
        const html = `
            <div class="city-weather-pin ${roleClass}">
                <i class="${escapeHtml(iconClass)}" aria-hidden="true"></i>
                <span>${escapeHtml(tempStr)}</span>
                <span class="city-pin-name">${escapeHtml(city.name)}</span>
            </div>
        `;
        return L.divIcon({
            className: 'indra-city-marker-wrapper',
            html,
            iconSize: [0, 0]
        });
    }

    function buildPopupNode(city, forecast, role) {
        const IW = window.IndraWeather;
        const cur = forecast?.current;
        const container = document.createElement('div');
        container.className = 'popup-card';

        const roleMap = {
            active: 'Active Station',
            saved: 'Saved City',
            watchlist: 'Recent City',
            nearby: 'Nearby Station'
        };
        const roleLabel = roleMap[role] || 'Weather Station';
        const condLabel = cur?.condition?.label || 'Telemetry unavailable';
        const tempText = cur ? IW.formatTemp(cur.temp) : '--';
        const windText = cur ? `${IW.formatWind(cur.windSpeed)} ${cur.windCompass || ''}` : '--';
        const humText = cur?.humidity !== null && cur?.humidity !== undefined ? `${cur.humidity}%` : '--';

        container.innerHTML = `
            <h4>${escapeHtml(city.name)}</h4>
            <div class="popup-meta">${escapeHtml(roleLabel)} &bull; ${escapeHtml(condLabel)}</div>
            <div><strong>Temp:</strong> ${escapeHtml(tempText)} &bull; <strong>Wind:</strong> ${escapeHtml(windText)}</div>
            <div><strong>Humidity:</strong> ${escapeHtml(humText)}</div>
        `;

        if (role !== 'active') {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'popup-btn';
            btn.textContent = 'Set as Active City';
            btn.addEventListener('click', () => {
                IW.setLocation(city);
                if (state.map) state.map.closePopup();
            });
            container.appendChild(btn);
        }

        return container;
    }

    async function renderCityMarkers(forceFetch = false) {
        if (!state.map || !state.markersLayer) return;
        state.markersLayer.clearLayers();
        if (!state.markersVisible) return;

        const IW = window.IndraWeather;
        const items = await buildMarkerList();
        if (!items.length) return;

        const results = await Promise.allSettled(
            items.map(async ({ city, role }) => {
                const key = `${Number(city.latitude).toFixed(2)},${Number(city.longitude).toFixed(2)}`;
                let forecast = !forceFetch ? state.cityWeatherCache.get(key) : null;
                if (!forecast) {
                    forecast = await IW.fetchForecast(city);
                    state.cityWeatherCache.set(key, forecast);
                }
                return { city, role, forecast };
            })
        );

        state.markersLayer.clearLayers();
        results.forEach((res, idx) => {
            const fallbackItem = items[idx];
            const entry = res.status === 'fulfilled'
                ? res.value
                : { city: fallbackItem.city, role: fallbackItem.role, forecast: null };

            const marker = L.marker([entry.city.latitude, entry.city.longitude], {
                icon: createCityMarkerIcon(entry.city, entry.forecast, entry.role),
                zIndexOffset: entry.role === 'active' ? 500 : 100
            });
            marker.bindPopup(() => buildPopupNode(entry.city, entry.forecast, entry.role));
            marker.addTo(state.markersLayer);
        });
    }

    async function refreshActiveLocationWeather(flyToLocation = false, forceRefresh = false) {
        const IW = window.IndraWeather;
        const card = document.getElementById('weatherOverlayCard');
        if (card && !state.activeBundle) card.classList.add('is-loading');

        try {
            const existingLoc = IW.getLocation();
            const bundle = await IW.fetchAllWeather(existingLoc || undefined, { forceRefresh });
            state.activeBundle = bundle;
            const resolvedLoc = bundle.location;
            const key = `${Number(resolvedLoc.latitude).toFixed(2)},${Number(resolvedLoc.longitude).toFixed(2)}`;
            state.cityWeatherCache.set(key, bundle);

            if (state.map && (flyToLocation || !state.hasCenteredInitial)) {
                state.hasCenteredInitial = true;
                state.map.flyTo([resolvedLoc.latitude, resolvedLoc.longitude], 9, { duration: 0.85 });
            }

            updateOverlayCard(bundle);
        } catch (err) {
            state.activeBundle = null;
            if (err && err.code === 'LOCATION_REQUIRED') {
                updateOverlayCard(null, 'Search a city or click My Location');
                showFeedback('Location not yet set — search a city or click My Location.');
            } else {
                updateOverlayCard({ location: IW.getLocation(), current: null, airQuality: null }, err?.message);
                showFeedback(err?.message || 'Unable to load weather telemetry.');
            }
        }

        renderCityMarkers(forceRefresh);
    }

    function setupAutocomplete() {
        const input = document.getElementById('mapCitySearch');
        const clearBtn = document.getElementById('mapSearchClear');
        const dropdown = document.getElementById('mapAutocomplete');
        if (!input || !dropdown) return;

        let debounceTimer = null;

        function closeDropdown() {
            dropdown.classList.add('hidden');
            dropdown.innerHTML = '';
            state.searchResults = [];
            state.searchHighlightIdx = -1;
        }

        function selectResult(city) {
            closeDropdown();
            input.value = city.name;
            if (clearBtn) clearBtn.classList.remove('hidden');
            window.IndraWeather.setLocation(city);
        }

        function renderDropdown(results) {
            state.searchResults = results;
            state.searchHighlightIdx = -1;
            if (!results.length) {
                dropdown.innerHTML = '<div class="autocomplete-item"><span>No matching locations found</span></div>';
                dropdown.classList.remove('hidden');
                return;
            }
            dropdown.innerHTML = '';
            results.forEach((city, idx) => {
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'autocomplete-item';
                btn.setAttribute('role', 'option');
                btn.dataset.index = String(idx);
                const sub = [city.admin1, city.country].filter(Boolean).join(', ');
                btn.innerHTML = `
                    <div>
                        <strong>${escapeHtml(city.name)}</strong>
                        <span class="autocomplete-sub">${escapeHtml(sub || `${city.latitude}°, ${city.longitude}°`)}</span>
                    </div>
                    <i class="fa-solid fa-arrow-right" style="color:var(--text-muted);font-size:11px;"></i>
                `;
                btn.addEventListener('click', () => selectResult(city));
                dropdown.appendChild(btn);
            });
            dropdown.classList.remove('hidden');
        }

        input.addEventListener('input', () => {
            const val = input.value.trim();
            if (clearBtn) clearBtn.classList.toggle('hidden', val.length === 0);
            if (debounceTimer) clearTimeout(debounceTimer);
            if (val.length < 2) {
                closeDropdown();
                return;
            }
            debounceTimer = setTimeout(async () => {
                try {
                    const results = await window.IndraWeather.searchCities(val, { count: 6 });
                    renderDropdown(results);
                } catch (_) {
                    dropdown.innerHTML = '<div class="autocomplete-item"><span>Search unavailable offline</span></div>';
                    dropdown.classList.remove('hidden');
                }
            }, 260);
        });

        input.addEventListener('keydown', (e) => {
            if (dropdown.classList.contains('hidden') || !state.searchResults.length) return;
            const items = dropdown.querySelectorAll('.autocomplete-item[data-index]');
            if (!items.length) return;

            if (e.key === 'ArrowDown') {
                e.preventDefault();
                state.searchHighlightIdx = (state.searchHighlightIdx + 1) % items.length;
            } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                state.searchHighlightIdx = (state.searchHighlightIdx - 1 + items.length) % items.length;
            } else if (e.key === 'Enter' && state.searchHighlightIdx >= 0) {
                e.preventDefault();
                selectResult(state.searchResults[state.searchHighlightIdx]);
                return;
            } else if (e.key === 'Escape') {
                closeDropdown();
                return;
            } else {
                return;
            }

            items.forEach((el, i) => el.classList.toggle('active', i === state.searchHighlightIdx));
        });

        if (clearBtn) {
            clearBtn.addEventListener('click', () => {
                input.value = '';
                clearBtn.classList.add('hidden');
                closeDropdown();
                input.focus();
            });
        }

        document.addEventListener('click', (e) => {
            if (!e.target.closest('.toolbar-search-wrap')) {
                closeDropdown();
            }
        });
    }

    function bindControls() {
        const IW = window.IndraWeather;

        const unitBtn = document.getElementById('unitToggleBtn');
        if (unitBtn) {
            unitBtn.addEventListener('click', () => {
                const current = IW.getSettings().tempUnit;
                IW.updateSettings({ tempUnit: current === 'C' ? 'F' : 'C' });
            });
        }

        const recenterBtn = document.getElementById('btn-recenter');
        if (recenterBtn) {
            recenterBtn.addEventListener('click', () => {
                const loc = IW.getLocation();
                if (!loc) {
                    showFeedback('Select or detect a location first.');
                    return;
                }
                if (state.map) state.map.flyTo([loc.latitude, loc.longitude], 10, { duration: 0.7 });
            });
        }

        const myLocBtn = document.getElementById('btn-my-location');
        if (myLocBtn) {
            myLocBtn.addEventListener('click', async () => {
                myLocBtn.disabled = true;
                const origHtml = myLocBtn.innerHTML;
                myLocBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> <span>Locating...</span>';
                try {
                    const detected = await IW.detectLocation({ setActive: true });
                    showFeedback(`Centered on ${detected.name}`);
                } catch (err) {
                    showFeedback(err?.message || 'Unable to detect GPS location.');
                } finally {
                    myLocBtn.disabled = false;
                    myLocBtn.innerHTML = origHtml;
                }
            });
        }

        const overlaySaveBtn = document.getElementById('overlaySaveBtn');
        if (overlaySaveBtn) {
            overlaySaveBtn.addEventListener('click', () => {
                const loc = IW.getLocation();
                if (!loc) return;
                const res = IW.toggleSavedCity(loc);
                updateOverlaySaveButton(loc);
                showFeedback(res.saved ? `${loc.name} saved to your cities.` : `${loc.name} removed from saved cities.`);
            });
        }

        document.querySelectorAll('.layer-btn[data-base]').forEach((btn) => {
            btn.addEventListener('click', () => {
                state.baseMode = btn.dataset.base || 'auto';
                document.querySelectorAll('.layer-btn[data-base]').forEach((b) => b.classList.toggle('active', b === btn));
                applyBaseTileLayer();
            });
        });

        const toggleRadarBtn = document.getElementById('btnToggleRadar');
        if (toggleRadarBtn) {
            toggleRadarBtn.addEventListener('click', () => {
                state.radarVisible = !state.radarVisible;
                toggleRadarBtn.classList.toggle('active', state.radarVisible);
                if (!state.radarVisible) {
                    stopRadarAnimation();
                }
                if (state.radarFrames.length) {
                    renderRadarFrame(state.radarFrameIndex);
                }
            });
        }

        const toggleMarkersBtn = document.getElementById('btnToggleMarkers');
        if (toggleMarkersBtn) {
            toggleMarkersBtn.addEventListener('click', () => {
                state.markersVisible = !state.markersVisible;
                toggleMarkersBtn.classList.toggle('active', state.markersVisible);
                renderCityMarkers();
            });
        }

        const playBtn = document.getElementById('btnRadarPlay');
        if (playBtn) {
            playBtn.addEventListener('click', () => {
                if (!state.radarFrames.length) return;
                if (!state.radarVisible) {
                    state.radarVisible = true;
                    if (toggleRadarBtn) toggleRadarBtn.classList.add('active');
                }
                if (state.radarPlaying) stopRadarAnimation();
                else startRadarAnimation();
            });
        }

        const prevBtn = document.getElementById('btnRadarPrev');
        if (prevBtn) {
            prevBtn.addEventListener('click', () => {
                if (!state.radarFrames.length) return;
                stopRadarAnimation();
                const prev = (state.radarFrameIndex - 1 + state.radarFrames.length) % state.radarFrames.length;
                renderRadarFrame(prev);
            });
        }

        const nextBtn = document.getElementById('btnRadarNext');
        if (nextBtn) {
            nextBtn.addEventListener('click', () => {
                if (!state.radarFrames.length) return;
                stopRadarAnimation();
                const next = (state.radarFrameIndex + 1) % state.radarFrames.length;
                renderRadarFrame(next);
            });
        }

        const slider = document.getElementById('radarSlider');
        if (slider) {
            slider.addEventListener('input', () => {
                stopRadarAnimation();
                renderRadarFrame(Number(slider.value));
            });
        }
    }

    document.addEventListener('DOMContentLoaded', () => {
        const IW = window.IndraWeather;
        if (!IW) return;

        const yearEl = document.getElementById('copyrightYear');
        if (yearEl) yearEl.textContent = String(new Date().getFullYear());

        IW.initLayout({
            themeButtonSelector: '#themeBtn',
            onThemeChange: () => {
                updateThemeAndUnitUI();
                if (state.baseMode === 'auto') applyBaseTileLayer();
            }
        });

        updateThemeAndUnitUI();
        setupMobileDrawer();
        updateClock();
        setInterval(updateClock, 1000);

        const initialLoc = IW.getLocation();
        state.hasCenteredInitial = Boolean(initialLoc);
        state.map = L.map('weather-map', {
            center: initialLoc ? [initialLoc.latitude, initialLoc.longitude] : [20, 0],
            zoom: initialLoc ? 9 : 2,
            zoomControl: true
        });
        state.markersLayer = L.layerGroup().addTo(state.map);

        applyBaseTileLayer();
        setupAutocomplete();
        bindControls();

        // Sync with global INDRA state changes (cross-control & cross-tab)
        IW.on('location-change', (loc) => {
            if (!loc) {
                state.activeBundle = null;
                updateOverlayCard(null, 'Search a city or click My Location');
                renderCityMarkers();
                return;
            }
            refreshActiveLocationWeather(true);
        });

        IW.on('settings-change', () => {
            updateThemeAndUnitUI();
            updateClock();
            if (state.baseMode === 'auto') applyBaseTileLayer();
            if (state.activeBundle) updateOverlayCard(state.activeBundle);
            if (state.radarFrames.length) renderRadarFrame(state.radarFrameIndex);
            renderCityMarkers();
        });

        IW.on('cities-change', () => {
            updateOverlaySaveButton(IW.getLocation());
            renderCityMarkers();
        });

        loadRainViewerRadar();
        refreshActiveLocationWeather(false);

        IW.startAutoRefresh(() => {
            loadRainViewerRadar();
            return refreshActiveLocationWeather(false, true);
        }, 300000);
    });
})();
