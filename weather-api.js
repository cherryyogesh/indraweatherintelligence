/**
 * INDRA Weather Intelligence — Core Weather Data & State Module
 * Zero-API-key client powered by Open-Meteo APIs, Browser Geolocation, and localStorage.
 * Exposes `window.IndraWeather`.
 */
(function (globalScope) {
    'use strict';

    const ENDPOINTS = {
        GEOCODING: 'https://geocoding-api.open-meteo.com/v1/search',
        FORECAST: 'https://api.open-meteo.com/v1/forecast',
        AIR_QUALITY: 'https://air-quality-api.open-meteo.com/v1/air-quality',
        REVERSE_GEOCODING: 'https://nominatim.openstreetmap.org/reverse',
        BIGDATACLOUD_REVERSE: 'https://api.bigdatacloud.net/data/reverse-geocode-client',
        IP_GEO_PRIMARY: 'https://get.geojs.io/v1/ip/geo.json',
        IP_GEO_FALLBACK: 'https://ipwho.is/'
    };

    const STORAGE_KEYS = {
        ACTIVE_LOCATION: 'indra_active_location',
        SAVED_CITIES: 'indra_saved_cities',
        RECENT_CITIES: 'indra_recent_cities',
        SETTINGS: 'indra_settings',
        CACHE: 'indra_weather_cache_v1',
        LEGACY_UNITS: 'indra_units',
        LEGACY_PUSH: 'indra_push'
    };

    const CACHE_TTL = {
        WEATHER_MS: 10 * 60 * 1000,      // 10 minutes
        AIR_QUALITY_MS: 15 * 60 * 1000,  // 15 minutes
        GEOCODING_MS: 60 * 60 * 1000     // 1 hour
    };

    const DEFAULT_LOCATION = null;

    const DEFAULT_SETTINGS = Object.freeze({
        tempUnit: 'C',       // 'C' | 'F'
        windUnit: 'kmh',     // 'kmh' | 'mph' | 'ms'
        timeFormat: '12h',   // '12h' | '24h'
        theme: 'dark',       // 'light' | 'dark'
        alertsEnabled: true
    });

    const MAX_RECENT_CITIES = 8;
    const MAX_CACHE_ENTRIES = 24;
    const REQUEST_TIMEOUT_MS = 10000;

    // In-memory cache & event listeners
    const memoryCache = new Map();
    const listeners = new Map();

    /* =========================================================================
       Internal Utilities & Error Type
       ========================================================================= */

    class IndraWeatherError extends Error {
        constructor(message, code = 'UNKNOWN_ERROR', details = {}) {
            super(message);
            this.name = 'IndraWeatherError';
            this.code = code;
            this.offline = Boolean(details.offline || (typeof navigator !== 'undefined' && navigator.onLine === false));
            this.status = details.status ?? null;
            this.cause = details.cause ?? null;
        }
    }

    function safeStorageGet(key) {
        try {
            if (typeof localStorage === 'undefined') return null;
            return localStorage.getItem(key);
        } catch (_) {
            return null;
        }
    }

    function safeStorageSet(key, value) {
        try {
            if (typeof localStorage === 'undefined') return false;
            localStorage.setItem(key, value);
            return true;
        } catch (_) {
            return false;
        }
    }

    function safeStorageRemove(key) {
        try {
            if (typeof localStorage === 'undefined') return false;
            localStorage.removeItem(key);
            return true;
        } catch (_) {
            return false;
        }
    }

    function safeJsonParse(raw, fallback) {
        if (!raw) return fallback;
        try {
            const parsed = JSON.parse(raw);
            return parsed === null || parsed === undefined ? fallback : parsed;
        } catch (_) {
            return fallback;
        }
    }

    function roundNum(val, decimals = 1) {
        if (val === null || val === undefined || Number.isNaN(Number(val))) return null;
        const factor = Math.pow(10, decimals);
        return Math.round(Number(val) * factor) / factor;
    }

    function emit(eventName, detail) {
        const cbs = listeners.get(eventName);
        if (cbs) {
            cbs.forEach((cb) => {
                try {
                    cb(detail, eventName);
                } catch (err) {
                    console.error(`[IndraWeather] listener error (${eventName}):`, err);
                }
            });
        }
        const wildcard = listeners.get('*');
        if (wildcard) {
            wildcard.forEach((cb) => {
                try {
                    cb(detail, eventName);
                } catch (err) {
                    console.error('[IndraWeather] wildcard listener error:', err);
                }
            });
        }
        if (typeof window !== 'undefined' && typeof CustomEvent === 'function') {
            try {
                window.dispatchEvent(new CustomEvent(`indra:${eventName}`, { detail }));
            } catch (_) {
                // Ignore if CustomEvent dispatch fails in restricted environments
            }
        }
    }

    function on(eventName, callback) {
        if (typeof callback !== 'function') return () => {};
        if (!listeners.has(eventName)) {
            listeners.set(eventName, new Set());
        }
        listeners.get(eventName).add(callback);
        return () => {
            const set = listeners.get(eventName);
            if (set) set.delete(callback);
        };
    }

    /* =========================================================================
       Location & Cities Normalization / Persistence
       ========================================================================= */

    function normalizeLocation(loc) {
        if (!loc || typeof loc !== 'object') return null;
        const lat = Number(loc.latitude ?? loc.lat);
        const lon = Number(loc.longitude ?? loc.lon ?? loc.lng);
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
            return null;
        }
        return {
            name: String(loc.name || loc.city || 'Unknown Location').trim(),
            admin1: loc.admin1 ? String(loc.admin1).trim() : '',
            country: loc.country ? String(loc.country).trim() : '',
            latitude: roundNum(lat, 4),
            longitude: roundNum(lon, 4),
            timezone: String(loc.timezone || 'auto')
        };
    }

    function isSameLocation(a, b) {
        if (!a || !b) return false;
        const latA = Number(a.latitude ?? a.lat);
        const lonA = Number(a.longitude ?? a.lon);
        const latB = Number(b.latitude ?? b.lat);
        const lonB = Number(b.longitude ?? b.lon);
        if (Number.isFinite(latA) && Number.isFinite(lonA) && Number.isFinite(latB) && Number.isFinite(lonB)) {
            return Math.abs(latA - latB) < 0.02 && Math.abs(lonA - lonB) < 0.02;
        }
        return String(a.name || '').toLowerCase() === String(b.name || '').toLowerCase() &&
            String(a.country || '').toLowerCase() === String(b.country || '').toLowerCase();
    }

    function formatLocationLabel(loc) {
        if (!loc) return '';
        const parts = [loc.name];
        if (loc.admin1 && loc.admin1 !== loc.name) parts.push(loc.admin1);
        if (loc.country) parts.push(loc.country);
        return parts.filter(Boolean).join(', ');
    }

    function getLocation() {
        const stored = safeJsonParse(safeStorageGet(STORAGE_KEYS.ACTIVE_LOCATION), null);
        return stored ? normalizeLocation(stored) : null;
    }

    function hasStoredLocation() {
        return Boolean(getLocation());
    }

    function setLocation(loc, options = {}) {
        const normalized = normalizeLocation(loc);
        if (!normalized) return null;
        safeStorageSet(STORAGE_KEYS.ACTIVE_LOCATION, JSON.stringify(normalized));
        if (options.addToRecent !== false) {
            addRecentCity(normalized, { silent: true });
        }
        if (!options.silent) {
            emit('location-change', normalized);
        }
        return normalized;
    }

    async function resetLocation(options = {}) {
        safeStorageRemove(STORAGE_KEYS.ACTIVE_LOCATION);
        if (options.redetect === false) {
            emit('location-change', null);
            return null;
        }
        const resolved = await resolveInitialLocation({ force: true, tryGps: Boolean(options.tryGps) });
        if (!resolved) {
            emit('location-change', null);
        }
        return resolved;
    }

    function getSavedCities() {
        const list = safeJsonParse(safeStorageGet(STORAGE_KEYS.SAVED_CITIES), []);
        return Array.isArray(list) ? list.map(normalizeLocation).filter(Boolean) : [];
    }

    function isCitySaved(city) {
        if (!city) return false;
        return getSavedCities().some((item) => isSameLocation(item, city));
    }

    function saveCity(city) {
        const normalized = normalizeLocation(city);
        if (!normalized) return getSavedCities();
        const list = getSavedCities().filter((item) => !isSameLocation(item, normalized));
        list.unshift(normalized);
        safeStorageSet(STORAGE_KEYS.SAVED_CITIES, JSON.stringify(list));
        emit('cities-change', { saved: list, recent: getRecentCities() });
        return list;
    }

    function removeSavedCity(city) {
        const target = normalizeLocation(city);
        if (!target) return getSavedCities();
        const list = getSavedCities().filter((item) => !isSameLocation(item, target));
        safeStorageSet(STORAGE_KEYS.SAVED_CITIES, JSON.stringify(list));
        emit('cities-change', { saved: list, recent: getRecentCities() });
        return list;
    }

    function toggleSavedCity(city) {
        if (!city) return { saved: false, list: getSavedCities() };
        if (isCitySaved(city)) {
            return { saved: false, list: removeSavedCity(city) };
        }
        return { saved: true, list: saveCity(city) };
    }

    function getRecentCities() {
        const list = safeJsonParse(safeStorageGet(STORAGE_KEYS.RECENT_CITIES), []);
        return Array.isArray(list) ? list.map(normalizeLocation).filter(Boolean) : [];
    }

    function addRecentCity(city, options = {}) {
        const normalized = normalizeLocation(city);
        if (!normalized) return getRecentCities();
        const list = getRecentCities().filter((item) => !isSameLocation(item, normalized));
        list.unshift(normalized);
        const trimmed = list.slice(0, MAX_RECENT_CITIES);
        safeStorageSet(STORAGE_KEYS.RECENT_CITIES, JSON.stringify(trimmed));
        if (!options.silent) {
            emit('cities-change', { saved: getSavedCities(), recent: trimmed });
        }
        return trimmed;
    }

    function clearRecentCities() {
        safeStorageSet(STORAGE_KEYS.RECENT_CITIES, JSON.stringify([]));
        emit('cities-change', { saved: getSavedCities(), recent: [] });
        return [];
    }

    function getWatchlistCities() {
        const candidates = [getLocation(), ...getSavedCities(), ...getRecentCities()].filter(Boolean);
        const deduped = [];
        const seenNames = new Set();
        for (const city of candidates) {
            const nameKey = `${String(city.name || '').toLowerCase()}|${String(city.country || '').toLowerCase()}`;
            if (seenNames.has(nameKey) || deduped.some((existing) => isSameLocation(existing, city))) {
                continue;
            }
            seenNames.add(nameKey);
            deduped.push(city);
        }
        return deduped;
    }

    /* =========================================================================
       Settings Normalization & Persistence
       ========================================================================= */

    function normalizeSettings(raw) {
        const src = raw && typeof raw === 'object' ? raw : {};
        const legacyUnits = safeStorageGet(STORAGE_KEYS.LEGACY_UNITS);
        const legacyPush = safeStorageGet(STORAGE_KEYS.LEGACY_PUSH);

        let tempUnit = src.tempUnit;
        if (tempUnit !== 'C' && tempUnit !== 'F') {
            tempUnit = legacyUnits === 'imperial' ? 'F' : DEFAULT_SETTINGS.tempUnit;
        }

        let windUnit = src.windUnit;
        if (windUnit !== 'kmh' && windUnit !== 'mph' && windUnit !== 'ms') {
            windUnit = legacyUnits === 'imperial' ? 'mph' : DEFAULT_SETTINGS.windUnit;
        }

        const timeFormat = src.timeFormat === '24h' ? '24h' : '12h';
        const theme = src.theme === 'light' ? 'light' : 'dark';
        const alertsEnabled = typeof src.alertsEnabled === 'boolean'
            ? src.alertsEnabled
            : (legacyPush !== null ? legacyPush !== 'false' : DEFAULT_SETTINGS.alertsEnabled);

        return { tempUnit, windUnit, timeFormat, theme, alertsEnabled };
    }

    function getSettings() {
        const stored = safeJsonParse(safeStorageGet(STORAGE_KEYS.SETTINGS), null);
        return normalizeSettings(stored);
    }

    function updateSettings(partial = {}, options = {}) {
        const current = getSettings();
        const next = normalizeSettings({ ...current, ...partial });
        safeStorageSet(STORAGE_KEYS.SETTINGS, JSON.stringify(next));
        // Keep legacy keys in sync for backward compatibility
        safeStorageSet(STORAGE_KEYS.LEGACY_UNITS, next.tempUnit === 'F' ? 'imperial' : 'metric');
        safeStorageSet(STORAGE_KEYS.LEGACY_PUSH, String(next.alertsEnabled));

        if (next.theme !== current.theme || options.applyTheme !== false) {
            applyTheme(next.theme);
        }
        if (!options.silent) {
            emit('settings-change', next);
        }
        return next;
    }

    function resetSettings() {
        return updateSettings({ ...DEFAULT_SETTINGS });
    }

    /* =========================================================================
       Cache Helpers (Memory + localStorage Short-TTL)
       ========================================================================= */

    function getCoordCacheKey(prefix, lat, lon) {
        return `${prefix}:${Number(lat).toFixed(2)},${Number(lon).toFixed(2)}`;
    }

    function readPersistedCacheMap() {
        const parsed = safeJsonParse(safeStorageGet(STORAGE_KEYS.CACHE), {});
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    }

    function writePersistedCacheMap(cacheObj) {
        const entries = Object.entries(cacheObj);
        if (entries.length > MAX_CACHE_ENTRIES) {
            entries.sort((a, b) => (b[1]?.timestamp || 0) - (a[1]?.timestamp || 0));
            const trimmed = Object.fromEntries(entries.slice(0, MAX_CACHE_ENTRIES));
            safeStorageSet(STORAGE_KEYS.CACHE, JSON.stringify(trimmed));
            return;
        }
        safeStorageSet(STORAGE_KEYS.CACHE, JSON.stringify(cacheObj));
    }

    function getCacheEntry(key, ttlMs, allowStale = false) {
        const now = Date.now();
        let entry = memoryCache.get(key);
        if (!entry) {
            const persisted = readPersistedCacheMap();
            if (persisted[key]) {
                entry = persisted[key];
                memoryCache.set(key, entry);
            }
        }
        if (!entry || !entry.data) return null;
        const age = now - (entry.timestamp || 0);
        const isFresh = age <= ttlMs;
        if (isFresh) {
            return { data: entry.data, timestamp: entry.timestamp, isStale: false, ageMs: age };
        }
        if (allowStale) {
            return { data: entry.data, timestamp: entry.timestamp, isStale: true, ageMs: age };
        }
        return null;
    }

    function setCacheEntry(key, data) {
        const entry = { timestamp: Date.now(), data };
        memoryCache.set(key, entry);
        const persisted = readPersistedCacheMap();
        persisted[key] = entry;
        writePersistedCacheMap(persisted);
    }

    function clearCache() {
        memoryCache.clear();
        safeStorageSet(STORAGE_KEYS.CACHE, JSON.stringify({}));
    }

    /* =========================================================================
       Network Fetch Wrapper with Timeout & Graceful Offline Handling
       ========================================================================= */

    async function fetchJson(url, options = {}) {
        const timeoutMs = options.timeoutMs || REQUEST_TIMEOUT_MS;
        const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

        try {
            const response = await fetch(url, {
                method: 'GET',
                headers: { Accept: 'application/json', ...(options.headers || {}) },
                signal: controller ? controller.signal : undefined
            });
            if (!response.ok) {
                throw new IndraWeatherError(
                    `Weather service returned HTTP ${response.status}`,
                    'HTTP_ERROR',
                    { status: response.status }
                );
            }
            return await response.json();
        } catch (err) {
            if (err instanceof IndraWeatherError) throw err;
            if (err && err.name === 'AbortError') {
                throw new IndraWeatherError('Request timed out', 'TIMEOUT', { cause: err });
            }
            const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
            throw new IndraWeatherError(
                isOffline ? 'You appear to be offline' : 'Network request failed',
                isOffline ? 'OFFLINE' : 'NETWORK_ERROR',
                { offline: isOffline, cause: err }
            );
        } finally {
            if (timer) clearTimeout(timer);
        }
    }

    /* =========================================================================
       WMO Weather Code Mapping
       ========================================================================= */

    const WMO_TABLE = Object.freeze({
        0:  { label: 'Clear Sky',             conditionType: 'clear',         owmBase: '01', faDay: 'fa-solid fa-sun',                  faNight: 'fa-solid fa-moon',                gDay: 'sunny',              gNight: 'bedtime' },
        1:  { label: 'Mainly Clear',          conditionType: 'clear',         owmBase: '01', faDay: 'fa-solid fa-sun',                  faNight: 'fa-solid fa-moon',                gDay: 'sunny',              gNight: 'bedtime' },
        2:  { label: 'Partly Cloudy',         conditionType: 'partly-cloudy', owmBase: '02', faDay: 'fa-solid fa-cloud-sun',            faNight: 'fa-solid fa-cloud-moon',          gDay: 'partly_cloudy_day',  gNight: 'partly_cloudy_night' },
        3:  { label: 'Overcast',              conditionType: 'cloudy',        owmBase: '04', faDay: 'fa-solid fa-cloud',                faNight: 'fa-solid fa-cloud',               gDay: 'cloudy',             gNight: 'cloudy' },
        45: { label: 'Fog',                   conditionType: 'fog',           owmBase: '50', faDay: 'fa-solid fa-smog',                 faNight: 'fa-solid fa-smog',                gDay: 'foggy',              gNight: 'foggy' },
        48: { label: 'Rime Fog',              conditionType: 'fog',           owmBase: '50', faDay: 'fa-solid fa-smog',                 faNight: 'fa-solid fa-smog',                gDay: 'foggy',              gNight: 'foggy' },
        51: { label: 'Light Drizzle',         conditionType: 'drizzle',       owmBase: '09', faDay: 'fa-solid fa-cloud-rain',           faNight: 'fa-solid fa-cloud-rain',          gDay: 'rainy_light',        gNight: 'rainy_light' },
        53: { label: 'Moderate Drizzle',      conditionType: 'drizzle',       owmBase: '09', faDay: 'fa-solid fa-cloud-rain',           faNight: 'fa-solid fa-cloud-rain',          gDay: 'rainy',              gNight: 'rainy' },
        55: { label: 'Dense Drizzle',         conditionType: 'drizzle',       owmBase: '09', faDay: 'fa-solid fa-cloud-showers-heavy',  faNight: 'fa-solid fa-cloud-showers-heavy', gDay: 'rainy',              gNight: 'rainy' },
        56: { label: 'Freezing Drizzle',      conditionType: 'freezing-rain', owmBase: '13', faDay: 'fa-solid fa-cloud-meatball',       faNight: 'fa-solid fa-cloud-meatball',      gDay: 'weather_mix',        gNight: 'weather_mix' },
        57: { label: 'Dense Freezing Drizzle',conditionType: 'freezing-rain', owmBase: '13', faDay: 'fa-solid fa-cloud-meatball',       faNight: 'fa-solid fa-cloud-meatball',      gDay: 'weather_mix',        gNight: 'weather_mix' },
        61: { label: 'Light Rain',            conditionType: 'rain',          owmBase: '10', faDay: 'fa-solid fa-cloud-sun-rain',       faNight: 'fa-solid fa-cloud-moon-rain',     gDay: 'rainy_light',        gNight: 'rainy_light' },
        63: { label: 'Moderate Rain',         conditionType: 'rain',          owmBase: '10', faDay: 'fa-solid fa-cloud-rain',           faNight: 'fa-solid fa-cloud-rain',          gDay: 'rainy',              gNight: 'rainy' },
        65: { label: 'Heavy Rain',            conditionType: 'rain',          owmBase: '10', faDay: 'fa-solid fa-cloud-showers-heavy',  faNight: 'fa-solid fa-cloud-showers-heavy', gDay: 'rainy_heavy',        gNight: 'rainy_heavy' },
        66: { label: 'Light Freezing Rain',   conditionType: 'freezing-rain', owmBase: '13', faDay: 'fa-solid fa-cloud-meatball',       faNight: 'fa-solid fa-cloud-meatball',      gDay: 'weather_mix',        gNight: 'weather_mix' },
        67: { label: 'Heavy Freezing Rain',   conditionType: 'freezing-rain', owmBase: '13', faDay: 'fa-solid fa-cloud-meatball',       faNight: 'fa-solid fa-cloud-meatball',      gDay: 'weather_mix',        gNight: 'weather_mix' },
        71: { label: 'Light Snow',            conditionType: 'snow',          owmBase: '13', faDay: 'fa-solid fa-snowflake',            faNight: 'fa-solid fa-snowflake',           gDay: 'weather_snowy',      gNight: 'weather_snowy' },
        73: { label: 'Moderate Snow',         conditionType: 'snow',          owmBase: '13', faDay: 'fa-solid fa-snowflake',            faNight: 'fa-solid fa-snowflake',           gDay: 'weather_snowy',      gNight: 'weather_snowy' },
        75: { label: 'Heavy Snow',            conditionType: 'snow',          owmBase: '13', faDay: 'fa-solid fa-snowflake',            faNight: 'fa-solid fa-snowflake',           gDay: 'snowing_heavy',      gNight: 'snowing_heavy' },
        77: { label: 'Snow Grains',           conditionType: 'snow',          owmBase: '13', faDay: 'fa-solid fa-snowflake',            faNight: 'fa-solid fa-snowflake',           gDay: 'weather_snowy',      gNight: 'weather_snowy' },
        80: { label: 'Light Rain Showers',    conditionType: 'rain',          owmBase: '09', faDay: 'fa-solid fa-cloud-sun-rain',       faNight: 'fa-solid fa-cloud-moon-rain',     gDay: 'rainy_light',        gNight: 'rainy_light' },
        81: { label: 'Moderate Rain Showers', conditionType: 'rain',          owmBase: '09', faDay: 'fa-solid fa-cloud-showers-heavy',  faNight: 'fa-solid fa-cloud-showers-heavy', gDay: 'rainy',              gNight: 'rainy' },
        82: { label: 'Violent Rain Showers',  conditionType: 'rain',          owmBase: '09', faDay: 'fa-solid fa-cloud-showers-water',  faNight: 'fa-solid fa-cloud-showers-water', gDay: 'rainy_heavy',        gNight: 'rainy_heavy' },
        85: { label: 'Light Snow Showers',    conditionType: 'snow',          owmBase: '13', faDay: 'fa-solid fa-snowflake',            faNight: 'fa-solid fa-snowflake',           gDay: 'weather_snowy',      gNight: 'weather_snowy' },
        86: { label: 'Heavy Snow Showers',    conditionType: 'snow',          owmBase: '13', faDay: 'fa-solid fa-snowflake',            faNight: 'fa-solid fa-snowflake',           gDay: 'snowing_heavy',      gNight: 'snowing_heavy' },
        95: { label: 'Thunderstorm',          conditionType: 'thunderstorm',  owmBase: '11', faDay: 'fa-solid fa-cloud-bolt',           faNight: 'fa-solid fa-cloud-bolt',          gDay: 'thunderstorm',       gNight: 'thunderstorm' },
        96: { label: 'Thunderstorm & Hail',   conditionType: 'thunderstorm',  owmBase: '11', faDay: 'fa-solid fa-cloud-bolt',           faNight: 'fa-solid fa-cloud-bolt',          gDay: 'thunderstorm',       gNight: 'thunderstorm' },
        99: { label: 'Severe Thunderstorm',   conditionType: 'thunderstorm',  owmBase: '11', faDay: 'fa-solid fa-cloud-bolt',           faNight: 'fa-solid fa-cloud-bolt',          gDay: 'thunderstorm',       gNight: 'thunderstorm' }
    });

    function mapWmoCode(code, isDay = true) {
        const numericCode = Number(code);
        const dayFlag = Boolean(isDay === undefined || isDay === null ? true : isDay);
        const entry = WMO_TABLE[numericCode] || {
            label: 'Cloudy',
            conditionType: 'cloudy',
            owmBase: '03',
            faDay: 'fa-solid fa-cloud',
            faNight: 'fa-solid fa-cloud',
            gDay: 'cloudy',
            gNight: 'cloudy'
        };
        const suffix = dayFlag ? 'd' : 'n';
        const owmIcon = `${entry.owmBase}${suffix}`;
        return {
            code: Number.isFinite(numericCode) ? numericCode : 3,
            label: entry.label,
            icon: dayFlag ? entry.faDay : entry.faNight,
            owmIcon,
            owmIconUrl: `https://openweathermap.org/img/wn/${owmIcon}@2x.png`,
            conditionType: entry.conditionType,
            googleIcon: dayFlag ? entry.gDay : entry.gNight
        };
    }

    /* =========================================================================
       Unit Conversion & Formatting Helpers
       ========================================================================= */

    function cToF(celsius) {
        if (celsius === null || celsius === undefined || Number.isNaN(Number(celsius))) return null;
        return (Number(celsius) * 9) / 5 + 32;
    }

    function fToC(fahrenheit) {
        if (fahrenheit === null || fahrenheit === undefined || Number.isNaN(Number(fahrenheit))) return null;
        return ((Number(fahrenheit) - 32) * 5) / 9;
    }

    function convertTemp(celsius, unit) {
        if (celsius === null || celsius === undefined || Number.isNaN(Number(celsius))) return null;
        const targetUnit = unit || getSettings().tempUnit;
        return targetUnit === 'F' ? cToF(celsius) : Number(celsius);
    }

    function formatTemp(celsius, options = {}) {
        const targetUnit = options.unit || getSettings().tempUnit;
        const converted = convertTemp(celsius, targetUnit);
        if (converted === null) return '--';
        const decimals = typeof options.decimals === 'number' ? options.decimals : 0;
        const rounded = roundNum(converted, decimals);
        return options.includeUnit === false ? `${rounded}°` : `${rounded}°${targetUnit}`;
    }

    function kmhToMph(kmh) {
        if (kmh === null || kmh === undefined || Number.isNaN(Number(kmh))) return null;
        return Number(kmh) * 0.621371;
    }

    function kmhToMs(kmh) {
        if (kmh === null || kmh === undefined || Number.isNaN(Number(kmh))) return null;
        return Number(kmh) / 3.6;
    }

    function convertWind(kmh, unit) {
        if (kmh === null || kmh === undefined || Number.isNaN(Number(kmh))) return null;
        const targetUnit = unit || getSettings().windUnit;
        if (targetUnit === 'mph') return kmhToMph(kmh);
        if (targetUnit === 'ms') return kmhToMs(kmh);
        return Number(kmh);
    }

    function formatWind(kmh, options = {}) {
        const targetUnit = options.unit || getSettings().windUnit;
        const converted = convertWind(kmh, targetUnit);
        if (converted === null) return '--';
        const decimals = typeof options.decimals === 'number'
            ? options.decimals
            : (targetUnit === 'ms' ? 1 : 0);
        const rounded = roundNum(converted, decimals);
        if (options.includeUnit === false) return String(rounded);
        const unitLabels = { kmh: 'km/h', mph: 'mph', ms: 'm/s' };
        return `${rounded} ${unitLabels[targetUnit] || 'km/h'}`;
    }

    function degreesToCompass(deg) {
        if (deg === null || deg === undefined || Number.isNaN(Number(deg))) return 'N';
        const dirs = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
        const index = Math.round(((Number(deg) % 360) + 360) % 360 / 22.5) % 16;
        return dirs[index];
    }

    function formatVisibility(km, options = {}) {
        if (km === null || km === undefined || Number.isNaN(Number(km))) return '--';
        const windUnit = options.windUnit || getSettings().windUnit;
        if (windUnit === 'mph') {
            return `${roundNum(Number(km) * 0.621371, 1)} mi`;
        }
        return `${roundNum(Number(km), 1)} km`;
    }

    function formatPressure(hpa) {
        if (hpa === null || hpa === undefined || Number.isNaN(Number(hpa))) return '--';
        return `${Math.round(Number(hpa))} hPa`;
    }

    function formatPrecipitation(mm) {
        if (mm === null || mm === undefined || Number.isNaN(Number(mm))) return '--';
        return `${roundNum(Number(mm), 1)} mm`;
    }

    function parseOpenMeteoTimeParts(isoStr) {
        if (!isoStr || typeof isoStr !== 'string') return null;
        const match = isoStr.match(/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/);
        if (!match) return null;
        return {
            year: Number(match[1]),
            month: Number(match[2]),
            day: Number(match[3]),
            hour: match[4] !== undefined ? Number(match[4]) : 0,
            minute: match[5] !== undefined ? Number(match[5]) : 0
        };
    }

    function formatTime(isoOrDate, options = {}) {
        if (!isoOrDate) return '--';
        const format = options.timeFormat || getSettings().timeFormat;
        const hour12 = format !== '24h';

        // If given Open-Meteo local wall-clock string (no Z/offset), format directly to avoid local-TZ drift
        if (typeof isoOrDate === 'string' && !/[zZ]|[+-]\d{2}:\d{2}$/.test(isoOrDate)) {
            const parts = parseOpenMeteoTimeParts(isoOrDate);
            if (parts) {
                const h = parts.hour;
                const m = String(parts.minute).padStart(2, '0');
                if (!hour12) return `${String(h).padStart(2, '0')}:${m}`;
                const period = h >= 12 ? 'PM' : 'AM';
                const h12 = h % 12 === 0 ? 12 : h % 12;
                return `${h12}:${m} ${period}`;
            }
        }

        const date = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
        if (Number.isNaN(date.getTime())) return '--';
        const opts = { hour: '2-digit', minute: '2-digit', hour12 };
        if (options.timezone && options.timezone !== 'auto') opts.timeZone = options.timezone;
        return date.toLocaleTimeString('en-US', opts);
    }

    function formatHour(isoOrDate, options = {}) {
        if (!isoOrDate) return '--';
        const format = options.timeFormat || getSettings().timeFormat;
        const hour12 = format !== '24h';

        if (typeof isoOrDate === 'string' && !/[zZ]|[+-]\d{2}:\d{2}$/.test(isoOrDate)) {
            const parts = parseOpenMeteoTimeParts(isoOrDate);
            if (parts) {
                const h = parts.hour;
                if (!hour12) return `${String(h).padStart(2, '0')}:00`;
                const period = h >= 12 ? 'PM' : 'AM';
                const h12 = h % 12 === 0 ? 12 : h % 12;
                return `${h12} ${period}`;
            }
        }
        return formatTime(isoOrDate, options);
    }

    function formatDayName(dateStr, options = {}) {
        if (!dateStr) return '--';
        const parts = parseOpenMeteoTimeParts(String(dateStr));
        const date = parts
            ? new Date(Date.UTC(parts.year, parts.month - 1, parts.day, 12, 0, 0))
            : new Date(dateStr);
        if (Number.isNaN(date.getTime())) return '--';

        if (options.index === 0 && options.todayLabel !== false) return 'Today';
        if (options.index === 1 && options.tomorrowLabel) return 'Tomorrow';

        const weekdayStyle = options.weekday || 'short';
        return date.toLocaleDateString('en-US', { weekday: weekdayStyle, timeZone: 'UTC' });
    }

    function formatDate(dateStr, options = {}) {
        if (!dateStr) return '--';
        const parts = parseOpenMeteoTimeParts(String(dateStr));
        const date = parts
            ? new Date(Date.UTC(parts.year, parts.month - 1, parts.day, 12, 0, 0))
            : new Date(dateStr);
        if (Number.isNaN(date.getTime())) return '--';
        return date.toLocaleDateString('en-US', {
            weekday: options.weekday || 'short',
            month: options.month || 'short',
            day: 'numeric',
            timeZone: 'UTC'
        });
    }

    function getUvCategory(uv) {
        const val = Number(uv);
        if (!Number.isFinite(val)) return { label: 'Unknown', color: '#94a3b8', advice: 'No UV data available.' };
        if (val < 3) return { label: 'Low', color: '#22c55e', advice: 'Minimal sun protection needed.' };
        if (val < 6) return { label: 'Moderate', color: '#eab308', advice: 'Wear sunglasses and SPF 30+ sunscreen.' };
        if (val < 8) return { label: 'High', color: '#f97316', advice: 'Reduce midday sun exposure and wear a hat.' };
        if (val < 11) return { label: 'Very High', color: '#ef4444', advice: 'Seek shade between 10 AM and 4 PM.' };
        return { label: 'Extreme', color: '#a855f7', advice: 'Avoid direct sun exposure; unprotected skin burns quickly.' };
    }

    function getAqiCategory(usAqi) {
        const val = Number(usAqi);
        if (!Number.isFinite(val)) {
            return { level: 'unknown', label: 'Unknown', status: 'UNKNOWN', color: '#94a3b8', advice: 'Air quality data unavailable.' };
        }
        if (val <= 50) return { level: 'good', label: 'Good', status: 'GOOD', color: '#22c55e', advice: 'Air quality is satisfactory with little or no risk.' };
        if (val <= 100) return { level: 'moderate', label: 'Moderate', status: 'MODERATE', color: '#eab308', advice: 'Acceptable; unusually sensitive people should limit prolonged outdoor exertion.' };
        if (val <= 150) return { level: 'usg', label: 'Unhealthy for Sensitive Groups', status: 'SENSITIVE', color: '#f97316', advice: 'Children, elderly, and people with respiratory conditions should reduce outdoor activity.' };
        if (val <= 200) return { level: 'unhealthy', label: 'Unhealthy', status: 'UNHEALTHY', color: '#ef4444', advice: 'Everyone may begin to experience health effects; limit strenuous outdoor exertion.' };
        if (val <= 300) return { level: 'very-unhealthy', label: 'Very Unhealthy', status: 'VERY UNHEALTHY', color: '#a855f7', advice: 'Health alert: avoid prolonged or heavy outdoor exertion.' };
        return { level: 'hazardous', label: 'Hazardous', status: 'HAZARDOUS', color: '#991b1b', advice: 'Emergency conditions: remain indoors with windows closed.' };
    }

    /* =========================================================================
       Open-Meteo Geocoding & Browser Geolocation
       ========================================================================= */

    async function searchCities(query, options = {}) {
        const trimmed = String(query || '').trim();
        if (trimmed.length < 2) return [];

        const count = Math.min(Math.max(Number(options.count) || 8, 1), 20);
        const language = options.language || 'en';
        const cacheKey = `geo:${language}:${count}:${trimmed.toLowerCase()}`;

        if (!options.forceRefresh) {
            const cached = getCacheEntry(cacheKey, CACHE_TTL.GEOCODING_MS, false);
            if (cached) return cached.data;
        }

        const params = new URLSearchParams({
            name: trimmed,
            count: String(count),
            language,
            format: 'json'
        });

        try {
            const payload = await fetchJson(`${ENDPOINTS.GEOCODING}?${params.toString()}`);
            const results = Array.isArray(payload.results) ? payload.results : [];
            const mapped = results.map((r) => {
                const loc = normalizeLocation({
                    name: r.name,
                    admin1: r.admin1,
                    country: r.country,
                    latitude: r.latitude,
                    longitude: r.longitude,
                    timezone: r.timezone
                });
                return {
                    ...loc,
                    id: r.id,
                    countryCode: r.country_code || '',
                    population: r.population || 0,
                    displayName: formatLocationLabel(loc)
                };
            });
            setCacheEntry(cacheKey, mapped);
            return mapped;
        } catch (err) {
            const stale = getCacheEntry(cacheKey, CACHE_TTL.GEOCODING_MS, true);
            if (stale) return stale.data;
            throw err;
        }
    }

    let inFlightInitialLocation = null;

    async function reverseGeocodeBigDataCloud(latitude, longitude, timeoutMs = 3500) {
        const params = new URLSearchParams({
            latitude: String(latitude),
            longitude: String(longitude),
            localityLanguage: 'en'
        });
        const data = await fetchJson(`${ENDPOINTS.BIGDATACLOUD_REVERSE}?${params.toString()}`, { timeoutMs });
        if (!data || typeof data !== 'object') return null;
        const adminList = Array.isArray(data.localityInfo?.administrative) ? data.localityInfo.administrative : [];
        const finestAdmin = adminList.length ? adminList[adminList.length - 1]?.name : '';
        const name = String(data.city || data.locality || finestAdmin || data.principalSubdivision || '').trim();
        const country = String(data.countryName || data.countryCode || '').trim();
        if (!name) return null;
        return {
            name,
            admin1: String(data.principalSubdivision || '').trim(),
            country,
            latitude: roundNum(data.latitude ?? latitude, 4),
            longitude: roundNum(data.longitude ?? longitude, 4)
        };
    }

    async function reverseGeocodeBestEffort(latitude, longitude) {
        try {
            const bdc = await reverseGeocodeBigDataCloud(latitude, longitude, 3500);
            if (bdc) return bdc;
        } catch (_) {
            // Fall through to Nominatim
        }
        try {
            const params = new URLSearchParams({
                format: 'jsonv2',
                lat: String(latitude),
                lon: String(longitude)
            });
            const data = await fetchJson(`${ENDPOINTS.REVERSE_GEOCODING}?${params.toString()}`, {
                timeoutMs: 3000
            });
            const addr = data && data.address ? data.address : {};
            const name = addr.city || addr.town || addr.village || addr.hamlet || addr.suburb || addr.county || addr.state_district || addr.state || (data?.display_name ? String(data.display_name).split(',')[0].trim() : '');
            if (name) {
                return {
                    name: String(name).trim(),
                    admin1: addr.state || addr.region || '',
                    country: addr.country || ''
                };
            }
        } catch (_) {
            // Best-effort only; fall back gracefully
        }
        return null;
    }

    async function detectIpLocation() {
        // Primary: geojs.io
        try {
            const data = await fetchJson(ENDPOINTS.IP_GEO_PRIMARY, { timeoutMs: 4500 });
            const lat = Number(data?.latitude);
            const lon = Number(data?.longitude);
            if (Number.isFinite(lat) && Number.isFinite(lon)) {
                let name = String(data.city || '').trim();
                let admin1 = String(data.region || '').trim();
                let country = String(data.country || '').trim();
                if (!name) {
                    const rev = await reverseGeocodeBestEffort(lat, lon);
                    if (rev) {
                        name = rev.name;
                        admin1 = admin1 || rev.admin1;
                        country = country || rev.country;
                    }
                }
                const loc = normalizeLocation({
                    name: name || 'Detected Location',
                    admin1,
                    country,
                    latitude: lat,
                    longitude: lon,
                    timezone: data.timezone || 'auto'
                });
                if (loc) return loc;
            }
        } catch (_) {
            // Try fallback IP provider
        }

        // Fallback: ipwho.is
        try {
            const data = await fetchJson(ENDPOINTS.IP_GEO_FALLBACK, { timeoutMs: 4500 });
            if (data && data.success !== false) {
                const lat = Number(data.latitude);
                const lon = Number(data.longitude);
                if (Number.isFinite(lat) && Number.isFinite(lon)) {
                    let name = String(data.city || '').trim();
                    let admin1 = String(data.region || '').trim();
                    let country = String(data.country || '').trim();
                    if (!name) {
                        const rev = await reverseGeocodeBestEffort(lat, lon);
                        if (rev) {
                            name = rev.name;
                            admin1 = admin1 || rev.admin1;
                            country = country || rev.country;
                        }
                    }
                    const tz = typeof data.timezone === 'object' ? data.timezone?.id : data.timezone;
                    const loc = normalizeLocation({
                        name: name || 'Detected Location',
                        admin1,
                        country,
                        latitude: lat,
                        longitude: lon,
                        timezone: tz || 'auto'
                    });
                    if (loc) return loc;
                }
            }
        } catch (_) {
            // Both IP geolocation providers failed
        }

        return null;
    }

    async function resolveInitialLocation(options = {}) {
        if (!options.force) {
            const existing = getLocation();
            if (existing) return existing;
        }

        if (inFlightInitialLocation && !options.force) {
            return inFlightInitialLocation;
        }

        const runner = (async () => {
            if (options.tryGps) {
                try {
                    const gpsLoc = await detectLocation({ setActive: true });
                    if (gpsLoc) return gpsLoc;
                } catch (_) {
                    // Fall through to IP geolocation
                }
            }

            const ipLoc = await detectIpLocation();
            if (ipLoc) {
                return setLocation(ipLoc, { addToRecent: options.addToRecent !== false });
            }

            if (options.throwOnFailure) {
                throw new IndraWeatherError(
                    'No active location detected. Search for a city or enable GPS.',
                    'LOCATION_REQUIRED'
                );
            }
            return null;
        })();

        inFlightInitialLocation = runner;
        try {
            return await runner;
        } finally {
            if (inFlightInitialLocation === runner) {
                inFlightInitialLocation = null;
            }
        }
    }

    async function discoverNearbyCities(lat, lon, options = {}) {
        const active = getLocation();
        const centerLat = Number(lat ?? active?.latitude);
        const centerLon = Number(lon ?? active?.longitude);
        if (!Number.isFinite(centerLat) || !Number.isFinite(centerLon)) {
            return [];
        }

        const count = Math.min(Math.max(Number(options.count) || 6, 1), 16);
        const excludeName = String(options.excludeName || active?.name || '').trim().toLowerCase();
        const cacheKey = `nearby:${centerLat.toFixed(2)},${centerLon.toFixed(2)}:${count}:${excludeName}`;

        if (!options.forceRefresh) {
            const cached = getCacheEntry(cacheKey, CACHE_TTL.GEOCODING_MS, false);
            if (cached) return cached.data;
        }

        const cosLat = Math.max(Math.cos((centerLat * Math.PI) / 180), 0.25);
        // Sample two radial rings (~90 km and ~200 km) across 8 cardinal/intercardinal bearings
        const samplePoints = [];
        const rings = [0.85, 1.85];
        for (const radiusDeg of rings) {
            for (let idx = 0; idx < 6; idx++) {
                const angle = ((idx * 60) + (radiusDeg > 1 ? 30 : 0)) * (Math.PI / 180);
                const sLat = Math.max(-84, Math.min(84, centerLat + radiusDeg * Math.sin(angle)));
                let sLon = centerLon + (radiusDeg * Math.cos(angle)) / cosLat;
                if (sLon > 180) sLon -= 360;
                if (sLon < -180) sLon += 360;
                samplePoints.push({ lat: roundNum(sLat, 4), lon: roundNum(sLon, 4) });
            }
        }

        const settled = await Promise.allSettled(
            samplePoints.map((pt) => reverseGeocodeBigDataCloud(pt.lat, pt.lon, 4000))
        );

        const discovered = [];
        const seenNames = new Set();
        if (excludeName) seenNames.add(excludeName);

        for (const res of settled) {
            if (res.status !== 'fulfilled' || !res.value) continue;
            const candidate = normalizeLocation({
                name: res.value.name,
                admin1: res.value.admin1,
                country: res.value.country,
                latitude: res.value.latitude,
                longitude: res.value.longitude,
                timezone: 'auto'
            });
            if (!candidate) continue;
            const nameKey = candidate.name.toLowerCase();
            if (seenNames.has(nameKey)) continue;
            if (active && isSameLocation(candidate, active)) continue;
            if (discovered.some((item) => isSameLocation(item, candidate))) continue;
            seenNames.add(nameKey);
            discovered.push({
                ...candidate,
                displayName: formatLocationLabel(candidate)
            });
            if (discovered.length >= count) break;
        }

        if (discovered.length > 0) {
            setCacheEntry(cacheKey, discovered);
        }
        return discovered;
    }

    async function detectLocation(options = {}) {
        if (typeof navigator === 'undefined' || !navigator.geolocation) {
            throw new IndraWeatherError('Geolocation is not supported by this browser', 'GEOLOCATION_UNSUPPORTED');
        }

        const position = await new Promise((resolve, reject) => {
            navigator.geolocation.getCurrentPosition(resolve, (geoErr) => {
                const codeMap = {
                    1: 'PERMISSION_DENIED',
                    2: 'POSITION_UNAVAILABLE',
                    3: 'TIMEOUT'
                };
                reject(new IndraWeatherError(
                    geoErr.message || 'Unable to retrieve your location',
                    codeMap[geoErr.code] || 'GEOLOCATION_ERROR',
                    { cause: geoErr }
                ));
            }, {
                enableHighAccuracy: Boolean(options.enableHighAccuracy),
                timeout: options.timeout || 10000,
                maximumAge: options.maximumAge ?? 300000
            });
        });

        const latitude = roundNum(position.coords.latitude, 4);
        const longitude = roundNum(position.coords.longitude, 4);
        const resolvedName = options.reverseGeocode !== false
            ? await reverseGeocodeBestEffort(latitude, longitude)
            : null;

        const location = normalizeLocation({
            name: resolvedName?.name || 'Current Location',
            admin1: resolvedName?.admin1 || '',
            country: resolvedName?.country || '',
            latitude,
            longitude,
            timezone: 'auto'
        });

        if (options.setActive !== false) {
            setLocation(location);
        }
        return location;
    }

    /* =========================================================================
       Open-Meteo Weather Forecast & Air Quality Fetching
       ========================================================================= */

    function findCurrentHourIndex(hourlyTimes, currentTimeStr) {
        if (!Array.isArray(hourlyTimes) || hourlyTimes.length === 0) return 0;
        if (currentTimeStr) {
            const hourPrefix = String(currentTimeStr).slice(0, 13); // YYYY-MM-DDTHH
            const exactIdx = hourlyTimes.findIndex((t) => String(t).startsWith(hourPrefix));
            if (exactIdx !== -1) return exactIdx;
        }
        const now = Date.now();
        let bestIdx = 0;
        let bestDiff = Infinity;
        for (let i = 0; i < hourlyTimes.length; i++) {
            const ts = Date.parse(hourlyTimes[i]);
            if (!Number.isNaN(ts)) {
                const diff = Math.abs(ts - now);
                if (diff < bestDiff) {
                    bestDiff = diff;
                    bestIdx = i;
                }
            }
        }
        return bestIdx;
    }

    function normalizeForecastPayload(raw, locationHint) {
        const cur = raw.current || {};
        const h = raw.hourly || {};
        const d = raw.daily || {};

        const hourlyTimes = Array.isArray(h.time) ? h.time : [];
        const startIdx = findCurrentHourIndex(hourlyTimes, cur.time);

        // Build 48-hour hourly slice starting at current hour
        const hourly = [];
        const limit = Math.min(startIdx + 48, hourlyTimes.length);
        for (let i = startIdx; i < limit; i++) {
            const isDay = h.is_day ? Boolean(h.is_day[i]) : true;
            const code = h.weather_code ? h.weather_code[i] : 0;
            const visMeters = h.visibility ? h.visibility[i] : null;
            const windDir = h.wind_direction_10m ? h.wind_direction_10m[i] : null;
            hourly.push({
                time: hourlyTimes[i],
                temp: roundNum(h.temperature_2m?.[i], 1),
                feelsLike: roundNum(h.apparent_temperature?.[i], 1),
                humidity: h.relative_humidity_2m?.[i] ?? null,
                dewPoint: roundNum(h.dew_point_2m?.[i], 1),
                precipitationProbability: h.precipitation_probability?.[i] ?? 0,
                precipitation: roundNum(h.precipitation?.[i] ?? 0, 2),
                weatherCode: code,
                condition: mapWmoCode(code, isDay),
                pressure: roundNum(h.surface_pressure?.[i], 1),
                cloudCover: h.cloud_cover?.[i] ?? null,
                visibilityMeters: visMeters,
                visibility: visMeters !== null && visMeters !== undefined ? roundNum(visMeters / 1000, 1) : null,
                windSpeed: roundNum(h.wind_speed_10m?.[i], 1),
                windDirection: windDir,
                windCompass: degreesToCompass(windDir),
                windGusts: roundNum(h.wind_gusts_10m?.[i], 1),
                uvIndex: roundNum(h.uv_index?.[i], 1),
                isDay
            });
        }

        // Build 10-day daily array
        const dailyTimes = Array.isArray(d.time) ? d.time : [];
        const daily = dailyTimes.map((dateStr, i) => {
            const code = d.weather_code?.[i] ?? 0;
            const domDir = d.wind_direction_10m_dominant?.[i] ?? null;
            return {
                date: dateStr,
                tempMax: roundNum(d.temperature_2m_max?.[i], 1),
                tempMin: roundNum(d.temperature_2m_min?.[i], 1),
                feelsLikeMax: roundNum(d.apparent_temperature_max?.[i], 1),
                feelsLikeMin: roundNum(d.apparent_temperature_min?.[i], 1),
                weatherCode: code,
                condition: mapWmoCode(code, true),
                sunrise: d.sunrise?.[i] || null,
                sunset: d.sunset?.[i] || null,
                uvIndexMax: roundNum(d.uv_index_max?.[i], 1),
                precipitationSum: roundNum(d.precipitation_sum?.[i] ?? 0, 1),
                precipitationProbabilityMax: d.precipitation_probability_max?.[i] ?? 0,
                windSpeedMax: roundNum(d.wind_speed_10m_max?.[i], 1),
                windGustsMax: roundNum(d.wind_gusts_10m_max?.[i], 1),
                windDirectionDominant: domDir,
                windCompass: degreesToCompass(domDir)
            };
        });

        const curHourly = hourly[0] || {};
        const todayDaily = daily[0] || {};
        const isDay = cur.is_day !== undefined ? Boolean(cur.is_day) : (curHourly.isDay ?? true);
        const weatherCode = cur.weather_code ?? curHourly.weatherCode ?? 0;
        const windDir = cur.wind_direction_10m ?? curHourly.windDirection ?? 0;
        const visMeters = curHourly.visibilityMeters ?? null;

        const current = {
            time: cur.time || curHourly.time || new Date().toISOString(),
            temp: roundNum(cur.temperature_2m ?? curHourly.temp, 1),
            temperature: roundNum(cur.temperature_2m ?? curHourly.temp, 1),
            feelsLike: roundNum(cur.apparent_temperature ?? curHourly.feelsLike, 1),
            apparentTemperature: roundNum(cur.apparent_temperature ?? curHourly.feelsLike, 1),
            humidity: cur.relative_humidity_2m ?? curHourly.humidity ?? null,
            dewPoint: curHourly.dewPoint ?? null,
            windSpeed: roundNum(cur.wind_speed_10m ?? curHourly.windSpeed, 1),
            windGusts: roundNum(cur.wind_gusts_10m ?? curHourly.windGusts, 1),
            windDirection: windDir,
            windCompass: degreesToCompass(windDir),
            surfacePressure: roundNum(cur.surface_pressure ?? curHourly.pressure, 1),
            pressure: roundNum(cur.surface_pressure ?? cur.pressure_msl ?? curHourly.pressure, 1),
            pressureMsl: roundNum(cur.pressure_msl, 1),
            visibilityMeters: visMeters,
            visibility: visMeters !== null ? roundNum(visMeters / 1000, 1) : null,
            uvIndex: curHourly.uvIndex ?? todayDaily.uvIndexMax ?? 0,
            uv: curHourly.uvIndex ?? todayDaily.uvIndexMax ?? 0,
            uvCategory: getUvCategory(curHourly.uvIndex ?? todayDaily.uvIndexMax ?? 0),
            precipitation: roundNum(cur.precipitation ?? curHourly.precipitation ?? 0, 2),
            precipitationProbability: curHourly.precipitationProbability ?? todayDaily.precipitationProbabilityMax ?? 0,
            rainChance: curHourly.precipitationProbability ?? todayDaily.precipitationProbabilityMax ?? 0,
            cloudCover: cur.cloud_cover ?? curHourly.cloudCover ?? null,
            sunrise: todayDaily.sunrise || null,
            sunset: todayDaily.sunset || null,
            isDay,
            is_day: isDay ? 1 : 0,
            weatherCode,
            weather_code: weatherCode,
            condition: mapWmoCode(weatherCode, isDay)
        };

        const resolvedTimezone = raw.timezone || locationHint?.timezone || 'auto';
        const resolvedLocation = normalizeLocation({
            ...(locationHint || {}),
            latitude: raw.latitude ?? locationHint?.latitude,
            longitude: raw.longitude ?? locationHint?.longitude,
            timezone: resolvedTimezone
        });

        // If location came from GPS without a city name, derive a readable fallback from timezone
        if (resolvedLocation.name === 'Current Location' && resolvedTimezone.includes('/')) {
            const cityPart = resolvedTimezone.split('/').pop().replace(/_/g, ' ');
            if (cityPart) resolvedLocation.name = `${cityPart} Area`;
        }

        return {
            location: resolvedLocation,
            timezone: resolvedTimezone,
            timezoneAbbreviation: raw.timezone_abbreviation || '',
            elevation: raw.elevation ?? null,
            current,
            hourly,
            daily
        };
    }

    async function requireTargetLocation(locationOrCoords) {
        const direct = normalizeLocation(locationOrCoords);
        if (direct) return direct;
        const stored = getLocation();
        if (stored) return stored;
        const resolved = await resolveInitialLocation();
        if (resolved) return resolved;
        throw new IndraWeatherError(
            'No active location set. Search for a city or enable GPS.',
            'LOCATION_REQUIRED'
        );
    }

    async function fetchForecast(locationOrCoords, options = {}) {
        const loc = await requireTargetLocation(locationOrCoords);
        const cacheKey = getCoordCacheKey('forecast', loc.latitude, loc.longitude);

        if (!options.forceRefresh) {
            const cached = getCacheEntry(cacheKey, CACHE_TTL.WEATHER_MS, false);
            if (cached) {
                return {
                    ...cached.data,
                    location: loc.name !== 'Unknown Location' ? { ...cached.data.location, name: loc.name, admin1: loc.admin1, country: loc.country } : cached.data.location,
                    cached: true,
                    isStale: false,
                    fetchedAt: cached.timestamp
                };
            }
        }

        const params = new URLSearchParams({
            latitude: String(loc.latitude),
            longitude: String(loc.longitude),
            timezone: loc.timezone && loc.timezone !== 'auto' ? loc.timezone : 'auto',
            forecast_days: '10',
            temperature_unit: 'celsius',
            wind_speed_unit: 'kmh',
            precipitation_unit: 'mm',
            current: [
                'temperature_2m',
                'relative_humidity_2m',
                'apparent_temperature',
                'is_day',
                'precipitation',
                'weather_code',
                'cloud_cover',
                'pressure_msl',
                'surface_pressure',
                'wind_speed_10m',
                'wind_direction_10m',
                'wind_gusts_10m'
            ].join(','),
            hourly: [
                'temperature_2m',
                'relative_humidity_2m',
                'dew_point_2m',
                'apparent_temperature',
                'precipitation_probability',
                'precipitation',
                'weather_code',
                'surface_pressure',
                'cloud_cover',
                'visibility',
                'wind_speed_10m',
                'wind_direction_10m',
                'wind_gusts_10m',
                'uv_index',
                'is_day'
            ].join(','),
            daily: [
                'weather_code',
                'temperature_2m_max',
                'temperature_2m_min',
                'apparent_temperature_max',
                'apparent_temperature_min',
                'sunrise',
                'sunset',
                'uv_index_max',
                'precipitation_sum',
                'precipitation_probability_max',
                'wind_speed_10m_max',
                'wind_gusts_10m_max',
                'wind_direction_10m_dominant'
            ].join(',')
        });

        try {
            const raw = await fetchJson(`${ENDPOINTS.FORECAST}?${params.toString()}`);
            const normalized = normalizeForecastPayload(raw, loc);
            setCacheEntry(cacheKey, normalized);
            return {
                ...normalized,
                cached: false,
                isStale: false,
                fetchedAt: Date.now()
            };
        } catch (err) {
            if (options.fallbackToStale !== false) {
                const stale = getCacheEntry(cacheKey, CACHE_TTL.WEATHER_MS, true);
                if (stale) {
                    return {
                        ...stale.data,
                        cached: true,
                        isStale: true,
                        offline: err.offline,
                        error: err.message,
                        fetchedAt: stale.timestamp
                    };
                }
            }
            throw err;
        }
    }

    function normalizeAirQualityPayload(raw) {
        const cur = raw.current || {};
        const h = raw.hourly || {};
        const hourlyTimes = Array.isArray(h.time) ? h.time : [];
        const startIdx = findCurrentHourIndex(hourlyTimes, cur.time);

        const hourly = [];
        const limit = Math.min(startIdx + 48, hourlyTimes.length);
        for (let i = startIdx; i < limit; i++) {
            const usAqi = h.us_aqi?.[i] ?? null;
            hourly.push({
                time: hourlyTimes[i],
                usAqi,
                pm25: roundNum(h.pm2_5?.[i], 1),
                pm10: roundNum(h.pm10?.[i], 1),
                o3: roundNum(h.ozone?.[i], 1),
                co: roundNum(h.carbon_monoxide?.[i], 1),
                no2: roundNum(h.nitrogen_dioxide?.[i], 1),
                so2: roundNum(h.sulphur_dioxide?.[i], 1),
                category: getAqiCategory(usAqi)
            });
        }

        const firstH = hourly[0] || {};
        const usAqi = cur.us_aqi ?? firstH.usAqi ?? null;
        const coUg = roundNum(cur.carbon_monoxide ?? firstH.co, 1);

        return {
            time: cur.time || firstH.time || null,
            usAqi,
            aqi: usAqi,
            europeanAqi: cur.european_aqi ?? null,
            category: getAqiCategory(usAqi),
            pm25: roundNum(cur.pm2_5 ?? firstH.pm25, 1),
            pm10: roundNum(cur.pm10 ?? firstH.pm10, 1),
            o3: roundNum(cur.ozone ?? firstH.o3, 1),
            co: coUg, // μg/m³ from Open-Meteo
            coPpm: coUg !== null ? roundNum(coUg / 1145, 2) : null,
            no2: roundNum(cur.nitrogen_dioxide ?? firstH.no2, 1),
            so2: roundNum(cur.sulphur_dioxide ?? firstH.so2, 1),
            uvIndex: roundNum(cur.uv_index, 1),
            hourly
        };
    }

    async function fetchAirQuality(locationOrCoords, options = {}) {
        const loc = await requireTargetLocation(locationOrCoords);
        const cacheKey = getCoordCacheKey('aqi', loc.latitude, loc.longitude);

        if (!options.forceRefresh) {
            const cached = getCacheEntry(cacheKey, CACHE_TTL.AIR_QUALITY_MS, false);
            if (cached) {
                return {
                    ...cached.data,
                    cached: true,
                    isStale: false,
                    fetchedAt: cached.timestamp
                };
            }
        }

        const params = new URLSearchParams({
            latitude: String(loc.latitude),
            longitude: String(loc.longitude),
            timezone: loc.timezone && loc.timezone !== 'auto' ? loc.timezone : 'auto',
            current: [
                'us_aqi',
                'european_aqi',
                'pm10',
                'pm2_5',
                'carbon_monoxide',
                'nitrogen_dioxide',
                'sulphur_dioxide',
                'ozone',
                'uv_index'
            ].join(','),
            hourly: [
                'us_aqi',
                'pm10',
                'pm2_5',
                'carbon_monoxide',
                'nitrogen_dioxide',
                'sulphur_dioxide',
                'ozone'
            ].join(',')
        });

        try {
            const raw = await fetchJson(`${ENDPOINTS.AIR_QUALITY}?${params.toString()}`);
            const normalized = normalizeAirQualityPayload(raw);
            setCacheEntry(cacheKey, normalized);
            return {
                ...normalized,
                cached: false,
                isStale: false,
                fetchedAt: Date.now()
            };
        } catch (err) {
            if (options.fallbackToStale !== false) {
                const stale = getCacheEntry(cacheKey, CACHE_TTL.AIR_QUALITY_MS, true);
                if (stale) {
                    return {
                        ...stale.data,
                        cached: true,
                        isStale: true,
                        offline: err.offline,
                        error: err.message,
                        fetchedAt: stale.timestamp
                    };
                }
            }
            throw err;
        }
    }

    /* =========================================================================
       Weather-Derived Hazard & Disaster Alert Analyzer
       ========================================================================= */

    function analyzeHazards(weatherData) {
        const current = weatherData?.current || {};
        const hourly = Array.isArray(weatherData?.hourly) ? weatherData.hourly : [];
        const daily = Array.isArray(weatherData?.daily) ? weatherData.daily : [];
        const airQuality = weatherData?.airQuality || null;
        const locationName = weatherData?.location?.name || 'Active Location';
        const nowIso = current.time || new Date().toISOString();

        const next24h = hourly.slice(0, 24);
        const precip24h = roundNum(
            next24h.reduce((sum, item) => sum + (Number(item.precipitation) || 0), 0),
            1
        ) ?? 0;
        const maxHourlyPrecip = Math.max(0, ...next24h.map((h) => Number(h.precipitation) || 0));
        const maxPrecipProb24h = Math.max(0, ...next24h.map((h) => Number(h.precipitationProbability) || 0));

        const maxTemp24h = Math.max(
            Number(current.temp ?? -99),
            ...next24h.map((h) => Number(h.temp ?? -99)),
            Number(daily[0]?.tempMax ?? -99)
        );
        const maxFeelsLike24h = Math.max(
            Number(current.feelsLike ?? -99),
            ...next24h.map((h) => Number(h.feelsLike ?? -99)),
            Number(daily[0]?.feelsLikeMax ?? -99)
        );

        const maxWind24h = Math.max(
            Number(current.windSpeed ?? 0),
            ...next24h.map((h) => Number(h.windSpeed ?? 0))
        );
        const maxGust24h = Math.max(
            Number(current.windGusts ?? 0),
            ...next24h.map((h) => Number(h.windGusts ?? 0))
        );
        const minPressure24h = Math.min(
            Number(current.pressure ?? 1013),
            ...next24h.map((h) => Number(h.pressure ?? 1013))
        );

        const hasThunderCurrent = [95, 96, 99].includes(Number(current.weatherCode));
        const hasSevereHail = [96, 99].includes(Number(current.weatherCode)) ||
            next24h.some((h) => [96, 99].includes(Number(h.weatherCode)));
        const hasThunder24h = hasThunderCurrent ||
            next24h.some((h) => [95, 96, 99].includes(Number(h.weatherCode)));

        const aqi = Number(airQuality?.usAqi);
        const pm25 = Number(airQuality?.pm25);

        const makeAlert = ({ id, type, title, severity, level, summary, recommendation, metricValue }) => {
            const badgeMap = {
                critical: 'critical',
                warning: 'warning',
                watch: 'warning',
                advisory: 'advisory',
                normal: 'advisory'
            };
            const colorMap = {
                critical: 'red',
                warning: 'orange',
                watch: 'orange',
                advisory: 'blue',
                normal: 'green'
            };
            return {
                id,
                type,
                title,
                severity,
                level,
                badgeClass: badgeMap[severity] || 'advisory',
                colorClass: colorMap[severity] || 'green',
                summary,
                recommendation,
                metricValue,
                location: locationName,
                timestamp: nowIso,
                isActive: severity !== 'normal'
            };
        };

        // 1. Flood / Heavy Rainfall
        let flood;
        if (precip24h >= 80 || maxHourlyPrecip >= 25) {
            flood = makeAlert({
                id: 'hazard-flood',
                type: 'flood',
                title: 'Flash Flood Warning',
                severity: 'critical',
                level: 'Critical',
                summary: `Extreme rainfall expected (${precip24h} mm over 24h, peak ${roundNum(maxHourlyPrecip, 1)} mm/h).`,
                recommendation: 'Avoid low-lying roads, underpasses, and fast-flowing water.',
                metricValue: `${precip24h} mm / 24h`
            });
        } else if (precip24h >= 35 || maxHourlyPrecip >= 10 || (maxPrecipProb24h >= 85 && precip24h >= 15)) {
            flood = makeAlert({
                id: 'hazard-flood',
                type: 'flood',
                title: 'Heavy Rain & Flood Watch',
                severity: 'warning',
                level: 'Watch',
                summary: `Significant rainfall projected (${precip24h} mm in next 24h, ${maxPrecipProb24h}% peak probability).`,
                recommendation: 'Monitor local drainage and allow extra travel time.',
                metricValue: `${precip24h} mm / 24h`
            });
        } else if (precip24h >= 15) {
            flood = makeAlert({
                id: 'hazard-flood',
                type: 'flood',
                title: 'Rainfall Advisory',
                severity: 'advisory',
                level: 'Advisory',
                summary: `Moderate precipitation totaling ${precip24h} mm expected over 24 hours.`,
                recommendation: 'Carry rain gear and watch for slick roadways.',
                metricValue: `${precip24h} mm / 24h`
            });
        } else {
            flood = makeAlert({
                id: 'hazard-flood',
                type: 'flood',
                title: 'Flood Risk Normal',
                severity: 'normal',
                level: 'Normal',
                summary: `Minimal flood risk (${precip24h} mm projected in 24h).`,
                recommendation: 'No flood precautions required.',
                metricValue: `${precip24h} mm / 24h`
            });
        }

        // 2. Thunderstorm
        let thunderstorm;
        if (hasSevereHail || (hasThunder24h && maxGust24h >= 65)) {
            thunderstorm = makeAlert({
                id: 'hazard-thunderstorm',
                type: 'thunderstorm',
                title: 'Severe Thunderstorm Warning',
                severity: 'critical',
                level: 'Critical',
                summary: `Severe thunderstorm activity with hail or gusts up to ${roundNum(maxGust24h, 0)} km/h.`,
                recommendation: 'Stay indoors away from windows and unplug sensitive electronics.',
                metricValue: `${roundNum(maxGust24h, 0)} km/h gusts`
            });
        } else if (hasThunder24h) {
            thunderstorm = makeAlert({
                id: 'hazard-thunderstorm',
                type: 'thunderstorm',
                title: 'Thunderstorm Watch',
                severity: 'warning',
                level: 'Watch',
                summary: 'Thunderstorms forecast within the next 24 hours.',
                recommendation: 'Avoid open fields, tall trees, and bodies of water during lightning.',
                metricValue: hasThunderCurrent ? 'Active now' : 'Expected in 24h'
            });
        } else {
            thunderstorm = makeAlert({
                id: 'hazard-thunderstorm',
                type: 'thunderstorm',
                title: 'Thunderstorm Risk Normal',
                severity: 'normal',
                level: 'Normal',
                summary: 'No convective storm activity detected in the 24-hour window.',
                recommendation: 'Normal outdoor conditions.',
                metricValue: 'Clear'
            });
        }

        // 3. Heatwave / Extreme Heat
        let heatwave;
        if (maxTemp24h >= 42 || maxFeelsLike24h >= 45) {
            heatwave = makeAlert({
                id: 'hazard-heatwave',
                type: 'heatwave',
                title: 'Extreme Heatwave Warning',
                severity: 'critical',
                level: 'Critical',
                summary: `Dangerous heat expected: peak ${formatTemp(maxTemp24h)} (feels like ${formatTemp(maxFeelsLike24h)}).`,
                recommendation: 'Remain in air-conditioned spaces, hydrate frequently, and avoid midday exertion.',
                metricValue: formatTemp(maxTemp24h)
            });
        } else if (maxTemp24h >= 37 || maxFeelsLike24h >= 40) {
            heatwave = makeAlert({
                id: 'hazard-heatwave',
                type: 'heatwave',
                title: 'Heat Advisory / Watch',
                severity: 'warning',
                level: 'Watch',
                summary: `High heat stress conditions reaching ${formatTemp(maxTemp24h)} (feels like ${formatTemp(maxFeelsLike24h)}).`,
                recommendation: 'Drink plenty of water and limit direct sun exposure from 11 AM to 4 PM.',
                metricValue: formatTemp(maxTemp24h)
            });
        } else if (maxTemp24h >= 34 || Number(current.uvIndex) >= 9) {
            heatwave = makeAlert({
                id: 'hazard-heatwave',
                type: 'heatwave',
                title: 'Warmth & UV Advisory',
                severity: 'advisory',
                level: 'Advisory',
                summary: `Elevated daytime warmth (${formatTemp(maxTemp24h)}) or intense UV radiation.`,
                recommendation: 'Use sunscreen and stay hydrated outdoors.',
                metricValue: formatTemp(maxTemp24h)
            });
        } else {
            heatwave = makeAlert({
                id: 'hazard-heatwave',
                type: 'heatwave',
                title: 'Thermal Risk Normal',
                severity: 'normal',
                level: 'Normal',
                summary: `Temperatures remain within comfortable bounds (peak ${formatTemp(maxTemp24h)}).`,
                recommendation: 'No heat precautions needed.',
                metricValue: formatTemp(maxTemp24h)
            });
        }

        // 4. High Wind / Cyclone
        let cyclone;
        if (maxWind24h >= 75 || maxGust24h >= 95 || (minPressure24h < 985 && maxWind24h >= 55)) {
            cyclone = makeAlert({
                id: 'hazard-cyclone',
                type: 'cyclone',
                title: 'High Wind / Cyclone Warning',
                severity: 'critical',
                level: 'Critical',
                summary: `Damaging winds up to ${formatWind(maxWind24h)} with gusts to ${formatWind(maxGust24h)} (pressure ${Math.round(minPressure24h)} hPa).`,
                recommendation: 'Secure loose outdoor objects, avoid coastal zones, and shelter indoors.',
                metricValue: formatWind(maxGust24h)
            });
        } else if (maxWind24h >= 50 || maxGust24h >= 70) {
            cyclone = makeAlert({
                id: 'hazard-cyclone',
                type: 'cyclone',
                title: 'Strong Wind Watch',
                severity: 'warning',
                level: 'Watch',
                summary: `Strong winds peaking at ${formatWind(maxWind24h)} (gusts ${formatWind(maxGust24h)}).`,
                recommendation: 'Use caution when driving high-profile vehicles and secure patio items.',
                metricValue: formatWind(maxWind24h)
            });
        } else if (maxWind24h >= 35 || maxGust24h >= 50) {
            cyclone = makeAlert({
                id: 'hazard-cyclone',
                type: 'cyclone',
                title: 'Breezy Conditions Advisory',
                severity: 'advisory',
                level: 'Advisory',
                summary: `Gusty breezes up to ${formatWind(maxGust24h)} expected.`,
                recommendation: 'Be mindful of crosswinds on exposed roads.',
                metricValue: formatWind(maxWind24h)
            });
        } else {
            cyclone = makeAlert({
                id: 'hazard-cyclone',
                type: 'cyclone',
                title: 'Wind Risk Normal',
                severity: 'normal',
                level: 'No Threat',
                summary: `Calm to moderate winds (${formatWind(maxWind24h)} max).`,
                recommendation: 'No wind threat expected.',
                metricValue: formatWind(maxWind24h)
            });
        }

        // 5. Poor Air Quality
        let aqiAlert;
        if (Number.isFinite(aqi) && (aqi >= 151 || (Number.isFinite(pm25) && pm25 >= 55.5))) {
            aqiAlert = makeAlert({
                id: 'hazard-aqi',
                type: 'aqi',
                title: 'Unhealthy Air Quality Warning',
                severity: 'critical',
                level: 'Critical',
                summary: `Hazardous particulate levels: US AQI ${Math.round(aqi)} (PM2.5 ${pm25 ?? '--'} µg/m³).`,
                recommendation: 'Keep windows closed, run air purifiers, and wear an N95 mask outdoors.',
                metricValue: `AQI ${Math.round(aqi)}`
            });
        } else if (Number.isFinite(aqi) && (aqi >= 101 || (Number.isFinite(pm25) && pm25 >= 35.5))) {
            aqiAlert = makeAlert({
                id: 'hazard-aqi',
                type: 'aqi',
                title: 'Poor Air Quality Watch',
                severity: 'warning',
                level: 'Watch',
                summary: `Air quality is unhealthy for sensitive groups (US AQI ${Math.round(aqi)}).`,
                recommendation: 'Sensitive groups should limit prolonged outdoor exercise.',
                metricValue: `AQI ${Math.round(aqi)}`
            });
        } else if (Number.isFinite(aqi) && aqi >= 51) {
            aqiAlert = makeAlert({
                id: 'hazard-aqi',
                type: 'aqi',
                title: 'Moderate Air Quality Advisory',
                severity: 'advisory',
                level: 'Advisory',
                summary: `Moderate air quality (US AQI ${Math.round(aqi)}).`,
                recommendation: 'Generally acceptable; sensitive individuals monitor symptoms.',
                metricValue: `AQI ${Math.round(aqi)}`
            });
        } else {
            aqiAlert = makeAlert({
                id: 'hazard-aqi',
                type: 'aqi',
                title: 'Air Quality Good',
                severity: 'normal',
                level: 'Normal',
                summary: Number.isFinite(aqi)
                    ? `Clean air conditions (US AQI ${Math.round(aqi)}).`
                    : 'Air quality status normal or awaiting sensor sync.',
                recommendation: 'Ideal conditions for outdoor activities.',
                metricValue: Number.isFinite(aqi) ? `AQI ${Math.round(aqi)}` : 'N/A'
            });
        }

        const severityOrder = { critical: 0, warning: 1, watch: 2, advisory: 3, normal: 4 };
        const all = [flood, thunderstorm, heatwave, cyclone, aqiAlert].sort(
            (a, b) => (severityOrder[a.severity] ?? 4) - (severityOrder[b.severity] ?? 4)
        );
        const active = all.filter((item) => item.isActive);

        const counts = {
            critical: all.filter((a) => a.severity === 'critical').length,
            warning: all.filter((a) => a.severity === 'warning' || a.severity === 'watch').length,
            advisory: all.filter((a) => a.severity === 'advisory').length,
            activeTotal: active.length
        };

        let overallLevel = 'normal';
        if (counts.critical > 0) overallLevel = 'critical';
        else if (counts.warning > 0) overallLevel = 'warning';
        else if (counts.advisory > 0) overallLevel = 'advisory';

        return {
            alerts: all,
            activeAlerts: active,
            byType: { flood, thunderstorm, heatwave, cyclone, aqi: aqiAlert },
            counts,
            overallLevel
        };
    }

    /* =========================================================================
       Combined Weather Bundle Loader
       ========================================================================= */

    async function fetchAllWeather(locationOrCoords, options = {}) {
        const targetLoc = await requireTargetLocation(locationOrCoords);
        const [forecastRes, aqiRes] = await Promise.allSettled([
            fetchForecast(targetLoc, options),
            fetchAirQuality(targetLoc, options)
        ]);

        if (forecastRes.status === 'rejected' && aqiRes.status === 'rejected') {
            throw forecastRes.reason;
        }

        const forecast = forecastRes.status === 'fulfilled' ? forecastRes.value : null;
        const airQuality = aqiRes.status === 'fulfilled' ? aqiRes.value : null;
        const errors = [];
        if (forecastRes.status === 'rejected') errors.push({ source: 'forecast', message: forecastRes.reason?.message || 'Forecast unavailable' });
        if (aqiRes.status === 'rejected') errors.push({ source: 'airQuality', message: aqiRes.reason?.message || 'Air quality unavailable' });

        const bundle = {
            location: forecast?.location || targetLoc,
            timezone: forecast?.timezone || targetLoc.timezone,
            current: forecast?.current || null,
            hourly: forecast?.hourly || [],
            daily: forecast?.daily || [],
            airQuality,
            alerts: null,
            fetchedAt: forecast?.fetchedAt || airQuality?.fetchedAt || Date.now(),
            cached: Boolean(forecast?.cached),
            isStale: Boolean(forecast?.isStale || airQuality?.isStale),
            offline: Boolean(forecast?.offline || airQuality?.offline),
            errors
        };

        bundle.alerts = analyzeHazards(bundle);
        latestWeatherBundle = bundle;
        emit('weather-updated', bundle);
        if (options.autoBriefing !== false) {
            maybeAutoNotifyBriefing(bundle);
        }
        return bundle;
    }

    function startAutoRefresh(callback, intervalMs = 300000, options = {}) {
        if (typeof callback !== 'function') return () => {};
        const delay = Math.max(Number(intervalMs) || 300000, 15000);
        let stopped = false;

        const invoke = () => {
            if (stopped) return;
            if (options.onlyWhenVisible !== false && typeof document !== 'undefined' && document.visibilityState === 'hidden') {
                return;
            }
            try {
                const res = callback();
                if (res && typeof res.catch === 'function') {
                    res.catch((err) => {
                        console.warn('[IndraWeather] auto-refresh error:', err?.message || err);
                    });
                }
            } catch (err) {
                console.warn('[IndraWeather] auto-refresh error:', err?.message || err);
            }
        };

        if (options.immediate) {
            invoke();
        }

        const timerId = setInterval(invoke, delay);
        const onVisibility = () => {
            if (!stopped && typeof document !== 'undefined' && document.visibilityState === 'visible' && options.refreshOnVisible) {
                invoke();
            }
        };
        if (typeof document !== 'undefined' && options.refreshOnVisible) {
            document.addEventListener('visibilitychange', onVisibility);
        }

        return function stopAutoRefresh() {
            stopped = true;
            clearInterval(timerId);
            if (typeof document !== 'undefined' && options.refreshOnVisible) {
                document.removeEventListener('visibilitychange', onVisibility);
            }
        };
    }

    /* =========================================================================
       4D Atmospheric Volumetric Cloud Sky & Volumetric Weather SVGs
       ========================================================================= */

    let latestWeatherBundle = null;
    let svgUidCounter = 0;

    function getVolumetricWeatherSvg(code, isDay = true) {
        const info = mapWmoCode(code, isDay);
        const type = info.conditionType;
        const dayFlag = Boolean(isDay === undefined || isDay === null ? true : isDay);
        const uid = ++svgUidCounter;

        const sunGrad = `
            <radialGradient id="iwSun${uid}" cx="35%" cy="30%" r="70%">
                <stop offset="0%" stop-color="#fff7cc"/>
                <stop offset="45%" stop-color="#ffd23f"/>
                <stop offset="100%" stop-color="#f97316"/>
            </radialGradient>`;
        const moonGrad = `
            <linearGradient id="iwMoon${uid}" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stop-color="#f8fafc"/>
                <stop offset="55%" stop-color="#cbd5e1"/>
                <stop offset="100%" stop-color="#60a5fa"/>
            </linearGradient>`;
        const cloudGrad = `
            <linearGradient id="iwCloud${uid}" x1="15%" y1="0%" x2="75%" y2="100%">
                <stop offset="0%" stop-color="#ffffff"/>
                <stop offset="55%" stop-color="#e2e8f0"/>
                <stop offset="100%" stop-color="#94a3b8"/>
            </linearGradient>`;
        const stormCloudGrad = `
            <linearGradient id="iwStorm${uid}" x1="15%" y1="0%" x2="75%" y2="100%">
                <stop offset="0%" stop-color="#cbd5e1"/>
                <stop offset="50%" stop-color="#64748b"/>
                <stop offset="100%" stop-color="#334155"/>
            </linearGradient>`;
        const rainGrad = `
            <linearGradient id="iwRain${uid}" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stop-color="#7dd3fc"/>
                <stop offset="100%" stop-color="#0284c7"/>
            </linearGradient>`;
        const shadowFilter = `
            <filter id="iwDrop${uid}" x="-20%" y="-20%" width="140%" height="140%">
                <feDropShadow dx="0" dy="3" stdDeviation="2.5" flood-color="#0f172a" flood-opacity="0.28"/>
            </filter>`;

        const cloudBody = (fillId, yOffset = 0) => `
            <g filter="url(#iwDrop${uid})" transform="translate(0,${yOffset})">
                <path d="M19 45h27a10 10 0 0 0 1.4-19.9A13.5 13.5 0 0 0 21.5 22a11 11 0 0 0-2.5 23Z" fill="url(#${fillId})"/>
                <ellipse cx="29" cy="29" rx="10" ry="7" fill="#ffffff" opacity="0.35"/>
            </g>`;

        if (type === 'clear') {
            if (dayFlag) {
                return `<svg class="indra-wx-svg" viewBox="0 0 64 64" role="img" aria-label="${info.label}">
                    <defs>${sunGrad}${shadowFilter}</defs>
                    <circle cx="32" cy="32" r="22" fill="#fde047" opacity="0.2"/>
                    <circle cx="32" cy="32" r="15" fill="url(#iwSun${uid})" filter="url(#iwDrop${uid})"/>
                    <ellipse cx="27" cy="26" rx="5.5" ry="3.5" fill="#ffffff" opacity="0.4" transform="rotate(-25 27 26)"/>
                </svg>`;
            }
            return `<svg class="indra-wx-svg" viewBox="0 0 64 64" role="img" aria-label="${info.label}">
                <defs>${moonGrad}${shadowFilter}</defs>
                <circle cx="32" cy="32" r="21" fill="#60a5fa" opacity="0.16"/>
                <path d="M39.5 17a15 15 0 1 0 9.5 23.8A12.5 12.5 0 0 1 39.5 17Z" fill="url(#iwMoon${uid})" filter="url(#iwDrop${uid})"/>
                <circle cx="46" cy="20" r="1.8" fill="#e0f2fe" opacity="0.9"/>
                <circle cx="51" cy="27" r="1.2" fill="#bae6fd" opacity="0.75"/>
            </svg>`;
        }

        if (type === 'partly-cloudy') {
            const celestial = dayFlag
                ? `<circle cx="42" cy="23" r="11" fill="url(#iwSun${uid})"/>`
                : `<path d="M44 13a10 10 0 1 0 6.8 15.8A8.4 8.4 0 0 1 44 13Z" fill="url(#iwMoon${uid})"/>`;
            return `<svg class="indra-wx-svg" viewBox="0 0 64 64" role="img" aria-label="${info.label}">
                <defs>${sunGrad}${moonGrad}${cloudGrad}${shadowFilter}</defs>
                ${celestial}
                ${cloudBody(`iwCloud${uid}`, 3)}
            </svg>`;
        }

        if (type === 'thunderstorm') {
            return `<svg class="indra-wx-svg" viewBox="0 0 64 64" role="img" aria-label="${info.label}">
                <defs>${stormCloudGrad}${rainGrad}${shadowFilter}</defs>
                ${cloudBody(`iwStorm${uid}`, -3)}
                <polygon points="34,37 26,48 32,48 29,58 41,45 35,45" fill="#fbbf24" stroke="#fef08a" stroke-width="0.8"/>
                <path d="M21 46l-2 6M44 46l-2 6" stroke="url(#iwRain${uid})" stroke-width="2.6" stroke-linecap="round"/>
            </svg>`;
        }

        if (type === 'rain' || type === 'drizzle' || type === 'freezing-rain') {
            const celestial = dayFlag
                ? `<circle cx="44" cy="20" r="8.5" fill="url(#iwSun${uid})" opacity="0.85"/>`
                : '';
            return `<svg class="indra-wx-svg" viewBox="0 0 64 64" role="img" aria-label="${info.label}">
                <defs>${sunGrad}${cloudGrad}${rainGrad}${shadowFilter}</defs>
                ${celestial}
                ${cloudBody(`iwCloud${uid}`, -2)}
                <path d="M23 46l-2.5 8M33 46l-2.5 10M43 46l-2.5 8" stroke="url(#iwRain${uid})" stroke-width="3" stroke-linecap="round"/>
            </svg>`;
        }

        if (type === 'snow') {
            return `<svg class="indra-wx-svg" viewBox="0 0 64 64" role="img" aria-label="${info.label}">
                <defs>${cloudGrad}${shadowFilter}</defs>
                ${cloudBody(`iwCloud${uid}`, -2)}
                <g fill="#e0f2fe">
                    <circle cx="23" cy="50" r="2.4"/><circle cx="33" cy="54" r="2.6"/><circle cx="43" cy="50" r="2.4"/>
                </g>
            </svg>`;
        }

        if (type === 'fog') {
            return `<svg class="indra-wx-svg" viewBox="0 0 64 64" role="img" aria-label="${info.label}">
                <defs>${cloudGrad}${shadowFilter}</defs>
                ${cloudBody(`iwCloud${uid}`, -4)}
                <g stroke="#cbd5e1" stroke-width="2.6" stroke-linecap="round" opacity="0.85">
                    <line x1="16" y1="47" x2="48" y2="47"/>
                    <line x1="20" y1="53" x2="44" y2="53"/>
                </g>
            </svg>`;
        }

        // Cloudy / overcast
        return `<svg class="indra-wx-svg" viewBox="0 0 64 64" role="img" aria-label="${info.label}">
            <defs>${cloudGrad}${stormCloudGrad}${shadowFilter}</defs>
            <g transform="translate(8,-6) scale(0.75)" opacity="0.72">
                ${cloudBody(`iwStorm${uid}`, 0)}
            </g>
            ${cloudBody(`iwCloud${uid}`, 3)}
        </svg>`;
    }

    const skyState = {
        mounted: false,
        mood: 'day',
        renderer: null,
        rafId: null,
        canvas: null,
        gl: null,
        glProgram: null,
        glBuffer: null,
        glUniforms: null,
        ctx: null,
        fxCanvas: null,
        fxCtx: null,
        width: 0,
        height: 0,
        dpr: 1,
        fxDpr: 1,
        sprites: [],
        spritePaletteKey: '',
        clouds: [],
        stars: [],
        drops: [],
        lightningAlpha: 0,
        lightningX: 0.65,
        lightningY: 0.72,
        nextFlashAt: 0,
        lastTs: 0,
        elapsed: 12.5,
        uniforms: null,
        reducedMotion: false,
        weatherBound: false,
        listenersBound: false
    };

    function resolveSkyMood(weatherData) {
        const cur = weatherData?.current || weatherData || {};
        const code = Number(cur.weatherCode ?? cur.weather_code ?? 0);
        const precip = Number(cur.precipitation ?? 0);
        const cloudCover = Number(cur.cloudCover ?? cur.cloud_cover ?? 0);
        const isDay = cur.isDay !== undefined ? Boolean(cur.isDay) : (cur.is_day !== undefined ? Boolean(cur.is_day) : true);

        if ([95, 96, 99].includes(code)) return 'storm';
        if ([51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82].includes(code) || precip > 0.2) return 'rain';
        if (!isDay) return 'night';
        if (cloudCover >= 65 || [3, 45, 48].includes(code)) return 'cloudy';
        return 'day';
    }

    function isSkyLightTheme() {
        if (typeof document === 'undefined') return false;
        const root = document.documentElement;
        const body = document.body;
        return Boolean(
            (root && (root.getAttribute('data-theme') === 'light' || root.classList.contains('light'))) ||
            (body && (body.getAttribute('data-theme') === 'light' || body.classList.contains('light')))
        );
    }

    function getSkyShaderParams(mood, isLightTheme) {
        if (mood === 'storm') {
            return isLightTheme
                ? {
                    coverage: 0.86,
                    density: 2.15,
                    cirrus: 0.24,
                    sunPos: [0.76, 0.82],
                    sunIntensity: 0.24,
                    windSpeed: 2.05,
                    opacityScale: 0.94,
                    topColor: [0.85, 0.89, 0.95],
                    bottomColor: [0.30, 0.39, 0.52],
                    sunColor: [0.76, 0.84, 0.96],
                    hazeColor: [0.58, 0.67, 0.78]
                }
                : {
                    coverage: 0.86,
                    density: 2.25,
                    cirrus: 0.22,
                    sunPos: [0.76, 0.82],
                    sunIntensity: 0.20,
                    windSpeed: 2.05,
                    opacityScale: 0.95,
                    topColor: [0.52, 0.59, 0.72],
                    bottomColor: [0.05, 0.08, 0.17],
                    sunColor: [0.62, 0.72, 0.96],
                    hazeColor: [0.04, 0.08, 0.16]
                };
        }
        if (mood === 'rain') {
            return isLightTheme
                ? {
                    coverage: 0.78,
                    density: 1.80,
                    cirrus: 0.30,
                    sunPos: [0.78, 0.84],
                    sunIntensity: 0.30,
                    windSpeed: 1.55,
                    opacityScale: 0.92,
                    topColor: [0.93, 0.96, 0.99],
                    bottomColor: [0.42, 0.53, 0.66],
                    sunColor: [0.84, 0.91, 0.98],
                    hazeColor: [0.68, 0.78, 0.89]
                }
                : {
                    coverage: 0.78,
                    density: 1.88,
                    cirrus: 0.28,
                    sunPos: [0.78, 0.84],
                    sunIntensity: 0.28,
                    windSpeed: 1.55,
                    opacityScale: 0.92,
                    topColor: [0.66, 0.75, 0.86],
                    bottomColor: [0.08, 0.16, 0.27],
                    sunColor: [0.64, 0.80, 0.96],
                    hazeColor: [0.07, 0.17, 0.29]
                };
        }
        if (mood === 'cloudy') {
            return isLightTheme
                ? {
                    coverage: 0.69,
                    density: 1.52,
                    cirrus: 0.54,
                    sunPos: [0.80, 0.84],
                    sunIntensity: 0.46,
                    windSpeed: 1.15,
                    opacityScale: 0.92,
                    topColor: [0.99, 0.99, 1.0],
                    bottomColor: [0.56, 0.65, 0.76],
                    sunColor: [0.95, 0.97, 1.0],
                    hazeColor: [0.78, 0.84, 0.92]
                }
                : {
                    coverage: 0.69,
                    density: 1.58,
                    cirrus: 0.52,
                    sunPos: [0.80, 0.84],
                    sunIntensity: 0.44,
                    windSpeed: 1.15,
                    opacityScale: 0.90,
                    topColor: [0.86, 0.90, 0.95],
                    bottomColor: [0.18, 0.27, 0.40],
                    sunColor: [0.84, 0.89, 0.96],
                    hazeColor: [0.11, 0.19, 0.31]
                };
        }
        if (mood === 'night') {
            return isLightTheme
                ? {
                    coverage: 0.38,
                    density: 1.10,
                    cirrus: 0.36,
                    sunPos: [0.82, 0.84],
                    sunIntensity: 0.58,
                    windSpeed: 0.75,
                    opacityScale: 0.88,
                    topColor: [0.95, 0.97, 1.0],
                    bottomColor: [0.52, 0.60, 0.82],
                    sunColor: [0.84, 0.88, 1.0],
                    hazeColor: [0.76, 0.84, 0.94]
                }
                : {
                    coverage: 0.36,
                    density: 1.08,
                    cirrus: 0.34,
                    sunPos: [0.82, 0.84],
                    sunIntensity: 0.56,
                    windSpeed: 0.75,
                    opacityScale: 0.84,
                    topColor: [0.76, 0.84, 0.98],
                    bottomColor: [0.06, 0.11, 0.24],
                    sunColor: [0.78, 0.85, 1.0],
                    hazeColor: [0.04, 0.09, 0.20]
                };
        }
        // Default: day
        return isLightTheme
            ? {
                coverage: 0.45,
                density: 1.24,
                cirrus: 0.50,
                sunPos: [0.82, 0.85],
                sunIntensity: 1.0,
                windSpeed: 1.0,
                opacityScale: 0.95,
                topColor: [1.0, 1.0, 1.0],
                bottomColor: [0.58, 0.72, 0.87],
                sunColor: [1.0, 0.93, 0.72],
                hazeColor: [0.82, 0.91, 0.99]
            }
            : {
                coverage: 0.44,
                density: 1.26,
                cirrus: 0.48,
                sunPos: [0.82, 0.85],
                sunIntensity: 0.95,
                windSpeed: 1.0,
                opacityScale: 0.88,
                topColor: [0.97, 0.98, 1.0],
                bottomColor: [0.16, 0.30, 0.48],
                sunColor: [1.0, 0.92, 0.70],
                hazeColor: [0.07, 0.22, 0.38]
            };
    }

    function cloneShaderParams(p) {
        return {
            coverage: p.coverage,
            density: p.density,
            cirrus: p.cirrus,
            sunPos: [p.sunPos[0], p.sunPos[1]],
            sunIntensity: p.sunIntensity,
            windSpeed: p.windSpeed,
            opacityScale: p.opacityScale,
            topColor: [p.topColor[0], p.topColor[1], p.topColor[2]],
            bottomColor: [p.bottomColor[0], p.bottomColor[1], p.bottomColor[2]],
            sunColor: [p.sunColor[0], p.sunColor[1], p.sunColor[2]],
            hazeColor: [p.hazeColor[0], p.hazeColor[1], p.hazeColor[2]]
        };
    }

    function lerpScalar(a, b, k) {
        return a + (b - a) * k;
    }

    function lerpVec3(cur, tgt, k) {
        cur[0] = lerpScalar(cur[0], tgt[0], k);
        cur[1] = lerpScalar(cur[1], tgt[1], k);
        cur[2] = lerpScalar(cur[2], tgt[2], k);
    }

    function stepSkyUniforms(target, dt, snap) {
        if (!skyState.uniforms || snap) {
            skyState.uniforms = cloneShaderParams(target);
            return skyState.uniforms;
        }
        const k = 1 - Math.exp(-Math.max(dt, 0.001) * 2.6);
        const u = skyState.uniforms;
        u.coverage = lerpScalar(u.coverage, target.coverage, k);
        u.density = lerpScalar(u.density, target.density, k);
        u.cirrus = lerpScalar(u.cirrus, target.cirrus, k);
        u.sunPos[0] = lerpScalar(u.sunPos[0], target.sunPos[0], k);
        u.sunPos[1] = lerpScalar(u.sunPos[1], target.sunPos[1], k);
        u.sunIntensity = lerpScalar(u.sunIntensity, target.sunIntensity, k);
        u.windSpeed = lerpScalar(u.windSpeed, target.windSpeed, k);
        u.opacityScale = lerpScalar(u.opacityScale, target.opacityScale, k);
        lerpVec3(u.topColor, target.topColor, k);
        lerpVec3(u.bottomColor, target.bottomColor, k);
        lerpVec3(u.sunColor, target.sunColor, k);
        lerpVec3(u.hazeColor, target.hazeColor, k);
        return u;
    }

    const SKY_VERTEX_SHADER = `
        attribute vec2 a_pos;
        void main() {
            gl_Position = vec4(a_pos, 0.0, 1.0);
        }
    `;

    const SKY_FRAGMENT_SHADER = `
        #ifdef GL_FRAGMENT_PRECISION_HIGH
        precision highp float;
        #else
        precision mediump float;
        #endif

        uniform vec2 u_resolution;
        uniform float u_time;
        uniform float u_coverage;
        uniform float u_density;
        uniform float u_cirrus;
        uniform vec2 u_sunPos;
        uniform float u_sunIntensity;
        uniform float u_windSpeed;
        uniform float u_opacityScale;
        uniform float u_flash;
        uniform vec2 u_flashPos;
        uniform vec3 u_topColor;
        uniform vec3 u_bottomColor;
        uniform vec3 u_sunColor;
        uniform vec3 u_hazeColor;

        const mat2 ROT2 = mat2(0.80, -0.60, 0.60, 0.80);

        float hash13(vec3 p3) {
            p3 = fract(p3 * 0.1031);
            p3 += dot(p3, p3.zyx + 31.32);
            return fract((p3.x + p3.y) * p3.z);
        }

        float noise3(vec3 x) {
            vec3 i = floor(x);
            vec3 f = fract(x);
            vec3 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);

            float n000 = hash13(i + vec3(0.0, 0.0, 0.0));
            float n100 = hash13(i + vec3(1.0, 0.0, 0.0));
            float n010 = hash13(i + vec3(0.0, 1.0, 0.0));
            float n110 = hash13(i + vec3(1.0, 1.0, 0.0));
            float n001 = hash13(i + vec3(0.0, 0.0, 1.0));
            float n101 = hash13(i + vec3(1.0, 0.0, 1.0));
            float n011 = hash13(i + vec3(0.0, 1.0, 1.0));
            float n111 = hash13(i + vec3(1.0, 1.0, 1.0));

            float nx00 = mix(n000, n100, u.x);
            float nx10 = mix(n010, n110, u.x);
            float nx01 = mix(n001, n101, u.x);
            float nx11 = mix(n011, n111, u.x);

            float nxy0 = mix(nx00, nx10, u.y);
            float nxy1 = mix(nx01, nx11, u.y);
            return mix(nxy0, nxy1, u.z);
        }

        float fbm5(vec3 p) {
            float v = 0.0;
            float a = 0.5;
            for (int i = 0; i < 5; i++) {
                v += a * noise3(p);
                p.xy = ROT2 * p.xy * 2.02;
                p.z = p.z * 2.01 + 13.7;
                a *= 0.5;
            }
            return v;
        }

        float billowFbm6(vec3 p) {
            float v = 0.0;
            float a = 0.5;
            float w = 1.0;
            for (int i = 0; i < 6; i++) {
                float n = noise3(p);
                float billow = 1.0 - abs(n * 2.0 - 1.0);
                float oct = mix(n, billow * billow, 0.48);
                v += a * oct * w;
                w = clamp(oct * 1.42, 0.35, 1.0);
                p.xy = ROT2 * p.xy * 2.04;
                p.z = p.z * 2.03 + 17.1;
                a *= 0.5;
            }
            return v;
        }

        float cumulusDensity(vec2 p, float t) {
            vec3 p3 = vec3(p * 0.42, t * 0.022);
            vec2 warp = vec2(
                fbm5(p3),
                fbm5(p3 + vec3(5.2, 1.3, 3.7))
            );
            float macro = fbm5(vec3((p + warp * 0.68) * 0.27, t * 0.012));
            float detail = billowFbm6(vec3((p + warp * 0.94) * 0.62, t * 0.026));
            float raw = mix(macro, detail, 0.56);
            float threshold = mix(0.68, 0.24, clamp(u_coverage, 0.0, 1.0));
            float dens = smoothstep(threshold, threshold + 0.30, raw);
            dens *= smoothstep(0.18, 0.78, detail + 0.16);
            return clamp(dens, 0.0, 1.0);
        }

        void main() {
            vec2 res = max(u_resolution, vec2(1.0));
            vec2 uv = gl_FragCoord.xy / res;
            float aspect = res.x / res.y;
            float t = u_time;

            float elev = max(uv.y - 0.04, 0.02);

            // Layer 1: High altitude wispy cirrus (perspective sky plane)
            float zCirrus = 1.38 / (elev + 0.22);
            vec2 pCirrus = vec2((uv.x - 0.5) * aspect * zCirrus, zCirrus * 0.72);
            pCirrus += vec2(t * 0.028 * u_windSpeed, t * 0.008 * u_windSpeed);
            vec2 qCirrus = vec2(
                fbm5(vec3(pCirrus * 0.38, t * 0.014)),
                fbm5(vec3(pCirrus * 0.38 + vec2(4.3, 1.9), t * 0.014 + 2.1))
            );
            float cirrusField = fbm5(vec3((pCirrus + qCirrus * 0.85) * vec2(0.54, 1.28), t * 0.018));
            float cirrusMask = smoothstep(0.50, 0.83, cirrusField) * u_cirrus;

            // Layer 2: Sculpted mid/lower cumulus banks (perspective sky plane)
            float zCumulus = 0.94 / (elev + 0.17);
            vec2 pCum = vec2((uv.x - 0.5) * aspect * zCumulus, zCumulus * 0.78);
            pCum += vec2(t * 0.018 * u_windSpeed, t * 0.005 * u_windSpeed);

            float dCum = cumulusDensity(pCum, t);

            // Directional sun/moon lighting + self-shadowing
            vec2 sunVec = u_sunPos - uv;
            float sunDist = length(vec2(sunVec.x * aspect, sunVec.y));
            vec2 sunDir2 = normalize(sunVec + vec2(0.0001));
            vec2 lightStep = vec2(sunDir2.x * 0.22, -sunDir2.y * 0.14 + 0.08);
            float dShadow1 = cumulusDensity(pCum + lightStep * 0.60, t);
            float dShadow2 = cumulusDensity(pCum + lightStep * 1.35, t);

            // Beer-Lambert optical depth & powder silver-lining
            float opticalDepth = dCum * u_density * 2.15;
            float transmittance = exp(-opticalDepth);
            float cumAlpha = 1.0 - transmittance;

            float shadowDepth = (dShadow1 * 0.60 + dShadow2 * 0.40) * u_density * 2.20;
            float beer = exp(-shadowDepth * 1.45);
            float powder = 1.0 - exp(-opticalDepth * 2.10);
            float directLight = clamp(beer * mix(0.65, 1.35, powder), 0.0, 1.25);

            // Henyey-Greenstein forward scattering phase
            float cosTheta = clamp(1.0 - sunDist * 1.15, -1.0, 1.0);
            float g = 0.66;
            float hg = (1.0 - g * g) / (4.0 * 3.14159265 * pow(max(1.0 + g * g - 2.0 * g * cosTheta, 0.05), 1.5));
            float silverLining = clamp(hg * 0.52, 0.0, 1.40) * (1.0 - cumAlpha * 0.55) * u_sunIntensity;

            float topFactor = clamp(directLight * 0.78 + 0.18 * (1.0 - dCum), 0.0, 1.0);
            vec3 cumCol = mix(u_bottomColor, u_topColor, topFactor);
            cumCol += u_sunColor * silverLining * (0.45 + 0.55 * directLight);

            // Storm internal lightning illumination
            if (u_flash > 0.002) {
                float fDist = length(vec2((uv.x - u_flashPos.x) * aspect, uv.y - u_flashPos.y));
                float flashGlow = exp(-fDist * 3.2) * u_flash * (0.35 + 0.95 * dCum);
                cumCol += vec3(0.78, 0.90, 1.0) * flashGlow * 1.35;
            }

            // Celestial Mie halo (softly occluded by thick cumulus)
            float sunGlow = (exp(-sunDist * 4.5) * 0.40 + exp(-sunDist * 14.0) * 0.55) * u_sunIntensity * (1.0 - cumAlpha * 0.78);
            float cirrusAlpha = cirrusMask * (0.46 + 0.24 * u_sunIntensity) * (1.0 - cumAlpha * 0.85);
            vec3 cirrusCol = mix(u_topColor, u_sunColor, 0.24 * u_sunIntensity + 0.32 * silverLining);

            // Horizon aerial perspective fade so clouds tuck cleanly behind bottom house skyline
            float horizonFade = smoothstep(0.03, 0.27, uv.y);
            float aerialMix = (1.0 - smoothstep(0.08, 0.42, uv.y)) * 0.58;
            cumCol = mix(cumCol, u_hazeColor, aerialMix);
            cirrusCol = mix(cirrusCol, u_hazeColor, aerialMix * 0.70);

            float gA = clamp(sunGlow * smoothstep(0.05, 0.30, uv.y), 0.0, 0.65);
            float cA = clamp(cirrusAlpha * horizonFade * u_opacityScale, 0.0, 0.84);
            float mA = clamp(cumAlpha * horizonFade * u_opacityScale, 0.0, 0.96);

            vec3 accumRgb = u_sunColor * gA;
            float accumA = gA;

            accumRgb = cirrusCol * cA + accumRgb * (1.0 - cA);
            accumA = cA + accumA * (1.0 - cA);

            accumRgb = cumCol * mA + accumRgb * (1.0 - mA);
            accumA = mA + accumA * (1.0 - mA);

            gl_FragColor = vec4(clamp(accumRgb, 0.0, 1.0), clamp(accumA, 0.0, 1.0));
        }
    `;

    function compileWebGLShader(gl, type, source) {
        const shader = gl.createShader(type);
        if (!shader) return null;
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
            gl.deleteShader(shader);
            return null;
        }
        return shader;
    }

    function initWebGLSky(canvas) {
        if (!canvas || typeof canvas.getContext !== 'function') return null;
        const attrs = {
            alpha: true,
            antialias: false,
            depth: false,
            stencil: false,
            premultipliedAlpha: true,
            powerPreference: 'high-performance'
        };

        let rendererName = 'webgl2';
        let gl = canvas.getContext('webgl2', attrs);
        if (!gl) {
            rendererName = 'webgl';
            gl = canvas.getContext('webgl', attrs) || canvas.getContext('experimental-webgl', attrs);
        }
        if (!gl) return null;

        const vs = compileWebGLShader(gl, gl.VERTEX_SHADER, SKY_VERTEX_SHADER);
        const fs = compileWebGLShader(gl, gl.FRAGMENT_SHADER, SKY_FRAGMENT_SHADER);
        if (!vs || !fs) {
            if (vs) gl.deleteShader(vs);
            if (fs) gl.deleteShader(fs);
            return null;
        }

        const program = gl.createProgram();
        if (!program) {
            gl.deleteShader(vs);
            gl.deleteShader(fs);
            return null;
        }
        gl.attachShader(program, vs);
        gl.attachShader(program, fs);
        gl.linkProgram(program);
        gl.deleteShader(vs);
        gl.deleteShader(fs);

        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
            gl.deleteProgram(program);
            return null;
        }

        const buffer = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);

        const posLoc = gl.getAttribLocation(program, 'a_pos');
        if (posLoc >= 0) {
            gl.enableVertexAttribArray(posLoc);
            gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);
        }

        const uniforms = {
            u_resolution: gl.getUniformLocation(program, 'u_resolution'),
            u_time: gl.getUniformLocation(program, 'u_time'),
            u_coverage: gl.getUniformLocation(program, 'u_coverage'),
            u_density: gl.getUniformLocation(program, 'u_density'),
            u_cirrus: gl.getUniformLocation(program, 'u_cirrus'),
            u_sunPos: gl.getUniformLocation(program, 'u_sunPos'),
            u_sunIntensity: gl.getUniformLocation(program, 'u_sunIntensity'),
            u_windSpeed: gl.getUniformLocation(program, 'u_windSpeed'),
            u_opacityScale: gl.getUniformLocation(program, 'u_opacityScale'),
            u_flash: gl.getUniformLocation(program, 'u_flash'),
            u_flashPos: gl.getUniformLocation(program, 'u_flashPos'),
            u_topColor: gl.getUniformLocation(program, 'u_topColor'),
            u_bottomColor: gl.getUniformLocation(program, 'u_bottomColor'),
            u_sunColor: gl.getUniformLocation(program, 'u_sunColor'),
            u_hazeColor: gl.getUniformLocation(program, 'u_hazeColor')
        };

        return { rendererName, gl, program, buffer, uniforms };
    }

    // --- Procedural fBm Canvas2D Sprite Fallback (zero arc() cloud puffs) ---
    function hash2D(ix, iy, seed) {
        let h = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
        h = (h ^ (h >>> 13)) | 0;
        h = Math.imul(h, 1274126177);
        return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
    }

    function valueNoise2D(x, y, seed) {
        const ix = Math.floor(x);
        const iy = Math.floor(y);
        const fx = x - ix;
        const fy = y - iy;
        const ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
        const uy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);

        const n00 = hash2D(ix, iy, seed);
        const n10 = hash2D(ix + 1, iy, seed);
        const n01 = hash2D(ix, iy + 1, seed);
        const n11 = hash2D(ix + 1, iy + 1, seed);

        const nx0 = n00 + (n10 - n00) * ux;
        const nx1 = n01 + (n11 - n01) * ux;
        return nx0 + (nx1 - nx0) * uy;
    }

    function fbm2D(x, y, seed, octaves = 5) {
        let sum = 0;
        let amp = 0.5;
        let px = x;
        let py = y;
        for (let i = 0; i < octaves; i++) {
            sum += amp * valueNoise2D(px, py, seed + i * 31);
            const rx = px * 0.80 - py * 0.60;
            const ry = px * 0.60 + py * 0.80;
            px = rx * 2.03 + 11.3;
            py = ry * 2.03 + 7.1;
            amp *= 0.5;
        }
        return sum;
    }

    function sampleSpriteCloudDensity(nx, ny, variant, seed) {
        const qx = fbm2D(nx * 2.4 + 1.2, ny * 2.4 + 0.7, seed + 17, 3) - 0.5;
        const qy = fbm2D(nx * 2.4 + 5.8, ny * 2.4 + 3.4, seed + 53, 3) - 0.5;
        const wx = nx + qx * 0.24;
        const wy = ny + qy * 0.20;

        let envelope;
        if (variant === 3) {
            // High wispy cirrus sheet
            const dx = (wx - 0.5) / 0.44;
            const dy = (wy - 0.5) / 0.28;
            envelope = Math.max(0, 1 - (dx * dx + dy * dy));
            const streak = fbm2D(wx * 3.6, wy * 8.2, seed + 97, 5);
            const raw = envelope * 0.72 + streak * 0.48 - 0.34;
            return Math.max(0, Math.min(1, raw * 1.65));
        }

        // Sculpted cumulus bank envelope: broader flat base around ny~0.64, towering billows above
        const peakShift = variant === 0 ? -0.05 : (variant === 1 ? 0.06 : 0.0);
        const dx = (wx - (0.5 + peakShift)) / 0.41;
        const vertScale = wy < 0.62 ? 0.42 : 0.24;
        const dy = (wy - 0.60) / vertScale;
        const radial = dx * dx + dy * dy;
        envelope = Math.max(0, 1 - radial);

        const baseFbm = fbm2D(wx * 3.8, wy * 4.2, seed, 5);
        const billowRaw = valueNoise2D(wx * 7.6 + qx, wy * 7.6 + qy, seed + 131);
        const billow = 1 - Math.abs(billowRaw * 2 - 1);
        const detail = baseFbm * 0.68 + billow * billow * 0.32;

        const density = (envelope * 0.78 + detail * 0.52) - 0.40;
        return Math.max(0, Math.min(1, density * 1.9));
    }

    function buildProceduralCloudSprites() {
        if (skyState.sprites.length === 4) return skyState.sprites;
        const specs = [
            { width: 288, height: 160, variant: 0, seed: 101 },
            { width: 288, height: 160, variant: 1, seed: 263 },
            { width: 288, height: 160, variant: 2, seed: 419 },
            { width: 320, height: 128, variant: 3, seed: 607 }
        ];

        skyState.sprites = specs.map((spec) => {
            const total = spec.width * spec.height;
            const alphaField = new Uint8Array(total);
            const lightField = new Uint8Array(total);

            for (let py = 0; py < spec.height; py++) {
                const ny = py / (spec.height - 1);
                // Smooth edge fade to guarantee zero rectangular sprite clipping
                const edgeY = Math.min(1, Math.min(ny, 1 - ny) * 8.0);
                for (let px = 0; px < spec.width; px++) {
                    const nx = px / (spec.width - 1);
                    const edgeX = Math.min(1, Math.min(nx, 1 - nx) * 8.0);
                    const edgeFade = edgeX * edgeY;

                    const d = sampleSpriteCloudDensity(nx, ny, spec.variant, spec.seed) * edgeFade;
                    const idx = py * spec.width + px;
                    if (d <= 0.004) {
                        alphaField[idx] = 0;
                        lightField[idx] = 128;
                        continue;
                    }

                    // Directional top-right light scattering & Beer-Lambert optical depth
                    const dSun = sampleSpriteCloudDensity(nx + 0.032, ny - 0.055, spec.variant, spec.seed);
                    const shadow = Math.exp(-Math.max(dSun - d * 0.25, 0) * 2.5);
                    const powder = 1 - Math.exp(-d * 2.6);
                    const topBias = Math.max(0, 1 - ny * 1.05);
                    const light = Math.max(0, Math.min(1, shadow * 0.62 * (0.65 + 0.35 * powder) + topBias * 0.38));

                    const alpha = 1 - Math.exp(-d * 2.35);
                    alphaField[idx] = Math.round(Math.max(0, Math.min(1, alpha)) * 255);
                    lightField[idx] = Math.round(light * 255);
                }
            }

            let offCanvas = null;
            let offCtx = null;
            let imgData = null;
            if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
                offCanvas = document.createElement('canvas');
                offCanvas.width = spec.width;
                offCanvas.height = spec.height;
                offCtx = offCanvas.getContext ? offCanvas.getContext('2d') : null;
                if (offCtx && typeof offCtx.createImageData === 'function') {
                    imgData = offCtx.createImageData(spec.width, spec.height);
                }
            }

            return {
                width: spec.width,
                height: spec.height,
                variant: spec.variant,
                alphaField,
                lightField,
                canvas: offCanvas,
                ctx: offCtx,
                imgData
            };
        });

        skyState.spritePaletteKey = '';
        return skyState.sprites;
    }

    function recolorCloudSprites(mood, isLightTheme, params) {
        const key = `${mood}:${isLightTheme ? 'light' : 'dark'}`;
        if (skyState.spritePaletteKey === key) return;
        skyState.spritePaletteKey = key;

        const sprites = buildProceduralCloudSprites();
        const top = params.topColor;
        const bot = params.bottomColor;
        const sun = params.sunColor;
        const densityBoost = Math.max(0.75, Math.min(1.25, params.density * 0.72));

        for (const sp of sprites) {
            if (!sp.imgData || !sp.ctx) continue;
            const data = sp.imgData.data;
            const len = sp.alphaField.length;
            const isCirrus = sp.variant === 3;
            const layerMult = isCirrus ? Math.max(0.25, params.cirrus * 1.35) : densityBoost;

            for (let i = 0; i < len; i++) {
                const aRaw = sp.alphaField[i];
                if (aRaw === 0) {
                    const o = i * 4;
                    data[o] = 0;
                    data[o + 1] = 0;
                    data[o + 2] = 0;
                    data[o + 3] = 0;
                    continue;
                }
                const l = sp.lightField[i] / 255;
                const silver = Math.pow(l, 2.4) * 0.25 * params.sunIntensity;
                const r = Math.min(255, Math.round((bot[0] + (top[0] - bot[0]) * l + sun[0] * silver) * 255));
                const g = Math.min(255, Math.round((bot[1] + (top[1] - bot[1]) * l + sun[1] * silver) * 255));
                const b = Math.min(255, Math.round((bot[2] + (top[2] - bot[2]) * l + sun[2] * silver) * 255));
                const a = Math.min(255, Math.round(aRaw * layerMult * params.opacityScale));

                const o = i * 4;
                data[o] = r;
                data[o + 1] = g;
                data[o + 2] = b;
                data[o + 3] = a;
            }
            if (typeof sp.ctx.putImageData === 'function') {
                sp.ctx.putImageData(sp.imgData, 0, 0);
            }
        }
    }

    function initSkyParticles(width, height) {
        const w = Math.max(width || 1280, 320);
        const h = Math.max(height || 720, 400);
        const responsive = w < 640 ? 0.65 : (w < 1024 ? 0.85 : 1);

        const cloudCount = 15;
        skyState.clouds = Array.from({ length: cloudCount }, (_, idx) => {
            const z = 0.18 + (idx / Math.max(cloudCount - 1, 1)) * 0.82;
            const band = z < 0.45 ? 'far' : (z < 0.74 ? 'mid' : 'near');
            // Include high cirrus sheet sprites in far/mid bands, sculpted cumulus in mid/near
            const spriteIndex = band === 'far' && idx % 2 === 0 ? 3 : (idx % 3);
            const scale = responsive * (0.72 + z * 1.15);
            const drawW = (spriteIndex === 3 ? 420 : 340) * scale;
            const drawH = (spriteIndex === 3 ? 135 : 185) * scale;
            const yMin = band === 'far' ? 0.04 : (band === 'mid' ? 0.14 : 0.25);
            const ySpan = band === 'far' ? 0.24 : (band === 'mid' ? 0.28 : 0.30);

            return {
                x: ((idx * 247) % (w + drawW)) - drawW * 0.5,
                y: (yMin + (((idx * 0.37) % 1) * ySpan)) * h,
                z,
                band,
                spriteIndex,
                drawW,
                drawH,
                speed: (5.5 + z * 18.0) * (spriteIndex === 3 ? 1.28 : 1),
                phase: idx * 0.9,
                opacity: spriteIndex === 3 ? (0.45 + z * 0.35) : (0.58 + z * 0.38)
            };
        }).sort((a, b) => a.z - b.z);

        skyState.stars = Array.from({ length: 76 }, (_, i) => ({
            x: ((i * 197.3) % 1) * w,
            y: ((i * 71.7) % 0.64) * h,
            size: i % 7 === 0 ? 2.1 : (i % 3 === 0 ? 1.5 : 1.0),
            bright: i % 9 === 0,
            phase: i * 0.63
        }));

        skyState.drops = Array.from({ length: 115 }, (_, i) => {
            const depth = 0.42 + (i % 5) * 0.16;
            return {
                x: ((i * 97.1) % w),
                y: ((i * 53.3) % h),
                len: (12 + (i % 4) * 6) * depth,
                speed: (410 + (i % 5) * 90) * (0.75 + depth * 0.35),
                alpha: (0.14 + (i % 3) * 0.08) * depth,
                width: 0.85 + depth * 0.55
            };
        });
    }

    function updateSkyMood(weatherData) {
        const mood = typeof weatherData === 'string' ? weatherData : resolveSkyMood(weatherData);
        skyState.mood = mood;
        if (typeof document !== 'undefined') {
            const backdrop = document.getElementById('indraSkyBackdrop');
            if (backdrop) {
                ['day', 'night', 'cloudy', 'rain', 'storm'].forEach((m) => {
                    backdrop.classList.toggle(`indra-sky--${m}`, m === mood);
                });
            }
        }
        if (skyState.mounted) {
            drawSkyFrame(typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now(), skyState.reducedMotion);
        }
        return mood;
    }

    function drawCanvas2DFallback(ctx, w, h, t, dt, isStatic, mood, isLightTheme, params) {
        ctx.clearRect(0, 0, w, h);

        // Celestial sun / moon radial atmospheric glow
        if (mood === 'day' || mood === 'cloudy' || mood === 'night') {
            const cx = w * params.sunPos[0];
            const cy = h * (1 - params.sunPos[1]);
            const rad = Math.min(w, h) * (mood === 'night' ? 0.30 : 0.38);
            const g = ctx.createRadialGradient(cx, cy, 8, cx, cy, rad);
            const sc = params.sunColor;
            const r = Math.round(sc[0] * 255);
            const gr = Math.round(sc[1] * 255);
            const b = Math.round(sc[2] * 255);
            const a0 = (0.36 * params.sunIntensity).toFixed(3);
            const a1 = (0.12 * params.sunIntensity).toFixed(3);
            g.addColorStop(0, `rgba(${r}, ${gr}, ${b}, ${a0})`);
            g.addColorStop(0.45, `rgba(${r}, ${gr}, ${b}, ${a1})`);
            g.addColorStop(1, 'rgba(0, 0, 0, 0)');
            ctx.fillStyle = g;
            ctx.fillRect(0, 0, w, h);
        }

        recolorCloudSprites(mood, isLightTheme, params);
        const sprites = skyState.sprites;
        const covBoost = Math.max(0.55, Math.min(1.15, 0.45 + params.coverage * 0.72));

        for (const c of skyState.clouds) {
            if (!isStatic) {
                c.x += c.speed * params.windSpeed * dt;
                if (c.x > w + 40) {
                    c.x = -c.drawW - 40;
                }
            }
            const sp = sprites[c.spriteIndex];
            if (!sp || !sp.canvas) continue;
            const floatY = Math.sin(t * 0.35 + c.phase) * (5 * c.z);
            ctx.save();
            ctx.globalAlpha = Math.min(1, c.opacity * covBoost);
            ctx.drawImage(sp.canvas, c.x, c.y + floatY, c.drawW, c.drawH);
            ctx.restore();
        }
    }

    function drawWeatherFxOverlay(fxCtx, w, h, t, dt, isStatic, mood, isLightTheme, params) {
        if (!fxCtx || !w || !h) return;
        fxCtx.clearRect(0, 0, w, h);

        // Twinkling stars (night) using crisp pixel glints (no arc() puffs)
        if (mood === 'night') {
            for (const s of skyState.stars) {
                const twinkle = 0.25 + 0.68 * (0.5 + 0.5 * Math.sin(t * 1.45 + s.phase));
                const alpha = isLightTheme ? twinkle * 0.34 : twinkle;
                fxCtx.fillStyle = isLightTheme
                    ? `rgba(99, 102, 241, ${alpha.toFixed(2)})`
                    : `rgba(226, 232, 240, ${alpha.toFixed(2)})`;
                const half = s.size * 0.5;
                fxCtx.fillRect(s.x - half, s.y - half, s.size, s.size);
                if (s.bright && !isLightTheme) {
                    fxCtx.fillStyle = `rgba(224, 242, 254, ${(alpha * 0.55).toFixed(2)})`;
                    fxCtx.fillRect(s.x - s.size * 1.6, s.y - 0.45, s.size * 3.2, 0.9);
                    fxCtx.fillRect(s.x - 0.45, s.y - s.size * 1.6, 0.9, s.size * 3.2);
                }
            }
        }

        // Subtle atmospheric horizon haze blending clouds into bottom house skyline
        const hz = params.hazeColor;
        const hr = Math.round(hz[0] * 255);
        const hg = Math.round(hz[1] * 255);
        const hb = Math.round(hz[2] * 255);
        const mistTop = h * 0.64;
        const mistGrad = fxCtx.createLinearGradient(0, mistTop, 0, h);
        mistGrad.addColorStop(0, 'rgba(0, 0, 0, 0)');
        mistGrad.addColorStop(0.58, `rgba(${hr}, ${hg}, ${hb}, ${isLightTheme ? '0.24' : '0.32'})`);
        mistGrad.addColorStop(1, `rgba(${hr}, ${hg}, ${hb}, ${isLightTheme ? '0.46' : '0.58'})`);
        fxCtx.fillStyle = mistGrad;
        fxCtx.fillRect(0, mistTop, w, h - mistTop);

        // Crisp diagonal rain streaks (rain & storm)
        if (mood === 'rain' || mood === 'storm') {
            const speedMult = mood === 'storm' ? 1.38 : 1.0;
            const slant = mood === 'storm' ? 0.25 : 0.18;
            fxCtx.lineCap = 'round';
            for (const d of skyState.drops) {
                if (!isStatic) {
                    d.y += d.speed * speedMult * dt;
                    d.x -= d.speed * speedMult * slant * dt;
                    if (d.y > h) {
                        d.y = -20;
                        d.x = (d.x + w) % w;
                    }
                    if (d.x < 0) d.x += w;
                }
                fxCtx.strokeStyle = isLightTheme
                    ? `rgba(37, 99, 235, ${d.alpha.toFixed(2)})`
                    : `rgba(147, 197, 253, ${d.alpha.toFixed(2)})`;
                fxCtx.lineWidth = d.width;
                fxCtx.beginPath();
                fxCtx.moveTo(d.x, d.y);
                fxCtx.lineTo(d.x - d.len * slant, d.y + d.len);
                fxCtx.stroke();
            }

            if (mood === 'storm' && skyState.lightningAlpha > 0.005) {
                const lx = w * skyState.lightningX;
                const ly = h * (1 - skyState.lightningY);
                const lg = fxCtx.createRadialGradient(lx, ly, 10, lx, ly, Math.max(w, h) * 0.68);
                lg.addColorStop(0, `rgba(224, 242, 254, ${(skyState.lightningAlpha * 0.95).toFixed(3)})`);
                lg.addColorStop(0.45, `rgba(186, 230, 253, ${(skyState.lightningAlpha * 0.36).toFixed(3)})`);
                lg.addColorStop(1, 'rgba(0, 0, 0, 0)');
                fxCtx.fillStyle = lg;
                fxCtx.fillRect(0, 0, w, h);
            }
        }
    }

    function drawSkyFrame(nowMs, isStatic = false) {
        const w = skyState.width;
        const h = skyState.height;
        if (!w || !h) return;

        const dt = skyState.lastTs ? Math.min(Math.max((nowMs - skyState.lastTs) / 1000, 0), 0.1) : 0.016;
        skyState.lastTs = nowMs;
        if (!isStatic) {
            skyState.elapsed += dt;
        }
        const t = skyState.elapsed;
        const mood = skyState.mood;
        const isLightTheme = isSkyLightTheme();

        // Update storm lightning timer before both WebGL shader and 2D FX overlay render
        if (mood === 'storm' && !isStatic) {
            if (nowMs > skyState.nextFlashAt) {
                skyState.lightningAlpha = 0.28;
                skyState.lightningX = 0.22 + Math.random() * 0.56;
                skyState.lightningY = 0.62 + Math.random() * 0.22;
                skyState.nextFlashAt = nowMs + 4200 + Math.random() * 5500;
            }
            if (skyState.lightningAlpha > 0.004) {
                skyState.lightningAlpha *= Math.pow(0.86, dt * 60);
            } else {
                skyState.lightningAlpha = 0;
            }
        } else if (mood !== 'storm') {
            skyState.lightningAlpha = 0;
        }

        const targetParams = getSkyShaderParams(mood, isLightTheme);
        const u = stepSkyUniforms(targetParams, dt, isStatic || !skyState.uniforms);

        if (skyState.gl && skyState.glProgram && skyState.glUniforms) {
            const gl = skyState.gl;
            const loc = skyState.glUniforms;
            gl.viewport(0, 0, skyState.canvas.width, skyState.canvas.height);
            gl.clearColor(0, 0, 0, 0);
            gl.clear(gl.COLOR_BUFFER_BIT);
            gl.useProgram(skyState.glProgram);

            if (loc.u_resolution) gl.uniform2f(loc.u_resolution, skyState.canvas.width, skyState.canvas.height);
            if (loc.u_time) gl.uniform1f(loc.u_time, t);
            if (loc.u_coverage) gl.uniform1f(loc.u_coverage, u.coverage);
            if (loc.u_density) gl.uniform1f(loc.u_density, u.density);
            if (loc.u_cirrus) gl.uniform1f(loc.u_cirrus, u.cirrus);
            if (loc.u_sunPos) gl.uniform2f(loc.u_sunPos, u.sunPos[0], u.sunPos[1]);
            if (loc.u_sunIntensity) gl.uniform1f(loc.u_sunIntensity, u.sunIntensity);
            if (loc.u_windSpeed) gl.uniform1f(loc.u_windSpeed, u.windSpeed);
            if (loc.u_opacityScale) gl.uniform1f(loc.u_opacityScale, u.opacityScale);
            if (loc.u_flash) gl.uniform1f(loc.u_flash, mood === 'storm' ? skyState.lightningAlpha * 2.4 : 0.0);
            if (loc.u_flashPos) gl.uniform2f(loc.u_flashPos, skyState.lightningX, skyState.lightningY);
            if (loc.u_topColor) gl.uniform3f(loc.u_topColor, u.topColor[0], u.topColor[1], u.topColor[2]);
            if (loc.u_bottomColor) gl.uniform3f(loc.u_bottomColor, u.bottomColor[0], u.bottomColor[1], u.bottomColor[2]);
            if (loc.u_sunColor) gl.uniform3f(loc.u_sunColor, u.sunColor[0], u.sunColor[1], u.sunColor[2]);
            if (loc.u_hazeColor) gl.uniform3f(loc.u_hazeColor, u.hazeColor[0], u.hazeColor[1], u.hazeColor[2]);

            gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        } else if (skyState.ctx) {
            drawCanvas2DFallback(skyState.ctx, w, h, t, dt, isStatic, mood, isLightTheme, u);
        }

        if (skyState.fxCtx) {
            drawWeatherFxOverlay(skyState.fxCtx, w, h, t, dt, isStatic, mood, isLightTheme, u);
        }
    }

    function buildHorizonSceneMarkup() {
        return `
            <div class="indra-horizon-scene" aria-hidden="true">
                <div class="indra-horizon-mist"></div>
                <svg class="indra-horizon-svg" viewBox="0 0 1440 240" preserveAspectRatio="xMidYMax slice" focusable="false">
                    <defs>
                        <linearGradient id="indraSkylineMistGrad" x1="0%" y1="0%" x2="0%" y2="100%">
                            <stop offset="0%" stop-color="#38bdf8" stop-opacity="0" />
                            <stop offset="55%" stop-color="#1e3a5f" stop-opacity="0.28" />
                            <stop offset="100%" stop-color="#0b172a" stop-opacity="0.72" />
                        </linearGradient>
                        <linearGradient id="indraHillFarGrad" x1="0%" y1="0%" x2="0%" y2="100%">
                            <stop offset="0%" stop-color="#1d3557" stop-opacity="0.72" />
                            <stop offset="100%" stop-color="#0d1b2e" stop-opacity="0.92" />
                        </linearGradient>
                        <linearGradient id="indraHillMidGrad" x1="0%" y1="0%" x2="0%" y2="100%">
                            <stop offset="0%" stop-color="#142742" stop-opacity="0.88" />
                            <stop offset="100%" stop-color="#091322" stop-opacity="0.98" />
                        </linearGradient>
                        <linearGradient id="indraHillNearGrad" x1="0%" y1="0%" x2="0%" y2="100%">
                            <stop offset="0%" stop-color="#0e1b30" />
                            <stop offset="100%" stop-color="#050b16" />
                        </linearGradient>
                        <radialGradient id="indraHouseAuraGrad" cx="50%" cy="54%" r="50%">
                            <stop offset="0%" stop-color="#fbbf24" stop-opacity="0.48" />
                            <stop offset="48%" stop-color="#f59e0b" stop-opacity="0.18" />
                            <stop offset="100%" stop-color="#f59e0b" stop-opacity="0" />
                        </radialGradient>
                        <radialGradient id="indraGroundGlowGrad" cx="50%" cy="35%" r="55%">
                            <stop offset="0%" stop-color="#fcd34d" stop-opacity="0.52" />
                            <stop offset="55%" stop-color="#f59e0b" stop-opacity="0.16" />
                            <stop offset="100%" stop-color="#f59e0b" stop-opacity="0" />
                        </radialGradient>
                        <linearGradient id="indraWindowAmberGrad" x1="0%" y1="0%" x2="0%" y2="100%">
                            <stop offset="0%" stop-color="#fef08a" />
                            <stop offset="45%" stop-color="#fbbf24" />
                            <stop offset="100%" stop-color="#ea580c" />
                        </linearGradient>
                        <linearGradient id="indraRoofGrad" x1="0%" y1="0%" x2="0%" y2="100%">
                            <stop offset="0%" stop-color="#27364f" />
                            <stop offset="100%" stop-color="#111a2b" />
                        </linearGradient>
                        <linearGradient id="indraSmokeGrad" x1="0%" y1="100%" x2="0%" y2="0%">
                            <stop offset="0%" stop-color="#e2e8f0" stop-opacity="0.5" />
                            <stop offset="100%" stop-color="#cbd5e1" stop-opacity="0" />
                        </linearGradient>
                    </defs>

                    <!-- Atmospheric horizon mist wash behind hills -->
                    <rect class="indra-horizon-mist-band" x="0" y="74" width="1440" height="166" fill="url(#indraSkylineMistGrad)" />

                    <!-- Distant rolling hills -->
                    <path class="indra-horizon-hills indra-horizon-hills--far"
                          d="M0,176 C140,144 260,136 410,156 C560,176 660,138 820,144 C975,150 1110,126 1265,144 C1355,154 1405,162 1440,166 L1440,240 L0,240 Z"
                          fill="url(#indraHillFarGrad)" />

                    <!-- Distant town & skyline silhouettes -->
                    <g class="indra-horizon-city" fill="#101f36" opacity="0.88">
                        <!-- Left distant village roofs & spires -->
                        <polygon points="118,176 118,154 134,142 150,154 150,176" />
                        <rect x="158" y="158" width="24" height="18" rx="1" />
                        <polygon points="188,176 188,150 202,138 216,150 216,176" />
                        <rect x="224" y="162" width="18" height="14" rx="1" />
                        <rect x="250" y="152" width="14" height="24" rx="1" />
                        <polygon points="270,176 270,156 286,144 302,156 302,176" />
                        <!-- Right distant town skyline -->
                        <rect x="1104" y="156" width="22" height="22" rx="1" />
                        <polygon points="1132,178 1132,150 1148,136 1164,150 1164,178" />
                        <rect x="1172" y="148" width="16" height="30" rx="1" />
                        <polygon points="1194,178 1194,158 1212,146 1230,158 1230,178" />
                        <rect x="1238" y="154" width="26" height="24" rx="1" />
                        <polygon points="1272,178 1272,152 1286,140 1300,152 1300,178" />
                        <!-- Tiny warm distant town windows -->
                        <g class="indra-house-glow" fill="#fbbf24" opacity="0.82">
                            <rect x="131" y="158" width="4" height="5" rx="0.6" />
                            <rect x="166" y="164" width="4" height="4" rx="0.6" />
                            <rect x="199" y="155" width="4" height="5" rx="0.6" />
                            <rect x="255" y="158" width="4" height="5" rx="0.6" />
                            <rect x="283" y="161" width="4" height="5" rx="0.6" />
                            <rect x="1112" y="163" width="4" height="5" rx="0.6" />
                            <rect x="1145" y="155" width="4" height="5" rx="0.6" />
                            <rect x="1178" y="156" width="4" height="5" rx="0.6" />
                            <rect x="1209" y="162" width="4" height="5" rx="0.6" />
                            <rect x="1248" y="161" width="4" height="5" rx="0.6" />
                        </g>
                    </g>

                    <!-- Mid-ground rolling hills -->
                    <path class="indra-horizon-hills indra-horizon-hills--mid"
                          d="M0,192 C160,168 310,164 470,180 C610,194 745,172 900,176 C1060,180 1230,158 1440,180 L1440,240 L0,240 Z"
                          fill="url(#indraHillMidGrad)" />

                    <!-- Layered dark-toned trees & bushes (left cluster) -->
                    <g class="indra-horizon-trees indra-horizon-trees--left" fill="#091526">
                        <path d="M44,210 L62,150 L80,210 Z" />
                        <path d="M68,212 L90,136 L112,212 Z" fill="#0c1c33" />
                        <path d="M98,214 L116,158 L134,214 Z" />
                        <circle cx="32" cy="196" r="24" />
                        <circle cx="152" cy="198" r="20" fill="#0d1e36" />
                        <circle cx="338" cy="198" r="22" fill="#0c1c33" />
                        <path d="M352,212 L372,146 L392,212 Z" fill="#091526" />
                        <path d="M380,214 L402,138 L424,214 Z" fill="#0d1f38" />
                        <circle cx="438" cy="202" r="19" fill="#0a1628" />
                        <path d="M510,212 L526,160 L542,212 Z" fill="#0d1d34" />
                        <circle cx="554" cy="202" r="17" fill="#091526" />
                    </g>

                    <!-- Layered dark-toned trees & bushes (right cluster) -->
                    <g class="indra-horizon-trees indra-horizon-trees--right" fill="#091526">
                        <circle cx="888" cy="202" r="18" fill="#0b1a2f" />
                        <path d="M900,214 L918,154 L936,214 Z" fill="#0d1f38" />
                        <path d="M998,212 L1020,142 L1042,212 Z" fill="#0a172b" />
                        <path d="M1030,214 L1048,156 L1066,214 Z" fill="#0d1e36" />
                        <circle cx="1076" cy="200" r="22" fill="#091526" />
                        <path d="M1316,212 L1338,140 L1360,212 Z" fill="#0c1c33" />
                        <path d="M1348,212 L1368,152 L1388,212 Z" fill="#091526" />
                        <circle cx="1408" cy="196" r="26" />
                    </g>

                    <!-- Ambient warm glow halo behind the cozy cottage -->
                    <ellipse class="indra-house-glow indra-house-aura" cx="720" cy="176" rx="145" ry="74" fill="url(#indraHouseAuraGrad)" />

                    <!-- Animated chimney smoke wisps -->
                    <g class="indra-smoke-group">
                        <path class="indra-smoke-wisp indra-smoke-wisp--1"
                              d="M754,118 C751,106 761,96 757,84 C753,72 764,62 760,50"
                              fill="none" stroke="url(#indraSmokeGrad)" stroke-width="5" stroke-linecap="round" />
                        <path class="indra-smoke-wisp indra-smoke-wisp--2"
                              d="M757,116 C763,104 753,92 762,78 C768,68 758,56 765,44"
                              fill="none" stroke="url(#indraSmokeGrad)" stroke-width="4" stroke-linecap="round" />
                        <ellipse class="indra-smoke-wisp indra-smoke-wisp--3"
                                 cx="756" cy="96" rx="7" ry="4.5" fill="#e2e8f0" opacity="0.28" />
                    </g>

                    <!-- Cozy cottage / illuminated storefront near bottom center -->
                    <g class="indra-house-group">
                        <!-- Chimney -->
                        <rect x="747" y="118" width="14" height="30" rx="1.5" fill="#18253a" stroke="#2c3e5e" stroke-width="0.8" />
                        <rect x="745" y="116" width="18" height="4" rx="1" fill="#2a3b57" />

                        <!-- Main cottage structure -->
                        <rect x="664" y="152" width="112" height="58" rx="2" fill="#132036" stroke="#223554" stroke-width="1" />
                        <!-- Cozy side porch / wing -->
                        <rect x="634" y="168" width="32" height="42" rx="1.5" fill="#0f1b2e" stroke="#20324f" stroke-width="1" />
                        <polygon points="628,170 650,152 666,164 666,170" fill="url(#indraRoofGrad)" stroke="#334a6e" stroke-width="0.9" />

                        <!-- Pitched main roof & eaves -->
                        <polygon points="654,155 720,114 786,155" fill="url(#indraRoofGrad)" stroke="#3b5278" stroke-width="1.2" stroke-linejoin="round" />
                        <polygon points="670,154 720,122 770,154" fill="#1a2942" opacity="0.85" />

                        <!-- Warm attic circular gable window -->
                        <circle class="indra-house-glow" cx="720" cy="139" r="6.5" fill="url(#indraWindowAmberGrad)" stroke="#263854" stroke-width="1.4" />
                        <line x1="720" y1="133" x2="720" y2="145" stroke="#451a03" stroke-width="0.9" opacity="0.7" />
                        <line x1="714" y1="139" x2="726" y2="139" stroke="#451a03" stroke-width="0.9" opacity="0.7" />

                        <!-- Left large storefront / living room glowing window + interior silhouette -->
                        <rect class="indra-house-glow" x="676" y="166" width="32" height="24" rx="2" fill="url(#indraWindowAmberGrad)" stroke="#293d5c" stroke-width="1.6" />
                        <!-- Interior pendant lamp & warm table silhouette -->
                        <line x1="692" y1="167" x2="692" y2="174" stroke="#78350f" stroke-width="1" />
                        <polygon points="687,174 697,174 695,178 689,178" fill="#92400e" />
                        <path d="M681,189 L685,182 L689,189 M698,189 L698,183 L703,183 L703,189" fill="#7c2d12" opacity="0.65" />
                        <!-- Window mullions & flower sill -->
                        <line x1="692" y1="166" x2="692" y2="190" stroke="#1e293b" stroke-width="1.2" />
                        <line x1="676" y1="178" x2="708" y2="178" stroke="#1e293b" stroke-width="1.1" />
                        <rect x="674" y="190" width="36" height="3.5" rx="1" fill="#2c3e5a" />

                        <!-- Right cozy window + interior plant silhouette -->
                        <rect class="indra-house-glow" x="744" y="166" width="22" height="22" rx="2" fill="url(#indraWindowAmberGrad)" stroke="#293d5c" stroke-width="1.6" />
                        <path d="M752,187 C752,181 756,178 758,187" fill="#78350f" opacity="0.6" />
                        <line x1="755" y1="166" x2="755" y2="188" stroke="#1e293b" stroke-width="1.1" />
                        <line x1="744" y1="177" x2="766" y2="177" stroke="#1e293b" stroke-width="1.1" />
                        <rect x="742" y="188" width="26" height="3" rx="1" fill="#2c3e5a" />

                        <!-- Side porch cozy window -->
                        <rect class="indra-house-glow" x="642" y="177" width="15" height="16" rx="1.5" fill="url(#indraWindowAmberGrad)" stroke="#293d5c" stroke-width="1.4" />
                        <line x1="649.5" y1="177" x2="649.5" y2="193" stroke="#1e293b" stroke-width="1" />

                        <!-- Framed front doorway & porch awning -->
                        <rect x="716" y="167" width="18" height="43" rx="1.5" fill="#3b2114" stroke="#2b3f5e" stroke-width="1.4" />
                        <rect class="indra-house-glow" x="720" y="172" width="10" height="12" rx="1" fill="url(#indraWindowAmberGrad)" />
                        <circle cx="731" cy="190" r="1.3" fill="#fcd34d" />
                        <!-- Porch canopy & warm hanging lantern -->
                        <polygon points="711,167 725,159 739,167" fill="#23344f" stroke="#3b5278" stroke-width="0.9" />
                        <circle class="indra-house-glow" cx="725" cy="168.5" r="2.6" fill="#fef08a" />
                    </g>

                    <!-- Foreground ground bank & warm light reflection on porch path -->
                    <path class="indra-horizon-ground"
                          d="M0,210 C190,196 360,204 540,206 C650,207 790,207 910,204 C1100,199 1280,194 1440,208 L1440,240 L0,240 Z"
                          fill="url(#indraHillNearGrad)" />
                    <ellipse class="indra-house-glow indra-ground-reflection" cx="722" cy="214" rx="68" ry="12" fill="url(#indraGroundGlowGrad)" />
                    <!-- Yard shrubs flanking cottage -->
                    <g class="indra-horizon-trees indra-horizon-trees--yard" fill="#071120">
                        <circle cx="624" cy="208" r="12" />
                        <circle cx="636" cy="212" r="9" fill="#0b1a2f" />
                        <circle cx="786" cy="209" r="11" />
                        <circle cx="798" cy="213" r="8.5" fill="#0b1a2f" />
                    </g>
                </svg>
            </div>
        `;
    }

    function mountAtmosphericSky(options = {}) {
        if (typeof document === 'undefined' || !document.body) return null;

        let backdrop = document.getElementById('indraSkyBackdrop');
        if (!backdrop) {
            backdrop = document.createElement('div');
            backdrop.id = 'indraSkyBackdrop';
            backdrop.className = 'indra-sky-backdrop indra-sky--day';
            backdrop.setAttribute('aria-hidden', 'true');
            backdrop.innerHTML = `
                <div class="indra-sky-glow"></div>
                <canvas id="indraCloudCanvas" class="indra-cloud-canvas" aria-hidden="true"></canvas>
                <canvas id="indraWeatherFxCanvas" class="indra-weather-fx-canvas" aria-hidden="true"></canvas>
                ${buildHorizonSceneMarkup()}
            `;
            document.body.prepend(backdrop);
        } else {
            if (!backdrop.querySelector('.indra-horizon-scene')) {
                backdrop.insertAdjacentHTML('beforeend', buildHorizonSceneMarkup());
            }
            const horizonEl = backdrop.querySelector('.indra-horizon-scene');
            let existingCloudCanvas = document.getElementById('indraCloudCanvas');
            if (!existingCloudCanvas) {
                existingCloudCanvas = document.createElement('canvas');
                existingCloudCanvas.id = 'indraCloudCanvas';
                existingCloudCanvas.className = 'indra-cloud-canvas';
                existingCloudCanvas.setAttribute('aria-hidden', 'true');
                if (horizonEl) {
                    backdrop.insertBefore(existingCloudCanvas, horizonEl);
                } else {
                    backdrop.appendChild(existingCloudCanvas);
                }
            }
            if (!document.getElementById('indraWeatherFxCanvas')) {
                const fxEl = document.createElement('canvas');
                fxEl.id = 'indraWeatherFxCanvas';
                fxEl.className = 'indra-weather-fx-canvas';
                fxEl.setAttribute('aria-hidden', 'true');
                if (horizonEl) {
                    backdrop.insertBefore(fxEl, horizonEl);
                } else {
                    backdrop.appendChild(fxEl);
                }
            }
        }

        document.body.classList.add('indra-has-sky');

        if (options.mood) {
            updateSkyMood(options.mood);
        } else if (latestWeatherBundle) {
            updateSkyMood(latestWeatherBundle);
        } else {
            // Apply initial mood from current cached forecast if available for active location
            const active = getLocation();
            if (active) {
                const cached = getCacheEntry(getCoordCacheKey('forecast', active.latitude, active.longitude), CACHE_TTL.WEATHER_MS, true);
                if (cached?.data) updateSkyMood(cached.data);
            }
        }

        let canvas = document.getElementById('indraCloudCanvas');
        const fxCanvas = document.getElementById('indraWeatherFxCanvas');

        if (canvas && !skyState.mounted) {
            skyState.mounted = true;

            const glSetup = initWebGLSky(canvas);
            if (glSetup) {
                skyState.renderer = glSetup.rendererName;
                skyState.gl = glSetup.gl;
                skyState.glProgram = glSetup.program;
                skyState.glBuffer = glSetup.buffer;
                skyState.glUniforms = glSetup.uniforms;
                skyState.ctx = null;
            } else {
                // Ensure fresh canvas element if WebGL partially claimed the original canvas
                if (canvas.parentNode && typeof document.createElement === 'function') {
                    const freshCanvas = document.createElement('canvas');
                    freshCanvas.id = 'indraCloudCanvas';
                    freshCanvas.className = 'indra-cloud-canvas';
                    freshCanvas.setAttribute('aria-hidden', 'true');
                    canvas.parentNode.replaceChild(freshCanvas, canvas);
                    canvas = freshCanvas;
                }
                skyState.renderer = 'canvas2d';
                skyState.gl = null;
                skyState.glProgram = null;
                skyState.glUniforms = null;
                skyState.ctx = canvas.getContext ? canvas.getContext('2d') : null;
                buildProceduralCloudSprites();
            }

            skyState.canvas = canvas;
            skyState.fxCanvas = fxCanvas || null;
            skyState.fxCtx = fxCanvas && fxCanvas.getContext ? fxCanvas.getContext('2d') : null;

            if (canvas.setAttribute) {
                canvas.setAttribute('data-sky-renderer', skyState.renderer);
            }
            if (backdrop.setAttribute) {
                backdrop.setAttribute('data-sky-renderer', skyState.renderer);
            }

            const getNow = () => (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now());

            const resizeCanvas = () => {
                if (!skyState.canvas || typeof window === 'undefined') return;
                const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
                const cloudDpr = skyState.gl ? Math.min(dpr, 1.25) : dpr;
                const w = window.innerWidth || 1280;
                const h = window.innerHeight || 720;
                skyState.width = w;
                skyState.height = h;
                skyState.dpr = cloudDpr;
                skyState.fxDpr = dpr;

                skyState.canvas.width = Math.max(1, Math.floor(w * cloudDpr));
                skyState.canvas.height = Math.max(1, Math.floor(h * cloudDpr));
                if (skyState.ctx && typeof skyState.ctx.setTransform === 'function') {
                    skyState.ctx.setTransform(cloudDpr, 0, 0, cloudDpr, 0, 0);
                }

                if (skyState.fxCanvas) {
                    skyState.fxCanvas.width = Math.max(1, Math.floor(w * dpr));
                    skyState.fxCanvas.height = Math.max(1, Math.floor(h * dpr));
                    if (skyState.fxCtx && typeof skyState.fxCtx.setTransform === 'function') {
                        skyState.fxCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
                    }
                }

                initSkyParticles(w, h);
                drawSkyFrame(getNow(), true);
            };

            const motionQuery = typeof window !== 'undefined' && window.matchMedia
                ? window.matchMedia('(prefers-reduced-motion: reduce)')
                : null;
            skyState.reducedMotion = Boolean(motionQuery && motionQuery.matches);

            const stopLoop = () => {
                if (skyState.rafId !== null && typeof window !== 'undefined' && typeof window.cancelAnimationFrame === 'function') {
                    window.cancelAnimationFrame(skyState.rafId);
                }
                skyState.rafId = null;
            };

            const startLoop = () => {
                if (skyState.reducedMotion) return;
                if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
                if (skyState.rafId !== null) return;
                if (typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function') return;

                skyState.lastTs = 0;
                const tick = (ts) => {
                    skyState.rafId = null;
                    if (skyState.reducedMotion || (typeof document !== 'undefined' && document.visibilityState === 'hidden')) {
                        return;
                    }
                    drawSkyFrame(ts, false);
                    skyState.rafId = window.requestAnimationFrame(tick);
                };
                skyState.rafId = window.requestAnimationFrame(tick);
            };

            resizeCanvas();

            if (!skyState.listenersBound && typeof window !== 'undefined') {
                skyState.listenersBound = true;
                window.addEventListener('resize', resizeCanvas);

                if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
                    document.addEventListener('visibilitychange', () => {
                        if (document.visibilityState === 'hidden') {
                            stopLoop();
                        } else {
                            skyState.lastTs = 0;
                            drawSkyFrame(getNow(), true);
                            startLoop();
                        }
                    });
                }

                if (motionQuery) {
                    const onMotionChange = (evt) => {
                        skyState.reducedMotion = Boolean(evt.matches);
                        if (skyState.reducedMotion) {
                            stopLoop();
                            drawSkyFrame(getNow(), true);
                        } else {
                            startLoop();
                        }
                    };
                    if (typeof motionQuery.addEventListener === 'function') {
                        motionQuery.addEventListener('change', onMotionChange);
                    } else if (typeof motionQuery.addListener === 'function') {
                        motionQuery.addListener(onMotionChange);
                    }
                }

                if (skyState.canvas && typeof skyState.canvas.addEventListener === 'function') {
                    skyState.canvas.addEventListener('webglcontextlost', (e) => {
                        if (e && typeof e.preventDefault === 'function') e.preventDefault();
                        stopLoop();
                    });
                    skyState.canvas.addEventListener('webglcontextrestored', () => {
                        const restored = initWebGLSky(skyState.canvas);
                        if (restored) {
                            skyState.gl = restored.gl;
                            skyState.glProgram = restored.program;
                            skyState.glBuffer = restored.buffer;
                            skyState.glUniforms = restored.uniforms;
                            skyState.renderer = restored.rendererName;
                        }
                        resizeCanvas();
                        startLoop();
                    });
                }
            }

            startLoop();
        }

        if (!skyState.weatherBound) {
            skyState.weatherBound = true;
            on('weather-updated', (bundle) => {
                updateSkyMood(bundle);
            });
            on('settings-change', () => {
                drawSkyFrame(typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now(), true);
            });
        }

        return backdrop;
    }

    /* =========================================================================
       INDRA Smart Weather Notification Engine
       ========================================================================= */

    const BRIEFING_SESSION_KEY = 'indra_briefing_shown_state';

    function buildWeatherBriefing(bundle) {
        const data = bundle || latestWeatherBundle;
        if (!data || !data.current) return null;

        const city = data.location?.name || 'your area';
        const cur = data.current;
        const hourly = Array.isArray(data.hourly) ? data.hourly : [];
        const alerts = data.alerts || analyzeHazards(data);
        const activeAlerts = Array.isArray(alerts?.activeAlerts) ? alerts.activeAlerts : [];

        const next6h = hourly.slice(0, 6);
        let peakRainHour = null;
        let maxRainProb = Number(cur.precipitationProbability ?? 0);
        for (const h of next6h) {
            const p = Number(h.precipitationProbability ?? 0);
            const pr = Number(h.precipitation ?? 0);
            if (p >= maxRainProb || (pr > 0 && !peakRainHour)) {
                maxRainProb = Math.max(maxRainProb, p);
                peakRainHour = h;
            }
        }
        const isRainingNow = [51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82].includes(Number(cur.weatherCode)) || Number(cur.precipitation ?? 0) > 0.1;
        const rainLikely = isRainingNow || maxRainProb >= 45;

        const criticalHazard = activeAlerts.find((a) => a.severity === 'critical' && ['thunderstorm', 'flood', 'cyclone', 'heatwave'].includes(a.type));
        const warningHazard = activeAlerts.find((a) => (a.severity === 'warning' || a.severity === 'watch') && ['thunderstorm', 'flood', 'cyclone', 'heatwave'].includes(a.type));
        const aqiVal = Number(data.airQuality?.usAqi);
        const advisoryHazard = activeAlerts.find((a) => a.type === 'aqi' && Number.isFinite(aqiVal) && aqiVal >= 101)
            || activeAlerts.find((a) => a.severity === 'advisory');

        if (criticalHazard) {
            return {
                key: `${city}:critical:${criticalHazard.type}`,
                severity: 'critical',
                city,
                title: 'INDRA • Severe Weather Briefing',
                ctaHref: 'alerts.html',
                ctaLabel: 'View Alerts',
                message: `Hi, I am INDRA, your Weather Intelligence. ${criticalHazard.title} detected in ${city} — please move to a safe indoor area and avoid exposed routes.`
            };
        }

        if (rainLikely) {
            const timeLabel = peakRainHour?.time ? formatHour(peakRainHour.time) : 'shortly';
            const probDisplay = Math.max(Math.round(maxRainProb), isRainingNow ? 80 : 45);
            return {
                key: `${city}:rain:${Math.floor(probDisplay / 15)}`,
                severity: 'rain',
                city,
                title: 'INDRA • Precipitation Briefing',
                ctaHref: 'forecast.html',
                ctaLabel: 'View Forecast',
                message: `Hi, I am INDRA, your Weather Intelligence. There is a ${probDisplay}% possibility of rain in ${city} around ${timeLabel} — keep an umbrella ready or plan safe indoor shelter.`
            };
        }

        if (warningHazard) {
            return {
                key: `${city}:warning:${warningHazard.type}`,
                severity: 'warning',
                city,
                title: 'INDRA • Weather Watch Briefing',
                ctaHref: 'alerts.html',
                ctaLabel: 'View Alerts',
                message: `Hi, I am INDRA, your Weather Intelligence. ${warningHazard.title} detected in ${city} — please move to a safe indoor area and avoid exposed routes.`
            };
        }

        if (advisoryHazard || (Number.isFinite(aqiVal) && aqiVal >= 101)) {
            const advisoryLabel = advisoryHazard?.title || `Elevated Air Quality Index (US AQI ${Math.round(aqiVal)})`;
            return {
                key: `${city}:advisory:${advisoryLabel}`,
                severity: 'warning',
                city,
                title: 'INDRA • Weather Advisory',
                ctaHref: 'alerts.html',
                ctaLabel: 'View Alerts',
                message: `Hi, I am INDRA, your Weather Intelligence. ${advisoryLabel} active for ${city} — consider limiting prolonged outdoor activity.`
            };
        }

        const condLabel = (cur.condition?.label || 'Clear').toLowerCase();
        const tempStr = formatTemp(cur.temp);
        const feelsStr = formatTemp(cur.feelsLike);
        const rainPct = Math.round(maxRainProb);
        return {
            key: `${city}:clear`,
            severity: 'info',
            city,
            title: 'INDRA • Weather Intelligence',
            ctaHref: 'forecast.html',
            ctaLabel: 'View Forecast',
            message: `Hi, I am INDRA, your Weather Intelligence. Skies over ${city} are ${condLabel} (${tempStr}, feels like ${feelsStr}) with ${rainPct}% rain chance — conditions are safe and favorable.`
        };
    }

    function ensureToastStack() {
        if (typeof document === 'undefined' || !document.body) return null;
        let stack = document.getElementById('indraToastStack');
        if (!stack) {
            stack = document.createElement('div');
            stack.id = 'indraToastStack';
            stack.className = 'indra-toast-stack';
            stack.setAttribute('aria-live', 'polite');
            document.body.appendChild(stack);
        }
        return stack;
    }

    function escapeHtml(str) {
        return String(str || '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    function dispatchNativeNotification(title, body) {
        if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return false;
        try {
            new Notification(title, { body, icon: 'logo.svg' });
            return true;
        } catch (_) {
            return false;
        }
    }

    function notifyWeatherBriefing(bundle, options = {}) {
        const briefing = buildWeatherBriefing(bundle);
        if (!briefing) return null;

        if (typeof document === 'undefined') return briefing;
        const stack = ensureToastStack();
        if (!stack) return briefing;

        // Replace any existing briefing toast to avoid stacking duplicates
        stack.innerHTML = '';

        const toast = document.createElement('article');
        toast.className = `indra-toast indra-toast--${briefing.severity}`;
        toast.setAttribute('role', 'status');

        const canPromptDesktop = typeof Notification !== 'undefined' && Notification.permission === 'default';
        const desktopBtnHtml = canPromptDesktop
            ? '<button type="button" class="indra-toast-btn" data-indra-action="enable-notify">Enable Desktop Alerts</button>'
            : '';

        toast.innerHTML = `
            <div class="indra-toast-row">
                <img src="logo.svg" alt="INDRA" class="indra-toast-avatar" width="36" height="36">
                <div class="indra-toast-body">
                    <div class="indra-toast-header">
                        <span class="indra-toast-brand">${escapeHtml(briefing.title)}</span>
                        <button type="button" class="indra-toast-close" aria-label="Dismiss briefing" data-indra-action="dismiss">&times;</button>
                    </div>
                    <p class="indra-toast-message">${escapeHtml(briefing.message)}</p>
                    <div class="indra-toast-actions">
                        <a href="${escapeHtml(briefing.ctaHref)}" class="indra-toast-btn indra-toast-btn--primary">${escapeHtml(briefing.ctaLabel)}</a>
                        ${desktopBtnHtml}
                        <button type="button" class="indra-toast-btn indra-toast-btn--ghost" data-indra-action="dismiss">Dismiss</button>
                    </div>
                </div>
            </div>
        `;

        const dismissToast = () => {
            toast.classList.add('is-leaving');
            setTimeout(() => {
                if (toast.parentNode) toast.parentNode.removeChild(toast);
            }, 220);
        };

        toast.querySelectorAll('[data-indra-action="dismiss"]').forEach((btn) => {
            btn.addEventListener('click', dismissToast);
        });

        const enableBtn = toast.querySelector('[data-indra-action="enable-notify"]');
        if (enableBtn && typeof Notification !== 'undefined') {
            enableBtn.addEventListener('click', async () => {
                try {
                    const perm = await Notification.requestPermission();
                    if (perm === 'granted') {
                        enableBtn.textContent = 'Desktop Alerts Enabled';
                        enableBtn.disabled = true;
                        dispatchNativeNotification(briefing.title, briefing.message);
                    } else {
                        enableBtn.remove();
                    }
                } catch (_) {
                    enableBtn.remove();
                }
            });
        }

        stack.appendChild(toast);

        if (options.sendNative !== false) {
            dispatchNativeNotification(briefing.title, briefing.message);
        }

        if (options.autoHideMs > 0) {
            setTimeout(dismissToast, options.autoHideMs);
        }

        return briefing;
    }

    function maybeAutoNotifyBriefing(bundle) {
        if (!getSettings().alertsEnabled) return null;
        const briefing = buildWeatherBriefing(bundle);
        if (!briefing) return null;

        try {
            if (typeof sessionStorage !== 'undefined') {
                const lastKey = sessionStorage.getItem(BRIEFING_SESSION_KEY);
                if (lastKey === briefing.key) return null;
                sessionStorage.setItem(BRIEFING_SESSION_KEY, briefing.key);
            }
        } catch (_) {
            // Continue in-memory if sessionStorage is unavailable
        }

        return notifyWeatherBriefing(bundle, { autoHideMs: 14000 });
    }

    async function triggerBriefing(bundleOrOptions) {
        if (bundleOrOptions && bundleOrOptions.current) {
            return notifyWeatherBriefing(bundleOrOptions);
        }
        if (latestWeatherBundle && !bundleOrOptions?.forceRefresh) {
            return notifyWeatherBriefing(latestWeatherBundle);
        }
        const bundle = await fetchAllWeather(undefined, { autoBriefing: false });
        return notifyWeatherBriefing(bundle);
    }

    function applyTheme(theme) {
        if (typeof document === 'undefined') return theme || getSettings().theme;
        const resolved = theme === 'light' || theme === 'dark' ? theme : getSettings().theme;
        const isDark = resolved === 'dark';

        const root = document.documentElement;
        if (root) {
            root.setAttribute('data-theme', resolved);
            root.classList.toggle('dark', isDark);
            root.classList.toggle('light', !isDark);
        }
        if (document.body) {
            document.body.setAttribute('data-theme', resolved);
            document.body.classList.toggle('dark', isDark);
            document.body.classList.toggle('light', !isDark);
        }
        if (skyState.mounted) {
            drawSkyFrame(typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now(), true);
        }
        return resolved;
    }

    function toggleTheme() {
        const current = getSettings().theme;
        const nextTheme = current === 'dark' ? 'light' : 'dark';
        updateSettings({ theme: nextTheme });
        return nextTheme;
    }

    function syncSidebarActiveLink(options = {}) {
        if (typeof document === 'undefined' || typeof window === 'undefined') return null;
        const rawPath = window.location.pathname || '';
        let currentPage = rawPath.split('/').pop() || 'index.html';
        if (!currentPage.includes('.')) currentPage = 'index.html';
        const normalizedPage = currentPage.toLowerCase();

        const selector = options.selector || '.sidebar nav a, .nav-menu a, aside nav a';
        const links = document.querySelectorAll(selector);
        let matched = null;

        links.forEach((link) => {
            const href = (link.getAttribute('href') || '').split('?')[0].split('#')[0].split('/').pop().toLowerCase();
            const isMatch = Boolean(
                href === normalizedPage ||
                (normalizedPage === 'index.html' && href === 'dashboard.html' && options.indexMatchesDashboard)
            );
            link.classList.toggle('active', isMatch);
            if (isMatch) {
                link.setAttribute('aria-current', 'page');
                matched = link;
            } else {
                link.removeAttribute('aria-current');
            }
        });
        return matched;
    }

    function wireMobileDrawer(options = {}) {
        if (typeof document === 'undefined') return null;
        const sidebar = document.querySelector(options.sidebarSelector || 'aside.sidebar, .sidebar, aside');
        const backdrop = document.querySelector(options.backdropSelector || '#sidebarBackdrop');
        const toggleButtons = document.querySelectorAll(options.toggleSelector || '#mobileMenuBtn, #sidebarToggleBtn');
        const closeBtn = document.querySelector(options.closeSelector || '#sidebarCloseBtn');

        if (!sidebar) return null;
        if (sidebar.dataset.indraDrawerBound === 'true') {
            return {
                setOpen: (open) => {
                    const isOpen = Boolean(open);
                    sidebar.classList.toggle('open', isOpen);
                    if (backdrop) {
                        backdrop.classList.toggle('open', isOpen);
                        backdrop.classList.toggle('active', isOpen);
                    }
                    toggleButtons.forEach((b) => b.setAttribute('aria-expanded', String(isOpen)));
                }
            };
        }
        sidebar.dataset.indraDrawerBound = 'true';

        const setOpen = (open) => {
            const isOpen = Boolean(open);
            sidebar.classList.toggle('open', isOpen);
            if (backdrop) {
                backdrop.classList.toggle('open', isOpen);
                backdrop.classList.toggle('active', isOpen);
            }
            toggleButtons.forEach((b) => b.setAttribute('aria-expanded', String(isOpen)));
            if (typeof document.body !== 'undefined' && document.body) {
                document.body.classList.toggle('drawer-open', isOpen);
            }
        };

        toggleButtons.forEach((btn) => {
            if (!btn.dataset.indraDrawerBtnBound) {
                btn.dataset.indraDrawerBtnBound = 'true';
                btn.addEventListener('click', () => {
                    setOpen(!sidebar.classList.contains('open'));
                });
            }
        });

        if (closeBtn && !closeBtn.dataset.indraDrawerCloseBound) {
            closeBtn.dataset.indraDrawerCloseBound = 'true';
            closeBtn.addEventListener('click', () => setOpen(false));
        }

        if (backdrop && !backdrop.dataset.indraDrawerBackdropBound) {
            backdrop.dataset.indraDrawerBackdropBound = 'true';
            backdrop.addEventListener('click', () => setOpen(false));
        }

        if (!document.documentElement.dataset.indraDrawerEscBound) {
            document.documentElement.dataset.indraDrawerEscBound = 'true';
            document.addEventListener('keydown', (e) => {
                if (e.key === 'Escape' && sidebar.classList.contains('open')) {
                    setOpen(false);
                }
            });
        }

        return { setOpen };
    }

    function initLayout(options = {}) {
        const settings = getSettings();
        applyTheme(settings.theme);
        syncSidebarActiveLink(options);

        if (options.sky !== false) {
            mountAtmosphericSky(options);
        }

        if (options.wireDrawer === true || options.mobileDrawer === true) {
            wireMobileDrawer(options);
        }

        if (options.themeButtonSelector && typeof document !== 'undefined') {
            const btn = document.querySelector(options.themeButtonSelector);
            if (btn && !btn.dataset.indraThemeBound) {
                btn.dataset.indraThemeBound = 'true';
                btn.addEventListener('click', () => {
                    const next = toggleTheme();
                    if (typeof options.onThemeChange === 'function') {
                        options.onThemeChange(next);
                    }
                });
            }
        }
        return settings;
    }

    /* =========================================================================
       Cross-Tab Storage Sync & Auto-Initialization
       ========================================================================= */

    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
        window.addEventListener('storage', (event) => {
            if (!event || !event.key) return;
            if (event.key === STORAGE_KEYS.ACTIVE_LOCATION) {
                emit('location-change', getLocation());
            } else if (event.key === STORAGE_KEYS.SETTINGS) {
                const next = getSettings();
                applyTheme(next.theme);
                emit('settings-change', next);
            } else if (event.key === STORAGE_KEYS.SAVED_CITIES || event.key === STORAGE_KEYS.RECENT_CITIES) {
                emit('cities-change', { saved: getSavedCities(), recent: getRecentCities() });
            }
        });
    }

    /* =========================================================================
       Public API Surface
       ========================================================================= */

    const IndraWeather = {
        VERSION: '1.2.0',
        ENDPOINTS,
        STORAGE_KEYS,
        CACHE_TTL,
        DEFAULT_LOCATION,
        DEFAULT_SETTINGS,
        IndraWeatherError,

        // State & Persistence
        getLocation,
        hasStoredLocation,
        setLocation,
        resetLocation,
        formatLocationLabel,
        getSavedCities,
        saveCity,
        removeSavedCity,
        toggleSavedCity,
        isCitySaved,
        getRecentCities,
        addRecentCity,
        clearRecentCities,
        getWatchlistCities,
        getSettings,
        updateSettings,
        resetSettings,

        // Events & Cache
        on,
        subscribe: on,
        clearCache,

        // Geocoding & Geolocation
        searchCities,
        detectLocation,
        resolveInitialLocation,
        discoverNearbyCities,

        // Weather & Air Quality Data
        fetchForecast,
        fetchAirQuality,
        fetchAllWeather,
        getWeatherBundle: fetchAllWeather,
        startAutoRefresh,

        // Analysis & Mapping
        mapWmoCode,
        analyzeHazards,
        getUvCategory,
        getAqiCategory,

        // Unit Conversions & Formatters
        cToF,
        fToC,
        convertTemp,
        formatTemp,
        kmhToMph,
        kmhToMs,
        convertWind,
        formatWind,
        degreesToCompass,
        formatVisibility,
        formatPressure,
        formatPrecipitation,
        formatTime,
        formatHour,
        formatDayName,
        formatDate,

        // UI Helpers & Atmospheric Intelligence
        applyTheme,
        toggleTheme,
        syncSidebarActiveLink,
        wireMobileDrawer,
        initLayout,
        mountAtmosphericSky,
        updateSkyMood,
        getVolumetricWeatherSvg,
        buildWeatherBriefing,
        notifyWeatherBriefing,
        triggerBriefing
    };

    if (typeof window !== 'undefined') {
        window.IndraWeather = IndraWeather;
    }
    if (typeof module !== 'undefined' && module.exports) {
        module.exports = IndraWeather;
    }
})(typeof window !== 'undefined' ? window : globalThis);
