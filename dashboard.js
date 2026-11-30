/* ==========================================================================
   INDRA Weather Operational Dashboard Script (dashboard.js)
   ========================================================================== */
(() => {
    'use strict';

    const OSM_TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';

    const state = {
        bundle: null,
        hourlyTab: 'temp', // 'temp' | 'precip' | 'wind'
        expandedDayIndex: 0,
        charts: {
            hourly: null,
            temp: null,
            rain: null
        },
        map: {
            instance: null,
            baseLayer: null,
            radarLayer: null,
            marker: null
        },
        search: {
            debounceTimer: null,
            results: [],
            activeIdx: -1
        },
        stopAutoRefresh: null
    };

    const $ = (sel, root = document) => root.querySelector(sel);
    const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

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

    function showBanner(msg, type = 'info', options = {}) {
        const banner = $('#dashStatusBanner');
        if (!banner) return;
        banner.className = `dash-status-banner ${type}`;
        const locationCta = options.showLocationActions
            ? `<button type="button" class="indra-btn indra-btn--primary indra-btn--sm" data-dash-gps><i class="fa-solid fa-location-crosshairs"></i> Enable GPS</button>
               <button type="button" class="indra-btn indra-btn--sm" data-dash-search-focus><i class="fa-solid fa-magnifying-glass"></i> Search City</button>`
            : '';

        banner.innerHTML = `
            <span>${escapeHtml(msg)}</span>
            <div class="dash-banner-actions">
                ${locationCta}
                <button type="button" class="indra-btn indra-btn--ghost indra-btn--sm" data-dash-dismiss>Dismiss</button>
            </div>
        `;
        banner.hidden = false;

        const dismissBtn = $('[data-dash-dismiss]', banner);
        if (dismissBtn) dismissBtn.addEventListener('click', () => { banner.hidden = true; });
        const gpsBtn = $('[data-dash-gps]', banner);
        if (gpsBtn) gpsBtn.addEventListener('click', () => triggerGpsDetection());
        const focusBtn = $('[data-dash-search-focus]', banner);
        if (focusBtn) {
            focusBtn.addEventListener('click', () => {
                const input = $('#dashSearchInput');
                if (input) input.focus();
            });
        }

        if (options.autoHideMs > 0) {
            setTimeout(() => {
                if (!banner.hidden && banner.textContent.includes(msg)) banner.hidden = true;
            }, options.autoHideMs);
        }
    }

    function hideBanner() {
        const banner = $('#dashStatusBanner');
        if (banner) banner.hidden = true;
    }

    function initMobileSidebar() {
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
            link.addEventListener('click', () => {
                if (window.innerWidth <= 900) setOpen(false);
            });
        });
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && sidebar.classList.contains('open')) setOpen(false);
        });
    }

    function updateLiveClock() {
        const timeContainer = $('#live-clock .time');
        const dateContainer = $('#live-clock .date');
        if (!timeContainer || !dateContainer) return;

        const settings = window.IndraWeather ? window.IndraWeather.getSettings() : { timeFormat: '12h' };
        const now = new Date();
        timeContainer.textContent = now.toLocaleTimeString('en-US', {
            hour: '2-digit',
            minute: '2-digit',
            hour12: settings.timeFormat !== '24h'
        });
        dateContainer.textContent = now.toLocaleDateString('en-US', {
            weekday: 'short',
            month: 'short',
            day: '2-digit',
            year: 'numeric'
        });
    }

    function updateControls(settings, loc) {
        const themeBtn = $('#dashThemeBtn');
        if (themeBtn && settings) {
            const isDark = settings.theme === 'dark';
            themeBtn.innerHTML = `<i class="fa-solid ${isDark ? 'fa-sun' : 'fa-moon'}"></i>`;
            themeBtn.title = isDark ? 'Switch to Light Theme' : 'Switch to Dark Theme';
        }
        const unitBtn = $('#dashUnitBtn');
        if (unitBtn && settings) {
            unitBtn.textContent = `°${settings.tempUnit || 'C'}`;
        }
        const saveBtn = $('#dashSaveCityBtn');
        if (saveBtn && window.IndraWeather) {
            const target = loc || window.IndraWeather.getLocation();
            if (!target) {
                saveBtn.disabled = true;
                saveBtn.classList.remove('saved');
                saveBtn.setAttribute('aria-pressed', 'false');
                saveBtn.innerHTML = '<i class="fa-regular fa-star"></i><span class="hide-sm">Save</span>';
                return;
            }
            saveBtn.disabled = false;
            const saved = window.IndraWeather.isCitySaved(target);
            saveBtn.classList.toggle('saved', saved);
            saveBtn.setAttribute('aria-pressed', String(saved));
            saveBtn.innerHTML = saved
                ? '<i class="fa-solid fa-star"></i><span class="hide-sm">Saved</span>'
                : '<i class="fa-regular fa-star"></i><span class="hide-sm">Save</span>';
        }
    }

    async function triggerGpsDetection() {
        const gpsBtn = $('#dashGpsBtn');
        if (gpsBtn) {
            gpsBtn.classList.add('loading');
            gpsBtn.disabled = true;
        }
        try {
            const loc = await window.IndraWeather.detectLocation({ setActive: true });
            const input = $('#dashSearchInput');
            if (input) input.value = loc.name;
            showBanner(`Location set to ${window.IndraWeather.formatLocationLabel(loc)}.`, 'info', { autoHideMs: 3000 });
        } catch (err) {
            showBanner(err.message || 'Unable to access browser geolocation.', 'error', { autoHideMs: 4500 });
        } finally {
            if (gpsBtn) {
                gpsBtn.classList.remove('loading');
                gpsBtn.disabled = false;
            }
        }
    }

    /* ===========================================
       Chart Palette & Visualizations
    =========================================== */
    function getChartPalette() {
        const isLight = (window.IndraWeather?.getSettings().theme || 'dark') === 'light';
        return {
            tickColor: isLight ? '#475569' : '#cbd5e1',
            gridColor: isLight ? 'rgba(15, 23, 42, 0.07)' : 'rgba(148, 163, 184, 0.10)',
            legendColor: isLight ? '#0f172a' : '#f8fafc'
        };
    }

    function renderHourlyChart(hourly24) {
        if (typeof Chart === 'undefined') return;
        const canvas = $('#dashHourlyChart');
        if (!canvas) return;
        const IW = window.IndraWeather;
        const settings = IW.getSettings();
        const palette = getChartPalette();
        const labels = hourly24.map((h, i) => (i === 0 ? 'Now' : IW.formatHour(h.time, { timeFormat: settings.timeFormat })));

        let chartType = 'line';
        let label = `Temperature (°${settings.tempUnit})`;
        let values = hourly24.map((h) => Number(IW.convertTemp(h.temp, settings.tempUnit)?.toFixed(1) ?? 0));
        let borderColor = '#f59e0b';
        let bgColor = 'rgba(245, 158, 11, 0.22)';

        if (state.hourlyTab === 'precip') {
            chartType = 'bar';
            label = 'Precipitation Probability (%)';
            values = hourly24.map((h) => h.precipitationProbability ?? 0);
            borderColor = '#38bdf8';
            bgColor = 'rgba(56, 189, 248, 0.55)';
        } else if (state.hourlyTab === 'wind') {
            chartType = 'line';
            const windLabelMap = { kmh: 'km/h', mph: 'mph', ms: 'm/s' };
            label = `Wind Speed (${windLabelMap[settings.windUnit] || 'km/h'})`;
            values = hourly24.map((h) => Number(IW.convertWind(h.windSpeed, settings.windUnit)?.toFixed(1) ?? 0));
            borderColor = '#22c55e';
            bgColor = 'rgba(34, 197, 94, 0.20)';
        }

        if (state.charts.hourly) state.charts.hourly.destroy();
        state.charts.hourly = new Chart(canvas, {
            type: chartType,
            data: {
                labels,
                datasets: [{
                    label,
                    data: values,
                    borderColor,
                    backgroundColor: bgColor,
                    fill: chartType === 'line',
                    tension: 0.38,
                    borderWidth: 2.5,
                    borderRadius: chartType === 'bar' ? 6 : 0,
                    pointRadius: 3,
                    pointHoverRadius: 5
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { labels: { color: palette.legendColor } } },
                scales: {
                    x: { ticks: { color: palette.tickColor, maxRotation: 0, autoSkip: true, maxTicksLimit: 8 }, grid: { color: palette.gridColor } },
                    y: {
                        beginAtZero: state.hourlyTab === 'precip',
                        suggestedMax: state.hourlyTab === 'precip' ? 100 : undefined,
                        ticks: { color: palette.tickColor },
                        grid: { color: palette.gridColor }
                    }
                }
            }
        });
    }

    function renderHourlySection(bundle) {
        const IW = window.IndraWeather;
        const settings = IW.getSettings();
        const hourly24 = (bundle.hourly || []).slice(0, 24);
        const strip = $('#dashHourlyPreview');

        if (strip) {
            strip.innerHTML = hourly24.map((h, i) => {
                let primaryVal = IW.formatTemp(h.temp);
                let subVal = `${h.precipitationProbability ?? 0}% rain`;
                if (state.hourlyTab === 'precip') {
                    primaryVal = `${h.precipitationProbability ?? 0}%`;
                    subVal = IW.formatPrecipitation(h.precipitation);
                } else if (state.hourlyTab === 'wind') {
                    primaryVal = IW.formatWind(h.windSpeed);
                    subVal = h.windCompass || 'N';
                }
                return `
                    <div class="dash-hour-card ${i === 0 ? 'now' : ''}">
                        <span class="h-time">${escapeHtml(i === 0 ? 'Now' : IW.formatHour(h.time, { timeFormat: settings.timeFormat }))}</span>
                        ${typeof IW.getVolumetricWeatherSvg === 'function'
                            ? `<span style="display:inline-flex;width:30px;height:30px;" title="${escapeHtml(h.condition?.label || '')}">${IW.getVolumetricWeatherSvg(h.weatherCode, h.isDay)}</span>`
                            : `<i class="${escapeHtml(h.condition?.icon || 'fa-solid fa-cloud')}" title="${escapeHtml(h.condition?.label || '')}"></i>`}
                        <span class="h-temp">${escapeHtml(primaryVal)}</span>
                        <span class="h-rain">${escapeHtml(subVal)}</span>
                    </div>
                `;
            }).join('');
        }

        renderHourlyChart(hourly24);
    }

    function renderDailyForecast(bundle) {
        const container = $('#dashDailyForecastList');
        if (!container) return;
        const IW = window.IndraWeather;
        const days = (bundle.daily || []).slice(0, 10);
        if (days.length === 0) {
            container.innerHTML = '<p style="color:var(--indra-text-muted);">10-day forecast unavailable.</p>';
            return;
        }

        const globalMin = Math.min(...days.map((d) => Number(d.tempMin ?? 0)));
        const globalMax = Math.max(...days.map((d) => Number(d.tempMax ?? 0)));
        const span = Math.max(globalMax - globalMin, 1);

        container.innerHTML = days.map((day, idx) => {
            const leftPct = Math.max(0, Math.min(100, ((day.tempMin - globalMin) / span) * 100));
            const widthPct = Math.max(8, Math.min(100 - leftPct, ((day.tempMax - day.tempMin) / span) * 100));
            const isExpanded = state.expandedDayIndex === idx;
            const dayName = IW.formatDayName(day.date, { index: idx, todayLabel: true, tomorrowLabel: true });
            const dateLabel = IW.formatDate(day.date);

            return `
                <div class="daily-row ${isExpanded ? 'expanded' : ''}" data-day-index="${idx}">
                    <button type="button" class="daily-row-summary" aria-expanded="${isExpanded}">
                        <div class="daily-day-col">
                            <span class="daily-day-name">${escapeHtml(dayName)}</span>
                            <span class="daily-day-date">${escapeHtml(dateLabel)}</span>
                        </div>
                        <div class="daily-cond-col">
                            ${typeof IW.getVolumetricWeatherSvg === 'function'
                                ? `<span style="display:inline-flex;width:28px;height:28px;flex-shrink:0;">${IW.getVolumetricWeatherSvg(day.weatherCode, true)}</span>`
                                : `<i class="${escapeHtml(day.condition?.icon || 'fa-solid fa-cloud')}"></i>`}
                            <span>${escapeHtml(day.condition?.label || 'Cloudy')}</span>
                        </div>
                        <div class="daily-rain-col">
                            <i class="fa-solid fa-droplet"></i>
                            <span>${day.precipitationProbabilityMax ?? 0}%</span>
                        </div>
                        <div class="daily-temp-col">
                            <span class="daily-min">${escapeHtml(IW.formatTemp(day.tempMin, { includeUnit: false }))}</span>
                            <div class="temp-bar-track">
                                <div class="temp-bar-fill" style="left:${leftPct.toFixed(1)}%;width:${widthPct.toFixed(1)}%;"></div>
                            </div>
                            <span class="daily-max">${escapeHtml(IW.formatTemp(day.tempMax, { includeUnit: false }))}</span>
                        </div>
                        <span class="daily-chevron"><i class="fa-solid fa-chevron-down"></i></span>
                    </button>
                    <div class="daily-row-details">
                        <div class="daily-details-grid">
                            <div class="daily-detail-item">
                                <span>Feels Like</span>
                                <strong>${escapeHtml(IW.formatTemp(day.feelsLikeMax))} / ${escapeHtml(IW.formatTemp(day.feelsLikeMin))}</strong>
                            </div>
                            <div class="daily-detail-item">
                                <span>Precipitation Sum</span>
                                <strong>${escapeHtml(IW.formatPrecipitation(day.precipitationSum))}</strong>
                            </div>
                            <div class="daily-detail-item">
                                <span>Max Wind &amp; Gusts</span>
                                <strong>${escapeHtml(IW.formatWind(day.windSpeedMax))} (${escapeHtml(day.windCompass || 'N')})</strong>
                            </div>
                            <div class="daily-detail-item">
                                <span>Max UV Index</span>
                                <strong>${day.uvIndexMax ?? '--'}</strong>
                            </div>
                            <div class="daily-detail-item">
                                <span>Sunrise</span>
                                <strong>${escapeHtml(IW.formatTime(day.sunrise, { timezone: bundle.timezone }))}</strong>
                            </div>
                            <div class="daily-detail-item">
                                <span>Sunset</span>
                                <strong>${escapeHtml(IW.formatTime(day.sunset, { timezone: bundle.timezone }))}</strong>
                            </div>
                        </div>
                    </div>
                </div>
            `;
        }).join('');

        $$('.daily-row-summary', container).forEach((btn) => {
            btn.addEventListener('click', () => {
                const row = btn.closest('.daily-row');
                if (!row) return;
                const idx = Number(row.dataset.dayIndex);
                state.expandedDayIndex = state.expandedDayIndex === idx ? -1 : idx;
                renderDailyForecast(state.bundle);
            });
        });
    }

    function renderAnalyticsCharts(bundle) {
        if (typeof Chart === 'undefined') return;
        const IW = window.IndraWeather;
        const settings = IW.getSettings();
        const palette = getChartPalette();
        const days = (bundle.daily || []).slice(0, 10);
        const labels = days.map((d, i) => IW.formatDayName(d.date, { index: i, todayLabel: true }));

        const tempCanvas = $('#dashTempChart');
        if (tempCanvas) {
            if (state.charts.temp) state.charts.temp.destroy();
            state.charts.temp = new Chart(tempCanvas, {
                type: 'line',
                data: {
                    labels,
                    datasets: [
                        {
                            label: `High (°${settings.tempUnit})`,
                            data: days.map((d) => Number(IW.convertTemp(d.tempMax, settings.tempUnit)?.toFixed(1) ?? 0)),
                            borderColor: '#f59e0b',
                            backgroundColor: 'rgba(245, 158, 11, 0.16)',
                            fill: true,
                            tension: 0.35
                        },
                        {
                            label: `Low (°${settings.tempUnit})`,
                            data: days.map((d) => Number(IW.convertTemp(d.tempMin, settings.tempUnit)?.toFixed(1) ?? 0)),
                            borderColor: '#38bdf8',
                            backgroundColor: 'rgba(56, 189, 248, 0.12)',
                            fill: true,
                            tension: 0.35
                        }
                    ]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: { legend: { labels: { color: palette.legendColor } } },
                    scales: {
                        x: { ticks: { color: palette.tickColor }, grid: { color: palette.gridColor } },
                        y: { ticks: { color: palette.tickColor }, grid: { color: palette.gridColor } }
                    }
                }
            });
        }

        const rainCanvas = $('#dashRainChart');
        if (rainCanvas) {
            if (state.charts.rain) state.charts.rain.destroy();
            state.charts.rain = new Chart(rainCanvas, {
                type: 'bar',
                data: {
                    labels,
                    datasets: [
                        {
                            label: 'Rainfall (mm)',
                            data: days.map((d) => d.precipitationSum ?? 0),
                            backgroundColor: 'rgba(14, 165, 233, 0.72)',
                            borderRadius: 6,
                            yAxisID: 'y'
                        },
                        {
                            type: 'line',
                            label: 'Rain Chance (%)',
                            data: days.map((d) => d.precipitationProbabilityMax ?? 0),
                            borderColor: '#a855f7',
                            backgroundColor: 'rgba(168, 85, 247, 0.15)',
                            tension: 0.35,
                            yAxisID: 'y1'
                        }
                    ]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: { legend: { labels: { color: palette.legendColor } } },
                    scales: {
                        x: { ticks: { color: palette.tickColor }, grid: { color: palette.gridColor } },
                        y: { beginAtZero: true, ticks: { color: palette.tickColor }, grid: { color: palette.gridColor } },
                        y1: { position: 'right', min: 0, max: 100, ticks: { color: palette.tickColor }, grid: { drawOnChartArea: false } }
                    }
                }
            });
        }
    }

    function renderAgricultureAdvisory(bundle) {
        const current = bundle?.current;
        const today = bundle?.daily?.[0];
        const hourly24 = (bundle?.hourly || []).slice(0, 24);

        const hasTemp = current && Number.isFinite(Number(current.temp));
        const hasHumidity = current && Number.isFinite(Number(current.humidity));
        const hasWind = current && Number.isFinite(Number(current.windSpeed));
        const hasPrecip = hourly24.length > 0;

        if (!hasTemp || !hasHumidity) {
            setText('#dashAgriCrop', 'Awaiting live telemetry');
        } else {
            const temp = Number(current.temp);
            const humidity = Number(current.humidity);
            let cropMsg = 'Moderate thermal and moisture levels support active field growth.';
            if (temp >= 36) cropMsg = 'High thermal stress — shield sensitive seedlings and apply mulch.';
            else if (temp <= 5) cropMsg = 'Cold/frost advisory — protect tender crops with covers overnight.';
            else if (humidity >= 85) cropMsg = 'Elevated humidity increases fungal/blight risk; maximize airflow.';
            setText('#dashAgriCrop', cropMsg);
        }

        if (!hasPrecip || !hasTemp) {
            setText('#dashAgriIrrigation', 'Awaiting live telemetry');
        } else {
            const precip24 = hourly24.reduce((sum, h) => sum + (Number(h.precipitation) || 0), 0);
            const temp = Number(current.temp);
            const rainProb = Number(today?.precipitationProbabilityMax ?? 0);
            let irrigationMsg = 'Check topsoil moisture before scheduling morning irrigation.';
            if (precip24 >= 15 || rainProb >= 70) {
                irrigationMsg = `Pause irrigation — ${precip24.toFixed(1)} mm rainfall projected over next 24h.`;
            } else if (precip24 < 2 && temp >= 30) {
                irrigationMsg = 'Warm, dry window ahead — early-morning drip irrigation minimizes evaporation.';
            }
            setText('#dashAgriIrrigation', irrigationMsg);
        }

        if (!hasWind) {
            setText('#dashAgriHarvest', 'Awaiting live telemetry');
        } else {
            const wind = Number(current.windSpeed);
            const rainProb = Number(today?.precipitationProbabilityMax ?? 0);
            let harvestMsg = 'Favorable conditions for harvesting, fieldwork, and foliar spraying.';
            if (wind >= 30) {
                harvestMsg = `Strong winds (${window.IndraWeather.formatWind(wind)}) — avoid spraying due to drift risk.`;
            } else if (rainProb >= 65) {
                harvestMsg = 'Showers likely — prioritize covered storage for harvested crops.';
            }
            setText('#dashAgriHarvest', harvestMsg);
        }
    }

    async function renderMiniRadarMap(bundle) {
        const container = $('#dashWeatherMap');
        if (!container) return;
        if (typeof L === 'undefined') {
            container.innerHTML = '<div style="display:flex;align-items:center;justify-content:center;height:100%;color:var(--indra-text-muted);">Map unavailable offline.</div>';
            setText('#dashRadarStatus', 'Map library unavailable');
            return;
        }

        const loc = bundle?.location || window.IndraWeather.getLocation();
        if (!loc) return;
        const coords = [loc.latitude, loc.longitude];

        if (!state.map.instance) {
            state.map.instance = L.map(container, { zoomControl: true, scrollWheelZoom: false }).setView(coords, 8);
            state.map.baseLayer = L.tileLayer(OSM_TILE_URL, {
                attribution: '&copy; OpenStreetMap contributors',
                maxZoom: 18,
                className: 'osm-base-tile'
            }).addTo(state.map.instance);
        } else {
            state.map.instance.setView(coords, 8, { animate: true });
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
                setText('#dashRadarStatus', `Live RainViewer radar • Updated ${radarTime}`);
            } else {
                setText('#dashRadarStatus', 'Base OSM map active (no radar frames available)');
            }
        } catch (_) {
            setText('#dashRadarStatus', 'Base OSM map active (live radar offline)');
        }
    }

    function renderDashboard(bundle) {
        if (!bundle) return;
        state.bundle = bundle;
        const IW = window.IndraWeather;
        const settings = IW.getSettings();
        const { location, current, daily, airQuality, alerts, timezone } = bundle;
        const regionParts = [location?.admin1, location?.country].filter((p) => p && p !== location?.name);

        setText('#dashLocationSubtitle', `Live meteorological operations for ${IW.formatLocationLabel(location)}`);
        setText('#dashCityLabel', location?.name || '--');
        setText('#dashRegionLabel', regionParts.join(', ') || (location ? `${location.latitude}°, ${location.longitude}°` : '--'));

        if (current) {
            const heroIconWrap = $('#dashHeroIconWrap');
            if (heroIconWrap && typeof IW.getVolumetricWeatherSvg === 'function') {
                heroIconWrap.innerHTML = IW.getVolumetricWeatherSvg(current.weatherCode, current.isDay);
                const svg = $('svg', heroIconWrap);
                if (svg) svg.classList.add('indra-wx-svg--lg', 'indra-wx-svg--animated');
            } else {
                const heroIcon = $('#dashHeroIcon');
                if (heroIcon) {
                    const condIcon = current.condition?.icon || 'fa-solid fa-sun';
                    const condType = current.condition?.conditionType || 'clear';
                    const nightClass = current.isDay === false ? 'is-night' : '';
                    heroIcon.className = `${condIcon} weather-hero-icon condition-${condType} ${nightClass}`.trim();
                }
            }
            setText('#dashTemp', IW.formatTemp(current.temp));
            setText('#dashDesc', current.condition?.label || '--');
            setText('#dashLocalTime', `Station time: ${IW.formatTime(current.time, { timezone })}${bundle.isStale ? ' (cached)' : ''}`);
            setText('#dashFeelsLike', IW.formatTemp(current.feelsLike));

            const today = daily?.[0] || {};
            setText('#dashHighLow', `${IW.formatTemp(today.tempMax)} / ${IW.formatTemp(today.tempMin)}`);
            setText('#dashRainChance', `${current.precipitationProbability ?? 0}%`);

            setText('#dashHumidityHero', current.humidity !== null ? `${current.humidity}%` : '--');
            setText('#dashWindHero', `${IW.formatWind(current.windSpeed)} ${current.windCompass || ''}`.trim());
            setText('#dashPressureHero', IW.formatPressure(current.pressure));
            setText('#dashVisibilityHero', IW.formatVisibility(current.visibility));
            setText('#dashUvHero', `${current.uvIndex ?? '--'} (${current.uvCategory?.label || '--'})`);
            setText('#dashDewPointHero', IW.formatTemp(current.dewPoint));
            setText('#dashSunrise', IW.formatTime(current.sunrise, { timezone }));
            setText('#dashSunset', IW.formatTime(current.sunset, { timezone }));

            setText('#dashUv', `${current.uvIndex ?? '--'}`);
            setText('#dashUvLabel', `(${current.uvCategory?.label || '--'})`);
            setText('#dashHumidity', current.humidity !== null ? `${current.humidity}%` : '--');
            setText('#dashDewPoint', `Dew ${IW.formatTemp(current.dewPoint)}`);
            setText('#dashWind', IW.formatWind(current.windSpeed));
            setText('#dashWindDir', `${current.windCompass || 'N'} • Gusts ${IW.formatWind(current.windGusts)}`);
            setText('#dashPressure', IW.formatPressure(current.pressure));
            setText('#dashVisibility', `Vis ${IW.formatVisibility(current.visibility)}`);
        }

        // Hazards strip + 4 disaster cards
        const hazardData = alerts || IW.analyzeHazards(bundle);
        const strip = $('#dashHazardStrip');
        if (strip) {
            strip.className = `indra-card dash-hazard-strip level-${hazardData.overallLevel || 'normal'}`;
            const left = $('.hazard-strip-left', strip);
            if (left) {
                const active = hazardData.activeAlerts || [];
                const levelMap = { critical: 'critical', warning: 'warning', watch: 'warning', advisory: 'info', normal: 'success' };
                left.innerHTML = active.length > 0
                    ? active.slice(0, 3).map((a) => `
                        <span class="indra-badge indra-badge--${levelMap[a.severity] || 'warning'}">
                            <i class="fa-solid fa-triangle-exclamation"></i> ${escapeHtml(a.title)}: ${escapeHtml(a.metricValue)}
                        </span>
                    `).join('')
                    : `<span class="indra-badge indra-badge--success"><i class="fa-solid fa-circle-check"></i> All Clear — No active weather hazards</span>`;
            }
        }

        const byType = hazardData.byType || {};
        ['flood', 'thunderstorm', 'cyclone', 'heatwave'].forEach((type) => {
            const card = $(`#dashDisasterGrid [data-hazard="${type}"]`);
            const alertObj = byType[type];
            if (!card || !alertObj) return;
            card.className = `disaster-mini-card ${alertObj.colorClass || 'green'}`;
            setText($('p', card), alertObj.level);
            setText($('small', card), alertObj.metricValue || alertObj.summary);
        });

        // AQI Card
        const aqiBadge = $('#dashAqiBadge');
        if (airQuality) {
            const cat = airQuality.category || IW.getAqiCategory(airQuality.usAqi);
            setText('#dashAqiScore', airQuality.usAqi !== null ? Math.round(airQuality.usAqi) : '--');
            setText('#dashAqiStatus', cat.status || cat.label);
            setText('#dashAqiAdvice', cat.advice || '');
            if (aqiBadge && cat.color) aqiBadge.style.background = cat.color;
            setText('#dashPm25', airQuality.pm25 !== null ? `${airQuality.pm25} µg/m³` : '--');
            setText('#dashPm10', airQuality.pm10 !== null ? `${airQuality.pm10} µg/m³` : '--');
            setText('#dashO3', airQuality.o3 !== null ? `${airQuality.o3} µg/m³` : '--');
            setText('#dashCo', airQuality.coPpm !== null ? `${airQuality.coPpm} ppm` : '--');
        } else {
            setText('#dashAqiScore', 'N/A');
            setText('#dashAqiStatus', 'UNAVAILABLE');
            setText('#dashAqiAdvice', 'Air quality sensor feed temporarily unavailable.');
        }

        renderHourlySection(bundle);
        renderDailyForecast(bundle);
        renderAnalyticsCharts(bundle);
        renderAgricultureAdvisory(bundle);
        renderMiniRadarMap(bundle);
        updateControls(settings, location);
    }

    function renderLocationRequiredState() {
        state.bundle = null;
        setText('#dashLocationSubtitle', 'Search a city or enable GPS to load live telemetry');
        setText('#dashCityLabel', 'Location Needed');
        setText('#dashRegionLabel', 'No active city selected');
        setText('#dashTemp', '--');
        setText('#dashDesc', 'Awaiting city selection');
        setText('#dashLocalTime', 'Station time: --');
        setText('#dashAgriCrop', 'Awaiting live telemetry');
        setText('#dashAgriIrrigation', 'Awaiting live telemetry');
        setText('#dashAgriHarvest', 'Awaiting live telemetry');
        setText('#dashRadarStatus', 'Select a city to center live radar.');
        updateControls(window.IndraWeather.getSettings(), null);
        showBanner('Search your city or enable GPS to load live weather telemetry.', 'warning', { showLocationActions: true });
    }

    /* ===========================================
       Autocomplete Quick Search
    =========================================== */
    function initQuickSearch() {
        const input = $('#dashSearchInput');
        const btn = $('#dashSearchBtn');
        const gpsBtn = $('#dashGpsBtn');
        const dropdown = $('#dashSearchDropdown');
        if (!input) return;

        const closeDropdown = () => {
            if (dropdown) dropdown.hidden = true;
            state.search.activeIdx = -1;
        };

        const selectCity = (city) => {
            input.value = city.name;
            closeDropdown();
            window.IndraWeather.setLocation(city);
        };

        const renderDropdown = (results) => {
            if (!dropdown) return;
            state.search.results = results || [];
            state.search.activeIdx = -1;
            if (state.search.results.length === 0) {
                dropdown.innerHTML = '<div style="padding:10px;font-size:0.85rem;color:var(--indra-text-muted);">No matching cities found.</div>';
                dropdown.hidden = false;
                return;
            }
            dropdown.innerHTML = state.search.results.map((c, idx) => `
                <button type="button" class="dash-search-item" data-idx="${idx}">
                    <span>${escapeHtml(c.name)}</span>
                    <small>${escapeHtml([c.admin1, c.country].filter(Boolean).join(', '))}</small>
                </button>
            `).join('');
            dropdown.hidden = false;

            $$('.dash-search-item', dropdown).forEach((item) => {
                item.addEventListener('click', () => {
                    const chosen = state.search.results[Number(item.dataset.idx)];
                    if (chosen) selectCity(chosen);
                });
            });
        };

        input.addEventListener('input', () => {
            clearTimeout(state.search.debounceTimer);
            const q = input.value.trim();
            if (q.length < 2) {
                closeDropdown();
                return;
            }
            state.search.debounceTimer = setTimeout(async () => {
                try {
                    const results = await window.IndraWeather.searchCities(q, { count: 6 });
                    renderDropdown(results);
                } catch (err) {
                    showBanner(err.message || 'Search failed', 'error', { autoHideMs: 3500 });
                }
            }, 260);
        });

        async function submitFirst() {
            const q = input.value.trim();
            if (q.length < 2) return;
            try {
                const results = await window.IndraWeather.searchCities(q, { count: 5 });
                if (results.length > 0) selectCity(results[0]);
                else showBanner(`No city matched "${q}".`, 'info', { autoHideMs: 3500 });
            } catch (err) {
                showBanner(err.message || 'Search failed.', 'error', { autoHideMs: 4000 });
            }
        }

        input.addEventListener('keydown', (e) => {
            if (!dropdown || dropdown.hidden) {
                if (e.key === 'Enter') {
                    e.preventDefault();
                    submitFirst();
                }
                return;
            }
            const items = $$('.dash-search-item', dropdown);
            if (e.key === 'ArrowDown') {
                e.preventDefault();
                state.search.activeIdx = Math.min(state.search.activeIdx + 1, items.length - 1);
            } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                state.search.activeIdx = Math.max(state.search.activeIdx - 1, 0);
            } else if (e.key === 'Enter') {
                e.preventDefault();
                if (state.search.activeIdx >= 0 && state.search.results[state.search.activeIdx]) {
                    selectCity(state.search.results[state.search.activeIdx]);
                } else {
                    submitFirst();
                }
                return;
            } else if (e.key === 'Escape') {
                closeDropdown();
                return;
            }
            items.forEach((el, idx) => el.classList.toggle('active', idx === state.search.activeIdx));
        });

        if (btn) btn.addEventListener('click', submitFirst);
        if (gpsBtn) gpsBtn.addEventListener('click', triggerGpsDetection);

        document.addEventListener('click', (e) => {
            if (!e.target.closest('.dash-search-wrap')) closeDropdown();
        });
    }

    async function loadDashboardWeather(locationOverride) {
        try {
            const bundle = await window.IndraWeather.fetchAllWeather(locationOverride);
            renderDashboard(bundle);
            if (bundle.isStale) {
                showBanner('Displaying cached weather telemetry while offline.', 'warning');
            } else if (bundle.errors && bundle.errors.length > 0) {
                showBanner(`Partial telemetry: ${bundle.errors.map((e) => e.message).join('; ')}`, 'info', { autoHideMs: 5000 });
            } else {
                hideBanner();
            }
        } catch (err) {
            if (err && err.code === 'LOCATION_REQUIRED') {
                renderLocationRequiredState();
            } else {
                showBanner(err.message || 'Failed to load dashboard weather telemetry.', 'error');
            }
        }
    }

    document.addEventListener('DOMContentLoaded', () => {
        setDynamicYears();
        if (!window.IndraWeather) {
            showBanner('Core weather API module (weather-api.js) not loaded.', 'error');
            return;
        }

        const settings = window.IndraWeather.initLayout({
            themeButtonSelector: '#dashThemeBtn',
            onThemeChange: (nextTheme) => {
                updateControls({ ...window.IndraWeather.getSettings(), theme: nextTheme });
                if (state.bundle) {
                    renderHourlyChart((state.bundle.hourly || []).slice(0, 24));
                    renderAnalyticsCharts(state.bundle);
                }
            }
        });

        updateControls(settings, window.IndraWeather.getLocation());
        updateLiveClock();
        setInterval(updateLiveClock, 1000);

        initMobileSidebar();
        initQuickSearch();

        const unitBtn = $('#dashUnitBtn');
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

        const saveBtn = $('#dashSaveCityBtn');
        if (saveBtn) {
            saveBtn.addEventListener('click', () => {
                const loc = state.bundle?.location || window.IndraWeather.getLocation();
                if (!loc) return;
                const res = window.IndraWeather.toggleSavedCity(loc);
                updateControls(window.IndraWeather.getSettings(), loc);
                showBanner(res.saved ? `Saved ${loc.name} to watchlist.` : `Removed ${loc.name} from watchlist.`, 'info', { autoHideMs: 2500 });
            });
        }

        $$('[data-hourly-tab]').forEach((tabBtn) => {
            tabBtn.addEventListener('click', () => {
                const targetTab = tabBtn.dataset.hourlyTab;
                if (!targetTab || targetTab === state.hourlyTab) return;
                state.hourlyTab = targetTab;
                $$('[data-hourly-tab]').forEach((b) => {
                    const active = b === tabBtn;
                    b.classList.toggle('active', active);
                    b.setAttribute('aria-selected', String(active));
                });
                if (state.bundle) renderHourlySection(state.bundle);
            });
        });

        window.IndraWeather.on('location-change', (loc) => {
            if (!loc) {
                renderLocationRequiredState();
                return;
            }
            loadDashboardWeather(loc);
        });

        window.IndraWeather.on('settings-change', (next) => {
            updateControls(next, state.bundle?.location);
            updateLiveClock();
            if (state.bundle) renderDashboard(state.bundle);
        });

        window.IndraWeather.on('cities-change', () => {
            updateControls(window.IndraWeather.getSettings(), state.bundle?.location);
        });

        state.stopAutoRefresh = window.IndraWeather.startAutoRefresh(() => loadDashboardWeather(), 300000);
        loadDashboardWeather();
    });
})();
