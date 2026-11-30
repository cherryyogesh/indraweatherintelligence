/**
 * INDRA Search & Cities Management
 * Powered by Open-Meteo Geocoding, Leaflet, and window.IndraWeather.
 */
(function () {
    'use strict';

    const state = {
        previewCity: null,
        previewBundle: null,
        map: null,
        baseLayer: null,
        marker: null,
        dropdownResults: [],
        highlightIdx: -1,
        feedbackTimer: null,
        forecastCache: new Map()
    };

    function escapeHtml(str) {
        return String(str ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function isSameCity(a, b) {
        if (!a || !b) return false;
        return Math.abs(Number(a.latitude) - Number(b.latitude)) < 0.02 &&
            Math.abs(Number(a.longitude) - Number(b.longitude)) < 0.02;
    }

    function showFeedback(message, isError = false, durationMs = 4500) {
        const el = document.getElementById('searchFeedback');
        if (!el) return;
        if (!message) {
            el.classList.add('hidden');
            el.textContent = '';
            return;
        }
        el.textContent = message;
        el.classList.toggle('error', Boolean(isError));
        el.classList.remove('hidden');
        if (state.feedbackTimer) {
            clearTimeout(state.feedbackTimer);
            state.feedbackTimer = null;
        }
        if (durationMs > 0) {
            state.feedbackTimer = setTimeout(() => {
                el.classList.add('hidden');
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
        const IW = window.IndraWeather;
        const settings = IW.getSettings();
        const themeIcon = document.getElementById('themeIcon');
        if (themeIcon) {
            themeIcon.className = settings.theme === 'dark' ? 'fa-solid fa-moon' : 'fa-solid fa-sun';
        }
        const unitLabel = document.getElementById('unitToggleLabel');
        if (unitLabel) {
            unitLabel.textContent = `°${settings.tempUnit}`;
        }
        const sidebarCity = document.getElementById('sidebarCityName');
        if (sidebarCity) {
            const loc = IW.getLocation();
            sidebarCity.textContent = loc ? loc.name : 'No city selected';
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

    function updatePreviewMap(city, bundle) {
        const mapEl = document.getElementById('regional-map');
        if (!mapEl || typeof L === 'undefined') return;

        const theme = window.IndraWeather.getSettings().theme;
        const tileUrl = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
        const center = city ? [city.latitude, city.longitude] : [20, 0];
        const zoom = city ? 10 : 2;

        if (!state.map) {
            state.map = L.map('regional-map', {
                center,
                zoom
            });
        } else {
            state.map.setView(center, zoom);
        }

        if (state.baseLayer) {
            state.map.removeLayer(state.baseLayer);
        }
        state.baseLayer = L.tileLayer(tileUrl, {
            attribution: '&copy; OpenStreetMap contributors',
            className: theme === 'dark' ? 'indra-dark-osm-tiles' : '',
            maxZoom: 19
        }).addTo(state.map);

        if (state.marker) {
            state.map.removeLayer(state.marker);
            state.marker = null;
        }

        if (city) {
            const tempStr = bundle?.current ? window.IndraWeather.formatTemp(bundle.current.temp) : '--';
            const condStr = bundle?.current?.condition?.label || 'Live location';
            state.marker = L.marker([city.latitude, city.longitude]).addTo(state.map);
            state.marker.bindPopup(
                `<b>${escapeHtml(city.name)}</b><br>${escapeHtml(tempStr)} &bull; ${escapeHtml(condStr)}`
            ).openPopup();
        }

        setTimeout(() => {
            if (state.map) state.map.invalidateSize();
        }, 60);
    }

    function updateActionButtons(city) {
        const IW = window.IndraWeather;
        const activeBadge = document.getElementById('res-active-badge');
        const setActiveBtn = document.getElementById('btnSetActiveCity');
        const saveBtn = document.getElementById('btnSaveCity');

        if (!city) {
            if (activeBadge) activeBadge.classList.add('hidden');
            if (setActiveBtn) {
                setActiveBtn.disabled = true;
                setActiveBtn.innerHTML = '<i class="fa-solid fa-check"></i> <span>Set as Active City</span>';
            }
            if (saveBtn) {
                saveBtn.disabled = true;
                saveBtn.classList.remove('saved');
                saveBtn.innerHTML = '<i class="fa-regular fa-bookmark"></i> <span>Save City</span>';
            }
            return;
        }

        const activeLoc = IW.getLocation();
        const isActive = isSameCity(city, activeLoc);
        const isSaved = IW.isCitySaved(city);

        if (activeBadge) activeBadge.classList.toggle('hidden', !isActive);

        if (setActiveBtn) {
            setActiveBtn.disabled = isActive;
            setActiveBtn.innerHTML = isActive
                ? '<i class="fa-solid fa-circle-check"></i> <span>Active City</span>'
                : '<i class="fa-solid fa-check"></i> <span>Set as Active City</span>';
        }

        if (saveBtn) {
            saveBtn.disabled = false;
            saveBtn.classList.toggle('saved', isSaved);
            saveBtn.innerHTML = isSaved
                ? '<i class="fa-solid fa-bookmark"></i> <span>Saved</span>'
                : '<i class="fa-regular fa-bookmark"></i> <span>Save City</span>';
        }
    }

    function renderLocationRequiredState() {
        const resultsEl = document.getElementById('search-results');
        if (resultsEl) resultsEl.classList.remove('is-loading');

        const setTxt = (id, value) => {
            const el = document.getElementById(id);
            if (el) el.textContent = value;
        };

        setTxt('res-location-name', 'Location Needed');
        setTxt('res-region-meta', 'Search for any city above or click Use My Location to view live weather telemetry.');
        setTxt('res-temp', '--°');
        setTxt('res-condition', 'No active city selected');
        setTxt('res-feels-like', '--');
        setTxt('res-high', '--');
        setTxt('res-low', '--');
        setTxt('res-humidity', '--');
        setTxt('res-wind', '--');
        setTxt('res-pressure', '--');
        setTxt('res-visibility', '--');
        setTxt('res-uv', '--');
        setTxt('res-rain-prob', '--');
        setTxt('res-sunrise', '--');
        setTxt('res-sunset', '--');
        setTxt('res-aqi-value', '--');
        setTxt('res-pm25', '--');
        setTxt('res-pm10', '--');
        setTxt('res-o3', '--');

        const staleEl = document.getElementById('res-stale-badge');
        if (staleEl) staleEl.classList.add('hidden');
        const aqiBadgeEl = document.getElementById('res-aqi-badge');
        if (aqiBadgeEl) {
            aqiBadgeEl.textContent = '--';
            aqiBadgeEl.style.color = '';
            aqiBadgeEl.style.borderColor = '';
        }
        const alertsBox = document.getElementById('res-alerts-container');
        if (alertsBox) {
            alertsBox.innerHTML = '<div class="alert-banner safe">Select a city or enable GPS to analyze hazards.</div>';
        }
        const strip = document.getElementById('res-hourly-strip');
        if (strip) {
            strip.innerHTML = '<p class="muted-placeholder">Search for a city or click Use My Location to load the 24-hour forecast.</p>';
        }
        updateActionButtons(null);
        updatePreviewMap(null, null);
    }

    function renderPreview(bundle) {
        if (!bundle) return;
        const resultsEl = document.getElementById('search-results');
        if (resultsEl) resultsEl.classList.remove('is-loading');

        const IW = window.IndraWeather;
        const loc = bundle.location || state.previewCity;
        const cur = bundle.current;
        const today = Array.isArray(bundle.daily) && bundle.daily[0] ? bundle.daily[0] : null;
        const aqi = bundle.airQuality;

        const nameEl = document.getElementById('res-location-name');
        const metaEl = document.getElementById('res-region-meta');
        const staleEl = document.getElementById('res-stale-badge');

        if (nameEl) nameEl.textContent = loc.name;
        if (metaEl) {
            const labelParts = [loc.admin1, loc.country].filter(Boolean);
            const coords = `${loc.latitude}°, ${loc.longitude}°`;
            const tz = bundle.timezone && bundle.timezone !== 'auto' ? bundle.timezone : '';
            metaEl.textContent = [labelParts.join(', '), coords, tz].filter(Boolean).join(' • ');
        }
        if (staleEl) {
            staleEl.classList.toggle('hidden', !bundle.isStale);
            staleEl.textContent = bundle.offline ? 'Offline Cache' : 'Cached';
        }

        updateActionButtons(loc);

        // Hero Card
        const iconEl = document.getElementById('res-weather-icon');
        const tempEl = document.getElementById('res-temp');
        const condEl = document.getElementById('res-condition');
        const feelsEl = document.getElementById('res-feels-like');
        const highEl = document.getElementById('res-high');
        const lowEl = document.getElementById('res-low');

        if (cur) {
            if (iconEl) iconEl.className = `${cur.condition?.icon || 'fa-solid fa-cloud'} hero-icon`;
            if (tempEl) tempEl.textContent = IW.formatTemp(cur.temp);
            if (condEl) condEl.textContent = cur.condition?.label || '--';
            if (feelsEl) feelsEl.textContent = IW.formatTemp(cur.feelsLike);
        } else {
            if (tempEl) tempEl.textContent = '--°';
            if (condEl) condEl.textContent = 'Unavailable';
            if (feelsEl) feelsEl.textContent = '--';
        }

        if (highEl) highEl.textContent = today ? IW.formatTemp(today.tempMax) : '--';
        if (lowEl) lowEl.textContent = today ? IW.formatTemp(today.tempMin) : '--';

        // Telemetry Card
        const setTxt = (id, value) => {
            const el = document.getElementById(id);
            if (el) el.textContent = value;
        };

        setTxt('res-humidity', cur?.humidity !== null && cur?.humidity !== undefined ? `${cur.humidity}%` : '--');
        setTxt('res-wind', cur ? `${IW.formatWind(cur.windSpeed)} ${cur.windCompass || ''}`.trim() : '--');
        setTxt('res-pressure', cur ? IW.formatPressure(cur.pressure) : '--');
        setTxt('res-visibility', cur ? IW.formatVisibility(cur.visibility) : '--');
        setTxt('res-uv', cur?.uvIndex !== null && cur?.uvIndex !== undefined ? `${cur.uvIndex} (${cur.uvCategory?.label || ''})` : '--');
        setTxt('res-rain-prob', cur ? `${cur.precipitationProbability ?? 0}% (${IW.formatPrecipitation(cur.precipitation)})` : '--');
        setTxt('res-sunrise', cur?.sunrise ? IW.formatTime(cur.sunrise) : '--');
        setTxt('res-sunset', cur?.sunset ? IW.formatTime(cur.sunset) : '--');

        // AQI Card
        const aqiValEl = document.getElementById('res-aqi-value');
        const aqiBadgeEl = document.getElementById('res-aqi-badge');
        if (aqi && Number.isFinite(Number(aqi.usAqi))) {
            if (aqiValEl) aqiValEl.textContent = String(Math.round(aqi.usAqi));
            if (aqiBadgeEl) {
                aqiBadgeEl.textContent = aqi.category?.label || 'Unknown';
                aqiBadgeEl.style.color = aqi.category?.color || 'var(--text-main)';
                aqiBadgeEl.style.borderColor = aqi.category?.color || 'var(--border-color)';
            }
            setTxt('res-pm25', aqi.pm25 !== null && aqi.pm25 !== undefined ? `${aqi.pm25} µg/m³` : '--');
            setTxt('res-pm10', aqi.pm10 !== null && aqi.pm10 !== undefined ? `${aqi.pm10} µg/m³` : '--');
            setTxt('res-o3', aqi.o3 !== null && aqi.o3 !== undefined ? `${aqi.o3} µg/m³` : '--');
        } else {
            if (aqiValEl) aqiValEl.textContent = '--';
            if (aqiBadgeEl) {
                aqiBadgeEl.textContent = 'Unavailable';
                aqiBadgeEl.style.color = 'var(--text-muted)';
                aqiBadgeEl.style.borderColor = 'var(--border-color)';
            }
            setTxt('res-pm25', '--');
            setTxt('res-pm10', '--');
            setTxt('res-o3', '--');
        }

        // Alerts
        const alertsBox = document.getElementById('res-alerts-container');
        if (alertsBox) {
            const activeAlerts = bundle.alerts?.activeAlerts || [];
            if (!activeAlerts.length) {
                alertsBox.innerHTML = '<div class="alert-banner safe"><i class="fa-solid fa-shield-check"></i> No active weather hazards detected.</div>';
            } else {
                alertsBox.innerHTML = activeAlerts.slice(0, 2).map((alert) => {
                    const cls = alert.severity === 'critical' ? 'danger' : 'warning';
                    return `<div class="alert-banner ${cls}"><strong>${escapeHtml(alert.title)}:</strong> ${escapeHtml(alert.summary)}</div>`;
                }).join('');
            }
        }

        // Mini 24h Preview Strip
        const strip = document.getElementById('res-hourly-strip');
        if (strip) {
            const next24 = Array.isArray(bundle.hourly) ? bundle.hourly.slice(0, 24) : [];
            if (!next24.length) {
                strip.innerHTML = '<p class="muted-placeholder">Hourly preview unavailable.</p>';
            } else {
                strip.innerHTML = next24.map((h, idx) => `
                    <div class="hourly-mini-card">
                        <span class="hourly-mini-time">${idx === 0 ? 'Now' : escapeHtml(IW.formatHour(h.time))}</span>
                        <i class="${escapeHtml(h.condition?.icon || 'fa-solid fa-cloud')} hourly-mini-icon" aria-hidden="true"></i>
                        <strong class="hourly-mini-temp">${escapeHtml(IW.formatTemp(h.temp))}</strong>
                        <span class="hourly-mini-rain"><i class="fa-solid fa-droplet"></i> ${escapeHtml(String(h.precipitationProbability ?? 0))}%</span>
                    </div>
                `).join('');
            }
        }

        updatePreviewMap(loc, bundle);
    }

    async function loadCityPreview(city, options = {}) {
        const IW = window.IndraWeather;
        const resultsEl = document.getElementById('search-results');
        if (resultsEl && !options.silentRefresh) resultsEl.classList.add('is-loading');

        state.previewCity = city || null;
        if (city && options.addRecent) {
            IW.addRecentCity(city);
        }

        const nameEl = document.getElementById('res-location-name');
        if (nameEl) nameEl.textContent = city ? city.name : 'Detecting location...';
        updateActionButtons(city);

        try {
            const bundle = await IW.fetchAllWeather(city || undefined, { forceRefresh: Boolean(options.forceRefresh) });
            state.previewCity = bundle.location;
            state.previewBundle = bundle;
            const key = `${Number(bundle.location.latitude).toFixed(2)},${Number(bundle.location.longitude).toFixed(2)}`;
            state.forecastCache.set(key, bundle);
            updateThemeAndUnitUI();
            renderPreview(bundle);
        } catch (err) {
            if (resultsEl) resultsEl.classList.remove('is-loading');
            if (err && err.code === 'LOCATION_REQUIRED') {
                state.previewCity = null;
                state.previewBundle = null;
                renderLocationRequiredState();
                showFeedback('Unable to auto-detect location. Search a city or click Use My Location.', true);
            } else {
                showFeedback(err?.message || `Unable to fetch weather for ${city?.name || 'location'}.`, true);
                updatePreviewMap(city, null);
            }
        }
    }

    async function populateCityCards(containerId, cities, emptyText, allowRemove = false, forceFetch = false) {
        const grid = document.getElementById(containerId);
        if (!grid) return;

        const IW = window.IndraWeather;
        const activeLoc = IW.getLocation();

        if (!cities.length) {
            grid.innerHTML = `<div class="empty-cities-msg">${escapeHtml(emptyText)}</div>`;
            return;
        }

        grid.innerHTML = '';
        cities.forEach((city) => {
            const card = document.createElement('div');
            card.className = 'city-card';
            if (activeLoc && isSameCity(city, activeLoc)) {
                card.classList.add('active-card');
            }
            card.tabIndex = 0;
            card.setAttribute('role', 'button');
            card.setAttribute('aria-label', `Switch active city to ${city.name}`);

            const sub = [city.admin1, city.country].filter(Boolean).join(', ') || `${city.latitude}°, ${city.longitude}°`;
            const key = `${Number(city.latitude).toFixed(2)},${Number(city.longitude).toFixed(2)}`;
            const cachedForecast = !forceFetch ? state.forecastCache.get(key) : null;
            const tempStr = cachedForecast?.current ? IW.formatTemp(cachedForecast.current.temp) : '--°';
            const condLabel = cachedForecast?.current?.condition?.label || 'Syncing...';
            const iconClass = cachedForecast?.current?.condition?.icon || 'fa-solid fa-cloud';

            card.innerHTML = `
                <div class="city-card-top">
                    <div>
                        <div class="city-card-name">${escapeHtml(city.name)}</div>
                        <div class="city-card-sub">${escapeHtml(sub)}</div>
                    </div>
                    ${allowRemove ? '<button type="button" class="city-remove-btn" title="Remove saved city" aria-label="Remove saved city"><i class="fa-solid fa-xmark"></i></button>' : ''}
                </div>
                <div class="city-card-weather">
                    <span class="city-card-temp">${escapeHtml(tempStr)}</span>
                    <span class="city-card-cond"><i class="${escapeHtml(iconClass)}"></i> ${escapeHtml(condLabel)}</span>
                </div>
            `;

            const activateCity = () => {
                IW.setLocation(city);
                loadCityPreview(city, { addRecent: false });
                showFeedback(`Active city switched to ${city.name}.`);
            };

            card.addEventListener('click', activateCity);
            card.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    activateCity();
                }
            });

            if (allowRemove) {
                const removeBtn = card.querySelector('.city-remove-btn');
                if (removeBtn) {
                    removeBtn.addEventListener('click', (e) => {
                        e.stopPropagation();
                        IW.removeSavedCity(city);
                    });
                }
            }

            grid.appendChild(card);

            if (!cachedForecast) {
                IW.fetchForecast(city, { forceRefresh: forceFetch }).then((forecast) => {
                    state.forecastCache.set(key, forecast);
                    const tempNode = card.querySelector('.city-card-temp');
                    const condNode = card.querySelector('.city-card-cond');
                    if (tempNode && forecast?.current) {
                        tempNode.textContent = IW.formatTemp(forecast.current.temp);
                    }
                    if (condNode && forecast?.current) {
                        condNode.innerHTML = `<i class="${escapeHtml(forecast.current.condition?.icon || 'fa-solid fa-cloud')}"></i> ${escapeHtml(forecast.current.condition?.label || '--')}`;
                    }
                }).catch(() => {
                    const tempNode = card.querySelector('.city-card-temp');
                    const condNode = card.querySelector('.city-card-cond');
                    if (tempNode) tempNode.textContent = '--';
                    if (condNode) condNode.textContent = 'Offline';
                });
            }
        });
    }

    function renderCityLists(forceFetch = false) {
        const IW = window.IndraWeather;
        populateCityCards(
            'savedCitiesGrid',
            IW.getSavedCities(),
            'No saved cities yet. Search for a city above and click "Save City" to pin it here.',
            true,
            forceFetch
        );
        populateCityCards(
            'recentCitiesGrid',
            IW.getRecentCities(),
            'No recent searches yet.',
            false,
            forceFetch
        );
    }

    function setupSearchAndAutocomplete() {
        const form = document.getElementById('search-form');
        const input = document.getElementById('search-input');
        const clearBtn = document.getElementById('searchClearBtn');
        const dropdown = document.getElementById('searchDropdown');
        if (!form || !input || !dropdown) return;

        let debounceTimer = null;

        function closeDropdown() {
            dropdown.classList.add('hidden');
            dropdown.innerHTML = '';
            state.dropdownResults = [];
            state.highlightIdx = -1;
        }

        function chooseCity(city) {
            closeDropdown();
            input.value = city.displayName || city.name;
            if (clearBtn) clearBtn.classList.remove('hidden');
            loadCityPreview(city, { addRecent: true });
        }

        function renderDropdown(results) {
            state.dropdownResults = results;
            state.highlightIdx = -1;

            if (!results.length) {
                dropdown.innerHTML = '<div class="dropdown-item"><span>No matching cities found. Try another spelling.</span></div>';
                dropdown.classList.remove('hidden');
                return;
            }

            dropdown.innerHTML = '';
            results.forEach((city, idx) => {
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'dropdown-item';
                btn.setAttribute('role', 'option');
                btn.dataset.index = String(idx);
                const sub = [city.admin1, city.country].filter(Boolean).join(', ');
                btn.innerHTML = `
                    <div>
                        <strong>${escapeHtml(city.name)}</strong>
                        <span class="dropdown-sub">${escapeHtml(sub || 'Global location')}</span>
                    </div>
                    <span class="dropdown-coords">${escapeHtml(String(city.latitude))}°, ${escapeHtml(String(city.longitude))}°</span>
                `;
                btn.addEventListener('click', () => chooseCity(city));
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
                    const results = await window.IndraWeather.searchCities(val, { count: 7 });
                    renderDropdown(results);
                } catch (err) {
                    dropdown.innerHTML = `<div class="dropdown-item"><span>${escapeHtml(err?.message || 'City search unavailable offline.')}</span></div>`;
                    dropdown.classList.remove('hidden');
                }
            }, 250);
        });

        input.addEventListener('keydown', (e) => {
            if (dropdown.classList.contains('hidden') || !state.dropdownResults.length) return;
            const items = dropdown.querySelectorAll('.dropdown-item[data-index]');
            if (!items.length) return;

            if (e.key === 'ArrowDown') {
                e.preventDefault();
                state.highlightIdx = (state.highlightIdx + 1) % items.length;
            } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                state.highlightIdx = (state.highlightIdx - 1 + items.length) % items.length;
            } else if (e.key === 'Enter' && state.highlightIdx >= 0) {
                e.preventDefault();
                chooseCity(state.dropdownResults[state.highlightIdx]);
                return;
            } else if (e.key === 'Escape') {
                closeDropdown();
                return;
            } else {
                return;
            }

            items.forEach((el, i) => el.classList.toggle('active', i === state.highlightIdx));
        });

        form.addEventListener('submit', async (e) => {
            e.preventDefault();
            const query = input.value.trim();
            if (query.length < 2) {
                showFeedback('Please enter at least 2 characters to search for a city.', true);
                return;
            }

            if (state.highlightIdx >= 0 && state.dropdownResults[state.highlightIdx]) {
                chooseCity(state.dropdownResults[state.highlightIdx]);
                return;
            }

            try {
                const results = await window.IndraWeather.searchCities(query, { count: 5 });
                if (!results.length) {
                    showFeedback(`No cities found matching "${query}". Try a nearby major city.`, true);
                    return;
                }
                chooseCity(results[0]);
            } catch (err) {
                showFeedback(err?.message || 'Unable to search cities while offline.', true);
            }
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
            if (!e.target.closest('.search-autocomplete-wrap')) {
                closeDropdown();
            }
        });
    }

    function bindPageButtons() {
        const IW = window.IndraWeather;

        const unitBtn = document.getElementById('unitToggleBtn');
        if (unitBtn) {
            unitBtn.addEventListener('click', () => {
                const current = IW.getSettings().tempUnit;
                IW.updateSettings({ tempUnit: current === 'C' ? 'F' : 'C' });
            });
        }

        const gpsBtn = document.getElementById('btnUseMyLocation');
        if (gpsBtn) {
            gpsBtn.addEventListener('click', async () => {
                gpsBtn.disabled = true;
                const origHtml = gpsBtn.innerHTML;
                gpsBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> <span>Locating...</span>';
                try {
                    const loc = await IW.detectLocation({ setActive: true });
                    showFeedback(`Detected ${loc.name} and set as active city.`);
                    await loadCityPreview(loc, { addRecent: false });
                } catch (err) {
                    showFeedback(err?.message || 'Unable to detect your location.', true);
                } finally {
                    gpsBtn.disabled = false;
                    gpsBtn.innerHTML = origHtml;
                }
            });
        }

        const setActiveBtn = document.getElementById('btnSetActiveCity');
        if (setActiveBtn) {
            setActiveBtn.addEventListener('click', () => {
                if (!state.previewCity) return;
                IW.setLocation(state.previewCity);
                updateActionButtons(state.previewCity);
                showFeedback(`${state.previewCity.name} is now your active city across INDRA.`);
            });
        }

        const saveBtn = document.getElementById('btnSaveCity');
        if (saveBtn) {
            saveBtn.addEventListener('click', () => {
                if (!state.previewCity) return;
                const res = IW.toggleSavedCity(state.previewCity);
                updateActionButtons(state.previewCity);
                showFeedback(res.saved ? `${state.previewCity.name} pinned to Saved Cities.` : `${state.previewCity.name} removed from Saved Cities.`);
            });
        }

        const clearRecentBtn = document.getElementById('btnClearRecent');
        if (clearRecentBtn) {
            clearRecentBtn.addEventListener('click', () => {
                IW.clearRecentCities();
                showFeedback('Recent search history cleared.');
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
                updatePreviewMap(state.previewCity, state.previewBundle);
            }
        });

        updateThemeAndUnitUI();
        setupMobileDrawer();
        updateClock();
        setInterval(updateClock, 1000);

        setupSearchAndAutocomplete();
        bindPageButtons();
        renderCityLists();

        // Sync across global state changes
        IW.on('location-change', (loc) => {
            updateThemeAndUnitUI();
            if (!loc) {
                if (!state.previewCity) renderLocationRequiredState();
                else updateActionButtons(state.previewCity);
            } else if (state.previewCity) {
                updateActionButtons(state.previewCity);
            } else {
                loadCityPreview(loc, { addRecent: false });
            }
            renderCityLists();
        });

        IW.on('settings-change', () => {
            updateThemeAndUnitUI();
            updateClock();
            if (state.previewBundle) renderPreview(state.previewBundle);
            renderCityLists();
        });

        IW.on('cities-change', () => {
            updateActionButtons(state.previewCity);
            renderCityLists();
        });

        // Preview active location (or auto-resolve initial location if unset)
        loadCityPreview(IW.getLocation(), { addRecent: false });

        IW.startAutoRefresh(() => {
            const target = state.previewCity || IW.getLocation();
            if (target) {
                loadCityPreview(target, { silentRefresh: true, forceRefresh: true });
            }
            renderCityLists(true);
        }, 300000);
    });
})();
