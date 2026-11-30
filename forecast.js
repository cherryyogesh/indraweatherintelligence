/* INDRA Extended Forecast — Powered by window.IndraWeather v1.1.0 & Chart.js */
document.addEventListener('DOMContentLoaded', () => {
    const IW = window.IndraWeather;
    if (!IW) {
        console.error('IndraWeather API module failed to load.');
        return;
    }

    const state = {
        bundle: null,
        hourlyWindow: 24,       // 24 | 48
        activeMetric: 'temp',   // 'temp' | 'precip' | 'wind'
        selectedHourIndex: 0,
        expandedDays: new Set([0]),
        chart: null,
        stopAutoRefresh: null
    };

    const dom = {
        sidebar: document.getElementById('sidebar'),
        sidebarBackdrop: document.getElementById('sidebarBackdrop'),
        sidebarToggle: document.getElementById('sidebarToggle'),
        sidebarClose: document.getElementById('sidebarClose'),
        footerYear: document.getElementById('footerYear'),
        themeBtn: document.getElementById('themeBtn'),
        themeIcon: document.getElementById('themeIcon'),
        themeLabel: document.getElementById('themeLabel'),
        unitBtnC: document.getElementById('unitBtnC'),
        unitBtnF: document.getElementById('unitBtnF'),
        activeCityName: document.getElementById('activeCityName'),
        forecastSubtitle: document.getElementById('forecastSubtitle'),
        detectLocationBtn: document.getElementById('detectLocationBtn'),
        clockDate: document.getElementById('clockDate'),
        clockTime: document.getElementById('clockTime'),
        statusBanner: document.getElementById('statusBanner'),
        statusBannerIcon: document.getElementById('statusBannerIcon'),
        statusBannerText: document.getElementById('statusBannerText'),
        bannerSearchLink: document.getElementById('bannerSearchLink'),
        bannerGpsBtn: document.getElementById('bannerGpsBtn'),
        retryBtn: document.getElementById('retryBtn'),
        currentSummaryCard: document.getElementById('currentSummaryCard'),
        heroIcon: document.getElementById('heroIcon'),
        heroTemp: document.getElementById('heroTemp'),
        heroCondition: document.getElementById('heroCondition'),
        heroFeelsLike: document.getElementById('heroFeelsLike'),
        heroHighLow: document.getElementById('heroHighLow'),
        heroPrecip: document.getElementById('heroPrecip'),
        heroHumidity: document.getElementById('heroHumidity'),
        heroWind: document.getElementById('heroWind'),
        heroUv: document.getElementById('heroUv'),
        heroSunTimes: document.getElementById('heroSunTimes'),
        range24Btn: document.getElementById('range24Btn'),
        range48Btn: document.getElementById('range48Btn'),
        metricTabs: document.querySelectorAll('.metric-tab'),
        hourlyChartCanvas: document.getElementById('hourlyChart'),
        hourlyCards: document.getElementById('hourlyCards'),
        hourlyPrevBtn: document.getElementById('hourlyPrevBtn'),
        hourlyNextBtn: document.getElementById('hourlyNextBtn'),
        hlIcon: document.getElementById('hlIcon'),
        hlTime: document.getElementById('hlTime'),
        hlCondition: document.getElementById('hlCondition'),
        hlTemp: document.getElementById('hlTemp'),
        hlPrecip: document.getElementById('hlPrecip'),
        hlWind: document.getElementById('hlWind'),
        hlHumidity: document.getElementById('hlHumidity'),
        hlUv: document.getElementById('hlUv'),
        hlPressure: document.getElementById('hlPressure'),
        dailyTimeline: document.getElementById('dailyTimeline'),
        toggleAllDaysBtn: document.getElementById('toggleAllDaysBtn')
    };

    if (dom.footerYear) {
        dom.footerYear.textContent = String(new Date().getFullYear());
    }

    /* ------------------------------------------------------------------------
       Mobile Sidebar Drawer
       ------------------------------------------------------------------------ */
    function setDrawerOpen(open) {
        if (!dom.sidebar || !dom.sidebarBackdrop) return;
        dom.sidebar.classList.toggle('open', open);
        dom.sidebarBackdrop.classList.toggle('open', open);
        if (dom.sidebarToggle) dom.sidebarToggle.setAttribute('aria-expanded', String(open));
    }

    if (dom.sidebarToggle) {
        dom.sidebarToggle.addEventListener('click', () => {
            setDrawerOpen(!dom.sidebar.classList.contains('open'));
        });
    }
    if (dom.sidebarClose) {
        dom.sidebarClose.addEventListener('click', () => setDrawerOpen(false));
    }
    if (dom.sidebarBackdrop) {
        dom.sidebarBackdrop.addEventListener('click', () => setDrawerOpen(false));
    }
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') setDrawerOpen(false);
    });
    document.querySelectorAll('.sidebar .nav-item').forEach((link) => {
        link.addEventListener('click', () => setDrawerOpen(false));
    });

    /* ------------------------------------------------------------------------
       Theme, Units & Live Clock Sync
       ------------------------------------------------------------------------ */
    function syncThemeUI(theme) {
        const isDark = theme === 'dark';
        if (dom.themeIcon) {
            dom.themeIcon.className = isDark ? 'fa-solid fa-moon' : 'fa-solid fa-sun';
        }
        if (dom.themeLabel) {
            dom.themeLabel.textContent = isDark ? 'Dark' : 'Light';
        }
    }

    function syncUnitUI(settings) {
        const unit = (settings || IW.getSettings()).tempUnit;
        if (dom.unitBtnC) dom.unitBtnC.classList.toggle('active', unit === 'C');
        if (dom.unitBtnF) dom.unitBtnF.classList.toggle('active', unit === 'F');
    }

    function updateClock() {
        if (!dom.clockDate || !dom.clockTime) return;
        const settings = IW.getSettings();
        const loc = state.bundle?.location || IW.getLocation();
        const now = new Date();
        const hour12 = settings.timeFormat !== '24h';

        const timeOpts = { hour: '2-digit', minute: '2-digit', hour12 };
        const dateOpts = { weekday: 'short', month: 'short', day: '2-digit', year: 'numeric' };

        if (loc && loc.timezone && loc.timezone !== 'auto') {
            try {
                timeOpts.timeZone = loc.timezone;
                dateOpts.timeZone = loc.timezone;
                dom.clockTime.textContent = now.toLocaleTimeString('en-US', timeOpts);
                dom.clockDate.textContent = now.toLocaleDateString('en-US', dateOpts);
                return;
            } catch (_) {
                // Fall back to local timezone if Intl rejects a zone
            }
        }
        delete timeOpts.timeZone;
        delete dateOpts.timeZone;
        dom.clockTime.textContent = now.toLocaleTimeString('en-US', timeOpts);
        dom.clockDate.textContent = now.toLocaleDateString('en-US', dateOpts);
    }

    function getConditionColorClass(conditionType) {
        const map = {
            clear: 'icon-clear',
            'partly-cloudy': 'icon-partly',
            cloudy: 'icon-cloudy',
            fog: 'icon-fog',
            drizzle: 'icon-rain',
            rain: 'icon-rain',
            'freezing-rain': 'icon-snow',
            snow: 'icon-snow',
            thunderstorm: 'icon-storm'
        };
        return map[conditionType] || 'icon-cloudy';
    }

    function setLoadingState(isLoading) {
        if (dom.currentSummaryCard) {
            dom.currentSummaryCard.classList.toggle('is-loading', isLoading);
        }
    }

    function showBanner(message, type = 'warning', options = {}) {
        if (!dom.statusBanner || !dom.statusBannerText) return;
        dom.statusBanner.classList.remove('hidden', 'error');
        if (type === 'error') dom.statusBanner.classList.add('error');
        dom.statusBannerText.textContent = message;
        if (dom.statusBannerIcon) {
            dom.statusBannerIcon.className = type === 'error'
                ? 'fa-solid fa-triangle-exclamation'
                : 'fa-solid fa-circle-info';
        }
        if (dom.bannerSearchLink) {
            dom.bannerSearchLink.classList.toggle('hidden', !options.showLocationActions);
        }
        if (dom.bannerGpsBtn) {
            dom.bannerGpsBtn.classList.toggle('hidden', !options.showLocationActions);
        }
    }

    function hideBanner() {
        if (dom.statusBanner) dom.statusBanner.classList.add('hidden');
        if (dom.bannerSearchLink) dom.bannerSearchLink.classList.add('hidden');
        if (dom.bannerGpsBtn) dom.bannerGpsBtn.classList.add('hidden');
    }

    /* ------------------------------------------------------------------------
       Render Helpers
       ------------------------------------------------------------------------ */
    function renderLocationHeader() {
        const loc = state.bundle?.location || IW.getLocation();
        if (!loc) {
            if (dom.activeCityName) dom.activeCityName.textContent = 'Select City';
            if (dom.forecastSubtitle) dom.forecastSubtitle.textContent = 'Detecting location or choose a city to view forecast';
            return;
        }
        const label = IW.formatLocationLabel(loc) || loc.name;
        const latStr = Number.isFinite(Number(loc.latitude)) ? Number(loc.latitude).toFixed(2) : '--';
        const lonStr = Number.isFinite(Number(loc.longitude)) ? Number(loc.longitude).toFixed(2) : '--';
        if (dom.activeCityName) dom.activeCityName.textContent = label;
        if (dom.forecastSubtitle) {
            const tz = loc.timezone && loc.timezone !== 'auto' ? loc.timezone : 'Local Time';
            dom.forecastSubtitle.textContent = `${label} • ${latStr}°, ${lonStr}° (${tz})`;
        }
    }

    function renderHeroSummary() {
        if (!state.bundle || !state.bundle.current) return;
        const { current, daily } = state.bundle;
        const today = daily[0] || {};
        const cond = current.condition || IW.mapWmoCode(current.weatherCode, current.isDay);

        if (dom.heroIcon) {
            dom.heroIcon.className = `${cond.icon} ${getConditionColorClass(cond.conditionType)}`;
        }
        if (dom.heroTemp) dom.heroTemp.textContent = IW.formatTemp(current.temp);
        if (dom.heroCondition) dom.heroCondition.textContent = cond.label;
        if (dom.heroFeelsLike) dom.heroFeelsLike.textContent = `Feels like ${IW.formatTemp(current.feelsLike)}`;

        if (dom.heroHighLow) {
            const hi = today.tempMax !== undefined ? IW.formatTemp(today.tempMax) : '--';
            const lo = today.tempMin !== undefined ? IW.formatTemp(today.tempMin) : '--';
            dom.heroHighLow.textContent = `Today High ${hi} • Low ${lo}`;
        }

        if (dom.heroPrecip) dom.heroPrecip.textContent = `${current.precipitationProbability ?? 0}%`;
        if (dom.heroHumidity) dom.heroHumidity.textContent = current.humidity !== null ? `${current.humidity}%` : '--';
        if (dom.heroWind) dom.heroWind.textContent = `${IW.formatWind(current.windSpeed)} ${current.windCompass || ''}`.trim();
        if (dom.heroUv) {
            const uv = current.uvIndex ?? '--';
            const uvCat = current.uvCategory?.label || '';
            dom.heroUv.textContent = uvCat ? `${uv} (${uvCat})` : `${uv}`;
        }
        if (dom.heroSunTimes) {
            const sr = current.sunrise ? IW.formatTime(current.sunrise) : '--';
            const ss = current.sunset ? IW.formatTime(current.sunset) : '--';
            dom.heroSunTimes.textContent = `${sr} / ${ss}`;
        }
    }

    function getVisibleHourlySlice() {
        const all = state.bundle?.hourly || [];
        return all.slice(0, state.hourlyWindow);
    }

    function renderSelectedHourHighlight(hours) {
        if (!hours.length) return;
        const idx = Math.min(Math.max(state.selectedHourIndex, 0), hours.length - 1);
        const h = hours[idx];
        const cond = h.condition || IW.mapWmoCode(h.weatherCode, h.isDay);

        if (dom.hlIcon) dom.hlIcon.className = `${cond.icon} highlight-icon ${getConditionColorClass(cond.conditionType)}`;
        if (dom.hlTime) {
            const timeLabel = idx === 0 ? `Now (${IW.formatHour(h.time)})` : IW.formatHour(h.time);
            dom.hlTime.textContent = `${IW.formatDate(h.time)} • ${timeLabel}`;
        }
        if (dom.hlCondition) dom.hlCondition.textContent = cond.label;
        if (dom.hlTemp) dom.hlTemp.textContent = `${IW.formatTemp(h.temp)} / ${IW.formatTemp(h.feelsLike)}`;
        if (dom.hlPrecip) dom.hlPrecip.textContent = `${h.precipitationProbability ?? 0}% (${IW.formatPrecipitation(h.precipitation)})`;
        if (dom.hlWind) {
            const gusts = h.windGusts !== null ? ` (gusts ${IW.formatWind(h.windGusts)})` : '';
            dom.hlWind.textContent = `${IW.formatWind(h.windSpeed)} ${h.windCompass || ''}${gusts}`;
        }
        if (dom.hlHumidity) {
            const hum = h.humidity !== null ? `${h.humidity}%` : '--';
            const dew = h.dewPoint !== null ? IW.formatTemp(h.dewPoint) : '--';
            dom.hlHumidity.textContent = `${hum} / ${dew}`;
        }
        if (dom.hlUv) {
            const uv = h.uvIndex !== null ? h.uvIndex : '--';
            const cloud = h.cloudCover !== null ? `${h.cloudCover}%` : '--';
            dom.hlUv.textContent = `UV ${uv} / ${cloud}`;
        }
        if (dom.hlPressure) {
            const pres = IW.formatPressure(h.pressure);
            const vis = IW.formatVisibility(h.visibility);
            dom.hlPressure.textContent = `${pres} / ${vis}`;
        }
    }

    function renderHourlyCards() {
        if (!dom.hourlyCards) return;
        const hours = getVisibleHourlySlice();
        if (!hours.length) {
            dom.hourlyCards.innerHTML = '<div class="loading-placeholder">No hourly data available.</div>';
            return;
        }

        if (state.selectedHourIndex >= hours.length) {
            state.selectedHourIndex = 0;
        }

        dom.hourlyCards.innerHTML = '';
        hours.forEach((h, idx) => {
            const cond = h.condition || IW.mapWmoCode(h.weatherCode, h.isDay);
            const card = document.createElement('button');
            card.type = 'button';
            card.className = `hourly-card${idx === state.selectedHourIndex ? ' active' : ''}`;
            card.setAttribute('role', 'option');
            card.setAttribute('aria-selected', String(idx === state.selectedHourIndex));

            let primaryVal = IW.formatTemp(h.temp);
            let subLine = `<i class="fa-solid fa-droplet"></i> ${h.precipitationProbability ?? 0}%`;
            let extraLine = `${IW.formatWind(h.windSpeed)}`;

            if (state.activeMetric === 'precip') {
                primaryVal = `${h.precipitationProbability ?? 0}%`;
                subLine = `<i class="fa-solid fa-cloud-rain"></i> ${IW.formatPrecipitation(h.precipitation)}`;
                extraLine = IW.formatTemp(h.temp);
            } else if (state.activeMetric === 'wind') {
                primaryVal = IW.formatWind(h.windSpeed);
                subLine = `<i class="fa-solid fa-compass"></i> ${h.windCompass || 'N'}`;
                extraLine = IW.formatTemp(h.temp);
            }

            card.innerHTML = `
                <span class="hour-time">${idx === 0 ? 'Now' : IW.formatHour(h.time)}</span>
                <i class="${cond.icon} hourly-icon ${getConditionColorClass(cond.conditionType)}"></i>
                <span class="hour-temp">${primaryVal}</span>
                <span class="hour-sub">${subLine}</span>
                <span class="hour-wind-sub">${extraLine}</span>
            `;

            card.addEventListener('click', () => {
                selectHour(idx, false);
            });
            dom.hourlyCards.appendChild(card);
        });

        renderSelectedHourHighlight(hours);
    }

    function selectHour(idx, scrollCard = true) {
        const hours = getVisibleHourlySlice();
        if (!hours.length) return;
        state.selectedHourIndex = Math.min(Math.max(idx, 0), hours.length - 1);

        const cards = dom.hourlyCards ? dom.hourlyCards.querySelectorAll('.hourly-card') : [];
        cards.forEach((c, i) => {
            const isActive = i === state.selectedHourIndex;
            c.classList.toggle('active', isActive);
            c.setAttribute('aria-selected', String(isActive));
            if (isActive && scrollCard) {
                c.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
            }
        });

        renderSelectedHourHighlight(hours);
        if (state.chart) {
            state.chart.update('none');
        }
    }

    function renderHourlyChart() {
        if (!dom.hourlyChartCanvas || typeof window.Chart === 'undefined') return;
        const hours = getVisibleHourlySlice();
        if (!hours.length) return;

        const settings = IW.getSettings();
        const isDark = settings.theme === 'dark';
        const gridColor = isDark ? 'rgba(148, 163, 184, 0.12)' : 'rgba(15, 23, 42, 0.08)';
        const tickColor = isDark ? '#94a3b8' : '#475569';

        const labels = hours.map((h, i) => (i === 0 ? 'Now' : IW.formatHour(h.time)));

        let chartType = 'line';
        let datasets = [];
        let yTitle = '';

        if (state.activeMetric === 'temp') {
            const unitLabel = `°${settings.tempUnit}`;
            yTitle = `Temperature (${unitLabel})`;
            const tempValues = hours.map((h) => Number((IW.convertTemp(h.temp, settings.tempUnit) ?? 0).toFixed(1)));
            const feelsValues = hours.map((h) => Number((IW.convertTemp(h.feelsLike, settings.tempUnit) ?? 0).toFixed(1)));
            datasets = [
                {
                    label: `Temperature (${unitLabel})`,
                    data: tempValues,
                    borderColor: '#f59e0b',
                    backgroundColor: isDark ? 'rgba(245, 158, 11, 0.18)' : 'rgba(245, 158, 11, 0.14)',
                    borderWidth: 2.5,
                    tension: 0.38,
                    fill: true,
                    pointRadius: (ctx) => (ctx.dataIndex === state.selectedHourIndex ? 6 : 2.5),
                    pointHoverRadius: 7,
                    pointBackgroundColor: (ctx) => (ctx.dataIndex === state.selectedHourIndex ? '#ffffff' : '#f59e0b'),
                    pointBorderColor: '#f59e0b',
                    pointBorderWidth: 2
                },
                {
                    label: `Feels Like (${unitLabel})`,
                    data: feelsValues,
                    borderColor: '#38bdf8',
                    borderDash: [5, 5],
                    borderWidth: 1.8,
                    tension: 0.38,
                    fill: false,
                    pointRadius: 0,
                    pointHoverRadius: 5
                }
            ];
        } else if (state.activeMetric === 'precip') {
            chartType = 'bar';
            yTitle = 'Probability (%)';
            datasets = [
                {
                    label: 'Precipitation Chance (%)',
                    data: hours.map((h) => h.precipitationProbability ?? 0),
                    backgroundColor: (ctx) => (ctx.dataIndex === state.selectedHourIndex ? '#0284c7' : 'rgba(56, 189, 248, 0.55)'),
                    borderColor: '#38bdf8',
                    borderWidth: 1,
                    borderRadius: 6,
                    yAxisID: 'y'
                },
                {
                    type: 'line',
                    label: 'Rainfall (mm)',
                    data: hours.map((h) => h.precipitation ?? 0),
                    borderColor: '#818cf8',
                    backgroundColor: 'rgba(129, 140, 248, 0.2)',
                    borderWidth: 2,
                    tension: 0.35,
                    pointRadius: 2,
                    yAxisID: 'y1'
                }
            ];
        } else {
            const windLabel = settings.windUnit === 'mph' ? 'mph' : (settings.windUnit === 'ms' ? 'm/s' : 'km/h');
            yTitle = `Wind (${windLabel})`;
            datasets = [
                {
                    label: `Wind Speed (${windLabel})`,
                    data: hours.map((h) => Number((IW.convertWind(h.windSpeed, settings.windUnit) ?? 0).toFixed(1))),
                    borderColor: '#2dd4bf',
                    backgroundColor: 'rgba(45, 212, 191, 0.16)',
                    borderWidth: 2.5,
                    tension: 0.35,
                    fill: true,
                    pointRadius: (ctx) => (ctx.dataIndex === state.selectedHourIndex ? 6 : 2.5),
                    pointHoverRadius: 7
                },
                {
                    label: `Wind Gusts (${windLabel})`,
                    data: hours.map((h) => Number((IW.convertWind(h.windGusts, settings.windUnit) ?? 0).toFixed(1))),
                    borderColor: '#a855f7',
                    borderDash: [4, 4],
                    borderWidth: 1.8,
                    tension: 0.35,
                    fill: false,
                    pointRadius: 0
                }
            ];
        }

        const scales = {
            x: {
                grid: { display: false },
                ticks: { color: tickColor, maxTicksLimit: 12, font: { size: 11 } }
            },
            y: {
                grid: { color: gridColor },
                ticks: { color: tickColor, font: { size: 11 } },
                title: { display: true, text: yTitle, color: tickColor, font: { size: 11, weight: '600' } },
                ...(state.activeMetric === 'precip' ? { min: 0, max: 100 } : {})
            }
        };

        if (state.activeMetric === 'precip') {
            scales.y1 = {
                position: 'right',
                beginAtZero: true,
                grid: { drawOnChartArea: false },
                ticks: { color: '#818cf8', font: { size: 11 } },
                title: { display: true, text: 'Rain (mm)', color: '#818cf8', font: { size: 11 } }
            };
        }

        if (state.chart) {
            state.chart.destroy();
            state.chart = null;
        }

        state.chart = new window.Chart(dom.hourlyChartCanvas.getContext('2d'), {
            type: chartType,
            data: { labels, datasets },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                interaction: { mode: 'index', intersect: false },
                onClick: (_event, elements) => {
                    if (elements && elements.length > 0) {
                        selectHour(elements[0].index, true);
                    }
                },
                plugins: {
                    legend: {
                        labels: { color: tickColor, usePointStyle: true, boxWidth: 8, font: { size: 11 } }
                    },
                    tooltip: {
                        callbacks: {
                            afterBody: (items) => {
                                const idx = items[0]?.dataIndex;
                                if (idx === undefined || !hours[idx]) return '';
                                const h = hours[idx];
                                return `${h.condition?.label || ''} • Wind ${IW.formatWind(h.windSpeed)} ${h.windCompass || ''}`;
                            }
                        }
                    }
                },
                scales
            }
        });
    }

    function computeDailyHumiditySummary(dateStr) {
        const hours = state.bundle?.hourly || [];
        const matches = hours.filter((h) => typeof h.time === 'string' && h.time.startsWith(dateStr) && h.humidity !== null);
        if (!matches.length) return null;
        const vals = matches.map((m) => Number(m.humidity)).filter(Number.isFinite);
        if (!vals.length) return null;
        const avg = Math.round(vals.reduce((a, b) => a + b, 0) / vals.length);
        const min = Math.min(...vals);
        const max = Math.max(...vals);
        return vals.length >= 2 ? `${avg}% (${min}–${max}%)` : `${avg}%`;
    }

    function renderDailyForecast() {
        if (!dom.dailyTimeline) return;
        const daily = state.bundle?.daily || [];
        if (!daily.length) {
            dom.dailyTimeline.innerHTML = '<div class="loading-placeholder">No daily forecast available.</div>';
            return;
        }

        const mins = daily.map((d) => d.tempMin).filter(Number.isFinite);
        const maxs = daily.map((d) => d.tempMax).filter(Number.isFinite);
        const globalMin = Math.min(...mins);
        const globalMax = Math.max(...maxs);
        const span = Math.max(globalMax - globalMin, 1);

        dom.dailyTimeline.innerHTML = '';

        daily.forEach((day, idx) => {
            const cond = day.condition || IW.mapWmoCode(day.weatherCode, true);
            const isExpanded = state.expandedDays.has(idx);
            const leftPct = Math.max(0, ((day.tempMin - globalMin) / span) * 100);
            const widthPct = Math.max(8, ((day.tempMax - day.tempMin) / span) * 100);
            const humidityText = computeDailyHumiditySummary(day.date) || 'Beyond 48h window';
            const uvCat = IW.getUvCategory(day.uvIndexMax);

            const wrapper = document.createElement('div');
            wrapper.className = `day-accordion${isExpanded ? ' expanded' : ''}`;

            const rowBtn = document.createElement('button');
            rowBtn.type = 'button';
            rowBtn.className = 'timeline-row';
            rowBtn.setAttribute('aria-expanded', String(isExpanded));

            rowBtn.innerHTML = `
                <div class="day-info">
                    <span class="day-name">${IW.formatDayName(day.date, { index: idx, todayLabel: true, tomorrowLabel: true, weekday: 'long' })}</span>
                    <span class="day-date">${IW.formatDate(day.date, { weekday: 'short', month: 'short', day: 'numeric' })}</span>
                </div>
                <div class="timeline-condition">
                    <i class="${cond.icon} ${getConditionColorClass(cond.conditionType)}"></i>
                    <span>${cond.label}</span>
                </div>
                <div class="day-precip-pill">
                    <i class="fa-solid fa-droplet"></i>
                    <span>${day.precipitationProbabilityMax ?? 0}%</span>
                </div>
                <div class="timeline-bar-wrapper">
                    <span class="temp-low">${IW.formatTemp(day.tempMin, { includeUnit: false })}</span>
                    <div class="temp-bar">
                        <div class="bar-fill" style="left: ${leftPct.toFixed(1)}%; width: ${Math.min(100 - leftPct, widthPct).toFixed(1)}%;"></div>
                    </div>
                    <span class="temp-high">${IW.formatTemp(day.tempMax, { includeUnit: false })}</span>
                </div>
                <i class="fa-solid fa-chevron-down day-chevron"></i>
            `;

            const details = document.createElement('div');
            details.className = 'day-details-panel';
            details.innerHTML = `
                <div class="day-details-grid">
                    <div class="day-detail-item">
                        <span><i class="fa-solid fa-temperature-three-quarters"></i> Feels Like (High / Low)</span>
                        <strong>${IW.formatTemp(day.feelsLikeMax)} / ${IW.formatTemp(day.feelsLikeMin)}</strong>
                    </div>
                    <div class="day-detail-item">
                        <span><i class="fa-solid fa-wind"></i> Max Wind &amp; Gusts</span>
                        <strong>${IW.formatWind(day.windSpeedMax)} (gusts ${IW.formatWind(day.windGustsMax)}) • ${day.windCompass || 'N'}</strong>
                    </div>
                    <div class="day-detail-item">
                        <span><i class="fa-solid fa-water"></i> Avg Humidity</span>
                        <strong>${humidityText}</strong>
                    </div>
                    <div class="day-detail-item">
                        <span><i class="fa-solid fa-sun"></i> UV Index Max</span>
                        <strong>${day.uvIndexMax ?? '--'} (${uvCat.label})</strong>
                    </div>
                    <div class="day-detail-item">
                        <span><i class="fa-regular fa-sun"></i> Sunrise / Sunset</span>
                        <strong>${IW.formatTime(day.sunrise)} / ${IW.formatTime(day.sunset)}</strong>
                    </div>
                    <div class="day-detail-item">
                        <span><i class="fa-solid fa-cloud-rain"></i> Precipitation Sum</span>
                        <strong>${IW.formatPrecipitation(day.precipitationSum)} (${day.precipitationProbabilityMax ?? 0}% max)</strong>
                    </div>
                </div>
            `;

            rowBtn.addEventListener('click', () => {
                const nextExpanded = !wrapper.classList.contains('expanded');
                wrapper.classList.toggle('expanded', nextExpanded);
                rowBtn.setAttribute('aria-expanded', String(nextExpanded));
                if (nextExpanded) state.expandedDays.add(idx);
                else state.expandedDays.delete(idx);
                syncExpandAllButton();
            });

            wrapper.appendChild(rowBtn);
            wrapper.appendChild(details);
            dom.dailyTimeline.appendChild(wrapper);
        });

        syncExpandAllButton();
    }

    function syncExpandAllButton() {
        if (!dom.toggleAllDaysBtn) return;
        const total = state.bundle?.daily?.length || 0;
        const allOpen = total > 0 && state.expandedDays.size >= total;
        dom.toggleAllDaysBtn.innerHTML = allOpen
            ? '<i class="fa-solid fa-angles-up"></i> <span>Collapse All</span>'
            : '<i class="fa-solid fa-angles-down"></i> <span>Expand All</span>';
    }

    function renderAll() {
        setLoadingState(false);
        renderLocationHeader();
        renderHeroSummary();
        renderHourlyCards();
        renderHourlyChart();
        renderDailyForecast();
        updateClock();
    }

    /* ------------------------------------------------------------------------
       Data Loading & GPS Action
       ------------------------------------------------------------------------ */
    async function handleGpsDetect(triggerBtn) {
        if (triggerBtn) {
            triggerBtn.disabled = true;
            triggerBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i>';
        }
        try {
            await IW.detectLocation({ setActive: true });
        } catch (err) {
            showBanner(err.message || 'Could not detect your GPS location. Pick a city from Search & Cities.', 'error', { showLocationActions: true });
        } finally {
            if (triggerBtn) {
                triggerBtn.disabled = false;
                triggerBtn.innerHTML = triggerBtn === dom.bannerGpsBtn
                    ? '<i class="fa-solid fa-crosshairs"></i> Use GPS'
                    : '<i class="fa-solid fa-crosshairs"></i>';
            }
        }
    }

    async function loadWeather(forceRefresh = false) {
        if (!state.bundle) setLoadingState(true);
        renderLocationHeader();
        try {
            const bundle = await IW.fetchAllWeather(IW.getLocation(), { forceRefresh });
            state.bundle = bundle;
            if (bundle.isStale) {
                showBanner('Showing cached forecast data (offline or weather service unreachable).', 'warning');
            } else {
                hideBanner();
            }
            renderAll();
        } catch (err) {
            setLoadingState(false);
            console.error('Failed to load forecast:', err);
            const isLocationMissing = err && err.code === 'LOCATION_REQUIRED';
            if (isLocationMissing) {
                if (dom.activeCityName) dom.activeCityName.textContent = 'Select City';
                if (dom.forecastSubtitle) dom.forecastSubtitle.textContent = 'No active location detected — search a city or enable GPS';
                showBanner('No active city detected. Pick a city in Search & Cities or allow GPS location.', 'warning', { showLocationActions: true });
            } else {
                showBanner(err.message || 'Unable to load weather forecast. Please check your connection.', 'error');
            }
            if (dom.hourlyCards && !state.bundle) {
                dom.hourlyCards.innerHTML = isLocationMissing
                    ? '<div class="loading-placeholder">Select a city or enable GPS to load hourly forecast.</div>'
                    : '<div class="loading-placeholder">Forecast unavailable offline.</div>';
            }
            if (dom.dailyTimeline && !state.bundle) {
                dom.dailyTimeline.innerHTML = isLocationMissing
                    ? '<div class="loading-placeholder">Select a city or enable GPS to load 10-day forecast.</div>'
                    : '<div class="loading-placeholder">10-day forecast unavailable offline.</div>';
            }
        }
    }

    /* ------------------------------------------------------------------------
       Event Bindings
       ------------------------------------------------------------------------ */
    const initialSettings = IW.initLayout({
        themeButtonSelector: '#themeBtn',
        onThemeChange: (nextTheme) => {
            syncThemeUI(nextTheme);
            renderHourlyChart();
        }
    });
    syncThemeUI(initialSettings.theme);
    syncUnitUI(initialSettings);

    if (dom.unitBtnC) {
        dom.unitBtnC.addEventListener('click', () => IW.updateSettings({ tempUnit: 'C' }));
    }
    if (dom.unitBtnF) {
        dom.unitBtnF.addEventListener('click', () => IW.updateSettings({ tempUnit: 'F' }));
    }

    if (dom.detectLocationBtn) {
        dom.detectLocationBtn.addEventListener('click', () => handleGpsDetect(dom.detectLocationBtn));
    }
    if (dom.bannerGpsBtn) {
        dom.bannerGpsBtn.addEventListener('click', () => handleGpsDetect(dom.bannerGpsBtn));
    }

    if (dom.retryBtn) {
        dom.retryBtn.addEventListener('click', () => loadWeather(true));
    }

    [dom.range24Btn, dom.range48Btn].forEach((btn) => {
        if (!btn) return;
        btn.addEventListener('click', () => {
            const hours = Number(btn.dataset.hours) || 24;
            state.hourlyWindow = hours;
            if (dom.range24Btn) dom.range24Btn.classList.toggle('active', hours === 24);
            if (dom.range48Btn) dom.range48Btn.classList.toggle('active', hours === 48);
            renderHourlyCards();
            renderHourlyChart();
        });
    });

    dom.metricTabs.forEach((tab) => {
        tab.addEventListener('click', () => {
            const metric = tab.dataset.metric || 'temp';
            state.activeMetric = metric;
            dom.metricTabs.forEach((t) => {
                const active = t === tab;
                t.classList.toggle('active', active);
                t.setAttribute('aria-selected', String(active));
            });
            renderHourlyCards();
            renderHourlyChart();
        });
    });

    if (dom.hourlyPrevBtn && dom.hourlyCards) {
        dom.hourlyPrevBtn.addEventListener('click', () => {
            dom.hourlyCards.scrollBy({ left: -320, behavior: 'smooth' });
        });
    }
    if (dom.hourlyNextBtn && dom.hourlyCards) {
        dom.hourlyNextBtn.addEventListener('click', () => {
            dom.hourlyCards.scrollBy({ left: 320, behavior: 'smooth' });
        });
    }

    if (dom.toggleAllDaysBtn) {
        dom.toggleAllDaysBtn.addEventListener('click', () => {
            const daily = state.bundle?.daily || [];
            if (!daily.length) return;
            const allOpen = state.expandedDays.size >= daily.length;
            state.expandedDays.clear();
            if (!allOpen) {
                daily.forEach((_, idx) => state.expandedDays.add(idx));
            }
            renderDailyForecast();
        });
    }

    // Cross-module reactivity
    IW.on('location-change', (loc) => {
        state.selectedHourIndex = 0;
        if (!loc) {
            state.bundle = null;
        }
        loadWeather(false);
    });

    IW.on('settings-change', (nextSettings) => {
        syncThemeUI(nextSettings.theme);
        syncUnitUI(nextSettings);
        if (state.bundle) {
            renderAll();
        } else {
            updateClock();
        }
    });

    updateClock();
    setInterval(updateClock, 15000);
    loadWeather(false);
    if (typeof IW.startAutoRefresh === 'function') {
        state.stopAutoRefresh = IW.startAutoRefresh(() => loadWeather(true), 300000, { refreshOnVisible: true });
    }
});
