/* ==========================================================================
   INDRA Weather Intelligence — Hero Landing Page Script (script.js)
   ========================================================================== */
(() => {
    'use strict';

    const OSM_TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';

    const state = {
        bundle: null,
        sparklineChart: null,
        globe: null,
        globeTargetKey: null,
        globeStatusTimer: null,
        map: {
            instance: null,
            baseLayer: null,
            radarLayer: null,
            marker: null
        },
        search: {
            debounceTimer: null,
            results: [],
            activeIndex: -1
        },
        stopAutoRefresh: null
    };

    const $ = (selector, root = document) => root.querySelector(selector);
    const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

    function setText(selector, value) {
        const el = typeof selector === 'string' ? $(selector) : selector;
        if (el) el.textContent = value ?? '--';
    }

    function escapeHtml(str) {
        return String(str ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function setDynamicYears() {
        const year = String(new Date().getFullYear());
        $$('.js-year').forEach((el) => { el.textContent = year; });
    }

    function showStatusBanner(message, type = 'info', options = {}) {
        const banner = $('#statusBanner');
        if (!banner) return;
        banner.className = `status-banner ${type}`;
        const icon = type === 'error' ? 'fa-circle-exclamation' : (type === 'warning' ? 'fa-triangle-exclamation' : 'fa-circle-info');
        const gpsCta = options.showLocationActions
            ? `<button type="button" class="indra-btn indra-btn--primary indra-btn--sm" data-banner-gps><i class="fa-solid fa-location-crosshairs"></i> Enable GPS</button>
               <button type="button" class="indra-btn indra-btn--sm" data-banner-search><i class="fa-solid fa-magnifying-glass"></i> Search City</button>`
            : '';

        banner.innerHTML = `
            <span><i class="fa-solid ${icon}"></i> ${escapeHtml(message)}</span>
            <div class="status-banner-actions">
                ${gpsCta}
                <button type="button" class="indra-btn indra-btn--ghost indra-btn--sm" data-banner-dismiss>Dismiss</button>
            </div>
        `;
        banner.hidden = false;

        const dismissBtn = $('[data-banner-dismiss]', banner);
        if (dismissBtn) dismissBtn.addEventListener('click', () => { banner.hidden = true; });

        const gpsBtn = $('[data-banner-gps]', banner);
        if (gpsBtn) gpsBtn.addEventListener('click', () => triggerGpsDetection());

        const searchFocusBtn = $('[data-banner-search]', banner);
        if (searchFocusBtn) {
            searchFocusBtn.addEventListener('click', () => {
                const input = $('#citySearchInput');
                if (input) {
                    input.focus();
                    input.scrollIntoView({ behavior: 'smooth', block: 'center' });
                }
            });
        }

        if (options.autoHideMs > 0) {
            setTimeout(() => {
                if (!banner.hidden && banner.textContent.includes(message)) {
                    banner.hidden = true;
                }
            }, options.autoHideMs);
        }
    }

    function hideStatusBanner() {
        const banner = $('#statusBanner');
        if (banner) banner.hidden = true;
    }

    function initMobileDrawer() {
        const sidebar = $('#appSidebar');
        const toggleBtn = $('#sidebarToggleBtn');
        const closeBtn = $('#sidebarCloseBtn');
        const backdrop = $('#sidebarBackdrop');
        if (!sidebar) return;

        const setOpen = (isOpen) => {
            sidebar.classList.toggle('open', isOpen);
            if (backdrop) backdrop.classList.toggle('open', isOpen);
            if (toggleBtn) toggleBtn.setAttribute('aria-expanded', String(isOpen));
        };

        if (toggleBtn) toggleBtn.addEventListener('click', () => setOpen(!sidebar.classList.contains('open')));
        if (closeBtn) closeBtn.addEventListener('click', () => setOpen(false));
        if (backdrop) backdrop.addEventListener('click', () => setOpen(false));
        $$('a', sidebar).forEach((link) => {
            link.addEventListener('click', () => setOpen(false));
        });
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && sidebar.classList.contains('open')) setOpen(false);
        });
    }

    function updateThemeButtonIcon(theme) {
        const btn = $('#themeBtn');
        if (!btn) return;
        const isDark = theme === 'dark';
        btn.innerHTML = `<i class="fa-solid ${isDark ? 'fa-sun' : 'fa-moon'}"></i>`;
        btn.title = isDark ? 'Switch to Light Theme' : 'Switch to Dark Theme';
    }

    function updateUnitButtonLabel(settings) {
        const btn = $('#unitToggleBtn');
        if (!btn || !settings) return;
        const unit = settings.tempUnit || 'C';
        btn.textContent = `°${unit}`;
        btn.title = `Showing °${unit} — click to switch to °${unit === 'C' ? 'F' : 'C'}`;
    }

    function updateSaveCityButton(loc) {
        const btn = $('#saveCityBtn');
        if (!btn || !window.IndraWeather) return;
        const target = loc || window.IndraWeather.getLocation();
        if (!target) {
            btn.disabled = true;
            btn.classList.remove('saved');
            btn.setAttribute('aria-pressed', 'false');
            btn.innerHTML = '<i class="fa-regular fa-star"></i><span>Save</span>';
            return;
        }
        btn.disabled = false;
        const saved = window.IndraWeather.isCitySaved(target);
        btn.classList.toggle('saved', saved);
        btn.setAttribute('aria-pressed', String(saved));
        btn.innerHTML = saved
            ? '<i class="fa-solid fa-star"></i><span>Saved</span>'
            : '<i class="fa-regular fa-star"></i><span>Save</span>';
    }

    function updateClock() {
        const settings = window.IndraWeather ? window.IndraWeather.getSettings() : { timeFormat: '12h' };
        const now = new Date();
        const dateEl = $('#currentDate');
        const timeEl = $('#currentTime');

        if (dateEl) {
            dateEl.textContent = now.toLocaleDateString('en-US', {
                weekday: 'short',
                month: 'short',
                day: 'numeric'
            });
        }
        if (timeEl) {
            timeEl.textContent = now.toLocaleTimeString('en-US', {
                hour: '2-digit',
                minute: '2-digit',
                hour12: settings.timeFormat !== '24h'
            });
        }
    }

    function formatGlobeCoords(lat, lon) {
        const latNum = Number(lat);
        const lonNum = Number(lon);
        if (!Number.isFinite(latNum) || !Number.isFinite(lonNum)) return '--° N, --° E';
        const ns = latNum >= 0 ? 'N' : 'S';
        const ew = lonNum >= 0 ? 'E' : 'W';
        return `${Math.abs(latNum).toFixed(2)}° ${ns}, ${Math.abs(lonNum).toFixed(2)}° ${ew}`;
    }

    function setGlobeStatus(text, isFlying = false) {
        const pill = $('#globeStatusPill');
        if (!pill) return;
        const textEl = $('.globe-status-text', pill) || pill;
        textEl.textContent = text;
        pill.classList.toggle('is-flying', Boolean(isFlying));
    }

    function resolveGlobeMood(bundle) {
        const cur = bundle?.current || {};
        const code = Number(cur.weatherCode ?? cur.weather_code ?? 0);
        const precip = Number(cur.precipitation ?? 0);
        const cloudCover = Number(cur.cloudCover ?? cur.cloud_cover ?? 0);
        const isDay = cur.isDay !== undefined ? Boolean(cur.isDay) : true;
        if ([95, 96, 99].includes(code)) return 'storm';
        if ([51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82].includes(code) || precip > 0.2) return 'rain';
        if (!isDay) return 'night';
        if (cloudCover >= 65 || [3, 45, 48].includes(code)) return 'cloudy';
        return 'day';
    }

    function getLocationKey(loc) {
        if (!loc || !Number.isFinite(Number(loc.latitude)) || !Number.isFinite(Number(loc.longitude))) return null;
        return `${Number(loc.latitude).toFixed(4)},${Number(loc.longitude).toFixed(4)},${String(loc.name || '').trim().toLowerCase()}`;
    }

    function syncGlobeToLocation(loc, options = {}) {
        if (!loc) return;
        const lat = Number(loc.latitude);
        const lon = Number(loc.longitude);
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;

        setText('#heroGlobeCoords', formatGlobeCoords(lat, lon));

        if (options.updateHeader !== false) {
            const regionParts = [loc.admin1, loc.country].filter((p) => p && p !== loc.name);
            setText('#heroCityName', loc.name || 'Active Station');
            setText('#heroRegion', regionParts.join(', ') || `${lat.toFixed(2)}°, ${lon.toFixed(2)}°`);
            updateSaveCityButton(loc);
        }

        const key = getLocationKey(loc);
        const isNewTarget = Boolean(key && key !== state.globeTargetKey);
        if (state.globe && (options.forceFly || isNewTarget)) {
            state.globeTargetKey = key;
            clearTimeout(state.globeStatusTimer);
            setGlobeStatus(`Flying to ${loc.name || 'Location'}...`, true);

            if (typeof state.globe.flyTo === 'function') {
                state.globe.flyTo({
                    name: loc.name || 'Location',
                    country: loc.country || '',
                    latitude: lat,
                    longitude: lon,
                    tempText: options.tempText,
                    mood: options.mood
                });
            }

            state.globeStatusTimer = setTimeout(() => {
                state.globeStatusTimer = null;
                setGlobeStatus('Tracking Live', false);
            }, 1150);
        }
    }

    async function triggerGpsDetection() {
        const btns = [$('#gpsLocationBtn'), $('#topbarGpsBtn')].filter(Boolean);
        btns.forEach((b) => { b.disabled = true; });
        setGlobeStatus('Detecting GPS...', true);
        try {
            const loc = await window.IndraWeather.detectLocation({ setActive: true });
            const input = $('#citySearchInput');
            if (input) input.value = loc.name;
            syncGlobeToLocation(loc);
            showStatusBanner(`Location updated to ${window.IndraWeather.formatLocationLabel(loc)}.`, 'info', { autoHideMs: 3000 });
        } catch (err) {
            setGlobeStatus(state.bundle?.location ? 'Tracking Live' : 'Live World Globe', false);
            showStatusBanner(err.message || 'Could not access GPS location. Search for a city instead.', 'error', { autoHideMs: 5000 });
        } finally {
            btns.forEach((b) => { b.disabled = false; });
        }
    }

    /* ===========================================
       Autocomplete City Search
    =========================================== */
    function closeSearchDropdown() {
        const dropdown = $('#searchSuggestions');
        if (dropdown) dropdown.hidden = true;
        state.search.activeIndex = -1;
    }

    function renderSearchDropdown(items, headerLabel = '') {
        const dropdown = $('#searchSuggestions');
        if (!dropdown) return;

        if (!items || items.length === 0) {
            dropdown.innerHTML = '<div class="search-empty">No matching cities found.</div>';
            dropdown.hidden = false;
            return;
        }

        state.search.results = items;
        state.search.activeIndex = -1;

        const headerHtml = headerLabel
            ? `<div class="search-dropdown-header">${escapeHtml(headerLabel)}</div>`
            : '';

        const itemsHtml = items.map((city, idx) => {
            const subParts = [city.admin1, city.country].filter(Boolean).join(', ');
            return `
                <button type="button" class="search-item" role="option" data-idx="${idx}">
                    <span class="search-item-main">
                        <i class="fa-solid fa-location-dot"></i>
                        <span class="search-item-name">${escapeHtml(city.name)}</span>
                    </span>
                    <span class="search-item-sub">${escapeHtml(subParts)}</span>
                </button>
            `;
        }).join('');

        dropdown.innerHTML = headerHtml + itemsHtml;
        dropdown.hidden = false;

        $$('.search-item', dropdown).forEach((btn) => {
            btn.addEventListener('click', () => {
                const chosen = state.search.results[Number(btn.dataset.idx)];
                if (chosen) selectCity(chosen);
            });
        });
    }

    function selectCity(city) {
        const input = $('#citySearchInput');
        if (input) input.value = city.name;
        closeSearchDropdown();
        syncGlobeToLocation(city, { forceFly: true });
        window.IndraWeather.setLocation(city);
    }

    function initSearchControls() {
        const input = $('#citySearchInput');
        const searchBtn = $('#citySearchBtn');
        const gpsBtn = $('#gpsLocationBtn');
        const topbarGpsBtn = $('#topbarGpsBtn');
        const dropdown = $('#searchSuggestions');
        if (!input) return;

        const runAutocomplete = async (query) => {
            try {
                const results = await window.IndraWeather.searchCities(query, { count: 7 });
                renderSearchDropdown(results, 'Open-Meteo Locations');
            } catch (err) {
                if (dropdown) {
                    dropdown.innerHTML = `<div class="search-empty">${escapeHtml(err.message || 'Unable to search cities')}</div>`;
                    dropdown.hidden = false;
                }
            }
        };

        input.addEventListener('input', () => {
            clearTimeout(state.search.debounceTimer);
            const q = input.value.trim();
            if (q.length < 2) {
                const watchlist = window.IndraWeather.getWatchlistCities().slice(0, 5);
                if (watchlist.length > 0 && document.activeElement === input) {
                    renderSearchDropdown(watchlist, 'Saved & Recent Cities');
                } else {
                    closeSearchDropdown();
                }
                return;
            }
            state.search.debounceTimer = setTimeout(() => runAutocomplete(q), 260);
        });

        input.addEventListener('focus', () => {
            const q = input.value.trim();
            if (q.length >= 2 && state.search.results.length > 0) {
                if (dropdown) dropdown.hidden = false;
            } else if (q.length < 2) {
                const watchlist = window.IndraWeather.getWatchlistCities().slice(0, 5);
                if (watchlist.length > 0) {
                    renderSearchDropdown(watchlist, 'Saved & Recent Cities');
                }
            }
        });

        async function submitQuery() {
            const q = input.value.trim();
            if (q.length < 2) {
                showStatusBanner('Enter at least 2 characters to search for a city.', 'info', { autoHideMs: 3000 });
                return;
            }
            try {
                const results = await window.IndraWeather.searchCities(q, { count: 5 });
                if (results.length > 0) selectCity(results[0]);
                else showStatusBanner(`No location matched "${q}".`, 'info', { autoHideMs: 3500 });
            } catch (err) {
                showStatusBanner(err.message || 'City search failed.', 'error', { autoHideMs: 4000 });
            }
        }

        input.addEventListener('keydown', async (e) => {
            if (!dropdown || dropdown.hidden) {
                if (e.key === 'Enter') {
                    e.preventDefault();
                    await submitQuery();
                }
                return;
            }
            const items = $$('.search-item', dropdown);
            if (e.key === 'ArrowDown') {
                e.preventDefault();
                state.search.activeIndex = Math.min(state.search.activeIndex + 1, items.length - 1);
            } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                state.search.activeIndex = Math.max(state.search.activeIndex - 1, 0);
            } else if (e.key === 'Enter') {
                e.preventDefault();
                if (state.search.activeIndex >= 0 && state.search.results[state.search.activeIndex]) {
                    selectCity(state.search.results[state.search.activeIndex]);
                } else {
                    await submitQuery();
                }
                return;
            } else if (e.key === 'Escape') {
                closeSearchDropdown();
                return;
            }
            items.forEach((item, idx) => item.classList.toggle('active', idx === state.search.activeIndex));
        });

        if (searchBtn) searchBtn.addEventListener('click', submitQuery);
        if (gpsBtn) gpsBtn.addEventListener('click', triggerGpsDetection);
        if (topbarGpsBtn) topbarGpsBtn.addEventListener('click', triggerGpsDetection);

        document.addEventListener('click', (e) => {
            if (!e.target.closest('.hero-search-wrap')) closeSearchDropdown();
        });
    }

    /* ===========================================
       Render Hero Showcase, Bento & Outlook
    =========================================== */
    function renderSparkline(hourly12) {
        if (typeof Chart === 'undefined') return;
        const canvas = $('#heroSparkline');
        if (!canvas) return;
        const IW = window.IndraWeather;
        const settings = IW.getSettings();
        const isLight = settings.theme === 'light';

        const labels = hourly12.map((h, i) => (i === 0 ? 'Now' : IW.formatHour(h.time, { timeFormat: settings.timeFormat })));
        const values = hourly12.map((h) => Number(IW.convertTemp(h.temp, settings.tempUnit)?.toFixed(1) ?? 0));

        if (state.sparklineChart) state.sparklineChart.destroy();
        state.sparklineChart = new Chart(canvas, {
            type: 'line',
            data: {
                labels,
                datasets: [{
                    label: `Temp (°${settings.tempUnit})`,
                    data: values,
                    borderColor: '#38bdf8',
                    backgroundColor: 'rgba(56, 189, 248, 0.18)',
                    fill: true,
                    tension: 0.4,
                    borderWidth: 2.2,
                    pointRadius: 2.5,
                    pointHoverRadius: 4
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { display: false } },
                scales: {
                    x: {
                        ticks: { color: isLight ? '#475569' : '#94a3b8', maxRotation: 0, autoSkip: true, maxTicksLimit: 6, font: { size: 10 } },
                        grid: { display: false }
                    },
                    y: {
                        ticks: { color: isLight ? '#475569' : '#94a3b8', maxTicksLimit: 4, font: { size: 10 } },
                        grid: { color: isLight ? 'rgba(15, 23, 42, 0.06)' : 'rgba(148, 163, 184, 0.10)' }
                    }
                }
            }
        });
    }

    function renderSevenDayStrip(bundle) {
        const container = $('#heroSevenDayStrip');
        if (!container) return;
        const IW = window.IndraWeather;
        const days = (bundle.daily || []).slice(0, 7);
        if (days.length === 0) {
            container.innerHTML = '<p style="color:var(--indra-text-muted);font-size:0.9rem;">Forecast unavailable.</p>';
            return;
        }

        setText('#outlookSubtitle', `7-day temperature & rain outlook for ${bundle.location?.name || '--'}`);

        const minAll = Math.min(...days.map((d) => Number(d.tempMin ?? 0)));
        const maxAll = Math.max(...days.map((d) => Number(d.tempMax ?? 0)));
        const span = Math.max(maxAll - minAll, 1);

        container.innerHTML = days.map((day, idx) => {
            const leftPct = Math.max(0, Math.min(100, ((day.tempMin - minAll) / span) * 100));
            const widthPct = Math.max(10, Math.min(100 - leftPct, ((day.tempMax - day.tempMin) / span) * 100));
            const dayName = IW.formatDayName(day.date, { index: idx, todayLabel: true });
            return `
                <div class="seven-day-row">
                    <span class="seven-day-name">${escapeHtml(dayName)}</span>
                    <div class="seven-day-cond">
                        ${typeof IW.getVolumetricWeatherSvg === 'function'
                            ? `<span class="indra-wx-svg--sm" style="display:inline-flex;width:28px;height:28px;flex-shrink:0;">${IW.getVolumetricWeatherSvg(day.weatherCode, true)}</span>`
                            : `<i class="${escapeHtml(day.condition?.icon || 'fa-solid fa-cloud')}"></i>`}
                        <span>${escapeHtml(day.condition?.label || '--')}</span>
                    </div>
                    <span class="seven-day-rain"><i class="fa-solid fa-droplet"></i> ${day.precipitationProbabilityMax ?? 0}%</span>
                    <div class="seven-day-temps">
                        <span class="seven-day-min">${escapeHtml(IW.formatTemp(day.tempMin, { includeUnit: false }))}</span>
                        <div class="seven-day-bar">
                            <div class="seven-day-bar-fill" style="left:${leftPct.toFixed(1)}%;width:${widthPct.toFixed(1)}%;"></div>
                        </div>
                        <span class="seven-day-max">${escapeHtml(IW.formatTemp(day.tempMax, { includeUnit: false }))}</span>
                    </div>
                </div>
            `;
        }).join('');
    }

    function renderBentoSummaries(bundle) {
        const IW = window.IndraWeather;
        const settings = IW.getSettings();
        const savedCount = IW.getSavedCities().length;
        const locName = bundle?.location?.name;
        const alerts = bundle?.alerts || (bundle ? IW.analyzeHazards(bundle) : null);
        const activeCount = alerts?.counts?.activeTotal ?? 0;

        if (bundle?.current) {
            setText('#bentoDashboardText', `${locName}: ${IW.formatTemp(bundle.current.temp)} • ${bundle.current.condition?.label || '--'} • Pressure ${IW.formatPressure(bundle.current.pressure)}.`);
            const today = bundle.daily?.[0];
            if (today) {
                setText('#bentoForecastText', `Today ${IW.formatTemp(today.tempMax)} / ${IW.formatTemp(today.tempMin)} with ${today.precipitationProbabilityMax ?? 0}% peak rain chance across 10 days.`);
            }
        }
        setText('#bentoAlertsText', activeCount > 0
            ? `${activeCount} active weather/AQI hazard alert${activeCount > 1 ? 's' : ''} detected for ${locName || 'active city'}.`
            : `All hazard monitors clear for ${locName || 'active city'}.`);
        setText('#bentoSavedText', savedCount > 0
            ? `${savedCount} saved cit${savedCount === 1 ? 'y' : 'ies'} in your watchlist for instant switching.`
            : 'Search global cities and pin favorites to your watchlist.');
        setText('#bentoSettingsText', `Active: °${settings.tempUnit}, ${settings.windUnit}, ${settings.timeFormat}, ${settings.theme} mode.`);
    }

    function renderHeroShowcase(bundle) {
        const IW = window.IndraWeather;
        const { location, current, daily, airQuality, alerts, timezone } = bundle;
        const today = daily?.[0] || {};
        const regionParts = [location?.admin1, location?.country].filter((p) => p && p !== location?.name);

        setText('#heroCityName', location?.name || 'Active Station');
        setText('#heroRegion', regionParts.join(', ') || (location ? `${location.latitude}°, ${location.longitude}°` : '--'));
        setText('#heroGlobeCoords', formatGlobeCoords(location?.latitude, location?.longitude));

        if (location && state.globe) {
            const tempText = current ? IW.formatTemp(current.temp) : '--';
            const mood = resolveGlobeMood(bundle);
            const locKey = getLocationKey(location);
            if (locKey && locKey !== state.globeTargetKey) {
                syncGlobeToLocation(location, { tempText, mood, updateHeader: false });
            } else if (typeof state.globe.setLocationMeta === 'function') {
                state.globe.setLocationMeta({
                    name: location.name || 'Active Station',
                    country: location.country || '',
                    latitude: Number(location.latitude),
                    longitude: Number(location.longitude),
                    tempText,
                    mood
                });
            }
            if (!state.globeStatusTimer) {
                setGlobeStatus('Tracking Live', false);
            }
        }

        if (current) {
            const iconWrap = $('#heroConditionIconWrap');
            if (iconWrap && typeof IW.getVolumetricWeatherSvg === 'function') {
                iconWrap.innerHTML = IW.getVolumetricWeatherSvg(current.weatherCode, current.isDay);
                const svg = $('svg', iconWrap);
                if (svg) svg.classList.add('indra-wx-svg--lg', 'indra-wx-svg--animated');
            } else {
                const iconEl = $('#heroConditionIcon');
                if (iconEl) {
                    const condIcon = current.condition?.icon || 'fa-solid fa-cloud-sun';
                    const condType = current.condition?.conditionType || 'clear';
                    const nightClass = current.isDay === false ? 'is-night' : '';
                    iconEl.className = `${condIcon} hero-condition-icon condition-${condType} ${nightClass}`.trim();
                }
            }
            setText('#heroTemp', IW.formatTemp(current.temp));
            setText('#heroDesc', current.condition?.label || '--');
            setText('#heroLocalTime', `Updated ${IW.formatTime(current.time, { timezone })}${bundle.isStale ? ' (cached)' : ''}`);
            setText('#heroFeelsLike', IW.formatTemp(current.feelsLike));
            setText('#heroHighLow', `${IW.formatTemp(today.tempMax)} / ${IW.formatTemp(today.tempMin)}`);
            setText('#heroHumidity', current.humidity !== null ? `${current.humidity}%` : '--');
            setText('#heroWind', `${IW.formatWind(current.windSpeed)} ${current.windCompass || ''}`.trim());
            setText('#heroUv', `${current.uvIndex ?? '--'} (${current.uvCategory?.label || '--'})`);
        }

        const aqiPill = $('#heroAqiPill');
        if (aqiPill) {
            if (airQuality && airQuality.usAqi !== null) {
                const lvl = airQuality.category?.level || 'good';
                const badgeMap = { good: 'success', moderate: 'warning', usg: 'warning', unhealthy: 'danger', 'very-unhealthy': 'critical', hazardous: 'critical' };
                aqiPill.className = `indra-badge indra-badge--${badgeMap[lvl] || 'info'}`;
                aqiPill.textContent = `US AQI: ${Math.round(airQuality.usAqi)} (${airQuality.category?.label || '--'})`;
            } else {
                aqiPill.className = 'indra-badge indra-badge--neutral';
                aqiPill.textContent = 'US AQI: Unavailable';
            }
        }

        const hazardBadge = $('#heroHazardBadge');
        if (hazardBadge && alerts) {
            const active = alerts.activeAlerts || [];
            const levelMap = { critical: 'critical', warning: 'warning', advisory: 'info', normal: 'success' };
            hazardBadge.className = `indra-badge indra-badge--${levelMap[alerts.overallLevel] || 'success'}`;
            hazardBadge.textContent = active.length > 0
                ? `${active.length} Active Alert${active.length > 1 ? 's' : ''}: ${active[0].title}`
                : 'Hazards: All Clear';
        }

        updateSaveCityButton(location);
        renderSparkline((bundle.hourly || []).slice(0, 12));
        renderSevenDayStrip(bundle);
        renderBentoSummaries(bundle);
        renderMiniRadarMap(bundle);
    }

    function renderLocationRequiredState() {
        state.bundle = null;
        state.globeTargetKey = null;
        clearTimeout(state.globeStatusTimer);
        state.globeStatusTimer = null;
        setGlobeStatus('Awaiting Location', false);
        setText('#heroGlobeCoords', '--° N, --° E');
        setText('#heroCityName', 'Location Needed');
        setText('#heroRegion', 'Search a city or enable browser GPS');
        setText('#heroTemp', '--');
        setText('#heroDesc', 'Awaiting city selection');
        setText('#heroLocalTime', 'No active location stored');
        setText('#heroFeelsLike', '--');
        setText('#heroHighLow', '-- / --');
        setText('#heroHumidity', '--');
        setText('#heroWind', '--');
        setText('#heroUv', '--');
        setText('#heroAqiPill', 'US AQI: --');
        setText('#heroHazardBadge', 'Hazards: Awaiting location');
        setText('#outlookSubtitle', 'Select a city to view the 7-day forecast.');
        setText('#miniMapRadarStatus', 'Select a city to center live radar.');

        const strip = $('#heroSevenDayStrip');
        if (strip) {
            strip.innerHTML = '<p style="color:var(--indra-text-muted);font-size:0.9rem;">Search for your city above or enable GPS to load the live 7-day outlook.</p>';
        }
        updateSaveCityButton(null);
        showStatusBanner('Search your city or enable GPS to load live Open-Meteo weather and radar.', 'warning', { showLocationActions: true });
    }

    async function renderMiniRadarMap(bundle) {
        const container = $('#weatherMap');
        if (!container) return;
        if (typeof L === 'undefined') {
            container.innerHTML = '<div style="display:flex;align-items:center;justify-content:center;height:100%;color:var(--indra-text-muted);">Map unavailable offline.</div>';
            setText('#miniMapRadarStatus', 'Map library unavailable');
            return;
        }

        const loc = bundle?.location || window.IndraWeather.getLocation();
        if (!loc) return;
        const coords = [loc.latitude, loc.longitude];

        if (!state.map.instance) {
            state.map.instance = L.map(container, { zoomControl: true, scrollWheelZoom: false }).setView(coords, 7);
            state.map.baseLayer = L.tileLayer(OSM_TILE_URL, {
                attribution: '&copy; OpenStreetMap contributors',
                maxZoom: 18,
                className: 'osm-base-tile'
            }).addTo(state.map.instance);
        } else {
            state.map.instance.setView(coords, 7, { animate: true });
        }

        const tempText = bundle?.current ? window.IndraWeather.formatTemp(bundle.current.temp) : '--';
        const descText = bundle?.current?.condition?.label || '';
        const popupHtml = `<strong>${escapeHtml(loc.name)}</strong><br>${escapeHtml(tempText)} &bull; ${escapeHtml(descText)}`;

        if (state.map.marker) {
            state.map.marker.setLatLng(coords).setPopupContent(popupHtml);
        } else {
            state.map.marker = L.marker(coords).addTo(state.map.instance).bindPopup(popupHtml);
        }

        try {
            const resp = await fetch('https://api.rainviewer.com/public/weather-maps.json');
            if (!resp.ok) throw new Error('Radar unavailable');
            const rv = await resp.json();
            const past = rv?.radar?.past || [];
            const latest = past[past.length - 1];
            if (latest && rv.host) {
                if (state.map.radarLayer) state.map.instance.removeLayer(state.map.radarLayer);
                state.map.radarLayer = L.tileLayer(`${rv.host}${latest.path}/256/{z}/{x}/{y}/2/1_1.png`, {
                    opacity: 0.62,
                    zIndex: 10
                }).addTo(state.map.instance);
                const radarTime = new Date(latest.time * 1000).toLocaleTimeString('en-US', {
                    hour: '2-digit',
                    minute: '2-digit',
                    hour12: window.IndraWeather.getSettings().timeFormat !== '24h'
                });
                setText('#miniMapRadarStatus', `Live precipitation radar • Updated ${radarTime}`);
            } else {
                setText('#miniMapRadarStatus', 'Base OSM map active (no radar frames available)');
            }
        } catch (_) {
            setText('#miniMapRadarStatus', 'Base OSM map active (live radar offline)');
        }
    }

    async function loadHeroWeather(locationOverride) {
        if (locationOverride) {
            syncGlobeToLocation(locationOverride);
        }
        try {
            const bundle = await window.IndraWeather.fetchAllWeather(locationOverride);
            state.bundle = bundle;
            renderHeroShowcase(bundle);

            if (bundle.isStale) {
                showStatusBanner('Showing cached weather telemetry (network offline or slow).', 'warning');
            } else if (bundle.errors && bundle.errors.length > 0) {
                showStatusBanner(`Partial telemetry: ${bundle.errors.map((e) => e.message).join('; ')}`, 'info', { autoHideMs: 5000 });
            } else {
                hideStatusBanner();
            }
        } catch (err) {
            if (err && err.code === 'LOCATION_REQUIRED') {
                renderLocationRequiredState();
            } else {
                showStatusBanner(err.message || 'Unable to load live weather telemetry.', 'error');
            }
        }
    }

    /* ===========================================
       Initialization
    =========================================== */
    document.addEventListener('DOMContentLoaded', () => {
        setDynamicYears();
        if (!window.IndraWeather) {
            showStatusBanner('Core weather API module (weather-api.js) failed to load.', 'error');
            return;
        }

        const settings = window.IndraWeather.initLayout({
            themeButtonSelector: '#themeBtn',
            onThemeChange: (nextTheme) => {
                updateThemeButtonIcon(nextTheme);
                if (state.globe && typeof state.globe.setTheme === 'function') {
                    state.globe.setTheme(nextTheme);
                }
                if (state.bundle) renderSparkline((state.bundle.hourly || []).slice(0, 12));
            }
        });

        const globeCanvas = $('#heroWorldGlobe');
        if (globeCanvas && window.IndraGlobe && typeof window.IndraGlobe.mount === 'function') {
            state.globe = window.IndraGlobe.mount(globeCanvas, { theme: settings.theme });
        }

        const initialLoc = window.IndraWeather.getLocation();
        if (initialLoc) {
            syncGlobeToLocation(initialLoc);
        }

        updateThemeButtonIcon(settings.theme);
        updateUnitButtonLabel(settings);
        updateSaveCityButton(initialLoc);
        renderBentoSummaries(null);
        updateClock();
        setInterval(updateClock, 1000);

        initMobileDrawer();
        initSearchControls();

        const saveBtn = $('#saveCityBtn');
        if (saveBtn) {
            saveBtn.addEventListener('click', () => {
                const loc = state.bundle?.location || window.IndraWeather.getLocation();
                if (!loc) return;
                const result = window.IndraWeather.toggleSavedCity(loc);
                updateSaveCityButton(loc);
                showStatusBanner(
                    result.saved ? `Saved ${loc.name} to your watchlist.` : `Removed ${loc.name} from watchlist.`,
                    'info',
                    { autoHideMs: 2500 }
                );
            });
        }

        const unitBtn = $('#unitToggleBtn');
        if (unitBtn) {
            unitBtn.addEventListener('click', () => {
                const cur = window.IndraWeather.getSettings().tempUnit;
                window.IndraWeather.updateSettings({ tempUnit: cur === 'C' ? 'F' : 'C' });
            });
        }

        const briefingBtn = $('#briefingBtn');
        if (briefingBtn) {
            briefingBtn.addEventListener('click', () => {
                window.IndraWeather.triggerBriefing(state.bundle || undefined);
            });
        }

        window.IndraWeather.on('location-change', (loc) => {
            if (!loc) {
                renderLocationRequiredState();
                return;
            }
            syncGlobeToLocation(loc);
            loadHeroWeather(loc);
        });

        window.IndraWeather.on('settings-change', (nextSettings) => {
            updateThemeButtonIcon(nextSettings.theme);
            updateUnitButtonLabel(nextSettings);
            updateClock();
            if (state.globe && typeof state.globe.setTheme === 'function') {
                state.globe.setTheme(nextSettings.theme);
            }
            if (state.bundle) renderHeroShowcase(state.bundle);
            else renderBentoSummaries(null);
        });

        window.IndraWeather.on('cities-change', () => {
            updateSaveCityButton(state.bundle?.location || window.IndraWeather.getLocation());
            renderBentoSummaries(state.bundle);
        });

        state.stopAutoRefresh = window.IndraWeather.startAutoRefresh(() => loadHeroWeather(), 300000);
        loadHeroWeather();
    });
})();
