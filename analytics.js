/* INDRA Weather Analytics — Powered by window.IndraWeather v1.1.0 & Chart.js */
document.addEventListener('DOMContentLoaded', () => {
    const IW = window.IndraWeather;
    if (!IW) {
        console.error('IndraWeather API module failed to load.');
        return;
    }

    const state = {
        bundle: null,
        tempMode: '48h',     // '48h' | '10d'
        precipMode: '48h',   // '48h' | '10d'
        metricsMode: 'all',  // 'all' | 'wind' | 'humidUv'
        stopAutoRefresh: null,
        charts: {
            temp: null,
            precip: null,
            metrics: null,
            aqi: null
        }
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
        analyticsSubtitle: document.getElementById('analyticsSubtitle'),
        detectLocationBtn: document.getElementById('detectLocationBtn'),
        clockDate: document.getElementById('clockDate'),
        clockTime: document.getElementById('clockTime'),
        statusBanner: document.getElementById('statusBanner'),
        statusBannerIcon: document.getElementById('statusBannerIcon'),
        statusBannerText: document.getElementById('statusBannerText'),
        bannerSearchLink: document.getElementById('bannerSearchLink'),
        bannerGpsBtn: document.getElementById('bannerGpsBtn'),
        retryBtn: document.getElementById('retryBtn'),
        kpiGrid: document.getElementById('kpiGrid'),

        kpiAvgTemp: document.getElementById('kpiAvgTemp'),
        kpiTempSub: document.getElementById('kpiTempSub'),
        kpiMaxWind: document.getElementById('kpiMaxWind'),
        kpiWindSub: document.getElementById('kpiWindSub'),
        kpiHumidity: document.getElementById('kpiHumidity'),
        kpiHumiditySub: document.getElementById('kpiHumiditySub'),
        kpiRainfall: document.getElementById('kpiRainfall'),
        kpiRainSub: document.getElementById('kpiRainSub'),

        tempChartDesc: document.getElementById('tempChartDesc'),
        precipChartDesc: document.getElementById('precipChartDesc'),
        metricsChartDesc: document.getElementById('metricsChartDesc'),

        tempChartCanvas: document.getElementById('tempChart'),
        precipChartCanvas: document.getElementById('precipChart'),
        metricsChartCanvas: document.getElementById('metricsChart'),
        aqiChartCanvas: document.getElementById('aqiChart'),

        tempModeBtns: document.querySelectorAll('[data-temp-mode]'),
        precipModeBtns: document.querySelectorAll('[data-precip-mode]'),
        metricsModeBtns: document.querySelectorAll('[data-metrics-mode]'),

        aqiAdvice: document.getElementById('aqiAdvice'),
        aqiStatusBadge: document.getElementById('aqiStatusBadge'),
        aqiScoreVal: document.getElementById('aqiScoreVal'),
        aqiStatusLabel: document.getElementById('aqiStatusLabel'),
        polPm25: document.getElementById('polPm25'),
        polPm10: document.getElementById('polPm10'),
        polO3: document.getElementById('polO3'),
        polCo: document.getElementById('polCo'),
        polNo2: document.getElementById('polNo2'),
        polSo2: document.getElementById('polSo2')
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
       Theme, Units & Live Clock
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
                // Fall back to browser local timezone
            }
        }
        delete timeOpts.timeZone;
        delete dateOpts.timeZone;
        dom.clockTime.textContent = now.toLocaleTimeString('en-US', timeOpts);
        dom.clockDate.textContent = now.toLocaleDateString('en-US', dateOpts);
    }

    function setLoadingState(isLoading) {
        if (!dom.kpiGrid) return;
        dom.kpiGrid.querySelectorAll('.kpi-card').forEach((card) => {
            card.classList.toggle('is-loading', isLoading);
        });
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

    function getChartTheme() {
        const settings = IW.getSettings();
        const isDark = settings.theme === 'dark';
        return {
            settings,
            isDark,
            gridColor: isDark ? 'rgba(148, 163, 184, 0.12)' : 'rgba(15, 23, 42, 0.08)',
            tickColor: isDark ? '#94a3b8' : '#475569'
        };
    }

    function destroyChart(key) {
        if (state.charts[key]) {
            state.charts[key].destroy();
            state.charts[key] = null;
        }
    }

    /* ------------------------------------------------------------------------
       Render KPIs, Charts & AQI Breakdown
       ------------------------------------------------------------------------ */
    function renderHeaderLocation() {
        const loc = state.bundle?.location || IW.getLocation();
        if (!loc) {
            if (dom.activeCityName) dom.activeCityName.textContent = 'Select City';
            if (dom.analyticsSubtitle) dom.analyticsSubtitle.textContent = 'Detecting location or choose a city to inspect analytics';
            return;
        }
        const label = IW.formatLocationLabel(loc) || loc.name;
        if (dom.activeCityName) dom.activeCityName.textContent = label;
        if (dom.analyticsSubtitle) {
            dom.analyticsSubtitle.textContent = `Meteorological analytics for ${label} (48h hourly & 10-day outlook)`;
        }
    }

    function renderKpis() {
        const bundle = state.bundle;
        if (!bundle) return;
        const hourly = bundle.hourly || [];
        const daily = bundle.daily || [];
        const current = bundle.current || {};

        // 1. Avg Temp
        const temps = hourly.map((h) => h.temp).filter(Number.isFinite);
        const avgTemp = temps.length ? temps.reduce((a, b) => a + b, 0) / temps.length : current.temp;
        const tenDayMin = daily.length ? Math.min(...daily.map((d) => d.tempMin).filter(Number.isFinite)) : null;
        const tenDayMax = daily.length ? Math.max(...daily.map((d) => d.tempMax).filter(Number.isFinite)) : null;

        if (dom.kpiAvgTemp) dom.kpiAvgTemp.textContent = IW.formatTemp(avgTemp, { decimals: 1 });
        if (dom.kpiTempSub) {
            dom.kpiTempSub.textContent = (tenDayMin !== null && tenDayMax !== null)
                ? `10d span: ${IW.formatTemp(tenDayMin)} – ${IW.formatTemp(tenDayMax)}`
                : `Feels like ${IW.formatTemp(current.feelsLike)}`;
        }

        // 2. Peak Wind & Gusts
        let peakWind = { windSpeed: current.windSpeed ?? 0, windGusts: current.windGusts ?? 0, time: current.time, windCompass: current.windCompass };
        hourly.forEach((h) => {
            if ((h.windSpeed ?? -1) > (peakWind.windSpeed ?? -1)) {
                peakWind = h;
            }
        });
        const maxGust = hourly.length ? Math.max(...hourly.map((h) => h.windGusts ?? 0)) : (current.windGusts ?? 0);

        if (dom.kpiMaxWind) dom.kpiMaxWind.textContent = IW.formatWind(peakWind.windSpeed);
        if (dom.kpiWindSub) {
            dom.kpiWindSub.textContent = `Gusts ${IW.formatWind(maxGust)} • ${peakWind.windCompass || 'N'} around ${IW.formatHour(peakWind.time)}`;
        }

        // 3. Humidity Range
        const hums = hourly.map((h) => h.humidity).filter(Number.isFinite);
        if (dom.kpiHumidity) {
            dom.kpiHumidity.textContent = hums.length ? `${Math.min(...hums)}% – ${Math.max(...hums)}%` : '--';
        }
        if (dom.kpiHumiditySub) {
            const dew = current.dewPoint !== null && current.dewPoint !== undefined ? IW.formatTemp(current.dewPoint) : '--';
            dom.kpiHumiditySub.textContent = `Current ${current.humidity ?? '--'}% • Dew point ${dew}`;
        }

        // 4. Total Rainfall & Peak UV
        const rain48h = hourly.reduce((acc, h) => acc + (Number(h.precipitation) || 0), 0);
        const rain10d = daily.reduce((acc, d) => acc + (Number(d.precipitationSum) || 0), 0);
        const peakUv = Math.max(
            Number(current.uvIndex) || 0,
            ...hourly.map((h) => Number(h.uvIndex) || 0),
            ...daily.map((d) => Number(d.uvIndexMax) || 0)
        );
        const uvCat = IW.getUvCategory(peakUv);

        if (dom.kpiRainfall) dom.kpiRainfall.textContent = IW.formatPrecipitation(rain48h);
        if (dom.kpiRainSub) {
            dom.kpiRainSub.textContent = `10d total ${IW.formatPrecipitation(rain10d)} • Peak UV ${peakUv.toFixed(1)} (${uvCat.label})`;
        }
    }

    function renderTempChart() {
        if (!dom.tempChartCanvas || typeof window.Chart === 'undefined' || !state.bundle) return;
        const { settings, gridColor, tickColor } = getChartTheme();
        const unitLabel = `°${settings.tempUnit}`;
        destroyChart('temp');

        let labels = [];
        let datasets = [];

        if (state.tempMode === '10d') {
            const daily = state.bundle.daily || [];
            if (dom.tempChartDesc) {
                dom.tempChartDesc.textContent = '10-day daily high, low & feels-like maximum projection';
            }
            labels = daily.map((d, idx) => IW.formatDayName(d.date, { index: idx, todayLabel: true }));
            datasets = [
                {
                    label: `Daily High (${unitLabel})`,
                    data: daily.map((d) => Number((IW.convertTemp(d.tempMax, settings.tempUnit) ?? 0).toFixed(1))),
                    borderColor: '#f97316',
                    backgroundColor: 'rgba(249, 115, 22, 0.16)',
                    borderWidth: 2.5,
                    tension: 0.35,
                    fill: false,
                    pointRadius: 3.5
                },
                {
                    label: `Feels Like Max (${unitLabel})`,
                    data: daily.map((d) => Number((IW.convertTemp(d.feelsLikeMax, settings.tempUnit) ?? 0).toFixed(1))),
                    borderColor: '#eab308',
                    borderDash: [5, 5],
                    borderWidth: 2,
                    tension: 0.35,
                    fill: false,
                    pointRadius: 2
                },
                {
                    label: `Daily Low (${unitLabel})`,
                    data: daily.map((d) => Number((IW.convertTemp(d.tempMin, settings.tempUnit) ?? 0).toFixed(1))),
                    borderColor: '#38bdf8',
                    backgroundColor: 'rgba(56, 189, 248, 0.14)',
                    borderWidth: 2.5,
                    tension: 0.35,
                    fill: '-2',
                    pointRadius: 3.5
                }
            ];
        } else {
            const hourly = state.bundle.hourly || [];
            if (dom.tempChartDesc) {
                dom.tempChartDesc.textContent = '48-hour temperature vs apparent temperature curve';
            }
            labels = hourly.map((h, i) => (i === 0 ? 'Now' : IW.formatHour(h.time)));
            datasets = [
                {
                    label: `Temperature (${unitLabel})`,
                    data: hourly.map((h) => Number((IW.convertTemp(h.temp, settings.tempUnit) ?? 0).toFixed(1))),
                    borderColor: '#f59e0b',
                    backgroundColor: 'rgba(245, 158, 11, 0.16)',
                    borderWidth: 2.5,
                    tension: 0.38,
                    fill: true,
                    pointRadius: 1.5,
                    pointHoverRadius: 5
                },
                {
                    label: `Feels Like (${unitLabel})`,
                    data: hourly.map((h) => Number((IW.convertTemp(h.feelsLike, settings.tempUnit) ?? 0).toFixed(1))),
                    borderColor: '#38bdf8',
                    borderDash: [5, 5],
                    borderWidth: 2,
                    tension: 0.38,
                    fill: false,
                    pointRadius: 0,
                    pointHoverRadius: 5
                }
            ];
        }

        state.charts.temp = new window.Chart(dom.tempChartCanvas.getContext('2d'), {
            type: 'line',
            data: { labels, datasets },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                interaction: { mode: 'index', intersect: false },
                plugins: {
                    legend: { labels: { color: tickColor, usePointStyle: true, boxWidth: 8, font: { size: 11 } } }
                },
                scales: {
                    x: {
                        grid: { display: false },
                        ticks: { color: tickColor, maxTicksLimit: 10, font: { size: 11 } }
                    },
                    y: {
                        grid: { color: gridColor },
                        ticks: { color: tickColor, font: { size: 11 } },
                        title: { display: true, text: unitLabel, color: tickColor, font: { size: 11 } }
                    }
                }
            }
        });
    }

    function renderPrecipChart() {
        if (!dom.precipChartCanvas || typeof window.Chart === 'undefined' || !state.bundle) return;
        const { gridColor, tickColor } = getChartTheme();
        destroyChart('precip');

        let labels = [];
        let mmData = [];
        let probData = [];

        if (state.precipMode === '10d') {
            const daily = state.bundle.daily || [];
            if (dom.precipChartDesc) {
                dom.precipChartDesc.textContent = '10-day daily rainfall sum (mm) & peak rain probability (%)';
            }
            labels = daily.map((d, idx) => IW.formatDayName(d.date, { index: idx, todayLabel: true }));
            mmData = daily.map((d) => d.precipitationSum ?? 0);
            probData = daily.map((d) => d.precipitationProbabilityMax ?? 0);
        } else {
            const hourly = state.bundle.hourly || [];
            if (dom.precipChartDesc) {
                dom.precipChartDesc.textContent = '48-hour rainfall volume (mm) vs rain probability (%)';
            }
            labels = hourly.map((h, i) => (i === 0 ? 'Now' : IW.formatHour(h.time)));
            mmData = hourly.map((h) => h.precipitation ?? 0);
            probData = hourly.map((h) => h.precipitationProbability ?? 0);
        }

        state.charts.precip = new window.Chart(dom.precipChartCanvas.getContext('2d'), {
            type: 'bar',
            data: {
                labels,
                datasets: [
                    {
                        label: 'Rainfall (mm)',
                        data: mmData,
                        backgroundColor: 'rgba(56, 189, 248, 0.6)',
                        borderColor: '#38bdf8',
                        borderWidth: 1,
                        borderRadius: 5,
                        yAxisID: 'y'
                    },
                    {
                        type: 'line',
                        label: 'Rain Probability (%)',
                        data: probData,
                        borderColor: '#818cf8',
                        backgroundColor: 'rgba(129, 140, 248, 0.14)',
                        borderWidth: 2.2,
                        tension: 0.35,
                        fill: true,
                        pointRadius: state.precipMode === '10d' ? 3.5 : 1.5,
                        yAxisID: 'y1'
                    }
                ]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                interaction: { mode: 'index', intersect: false },
                plugins: {
                    legend: { labels: { color: tickColor, usePointStyle: true, boxWidth: 8, font: { size: 11 } } }
                },
                scales: {
                    x: {
                        grid: { display: false },
                        ticks: { color: tickColor, maxTicksLimit: 10, font: { size: 11 } }
                    },
                    y: {
                        beginAtZero: true,
                        grid: { color: gridColor },
                        ticks: { color: tickColor, font: { size: 11 } },
                        title: { display: true, text: 'mm', color: tickColor, font: { size: 11 } }
                    },
                    y1: {
                        position: 'right',
                        min: 0,
                        max: 100,
                        grid: { drawOnChartArea: false },
                        ticks: { color: '#818cf8', font: { size: 11 } },
                        title: { display: true, text: '%', color: '#818cf8', font: { size: 11 } }
                    }
                }
            }
        });
    }

    function renderMetricsChart() {
        if (!dom.metricsChartCanvas || typeof window.Chart === 'undefined' || !state.bundle) return;
        const { settings, gridColor, tickColor } = getChartTheme();
        const hourly = state.bundle.hourly || [];
        const windLabel = settings.windUnit === 'mph' ? 'mph' : (settings.windUnit === 'ms' ? 'm/s' : 'km/h');
        destroyChart('metrics');

        const labels = hourly.map((h, i) => (i === 0 ? 'Now' : IW.formatHour(h.time)));
        const windData = hourly.map((h) => Number((IW.convertWind(h.windSpeed, settings.windUnit) ?? 0).toFixed(1)));
        const gustData = hourly.map((h) => Number((IW.convertWind(h.windGusts, settings.windUnit) ?? 0).toFixed(1)));
        const humidData = hourly.map((h) => h.humidity ?? 0);
        const uvData = hourly.map((h) => h.uvIndex ?? 0);

        const datasets = [];
        if (state.metricsMode === 'all' || state.metricsMode === 'wind') {
            datasets.push({
                label: `Wind Speed (${windLabel})`,
                data: windData,
                borderColor: '#2dd4bf',
                backgroundColor: 'rgba(45, 212, 191, 0.14)',
                borderWidth: 2.2,
                tension: 0.35,
                fill: state.metricsMode === 'wind',
                pointRadius: 1.5,
                yAxisID: 'y'
            });
            datasets.push({
                label: `Wind Gusts (${windLabel})`,
                data: gustData,
                borderColor: '#a855f7',
                borderDash: [4, 4],
                borderWidth: 1.8,
                tension: 0.35,
                fill: false,
                pointRadius: 0,
                yAxisID: 'y'
            });
        }
        if (state.metricsMode === 'all' || state.metricsMode === 'humidUv') {
            datasets.push({
                label: 'Humidity (%)',
                data: humidData,
                borderColor: '#38bdf8',
                backgroundColor: 'rgba(56, 189, 248, 0.12)',
                borderWidth: 2,
                tension: 0.35,
                fill: state.metricsMode === 'humidUv',
                pointRadius: 1.5,
                yAxisID: 'y1'
            });
            datasets.push({
                label: 'UV Index',
                data: uvData,
                borderColor: '#f59e0b',
                borderWidth: 2,
                tension: 0.3,
                fill: false,
                pointRadius: 1.5,
                yAxisID: state.metricsMode === 'humidUv' ? 'yUv' : 'y'
            });
        }

        const scales = {
            x: {
                grid: { display: false },
                ticks: { color: tickColor, maxTicksLimit: 10, font: { size: 11 } }
            }
        };

        if (state.metricsMode === 'wind') {
            if (dom.metricsChartDesc) dom.metricsChartDesc.textContent = `48-hour wind speed & gusts (${windLabel})`;
            scales.y = {
                beginAtZero: true,
                grid: { color: gridColor },
                ticks: { color: tickColor, font: { size: 11 } },
                title: { display: true, text: windLabel, color: tickColor, font: { size: 11 } }
            };
        } else if (state.metricsMode === 'humidUv') {
            if (dom.metricsChartDesc) dom.metricsChartDesc.textContent = '48-hour relative humidity (%) & solar UV index';
            scales.y1 = {
                position: 'left',
                min: 0,
                max: 100,
                grid: { color: gridColor },
                ticks: { color: '#38bdf8', font: { size: 11 } },
                title: { display: true, text: 'Humidity (%)', color: '#38bdf8', font: { size: 11 } }
            };
            scales.yUv = {
                position: 'right',
                min: 0,
                max: 14,
                grid: { drawOnChartArea: false },
                ticks: { color: '#f59e0b', font: { size: 11 } },
                title: { display: true, text: 'UV Index', color: '#f59e0b', font: { size: 11 } }
            };
        } else {
            if (dom.metricsChartDesc) dom.metricsChartDesc.textContent = '48-hour wind profile, moisture saturation & UV index';
            scales.y = {
                beginAtZero: true,
                grid: { color: gridColor },
                ticks: { color: tickColor, font: { size: 11 } },
                title: { display: true, text: `${windLabel} / UV`, color: tickColor, font: { size: 11 } }
            };
            scales.y1 = {
                position: 'right',
                min: 0,
                max: 100,
                grid: { drawOnChartArea: false },
                ticks: { color: '#38bdf8', font: { size: 11 } },
                title: { display: true, text: 'Humidity (%)', color: '#38bdf8', font: { size: 11 } }
            };
        }

        state.charts.metrics = new window.Chart(dom.metricsChartCanvas.getContext('2d'), {
            type: 'line',
            data: { labels, datasets },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                interaction: { mode: 'index', intersect: false },
                plugins: {
                    legend: { labels: { color: tickColor, usePointStyle: true, boxWidth: 8, font: { size: 11 } } }
                },
                scales
            }
        });
    }

    function renderAqiBreakdown() {
        const aqi = state.bundle?.airQuality;
        if (!aqi) {
            if (dom.aqiAdvice) dom.aqiAdvice.textContent = 'Air quality data unavailable for this location.';
            if (dom.aqiScoreVal) {
                dom.aqiScoreVal.textContent = '--';
                dom.aqiScoreVal.style.color = '';
            }
            if (dom.aqiStatusLabel) dom.aqiStatusLabel.textContent = 'N/A';
            destroyChart('aqi');
            return;
        }

        const cat = aqi.category || IW.getAqiCategory(aqi.usAqi);
        if (dom.aqiScoreVal) {
            dom.aqiScoreVal.textContent = aqi.usAqi !== null && aqi.usAqi !== undefined ? Math.round(aqi.usAqi) : '--';
            dom.aqiScoreVal.style.color = cat.color;
        }
        if (dom.aqiStatusLabel) dom.aqiStatusLabel.textContent = `${cat.label} • EU ${aqi.europeanAqi ?? '--'}`;
        if (dom.aqiStatusBadge) dom.aqiStatusBadge.style.borderColor = cat.color;
        if (dom.aqiAdvice) dom.aqiAdvice.textContent = cat.advice;

        if (dom.polPm25) dom.polPm25.textContent = aqi.pm25 ?? '--';
        if (dom.polPm10) dom.polPm10.textContent = aqi.pm10 ?? '--';
        if (dom.polO3) dom.polO3.textContent = aqi.o3 ?? '--';
        if (dom.polCo) dom.polCo.textContent = aqi.coPpm ?? '--';
        if (dom.polNo2) dom.polNo2.textContent = aqi.no2 ?? '--';
        if (dom.polSo2) dom.polSo2.textContent = aqi.so2 ?? '--';

        if (!dom.aqiChartCanvas || typeof window.Chart === 'undefined') return;
        const { gridColor, tickColor } = getChartTheme();
        const aqiHourly = (aqi.hourly || []).slice(0, 48);
        destroyChart('aqi');

        if (!aqiHourly.length) return;

        state.charts.aqi = new window.Chart(dom.aqiChartCanvas.getContext('2d'), {
            type: 'line',
            data: {
                labels: aqiHourly.map((h, i) => (i === 0 ? 'Now' : IW.formatHour(h.time))),
                datasets: [
                    {
                        label: '48h US AQI Trajectory',
                        data: aqiHourly.map((h) => h.usAqi ?? null),
                        borderColor: cat.color || '#22c55e',
                        backgroundColor: 'rgba(34, 197, 94, 0.14)',
                        borderWidth: 2.2,
                        tension: 0.35,
                        fill: true,
                        pointRadius: 1.5
                    }
                ]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                interaction: { mode: 'index', intersect: false },
                plugins: {
                    legend: { labels: { color: tickColor, usePointStyle: true, boxWidth: 8, font: { size: 11 } } }
                },
                scales: {
                    x: {
                        grid: { display: false },
                        ticks: { color: tickColor, maxTicksLimit: 8, font: { size: 10 } }
                    },
                    y: {
                        beginAtZero: true,
                        grid: { color: gridColor },
                        ticks: { color: tickColor, font: { size: 10 } }
                    }
                }
            }
        });
    }

    function renderAll() {
        setLoadingState(false);
        renderHeaderLocation();
        renderKpis();
        renderTempChart();
        renderPrecipChart();
        renderMetricsChart();
        renderAqiBreakdown();
        updateClock();
    }

    /* ------------------------------------------------------------------------
       Data Fetching & GPS Action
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

    async function loadAnalytics(forceRefresh = false) {
        if (!state.bundle) setLoadingState(true);
        renderHeaderLocation();
        try {
            const bundle = await IW.fetchAllWeather(IW.getLocation(), { forceRefresh });
            state.bundle = bundle;
            if (bundle.isStale) {
                showBanner('Showing cached analytics data (offline or weather service unreachable).', 'warning');
            } else {
                hideBanner();
            }
            renderAll();
        } catch (err) {
            setLoadingState(false);
            console.error('Failed to load analytics:', err);
            const isLocationMissing = err && err.code === 'LOCATION_REQUIRED';
            if (isLocationMissing) {
                if (dom.activeCityName) dom.activeCityName.textContent = 'Select City';
                if (dom.analyticsSubtitle) dom.analyticsSubtitle.textContent = 'No active location detected — search a city or enable GPS';
                if (dom.aqiAdvice) dom.aqiAdvice.textContent = 'Select a city or enable GPS to inspect air quality.';
                showBanner('No active city detected. Pick a city in Search & Cities or allow GPS location.', 'warning', { showLocationActions: true });
            } else {
                showBanner(err.message || 'Unable to load analytics data. Please check your connection.', 'error');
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
            if (state.bundle) {
                renderTempChart();
                renderPrecipChart();
                renderMetricsChart();
                renderAqiBreakdown();
            }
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
        dom.retryBtn.addEventListener('click', () => loadAnalytics(true));
    }

    dom.tempModeBtns.forEach((btn) => {
        btn.addEventListener('click', () => {
            state.tempMode = btn.dataset.tempMode || '48h';
            dom.tempModeBtns.forEach((b) => b.classList.toggle('active', b === btn));
            renderTempChart();
        });
    });

    dom.precipModeBtns.forEach((btn) => {
        btn.addEventListener('click', () => {
            state.precipMode = btn.dataset.precipMode || '48h';
            dom.precipModeBtns.forEach((b) => b.classList.toggle('active', b === btn));
            renderPrecipChart();
        });
    });

    dom.metricsModeBtns.forEach((btn) => {
        btn.addEventListener('click', () => {
            state.metricsMode = btn.dataset.metricsMode || 'all';
            dom.metricsModeBtns.forEach((b) => b.classList.toggle('active', b === btn));
            renderMetricsChart();
        });
    });

    IW.on('location-change', (loc) => {
        if (!loc) {
            state.bundle = null;
        }
        loadAnalytics(false);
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
    loadAnalytics(false);
    if (typeof IW.startAutoRefresh === 'function') {
        state.stopAutoRefresh = IW.startAutoRefresh(() => loadAnalytics(true), 300000, { refreshOnVisible: true });
    }
});
