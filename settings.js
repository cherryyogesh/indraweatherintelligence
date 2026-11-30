/**
 * INDRA Weather Intelligence — Configuration Settings Page
 * Integrates window.IndraWeather v1.1.0 settings, theme, live location resolution,
 * saved cities, and cache APIs.
 */
(function () {
    'use strict';

    let searchTimer = null;

    function escapeHtml(str) {
        return String(str ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function showToast(message, type = 'success') {
        const statusMsg = document.getElementById('save-status');
        if (statusMsg) {
            statusMsg.textContent = message;
            statusMsg.style.opacity = '1';
            clearTimeout(statusMsg._hideTimer);
            statusMsg._hideTimer = setTimeout(() => {
                statusMsg.style.opacity = '0';
            }, 3000);
        }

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

    function syncSettingsUI(settings) {
        if (!settings) return;

        document.querySelectorAll('.seg-btn[data-setting]').forEach((btn) => {
            const key = btn.dataset.setting;
            const val = btn.dataset.value;
            const isActive = String(settings[key]) === String(val);
            btn.classList.toggle('active', isActive);
            btn.setAttribute('aria-pressed', String(isActive));
        });

        const alertsToggle = document.getElementById('hazard-alerts-toggle');
        if (alertsToggle) {
            alertsToggle.checked = Boolean(settings.alertsEnabled);
        }

        updateThemeButtonUI(settings.theme);
        updateLiveClock();
    }

    function renderActiveCityAndSaved() {
        if (!window.IndraWeather) return;
        const loc = window.IndraWeather.getLocation();
        const saved = window.IndraWeather.getSavedCities();
        const isSaved = loc ? window.IndraWeather.isCitySaved(loc) : false;

        const nameEl = document.getElementById('active-city-name');
        const metaEl = document.getElementById('active-city-meta');
        const saveBtn = document.getElementById('save-active-city-btn');

        if (loc) {
            if (nameEl) {
                nameEl.textContent = window.IndraWeather.formatLocationLabel(loc);
            }
            if (metaEl) {
                metaEl.textContent = `Lat ${loc.latitude}, Lon ${loc.longitude} • Timezone: ${loc.timezone || 'auto'}`;
            }
            if (saveBtn) {
                saveBtn.disabled = false;
                saveBtn.classList.toggle('is-saved', isSaved);
                saveBtn.innerHTML = isSaved
                    ? '<i class="fa-solid fa-bookmark"></i><span>Saved</span>'
                    : '<i class="fa-regular fa-bookmark"></i><span>Save City</span>';
            }
        } else {
            if (nameEl) {
                nameEl.textContent = 'No active location selected';
            }
            if (metaEl) {
                metaEl.textContent = 'Search for a city below or click "Use GPS" to detect your location.';
            }
            if (saveBtn) {
                saveBtn.disabled = true;
                saveBtn.classList.remove('is-saved');
                saveBtn.innerHTML = '<i class="fa-regular fa-bookmark"></i><span>Save City</span>';
            }
        }

        const listEl = document.getElementById('saved-cities-list');
        if (!listEl) return;

        if (saved.length === 0) {
            listEl.innerHTML = '<span class="saved-empty">No saved cities yet. Search above or click "Save City" to pin your active location.</span>';
            return;
        }

        listEl.innerHTML = '';
        saved.forEach((city) => {
            const same = loc &&
                Math.abs(city.latitude - loc.latitude) < 0.02 &&
                Math.abs(city.longitude - loc.longitude) < 0.02;
            const pill = document.createElement('div');
            pill.className = `saved-pill ${same ? 'is-active' : ''}`;

            const selectBtn = document.createElement('button');
            selectBtn.type = 'button';
            selectBtn.className = 'saved-pill-select';
            selectBtn.textContent = window.IndraWeather.formatLocationLabel(city);
            selectBtn.addEventListener('click', () => {
                window.IndraWeather.setLocation(city);
                showToast(`Active city set to ${city.name}`, 'success');
            });

            const removeBtn = document.createElement('button');
            removeBtn.type = 'button';
            removeBtn.className = 'saved-pill-remove';
            removeBtn.title = `Remove ${city.name}`;
            removeBtn.setAttribute('aria-label', `Remove ${city.name} from saved cities`);
            removeBtn.innerHTML = '<i class="fa-solid fa-xmark"></i>';
            removeBtn.addEventListener('click', () => {
                window.IndraWeather.removeSavedCity(city);
                showToast(`Removed ${city.name} from saved cities`, 'info');
            });

            pill.appendChild(selectBtn);
            pill.appendChild(removeBtn);
            listEl.appendChild(pill);
        });
    }

    async function ensureInitialCityDisplayed() {
        if (!window.IndraWeather) return;
        if (window.IndraWeather.getLocation()) {
            renderActiveCityAndSaved();
            return;
        }
        const resolved = await window.IndraWeather.resolveInitialLocation();
        if (!resolved) {
            renderActiveCityAndSaved();
        }
    }

    function setupCitySearch() {
        const input = document.getElementById('settings-city-search');
        const box = document.getElementById('settings-city-suggestions');
        if (!input || !box || !window.IndraWeather) return;

        const hideBox = () => {
            box.hidden = true;
            box.innerHTML = '';
        };

        input.addEventListener('input', () => {
            const q = input.value.trim();
            clearTimeout(searchTimer);
            if (q.length < 2) {
                hideBox();
                return;
            }
            searchTimer = setTimeout(async () => {
                try {
                    const results = await window.IndraWeather.searchCities(q, { count: 6 });
                    if (!results.length) {
                        box.innerHTML = '<div class="suggestion-item"><span>No cities found</span></div>';
                        box.hidden = false;
                        return;
                    }
                    box.innerHTML = results.map((c, idx) => `
                        <button type="button" class="suggestion-item" data-idx="${idx}">
                            <span>${escapeHtml(c.displayName)}</span>
                            <span class="suggestion-meta">${c.latitude}, ${c.longitude}</span>
                        </button>
                    `).join('');
                    box.querySelectorAll('button[data-idx]').forEach((btn) => {
                        btn.addEventListener('click', () => {
                            const chosen = results[Number(btn.dataset.idx)];
                            if (chosen) {
                                window.IndraWeather.setLocation(chosen);
                                input.value = '';
                                hideBox();
                                showToast(`Default/active city updated to ${chosen.name}`, 'success');
                            }
                        });
                    });
                    box.hidden = false;
                } catch (_) {
                    hideBox();
                }
            }, 280);
        });

        document.addEventListener('click', (e) => {
            if (!e.target.closest('.city-search-wrap')) {
                hideBox();
            }
        });
    }

    function setupControls() {
        document.querySelectorAll('.seg-btn[data-setting]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const key = btn.dataset.setting;
                const value = btn.dataset.value;
                if (!key || !value) return;
                const updated = window.IndraWeather.updateSettings({ [key]: value });
                syncSettingsUI(updated);

                const labels = {
                    tempUnit: `Temperature unit set to °${value}`,
                    windUnit: `Wind speed unit set to ${value === 'kmh' ? 'km/h' : (value === 'ms' ? 'm/s' : 'mph')}`,
                    timeFormat: `Time format set to ${value}`,
                    theme: `${value === 'dark' ? 'Dark' : 'Light'} theme applied`
                };
                showToast(labels[key] || 'Preference updated', 'success');
            });
        });

        const alertsToggle = document.getElementById('hazard-alerts-toggle');
        if (alertsToggle) {
            alertsToggle.addEventListener('change', () => {
                const enabled = Boolean(alertsToggle.checked);
                window.IndraWeather.updateSettings({ alertsEnabled: enabled });
                showToast(enabled ? 'Hazard alerts enabled' : 'Hazard alerts paused', 'info');
            });
        }

        const saveActiveBtn = document.getElementById('save-active-city-btn');
        if (saveActiveBtn) {
            saveActiveBtn.addEventListener('click', () => {
                const loc = window.IndraWeather.getLocation();
                if (!loc) {
                    showToast('Select or detect a city first', 'error');
                    return;
                }
                const res = window.IndraWeather.toggleSavedCity(loc);
                showToast(res.saved ? `Saved ${loc.name}` : `Removed ${loc.name} from saved cities`, 'success');
            });
        }

        const gpsBtn = document.getElementById('detect-gps-btn');
        if (gpsBtn) {
            gpsBtn.addEventListener('click', async () => {
                gpsBtn.disabled = true;
                try {
                    const detected = await window.IndraWeather.detectLocation({ setActive: true });
                    showToast(`Active city set via GPS: ${detected.name}`, 'success');
                } catch (err) {
                    showToast(err?.message || 'Unable to detect location', 'error');
                } finally {
                    gpsBtn.disabled = false;
                }
            });
        }

        const resetCityBtn = document.getElementById('reset-city-btn');
        if (resetCityBtn) {
            resetCityBtn.addEventListener('click', async () => {
                resetCityBtn.disabled = true;
                try {
                    const detected = await window.IndraWeather.resetLocation();
                    renderActiveCityAndSaved();
                    if (detected) {
                        showToast(`Live location re-detected: ${detected.name}`, 'info');
                    } else {
                        showToast('Stored city cleared. Search or use GPS to set a city.', 'info');
                    }
                } catch (err) {
                    showToast(err?.message || 'Unable to re-detect location', 'error');
                } finally {
                    resetCityBtn.disabled = false;
                }
            });
        }

        const clearCacheBtn = document.getElementById('clear-cache-btn');
        if (clearCacheBtn) {
            clearCacheBtn.addEventListener('click', () => {
                window.IndraWeather.clearCache();
                showToast('Weather & geocoding cache cleared', 'success');
            });
        }

        const resetSettingsBtn = document.getElementById('reset-settings-btn');
        if (resetSettingsBtn) {
            resetSettingsBtn.addEventListener('click', () => {
                const defaults = window.IndraWeather.resetSettings();
                syncSettingsUI(defaults);
                showToast('All settings restored to defaults', 'info');
            });
        }

        const form = document.getElementById('settings-form');
        if (form) {
            form.addEventListener('submit', (e) => {
                e.preventDefault();
                const current = window.IndraWeather.getSettings();
                const alertsEl = document.getElementById('hazard-alerts-toggle');
                const next = window.IndraWeather.updateSettings({
                    ...current,
                    alertsEnabled: alertsEl ? Boolean(alertsEl.checked) : current.alertsEnabled
                });
                syncSettingsUI(next);
                showToast('Preferences saved and synced across all pages', 'success');
            });
        }

        window.IndraWeather.on('settings-change', (next) => {
            syncSettingsUI(next);
        });

        window.IndraWeather.on('location-change', () => {
            renderActiveCityAndSaved();
        });

        window.IndraWeather.on('cities-change', () => {
            renderActiveCityAndSaved();
        });
    }

    document.addEventListener('DOMContentLoaded', () => {
        if (!window.IndraWeather) {
            console.error('[INDRA Settings] weather-api.js failed to load.');
            return;
        }

        const yearEl = document.getElementById('footer-year');
        if (yearEl) yearEl.textContent = String(new Date().getFullYear());

        const settings = window.IndraWeather.initLayout({
            themeButtonSelector: '#themeBtn',
            onThemeChange: (nextTheme) => {
                syncSettingsUI(window.IndraWeather.getSettings());
                showToast(`${nextTheme === 'dark' ? 'Dark' : 'Light'} theme applied`, 'info');
            }
        });

        setupMobileSidebar();
        setupCitySearch();
        setupControls();
        syncSettingsUI(settings);
        renderActiveCityAndSaved();
        ensureInitialCityDisplayed();

        updateLiveClock();
        setInterval(updateLiveClock, 1000);
    });
})();
