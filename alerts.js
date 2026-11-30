/**
 * INDRA Weather Intelligence — Alerts & Hazard Monitor Page
 * Integrates window.IndraWeather.fetchAllWeather(), analyzeHazards(),
 * getWatchlistCities(), discoverNearbyCities(), and startAutoRefresh().
 */
(function () {
    'use strict';

    const ACK_STORAGE_KEY = 'indra_acknowledged_alerts_v1';
    const DISMISS_STORAGE_KEY = 'indra_dismissed_alerts_v1';

    const HAZARD_ICONS = {
        flood: 'fa-solid fa-house-flood-water',
        thunderstorm: 'fa-solid fa-cloud-bolt',
        heatwave: 'fa-solid fa-temperature-arrow-up',
        cyclone: 'fa-solid fa-wind',
        aqi: 'fa-solid fa-smog'
    };

    const state = {
        bundle: null,
        hazards: null,
        activeFilter: 'all',
        acknowledged: loadJsonSet(ACK_STORAGE_KEY),
        dismissed: loadJsonSet(DISMISS_STORAGE_KEY),
        searchTimer: null,
        isLoading: false,
        stopAutoRefresh: null
    };

    function loadJsonSet(key) {
        try {
            const raw = localStorage.getItem(key);
            const parsed = raw ? JSON.parse(raw) : [];
            return new Set(Array.isArray(parsed) ? parsed : []);
        } catch (_) {
            return new Set();
        }
    }

    function saveJsonSet(key, setObj) {
        try {
            localStorage.setItem(key, JSON.stringify(Array.from(setObj)));
        } catch (_) {
            // Ignore storage quota errors
        }
    }

    function getAlertInstanceKey(alert, loc) {
        const lat = Number(loc?.latitude ?? 0).toFixed(2);
        const lon = Number(loc?.longitude ?? 0).toFixed(2);
        return `${lat},${lon}:${alert.id}:${alert.severity}`;
    }

    function escapeHtml(str) {
        return String(str ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function showToast(message, type = 'info') {
        const container = document.getElementById('toast-container');
        if (!container) return;
        const toast = document.createElement('div');
        toast.className = `toast ${type}`;
        const icon = type === 'error'
            ? 'fa-circle-exclamation'
            : (type === 'success' ? 'fa-circle-check' : 'fa-circle-info');
        toast.innerHTML = `<i class="fa-solid ${icon}"></i><span>${escapeHtml(message)}</span>`;
        container.appendChild(toast);
        setTimeout(() => {
            toast.remove();
        }, 3200);
    }

    function updateThemeButtonUI(theme) {
        const icon = document.getElementById('themeIcon');
        const label = document.getElementById('themeLabel');
        const isDark = theme === 'dark';
        if (icon) {
            icon.className = isDark ? 'fa-solid fa-sun' : 'fa-solid fa-moon';
        }
        if (label) {
            label.textContent = isDark ? 'Light Mode' : 'Dark Mode';
        }
    }

    function updateUnitToggleUI(tempUnit) {
        document.querySelectorAll('#unitToggleGroup .unit-toggle-btn').forEach((btn) => {
            const isActive = btn.dataset.unit === tempUnit;
            btn.classList.toggle('active', isActive);
            btn.setAttribute('aria-pressed', String(isActive));
        });
    }

    function setupMobileSidebar() {
        const sidebar = document.getElementById('sidebar');
        const backdrop = document.getElementById('sidebarBackdrop');
        const openBtn = document.getElementById('mobileMenuBtn');
        const closeBtn = document.getElementById('sidebarCloseBtn');

        if (!sidebar || !openBtn) return;

        const setOpen = (isOpen) => {
            sidebar.classList.toggle('open', isOpen);
            if (backdrop) backdrop.classList.toggle('open', isOpen);
            openBtn.setAttribute('aria-expanded', String(isOpen));
        };

        openBtn.addEventListener('click', () => setOpen(!sidebar.classList.contains('open')));
        if (closeBtn) closeBtn.addEventListener('click', () => setOpen(false));
        if (backdrop) backdrop.addEventListener('click', () => setOpen(false));

        sidebar.querySelectorAll('.nav-menu a').forEach((link) => {
            link.addEventListener('click', () => setOpen(false));
        });

        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && sidebar.classList.contains('open')) {
                setOpen(false);
            }
        });
    }

    function updateLiveClock() {
        const dateEl = document.getElementById('current-date');
        const timeEl = document.getElementById('current-time');
        if (!dateEl || !timeEl || !window.IndraWeather) return;

        const now = new Date();
        const settings = window.IndraWeather.getSettings();
        dateEl.textContent = now.toLocaleDateString('en-US', {
            weekday: 'long',
            month: 'short',
            day: 'numeric',
            year: 'numeric'
        });

        timeEl.textContent = now.toLocaleTimeString('en-US', {
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
            hour12: settings.timeFormat !== '24h'
        });
    }

    function populateCityDropdown() {
        const select = document.getElementById('saved-city-select');
        if (!select || !window.IndraWeather) return;

        const activeLoc = window.IndraWeather.getLocation();
        const combined = window.IndraWeather.getWatchlistCities();

        select.innerHTML = '<option value="">Watchlist Cities</option>';
        combined.forEach((city, idx) => {
            const opt = document.createElement('option');
            opt.value = String(idx);
            const label = window.IndraWeather.formatLocationLabel(city);
            const isActive = activeLoc &&
                Math.abs(city.latitude - activeLoc.latitude) < 0.02 &&
                Math.abs(city.longitude - activeLoc.longitude) < 0.02;
            opt.textContent = isActive ? `${label} (Active)` : label;
            opt.dataset.city = JSON.stringify(city);
            select.appendChild(opt);
        });
    }

    function updateDisabledAlertsBanner() {
        const banner = document.getElementById('alerts-disabled-banner');
        if (!banner || !window.IndraWeather) return;
        const settings = window.IndraWeather.getSettings();
        banner.hidden = Boolean(settings.alertsEnabled);
    }

    function matchesSeverityFilter(alert, filter) {
        if (filter === 'all') return true;
        if (filter === 'warning') {
            return alert.severity === 'warning' || alert.severity === 'watch';
        }
        return alert.severity === filter;
    }

    function getVisibleAlerts() {
        if (!state.hazards || !Array.isArray(state.hazards.alerts)) return [];
        const loc = state.bundle?.location || window.IndraWeather.getLocation();
        return state.hazards.alerts.filter((alert) => {
            const key = getAlertInstanceKey(alert, loc);
            return !state.dismissed.has(key);
        });
    }

    function getDismissedCountForCurrentCity() {
        if (!state.hazards || !Array.isArray(state.hazards.alerts)) return 0;
        const loc = state.bundle?.location || window.IndraWeather.getLocation();
        return state.hazards.alerts.filter((alert) => state.dismissed.has(getAlertInstanceKey(alert, loc))).length;
    }

    function updateSummaryAndStatus() {
        const visible = getVisibleAlerts();
        const critCount = visible.filter((a) => a.severity === 'critical').length;
        const warnCount = visible.filter((a) => a.severity === 'warning' || a.severity === 'watch').length;
        const advCount = visible.filter((a) => a.severity === 'advisory').length;

        const critEl = document.getElementById('count-critical');
        const warnEl = document.getElementById('count-warning');
        const advEl = document.getElementById('count-advisory');

        if (critEl) critEl.textContent = String(critCount);
        if (warnEl) warnEl.textContent = String(warnCount);
        if (advEl) advEl.textContent = String(advCount);

        const pill = document.getElementById('overall-status-pill');
        if (pill) {
            let level = 'normal';
            let badgeMod = 'indra-badge--info';
            let label = 'All Clear';
            let icon = 'fa-shield-halved';
            if (critCount > 0) {
                level = 'critical';
                badgeMod = 'indra-badge--critical';
                label = `${critCount} Critical Alert${critCount > 1 ? 's' : ''}`;
                icon = 'fa-circle-radiation';
            } else if (warnCount > 0) {
                level = 'warning';
                badgeMod = 'indra-badge--warning';
                label = `${warnCount} Active Warning${warnCount > 1 ? 's' : ''}`;
                icon = 'fa-triangle-exclamation';
            } else if (advCount > 0) {
                level = 'advisory';
                badgeMod = 'indra-badge--advisory';
                label = `${advCount} Active Advisor${advCount > 1 ? 'ies' : 'y'}`;
                icon = 'fa-circle-info';
            }
            pill.className = `overall-pill ${level} indra-badge ${badgeMod}`;
            pill.innerHTML = `<i class="fa-solid ${icon}"></i> ${escapeHtml(label)}`;
        }

        const dismissedBtn = document.getElementById('restore-dismissed-btn');
        const dismissedCountEl = document.getElementById('dismissed-count');
        const dismissedCount = getDismissedCountForCurrentCity();
        if (dismissedBtn && dismissedCountEl) {
            dismissedCountEl.textContent = String(dismissedCount);
            dismissedBtn.hidden = dismissedCount === 0;
        }
    }

    function renderHazardCards() {
        const grid = document.getElementById('hazard-cards-grid');
        if (!grid) return;

        const loc = state.bundle?.location || window.IndraWeather.getLocation();
        if (!loc || !state.hazards) {
            return;
        }

        const visible = getVisibleAlerts().filter((a) => matchesSeverityFilter(a, state.activeFilter));

        if (visible.length === 0) {
            grid.innerHTML = `<div class="hazard-skeleton">No ${state.activeFilter === 'all' ? '' : escapeHtml(state.activeFilter) + ' '}hazards to display for ${escapeHtml(loc.name)}.</div>`;
            return;
        }

        grid.innerHTML = visible.map((alert) => {
            const key = getAlertInstanceKey(alert, loc);
            const isAck = state.acknowledged.has(key);
            const iconClass = HAZARD_ICONS[alert.type] || 'fa-solid fa-triangle-exclamation';
            const badgeText = alert.level || alert.severity;

            return `
                <article class="hazard-card severity-${escapeHtml(alert.severity)} ${isAck ? 'acknowledged' : ''}" data-key="${escapeHtml(key)}">
                    <div class="hazard-card-head">
                        <div class="hazard-title-group">
                            <div class="hazard-icon-box" aria-hidden="true">
                                <i class="${iconClass}"></i>
                            </div>
                            <div>
                                <h4>${escapeHtml(alert.title)}</h4>
                                <div class="hazard-metric indra-tabular">${escapeHtml(alert.metricValue || '--')}</div>
                            </div>
                        </div>
                        <span class="badge ${escapeHtml(alert.badgeClass || alert.severity)}">${escapeHtml(badgeText)}</span>
                    </div>
                    <p class="hazard-summary">${escapeHtml(alert.summary)}</p>
                    <p class="hazard-guidance"><strong>Guidance:</strong> ${escapeHtml(alert.recommendation)}</p>
                    <div class="hazard-card-actions">
                        <button type="button" class="mini-btn ack ${isAck ? 'is-ack' : ''}" data-action="ack" data-key="${escapeHtml(key)}">
                            <i class="fa-solid ${isAck ? 'fa-check-double' : 'fa-check'}"></i>
                            <span>${isAck ? 'Acknowledged' : 'Acknowledge'}</span>
                        </button>
                        <button type="button" class="mini-btn" data-action="dismiss" data-key="${escapeHtml(key)}" title="Dismiss alert">
                            <i class="fa-solid fa-xmark"></i>
                            <span>Dismiss</span>
                        </button>
                    </div>
                </article>
            `;
        }).join('');
    }

    function renderAlertsTable() {
        const tbody = document.getElementById('alerts-tbody');
        if (!tbody || !window.IndraWeather) return;

        const loc = state.bundle?.location || window.IndraWeather.getLocation();
        if (!loc || !state.hazards) {
            return;
        }

        const filtered = getVisibleAlerts().filter((a) => matchesSeverityFilter(a, state.activeFilter));

        if (filtered.length === 0) {
            const label = state.activeFilter === 'all' ? 'active or monitored' : state.activeFilter;
            tbody.innerHTML = `<tr><td colspan="6" class="table-empty-cell">No ${escapeHtml(label)} alerts for ${escapeHtml(loc.name)}.</td></tr>`;
            return;
        }

        const timeZone = state.bundle?.timezone || loc.timezone;
        tbody.innerHTML = filtered.map((alert) => {
            const key = getAlertInstanceKey(alert, loc);
            const isAck = state.acknowledged.has(key);
            const issued = window.IndraWeather.formatTime(alert.timestamp, { timezone: timeZone });

            let statusHtml = '<span class="status-pill status-monitored"><i class="fa-solid fa-eye"></i> Monitored</span>';
            if (isAck) {
                statusHtml = '<span class="status-pill status-acknowledged"><i class="fa-solid fa-circle-check"></i> Acknowledged</span>';
            } else if (alert.isActive) {
                statusHtml = '<span class="status-pill status-active"><i class="fa-solid fa-bolt"></i> Active</span>';
            }

            return `
                <tr>
                    <td data-label="Severity">
                        <span class="badge ${escapeHtml(alert.badgeClass || alert.severity)}">${escapeHtml(alert.level || alert.severity)}</span>
                    </td>
                    <td data-label="Hazard & Guidance">
                        <div class="bulletin-title">${escapeHtml(alert.title)}</div>
                        <div class="bulletin-desc">${escapeHtml(alert.summary)}</div>
                        <div class="bulletin-advice"><i class="fa-solid fa-shield-halved"></i> ${escapeHtml(alert.recommendation)}</div>
                    </td>
                    <td data-label="Target Area">${escapeHtml(window.IndraWeather.formatLocationLabel(loc))}</td>
                    <td data-label="Metric / Issued">
                        <strong class="indra-tabular">${escapeHtml(alert.metricValue || '--')}</strong><br>
                        <span class="section-sub">${escapeHtml(issued)}</span>
                    </td>
                    <td data-label="Status">${statusHtml}</td>
                    <td data-label="Actions">
                        <div class="row-actions">
                            <button type="button" class="mini-btn ack ${isAck ? 'is-ack' : ''}" data-action="ack" data-key="${escapeHtml(key)}">
                                <i class="fa-solid ${isAck ? 'fa-check-double' : 'fa-check'}"></i>
                                <span>${isAck ? 'Ack\'d' : 'Ack'}</span>
                            </button>
                            <button type="button" class="mini-btn" data-action="dismiss" data-key="${escapeHtml(key)}">
                                <i class="fa-solid fa-xmark"></i>
                                <span>Dismiss</span>
                            </button>
                        </div>
                    </td>
                </tr>
            `;
        }).join('');
    }

    function renderLocationRequiredState() {
        const subtitle = document.getElementById('active-city-subtitle');
        const pill = document.getElementById('overall-status-pill');
        const syncText = document.getElementById('last-sync-text');
        const grid = document.getElementById('hazard-cards-grid');
        const tbody = document.getElementById('alerts-tbody');

        if (subtitle) {
            subtitle.textContent = 'No active location selected. Search for a city or enable GPS to monitor live hazards.';
        }
        if (pill) {
            pill.className = 'overall-pill normal indra-badge indra-badge--neutral';
            pill.innerHTML = '<i class="fa-solid fa-location-dot"></i> Select Location';
        }
        if (syncText) syncText.textContent = 'Awaiting location';

        ['count-critical', 'count-warning', 'count-advisory'].forEach((id) => {
            const el = document.getElementById(id);
            if (el) el.textContent = '--';
        });

        if (grid) {
            grid.innerHTML = `
                <div class="location-prompt-box" style="grid-column: 1 / -1;">
                    <strong>Location required for live hazard telemetry</strong>
                    <p class="section-sub">Automatic IP detection could not resolve your city. Search for a city above, use GPS, or pick a city in Search &amp; Cities.</p>
                    <div class="location-prompt-actions">
                        <button type="button" class="indra-btn indra-btn--primary indra-btn--sm" id="promptGpsBtn">
                            <i class="fa-solid fa-location-crosshairs"></i> Use GPS Location
                        </button>
                        <a href="search.html" class="indra-btn indra-btn--sm">
                            <i class="fa-solid fa-magnifying-glass-location"></i> Open Search &amp; Cities
                        </a>
                    </div>
                </div>
            `;
            const promptBtn = document.getElementById('promptGpsBtn');
            if (promptBtn) {
                promptBtn.addEventListener('click', () => {
                    document.getElementById('detect-location-btn')?.click();
                });
            }
        }

        if (tbody) {
            tbody.innerHTML = '<tr><td colspan="6" class="table-empty-cell">Select a city or enable GPS to load live weather hazard bulletins.</td></tr>';
        }
    }

    function renderAllAlertViews() {
        if (state.bundle && window.IndraWeather) {
            state.hazards = window.IndraWeather.analyzeHazards(state.bundle);
        }
        updateSummaryAndStatus();
        renderHazardCards();
        renderAlertsTable();
    }

    async function loadCityAlerts(options = {}) {
        if (!window.IndraWeather || state.isLoading) return;
        state.isLoading = true;

        const refreshBtn = document.getElementById('refresh-alerts-btn');
        const subtitle = document.getElementById('active-city-subtitle');
        const offlineBanner = document.getElementById('alerts-offline-banner');
        const offlineText = document.getElementById('offline-banner-text');
        const syncText = document.getElementById('last-sync-text');

        if (refreshBtn) refreshBtn.disabled = true;

        try {
            let loc = window.IndraWeather.getLocation();
            if (!loc) {
                if (subtitle) subtitle.textContent = 'Detecting your location...';
                loc = await window.IndraWeather.resolveInitialLocation({ throwOnFailure: true });
            }

            if (subtitle) {
                subtitle.textContent = `Real-time hazard telemetry for ${window.IndraWeather.formatLocationLabel(loc)}`;
            }

            const bundle = await window.IndraWeather.fetchAllWeather(loc, {
                forceRefresh: Boolean(options.forceRefresh)
            });
            state.bundle = bundle;
            state.hazards = bundle.alerts || window.IndraWeather.analyzeHazards(bundle);

            if (offlineBanner && offlineText) {
                if (bundle.isStale || bundle.offline) {
                    offlineBanner.hidden = false;
                    offlineText.textContent = bundle.offline
                        ? 'You appear to be offline. Displaying cached hazard analysis.'
                        : 'Live weather update partially unavailable; showing most recent cached telemetry.';
                } else if (bundle.errors && bundle.errors.length > 0) {
                    offlineBanner.hidden = false;
                    offlineText.textContent = `Partial telemetry note: ${bundle.errors.map((e) => e.message).join('; ')}`;
                } else {
                    offlineBanner.hidden = true;
                }
            }

            if (syncText) {
                const fetched = bundle.fetchedAt ? new Date(bundle.fetchedAt) : new Date();
                const settings = window.IndraWeather.getSettings();
                const timeStr = fetched.toLocaleTimeString('en-US', {
                    hour: '2-digit',
                    minute: '2-digit',
                    hour12: settings.timeFormat !== '24h'
                });
                syncText.textContent = `Updated ${timeStr}${bundle.cached ? ' (cached)' : ''}`;
            }

            renderAllAlertViews();
            populateCityDropdown();
            if (options.announce) {
                showToast(`Hazards refreshed for ${bundle.location.name}`, 'success');
            }
        } catch (err) {
            if (err && err.code === 'LOCATION_REQUIRED') {
                state.bundle = null;
                state.hazards = null;
                if (offlineBanner) offlineBanner.hidden = true;
                renderLocationRequiredState();
            } else {
                if (offlineBanner && offlineText) {
                    offlineBanner.hidden = false;
                    offlineText.textContent = err?.message || 'Unable to load weather alerts.';
                }
                const tbody = document.getElementById('alerts-tbody');
                if (tbody && !state.hazards) {
                    tbody.innerHTML = `<tr><td colspan="6" class="table-empty-cell">Unable to fetch live weather hazards (${escapeHtml(err?.message || 'Network error')}).</td></tr>`;
                }
                showToast(err?.message || 'Failed to fetch alerts', 'error');
            }
        } finally {
            state.isLoading = false;
            if (refreshBtn) refreshBtn.disabled = false;
        }
    }

    async function scanMultiCityAlerts() {
        if (!window.IndraWeather) return;
        const grid = document.getElementById('multi-city-grid');
        const btn = document.getElementById('scan-cities-btn');
        if (!grid) return;

        if (btn) btn.disabled = true;
        grid.innerHTML = '<div class="skeleton skeleton-card"></div><div class="skeleton skeleton-card"></div><div class="skeleton skeleton-card"></div>';

        try {
            const watchlist = window.IndraWeather.getWatchlistCities();
            let active = window.IndraWeather.getLocation();
            if (!active) {
                active = await window.IndraWeather.resolveInitialLocation();
            }

            let nearby = [];
            if (active) {
                nearby = await window.IndraWeather.discoverNearbyCities(
                    active.latitude,
                    active.longitude,
                    { count: 6, excludeName: active.name }
                );
            }

            const combined = [];
            const seen = new Set();
            [...watchlist, ...nearby].forEach((city) => {
                if (!city) return;
                const coordKey = `${Number(city.latitude).toFixed(2)},${Number(city.longitude).toFixed(2)}`;
                const nameKey = String(city.name || '').toLowerCase();
                if (seen.has(coordKey) || seen.has(nameKey)) return;
                seen.add(coordKey);
                seen.add(nameKey);
                combined.push(city);
            });

            const targets = combined.slice(0, 6);
            if (targets.length === 0) {
                grid.innerHTML = '<p class="multi-city-hint">No active or saved cities available yet. Search for a city or enable GPS to discover nearby locations.</p>';
                return;
            }

            const results = await Promise.allSettled(
                targets.map((c) => window.IndraWeather.fetchAllWeather(c))
            );

            grid.innerHTML = '';
            results.forEach((res, idx) => {
                const city = targets[idx];
                const card = document.createElement('div');
                card.className = 'multi-city-card';

                if (res.status === 'fulfilled') {
                    const b = res.value;
                    const h = b.alerts || window.IndraWeather.analyzeHazards(b);
                    const topAlert = h.activeAlerts[0] || h.alerts[0];
                    const tempStr = b.current ? window.IndraWeather.formatTemp(b.current.temp) : '--';
                    const badgeCls = h.overallLevel || 'normal';
                    const badgeTxt = h.counts.activeTotal > 0
                        ? `${h.counts.activeTotal} Active`
                        : 'All Clear';

                    card.innerHTML = `
                        <div class="multi-city-top">
                            <span class="multi-city-name">${escapeHtml(city.name)}</span>
                            <span class="badge ${escapeHtml(badgeCls)}">${escapeHtml(badgeTxt)}</span>
                        </div>
                        <div class="multi-city-temp indra-tabular">${escapeHtml(tempStr)} &bull; ${escapeHtml(b.current?.condition?.label || 'Updated')}</div>
                        <div class="multi-city-summary">${escapeHtml(topAlert ? topAlert.title : 'Normal conditions')}</div>
                    `;
                } else {
                    card.innerHTML = `
                        <div class="multi-city-top">
                            <span class="multi-city-name">${escapeHtml(city.name)}</span>
                            <span class="badge normal">Unavailable</span>
                        </div>
                        <div class="multi-city-summary">Could not retrieve telemetry.</div>
                    `;
                }

                card.addEventListener('click', () => {
                    window.IndraWeather.setLocation(city);
                    showToast(`Switched active city to ${city.name}`, 'info');
                });
                grid.appendChild(card);
            });
        } catch (err) {
            grid.innerHTML = `<p class="multi-city-hint">${escapeHtml(err?.message || 'Unable to scan nearby or saved cities right now.')}</p>`;
        } finally {
            if (btn) btn.disabled = false;
        }
    }

    function handleAlertActionClick(event) {
        const btn = event.target.closest('button[data-action]');
        if (!btn) return;
        const action = btn.dataset.action;
        const key = btn.dataset.key;
        if (!key) return;

        if (action === 'ack') {
            if (state.acknowledged.has(key)) {
                state.acknowledged.delete(key);
                showToast('Acknowledgement removed', 'info');
            } else {
                state.acknowledged.add(key);
                showToast('Alert acknowledged', 'success');
            }
            saveJsonSet(ACK_STORAGE_KEY, state.acknowledged);
            renderAllAlertViews();
        } else if (action === 'dismiss') {
            state.dismissed.add(key);
            saveJsonSet(DISMISS_STORAGE_KEY, state.dismissed);
            showToast('Alert dismissed from view', 'info');
            renderAllAlertViews();
        }
    }

    function setupCitySearch() {
        const input = document.getElementById('alert-city-search');
        const box = document.getElementById('alert-city-suggestions');
        if (!input || !box || !window.IndraWeather) return;

        const hideSuggestions = () => {
            box.hidden = true;
            box.innerHTML = '';
        };

        input.addEventListener('input', () => {
            const q = input.value.trim();
            clearTimeout(state.searchTimer);
            if (q.length < 2) {
                hideSuggestions();
                return;
            }
            state.searchTimer = setTimeout(async () => {
                try {
                    const results = await window.IndraWeather.searchCities(q, { count: 6 });
                    if (!results.length) {
                        box.innerHTML = '<div class="suggestion-item"><span>No matching cities found</span></div>';
                        box.hidden = false;
                        return;
                    }
                    box.innerHTML = results.map((city, idx) => `
                        <button type="button" class="suggestion-item" data-idx="${idx}">
                            <span>${escapeHtml(city.displayName)}</span>
                            <span class="suggestion-meta">${city.latitude}, ${city.longitude}</span>
                        </button>
                    `).join('');
                    box.querySelectorAll('button[data-idx]').forEach((btn) => {
                        btn.addEventListener('click', () => {
                            const chosen = results[Number(btn.dataset.idx)];
                            if (chosen) {
                                window.IndraWeather.setLocation(chosen);
                                input.value = chosen.name;
                                hideSuggestions();
                                showToast(`Active city changed to ${chosen.name}`, 'success');
                            }
                        });
                    });
                    box.hidden = false;
                } catch (_) {
                    hideSuggestions();
                }
            }, 280);
        });

        document.addEventListener('click', (e) => {
            if (!e.target.closest('.city-search-wrap')) {
                hideSuggestions();
            }
        });
    }

    function setupEventListeners() {
        document.querySelectorAll('.filter-btn').forEach((btn) => {
            btn.addEventListener('click', () => {
                document.querySelectorAll('.filter-btn').forEach((b) => b.classList.remove('active'));
                btn.classList.add('active');
                state.activeFilter = btn.dataset.filter || 'all';
                renderHazardCards();
                renderAlertsTable();
            });
        });

        document.querySelectorAll('#unitToggleGroup .unit-toggle-btn').forEach((btn) => {
            btn.addEventListener('click', () => {
                const unit = btn.dataset.unit;
                if (!unit) return;
                window.IndraWeather.updateSettings({ tempUnit: unit });
                showToast(`Temperature unit set to °${unit}`, 'info');
            });
        });

        const cardsGrid = document.getElementById('hazard-cards-grid');
        const tbody = document.getElementById('alerts-tbody');
        if (cardsGrid) cardsGrid.addEventListener('click', handleAlertActionClick);
        if (tbody) tbody.addEventListener('click', handleAlertActionClick);

        const refreshBtn = document.getElementById('refresh-alerts-btn');
        if (refreshBtn) {
            refreshBtn.addEventListener('click', () => loadCityAlerts({ forceRefresh: true, announce: true }));
        }

        const restoreBtn = document.getElementById('restore-dismissed-btn');
        if (restoreBtn) {
            restoreBtn.addEventListener('click', () => {
                const loc = state.bundle?.location || window.IndraWeather.getLocation();
                if (state.hazards?.alerts && loc) {
                    state.hazards.alerts.forEach((a) => {
                        state.dismissed.delete(getAlertInstanceKey(a, loc));
                    });
                    saveJsonSet(DISMISS_STORAGE_KEY, state.dismissed);
                }
                showToast('Dismissed alerts restored', 'success');
                renderAllAlertViews();
            });
        }

        const savedSelect = document.getElementById('saved-city-select');
        if (savedSelect) {
            savedSelect.addEventListener('change', () => {
                const opt = savedSelect.selectedOptions[0];
                if (!opt || !opt.dataset.city) return;
                try {
                    const city = JSON.parse(opt.dataset.city);
                    window.IndraWeather.setLocation(city);
                    showToast(`Inspecting alerts for ${city.name}`, 'info');
                } catch (_) {
                    // Ignore parse error
                }
            });
        }

        const gpsBtn = document.getElementById('detect-location-btn');
        if (gpsBtn) {
            gpsBtn.addEventListener('click', async () => {
                gpsBtn.disabled = true;
                try {
                    const detected = await window.IndraWeather.detectLocation({ setActive: true });
                    showToast(`Detected location: ${detected.name}`, 'success');
                } catch (err) {
                    showToast(err?.message || 'Unable to detect GPS location', 'error');
                } finally {
                    gpsBtn.disabled = false;
                }
            });
        }

        const enableBtn = document.getElementById('enable-alerts-btn');
        if (enableBtn) {
            enableBtn.addEventListener('click', () => {
                window.IndraWeather.updateSettings({ alertsEnabled: true });
                updateDisabledAlertsBanner();
                showToast('Hazard alerts re-enabled', 'success');
            });
        }

        const scanBtn = document.getElementById('scan-cities-btn');
        if (scanBtn) {
            scanBtn.addEventListener('click', scanMultiCityAlerts);
        }

        window.IndraWeather.on('location-change', () => {
            loadCityAlerts();
        });

        window.IndraWeather.on('settings-change', (nextSettings) => {
            updateThemeButtonUI(nextSettings.theme);
            updateUnitToggleUI(nextSettings.tempUnit);
            updateLiveClock();
            updateDisabledAlertsBanner();
            renderAllAlertViews();
        });

        window.IndraWeather.on('cities-change', () => {
            populateCityDropdown();
        });
    }

    document.addEventListener('DOMContentLoaded', () => {
        if (!window.IndraWeather) {
            console.error('[INDRA Alerts] weather-api.js failed to load.');
            return;
        }

        const yearEl = document.getElementById('footer-year');
        if (yearEl) yearEl.textContent = String(new Date().getFullYear());

        const settings = window.IndraWeather.initLayout({
            themeButtonSelector: '#themeBtn',
            onThemeChange: updateThemeButtonUI
        });
        updateThemeButtonUI(settings.theme);
        updateUnitToggleUI(settings.tempUnit);

        setupMobileSidebar();
        setupCitySearch();
        setupEventListeners();
        updateDisabledAlertsBanner();
        populateCityDropdown();

        updateLiveClock();
        setInterval(updateLiveClock, 1000);

        loadCityAlerts();

        state.stopAutoRefresh = window.IndraWeather.startAutoRefresh(
            () => loadCityAlerts({ forceRefresh: false }),
            300000,
            { refreshOnVisible: true }
        );
    });
})();
