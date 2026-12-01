/* ==========================================================================
   INDRA Weather Intelligence — 3D Rotating World Globe Engine (globe.js)
   Zero-dependency, HiDPI Canvas 3D orthographic globe with horizon-clipped
   world geography, shortest-path flyTo rotation, great-circle flight arcs,
   pulsing telemetry beacon, and theme-aware atmospheric rendering.
   ========================================================================== */
(function (root, factory) {
    'use strict';
    const api = factory();
    if (typeof module === 'object' && module.exports) {
        module.exports = api;
    }
    if (root && typeof root === 'object') {
        root.IndraGlobe = api;
    }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this), function () {
    'use strict';

    const DEG2RAD = Math.PI / 180;
    const RAD2DEG = 180 / Math.PI;
    const FLY_DURATION_MS = 1100;
    const ARC_FADE_MS = 700;
    const AUTO_RECENTER_DELAY_MS = 4500;
    const IDLE_SPIN_DEG_PER_SEC = 5.5;

    /* ======================================================================
       Real-World Continental & Island Polygons ([lon, lat] degrees)
       Adjacent Eurasia regions overlap slightly across land borders so the
       two-pass coastline-glow + seamless-fill renderer leaves zero seams.
       ====================================================================== */
    const CONTINENTS = [
        {
            name: 'North America',
            points: [
                [-166, 65], [-162, 60], [-152, 60], [-140, 59], [-130, 54],
                [-124, 48], [-124, 42], [-122, 37], [-118, 34], [-114, 31],
                [-110, 24], [-106, 23], [-103, 19], [-96, 16], [-92, 15],
                [-90, 17], [-90, 21], [-87, 21], [-91, 18.5], [-96, 19],
                [-97, 26], [-94, 29], [-89, 30], [-84, 29.8], [-82, 25],
                [-80, 26], [-81, 31], [-76, 35], [-73.8, 40.7], [-70, 42],
                [-67, 45], [-61, 46], [-54, 47], [-56, 52], [-64, 59],
                [-78, 62], [-79, 54], [-86, 56], [-94, 60], [-88, 66],
                [-78, 70], [-95, 73], [-115, 72], [-130, 70], [-148, 70],
                [-156, 71], [-166, 68]
            ]
        },
        {
            name: 'Central America',
            points: [
                [-96, 17], [-92, 14.5], [-87, 12], [-84, 10], [-80, 8],
                [-77, 8], [-77, 10], [-82, 10], [-83.5, 14], [-88, 16],
                [-89, 18], [-93, 18]
            ]
        },
        {
            name: 'Cuba',
            points: [
                [-84.5, 22], [-80, 22], [-74.5, 20], [-77, 21.5], [-82, 23]
            ]
        },
        {
            name: 'Hispaniola',
            points: [
                [-74, 19], [-71, 18.4], [-68.5, 18.5], [-70, 19.8], [-73, 20]
            ]
        },
        {
            name: 'South America',
            points: [
                [-78, 9], [-79, 5], [-81, -4], [-77, -12], [-71, -17],
                [-70.5, -24], [-72, -35], [-74, -46], [-71, -54], [-67, -55],
                [-66, -50], [-64, -42], [-58, -38], [-56, -35], [-50, -30],
                [-46, -24], [-42.5, -23.2], [-40, -21], [-38, -14], [-35, -8], [-39, -3],
                [-48, -1], [-52, 4], [-60, 8], [-66, 10], [-72, 11],
                [-76, 10]
            ]
        },
        {
            name: 'Greenland',
            points: [
                [-52, 60], [-44, 60], [-36, 66], [-22, 71], [-18, 77],
                [-24, 82], [-44, 83], [-62, 81], [-70, 77], [-56, 73],
                [-53, 68], [-52, 63]
            ]
        },
        {
            name: 'Iceland',
            points: [
                [-24, 65], [-21, 64], [-14, 64.5], [-15, 66], [-22, 66.2]
            ]
        },
        {
            name: 'UK',
            points: [
                [-5.5, 50.1], [-1.5, 50.8], [1.7, 51.3], [1.6, 52.8], [-1.0, 54.6],
                [-2.2, 57.6], [-5.0, 58.5], [-6.0, 56.5], [-4.8, 54.5], [-3.2, 53.3],
                [-4.8, 51.7], [-4.6, 50.8]
            ]
        },
        {
            name: 'Ireland',
            points: [
                [-10.2, 51.8], [-7.5, 52.1], [-6.1, 53.3], [-5.9, 54.8],
                [-8.2, 55.2], [-9.9, 53.8]
            ]
        },
        {
            name: 'Scandinavia',
            points: [
                [5.2, 59], [8.5, 58], [11, 58], [13, 55.5], [16, 56],
                [19, 59.5], [21, 64], [25, 65], [22, 61], [28, 60.5],
                [34, 61], [40, 65], [42, 67], [32, 69.5], [28, 71],
                [20, 70], [14, 68], [10, 64], [5.5, 61.5]
            ]
        },
        {
            name: 'Europe',
            points: [
                [-9.3, 37], [-9.2, 43], [-2, 43.5], [-4.5, 48.2], [2, 51],
                [6, 53.5], [9, 55], [11, 54], [14, 54], [20, 54.5],
                [24, 57], [28, 60], [36, 61], [45, 60], [55, 60],
                [55, 50], [47, 46], [42, 42], [38, 45], [33, 46],
                [29, 44], [29, 41], [26, 40], [23, 38], [22, 36.5],
                [20, 40], [16, 44], [13.5, 45.5], [14, 42], [18, 40],
                [16, 38], [13, 41], [9, 44], [5, 43.3], [3, 42.5],
                [0, 39], [-5.5, 36]
            ]
        },
        {
            name: 'Africa',
            points: [
                [-6, 35.8], [3, 36.8], [10.5, 37.2], [11.5, 33], [20, 31],
                [32.5, 31.2], [35, 26], [40, 18], [43.3, 12.5], [51.2, 11.8],
                [48, 5], [41, -1], [40.5, -10], [35, -18], [33, -26],
                [28, -33], [18.4, -34.4], [15, -26], [12, -16], [13, -6],
                [9.5, 1], [8.5, 4.5], [2, 6.2], [-7.5, 4.5], [-14, 9],
                [-17.4, 14.7], [-16, 21], [-12, 27], [-9, 32]
            ]
        },
        {
            name: 'Madagascar',
            points: [
                [44, -25], [47, -25], [50, -15], [49, -12], [44.5, -17], [43.5, -22]
            ]
        },
        {
            name: 'Middle East',
            points: [
                [27, 41], [36, 41], [42, 42], [48, 46], [55, 46],
                [62, 38], [66, 26], [62, 25], [57, 26], [51, 29.5],
                [48.5, 30], [50, 26.5], [52, 24.2], [56.3, 26], [59.8, 22.5],
                [54, 17], [43.4, 12.7], [39, 21], [35, 28], [32.5, 30],
                [34.5, 32], [36, 36.5], [30, 36.5], [27, 38.5]
            ]
        },
        {
            name: 'India & South Asia',
            points: [
                [62, 25], [61, 36], [70, 37], [77, 35], [84, 30],
                [90, 28], [96, 28], [96, 20], [92, 22], [89.5, 22.5],
                [88, 21.8], [86, 20], [81, 15], [80.4, 13.1], [77.5, 8.1],
                [75.5, 11.5], [72.8, 19], [71, 21], [68.5, 23], [67, 24.8]
            ]
        },
        {
            name: 'Sri Lanka',
            points: [
                [80, 9.5], [81.8, 7.5], [80.5, 6], [79.7, 7.5]
            ]
        },
        {
            name: 'East & Southeast Asia',
            points: [
                [48, 46], [52, 60], [58, 69], [72, 72], [90, 74],
                [110, 73], [135, 71], [165, 68], [178, 66], [162, 60],
                [157, 52], [160, 56], [150, 59], [140, 55], [141, 51],
                [135, 44], [129, 41], [129, 35], [126.5, 35], [126, 38],
                [122, 40], [118, 39], [122, 37], [120, 34], [122, 31],
                [120, 26], [114, 22.3], [108, 21], [109, 13], [105, 8.6],
                [102, 12.5], [100.5, 13.5], [104.2, 1.8], [103.8, 1.1], [100, 5], [98.5, 10],
                [96, 16], [94, 18], [95, 22], [90, 27], [78, 34],
                [62, 36], [54, 44]
            ]
        },
        {
            name: 'Japan',
            points: [
                [130, 32], [132, 34], [136, 34.5], [140.5, 35.8], [141.5, 41],
                [145, 43.5], [142, 45], [140, 42], [139, 38], [136, 36.5],
                [131, 34]
            ]
        },
        {
            name: 'Sumatra',
            points: [
                [95.5, 5.5], [99.5, 3], [104.5, -2], [105.8, -5.8], [102, -4], [97.5, 1]
            ]
        },
        {
            name: 'Java',
            points: [
                [105.5, -6.2], [114.5, -8.2], [114, -7], [106.5, -6]
            ]
        },
        {
            name: 'Borneo',
            points: [
                [109, 1.5], [115, 5.5], [118.5, 5], [117.5, 0], [115, -3.5], [110, -2.5]
            ]
        },
        {
            name: 'Philippines',
            points: [
                [120, 18], [122.5, 15], [126, 8], [122, 7], [120.5, 13.5]
            ]
        },
        {
            name: 'New Guinea',
            points: [
                [131, -2], [141, -2.5], [150, -10], [143, -8.5], [137, -5], [132, -4]
            ]
        },
        {
            name: 'Australia',
            points: [
                [114, -22], [122, -17], [131, -12], [136, -12], [136, -15],
                [141, -16], [142.5, -11], [146, -18], [153.6, -27], [151.6, -33.8], [150, -37],
                [144, -38.5], [137, -35], [131, -32], [122, -34], [115, -34],
                [114, -27]
            ]
        },
        {
            name: 'Tasmania',
            points: [
                [145, -41], [148, -41.5], [147, -43.5], [145.5, -42.5]
            ]
        },
        {
            name: 'New Zealand North',
            points: [
                [173, -35], [178.5, -37.5], [175.5, -41.2], [174, -39]
            ]
        },
        {
            name: 'New Zealand South',
            points: [
                [172, -41], [174, -42], [170.5, -46], [166.5, -46], [168.5, -43.5]
            ]
        }
    ];

    /* ======================================================================
       Theme Palettes
       ====================================================================== */
    const THEMES = {
        dark: {
            haloInner: 'rgba(56, 189, 248, 0.26)',
            haloMid: 'rgba(14, 165, 233, 0.11)',
            haloOuter: 'rgba(14, 165, 233, 0)',
            oceanLight: '#133a63',
            oceanMid: '#0a1f3d',
            oceanDeep: '#040b18',
            specular: 'rgba(186, 230, 253, 0.18)',
            fresnelRim: 'rgba(56, 189, 248, 0.34)',
            sphereBorder: 'rgba(103, 232, 249, 0.45)',
            graticule: 'rgba(125, 211, 252, 0.11)',
            equator: 'rgba(56, 189, 248, 0.25)',
            landFill: '#1d4959',
            landHighlight: 'rgba(94, 234, 212, 0.16)',
            coastGlow: 'rgba(56, 189, 248, 0.58)',
            orbitRing: 'rgba(125, 211, 252, 0.17)',
            orbitDot: '#38bdf8',
            starColor: 'rgba(224, 242, 254, 0.68)',
            arcStart: 'rgba(56, 189, 248, 0.95)',
            arcEnd: 'rgba(251, 191, 36, 0.98)',
            arcGlow: 'rgba(56, 189, 248, 0.45)',
            beaconCore: '#fbbf24',
            beaconRing: '#38bdf8',
            beaconOuter: 'rgba(251, 191, 36, 0.55)',
            pillBg: 'rgba(8, 16, 33, 0.88)',
            pillBorder: 'rgba(56, 189, 248, 0.55)',
            pillText: '#f8fafc',
            pillTemp: '#38bdf8',
            pillShadow: 'rgba(2, 6, 23, 0.65)'
        },
        light: {
            haloInner: 'rgba(56, 189, 248, 0.30)',
            haloMid: 'rgba(14, 165, 233, 0.12)',
            haloOuter: 'rgba(14, 165, 233, 0)',
            oceanLight: '#5cc2f7',
            oceanMid: '#238ad4',
            oceanDeep: '#0d4f8c',
            specular: 'rgba(255, 255, 255, 0.34)',
            fresnelRim: 'rgba(186, 230, 253, 0.46)',
            sphereBorder: 'rgba(14, 165, 233, 0.55)',
            graticule: 'rgba(255, 255, 255, 0.18)',
            equator: 'rgba(224, 242, 254, 0.38)',
            landFill: '#5a9a82',
            landHighlight: 'rgba(209, 250, 229, 0.25)',
            coastGlow: 'rgba(236, 253, 245, 0.72)',
            orbitRing: 'rgba(14, 116, 144, 0.16)',
            orbitDot: '#4f46e5',
            starColor: 'rgba(14, 116, 144, 0.26)',
            arcStart: 'rgba(14, 165, 233, 0.92)',
            arcEnd: 'rgba(79, 70, 229, 0.98)',
            arcGlow: 'rgba(79, 70, 229, 0.35)',
            beaconCore: '#4f46e5',
            beaconRing: '#0ea5e9',
            beaconOuter: 'rgba(79, 70, 229, 0.45)',
            pillBg: 'rgba(255, 255, 255, 0.94)',
            pillBorder: 'rgba(79, 70, 229, 0.40)',
            pillText: '#0f172a',
            pillTemp: '#0284c7',
            pillShadow: 'rgba(15, 23, 42, 0.18)'
        }
    };

    /* ======================================================================
       Math & Spherical Projection Helpers
       ====================================================================== */
    function clamp(val, min, max) {
        return Math.max(min, Math.min(max, val));
    }

    function wrapLon(lon) {
        let d = ((Number(lon) || 0) + 180) % 360;
        if (d < 0) d += 360;
        return d - 180;
    }

    /** Shortest signed longitude delta in [-180, 180]. */
    function wrapDeltaLon(fromLon, toLon) {
        let delta = ((toLon - fromLon) + 180) % 360;
        if (delta < 0) delta += 360;
        return delta - 180;
    }

    function easeInOutCubic(t) {
        return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    }

    function latLonToVec3(lonDeg, latDeg) {
        const lon = lonDeg * DEG2RAD;
        const lat = latDeg * DEG2RAD;
        const cosLat = Math.cos(lat);
        return {
            x: cosLat * Math.sin(lon),
            y: Math.sin(lat),
            z: cosLat * Math.cos(lon)
        };
    }

    /** Project geographic (lon, lat) onto 3D camera space centered at (cLon, cLat). */
    function projectPoint(lonDeg, latDeg, centerLonDeg, centerLatDeg) {
        const dLon = (lonDeg - centerLonDeg) * DEG2RAD;
        const lat = latDeg * DEG2RAD;
        const phi0 = centerLatDeg * DEG2RAD;

        const cosLat = Math.cos(lat);
        const x0 = cosLat * Math.sin(dLon);
        const y0 = Math.sin(lat);
        const z0 = cosLat * Math.cos(dLon);

        const cosPhi0 = Math.cos(phi0);
        const sinPhi0 = Math.sin(phi0);

        return {
            x: x0,
            y: y0 * cosPhi0 - z0 * sinPhi0,
            z: y0 * sinPhi0 + z0 * cosPhi0
        };
    }

    /** Subdivide polygon edges so great segments hug the curved sphere. */
    function subdivideRing(points, maxStepDeg) {
        const out = [];
        const len = points.length;
        for (let i = 0; i < len; i++) {
            const a = points[i];
            const b = points[(i + 1) % len];
            out.push(a);
            const dLon = wrapDeltaLon(a[0], b[0]);
            const dLat = b[1] - a[1];
            const dist = Math.hypot(dLon, dLat);
            if (dist > maxStepDeg) {
                const steps = Math.ceil(dist / maxStepDeg);
                for (let s = 1; s < steps; s++) {
                    const t = s / steps;
                    out.push([wrapLon(a[0] + dLon * t), a[1] + dLat * t]);
                }
            }
        }
        return out;
    }

    const DENSE_CONTINENTS = CONTINENTS.map((c) => ({
        name: c.name,
        points: subdivideRing(c.points, 5.5)
    }));

    function createStars(count) {
        const stars = [];
        let seed = 1337;
        function rand() {
            seed = (seed * 16807) % 2147483647;
            return (seed - 1) / 2147483646;
        }
        for (let i = 0; i < count; i++) {
            stars.push({
                nx: rand(),
                ny: rand(),
                r: 0.6 + rand() * 1.35,
                phase: rand() * Math.PI * 2,
                speed: 0.6 + rand() * 1.4
            });
        }
        return stars;
    }

    const STARS = createStars(42);

    function horizonPoint(p1, p2) {
        const denom = p1.z - p2.z;
        const t = Math.abs(denom) < 1e-9 ? 0.5 : clamp(p1.z / denom, 0, 1);
        const ix = p1.x + (p2.x - p1.x) * t;
        const iy = p1.y + (p2.y - p1.y) * t;
        const len = Math.hypot(ix, iy) || 1;
        return { x: ix / len, y: iy / len };
    }

    function shortestArc(ctx, cx, cy, R, a1, a2) {
        let diff = a2 - a1;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        ctx.arc(cx, cy, R, a1, a2, diff < 0);
    }

    /** Trace a horizon-clipped 3D polygon onto the Canvas2D path. Returns true if visible. */
    function traceClippedPolygon(ctx, points, centerLon, centerLat, cx, cy, R) {
        const n = points.length;
        if (n < 3) return false;

        const proj = new Array(n);
        let visCount = 0;
        for (let i = 0; i < n; i++) {
            const p = projectPoint(points[i][0], points[i][1], centerLon, centerLat);
            proj[i] = p;
            if (p.z >= 0) visCount++;
        }

        if (visCount === 0) return false;

        ctx.beginPath();
        if (visCount === n) {
            for (let i = 0; i < n; i++) {
                const sx = cx + proj[i].x * R;
                const sy = cy - proj[i].y * R;
                if (i === 0) ctx.moveTo(sx, sy);
                else ctx.lineTo(sx, sy);
            }
            ctx.closePath();
            return true;
        }

        // Rotate start index to the first entry from z < 0 into z >= 0
        let startIdx = -1;
        for (let i = 0; i < n; i++) {
            const prev = proj[(i - 1 + n) % n];
            const cur = proj[i];
            if (prev.z < 0 && cur.z >= 0) {
                startIdx = i;
                break;
            }
        }
        if (startIdx === -1) return false;

        const firstPrev = proj[(startIdx - 1 + n) % n];
        const firstCur = proj[startIdx];
        const firstEntry = horizonPoint(firstPrev, firstCur);
        const firstEntryAngle = Math.atan2(-firstEntry.y, firstEntry.x);

        ctx.moveTo(cx + firstEntry.x * R, cy - firstEntry.y * R);
        ctx.lineTo(cx + firstCur.x * R, cy - firstCur.y * R);

        let lastExitAngle = null;
        for (let offset = 1; offset < n; offset++) {
            const idx = (startIdx + offset) % n;
            const prev = proj[(idx - 1 + n) % n];
            const cur = proj[idx];

            if (prev.z >= 0 && cur.z >= 0) {
                ctx.lineTo(cx + cur.x * R, cy - cur.y * R);
            } else if (prev.z >= 0 && cur.z < 0) {
                const exit = horizonPoint(prev, cur);
                ctx.lineTo(cx + exit.x * R, cy - exit.y * R);
                lastExitAngle = Math.atan2(-exit.y, exit.x);
            } else if (prev.z < 0 && cur.z >= 0) {
                const entry = horizonPoint(prev, cur);
                const entryAngle = Math.atan2(-entry.y, entry.x);
                if (lastExitAngle !== null) {
                    shortestArc(ctx, cx, cy, R, lastExitAngle, entryAngle);
                    lastExitAngle = null;
                }
                ctx.lineTo(cx + cur.x * R, cy - cur.y * R);
            }
        }

        // Close across any trailing invisible segment back to firstEntryAngle
        const lastVert = proj[(startIdx - 1 + n) % n];
        if (lastVert.z < 0 && lastExitAngle !== null) {
            shortestArc(ctx, cx, cy, R, lastExitAngle, firstEntryAngle);
        }
        ctx.closePath();
        return true;
    }

    /** Trace a horizon-clipped open polyline (used for lat/lon graticule). */
    function drawClippedLine(ctx, coords, centerLon, centerLat, cx, cy, R) {
        let drawing = false;
        let prev = null;
        ctx.beginPath();
        for (let i = 0; i < coords.length; i++) {
            const cur = projectPoint(coords[i][0], coords[i][1], centerLon, centerLat);
            if (prev) {
                if (prev.z >= 0 && cur.z >= 0) {
                    if (!drawing) {
                        ctx.moveTo(cx + prev.x * R, cy - prev.y * R);
                        drawing = true;
                    }
                    ctx.lineTo(cx + cur.x * R, cy - cur.y * R);
                } else if (prev.z >= 0 && cur.z < 0) {
                    const h = horizonPoint(prev, cur);
                    if (!drawing) ctx.moveTo(cx + prev.x * R, cy - prev.y * R);
                    ctx.lineTo(cx + h.x * R, cy - h.y * R);
                    drawing = false;
                } else if (prev.z < 0 && cur.z >= 0) {
                    const h = horizonPoint(prev, cur);
                    ctx.moveTo(cx + h.x * R, cy - h.y * R);
                    ctx.lineTo(cx + cur.x * R, cy - cur.y * R);
                    drawing = true;
                }
            }
            prev = cur;
        }
        ctx.stroke();
    }

    function normalizeLocation(loc) {
        if (!loc || typeof loc !== 'object') return null;
        const lat = Number(loc.latitude ?? loc.lat);
        const lon = Number(loc.longitude ?? loc.lon);
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
        return {
            name: loc.name ? String(loc.name) : '',
            country: loc.country ? String(loc.country) : '',
            latitude: clamp(lat, -90, 90),
            longitude: wrapLon(lon),
            tempText: loc.tempText != null ? String(loc.tempText) : '',
            mood: loc.mood ? String(loc.mood) : ''
        };
    }

    function drawRoundedRect(ctx, x, y, w, h, r) {
        const radius = Math.min(r, w / 2, h / 2);
        ctx.beginPath();
        ctx.moveTo(x + radius, y);
        ctx.arcTo(x + w, y, x + w, y + h, radius);
        ctx.arcTo(x + w, y + h, x, y + h, radius);
        ctx.arcTo(x, y + h, x, y, radius);
        ctx.arcTo(x, y, x + w, y, radius);
        ctx.closePath();
    }

    /* ======================================================================
       Main Globe Mount Engine
       ====================================================================== */
    function mount(canvas, options = {}) {
        if (!canvas || typeof canvas.getContext !== 'function') {
            throw new Error('IndraGlobe.mount requires a valid <canvas> element.');
        }

        const ctx = canvas.getContext('2d');
        if (!ctx) {
            throw new Error('IndraGlobe.mount could not acquire a 2D rendering context.');
        }

        const win = typeof window !== 'undefined' ? window : null;
        const doc = typeof document !== 'undefined' ? document : null;
        const motionQuery = win && typeof win.matchMedia === 'function'
            ? win.matchMedia('(prefers-reduced-motion: reduce)')
            : null;

        const state = {
            theme: options.theme === 'light' ? 'light' : 'dark',
            autoRecenter: options.autoRecenter !== false,
            reducedMotion: Boolean(motionQuery && motionQuery.matches),
            width: 320,
            height: 260,
            dpr: 1,
            centerLon: Number.isFinite(options.initialLon) ? wrapLon(options.initialLon) : 65,
            centerLat: Number.isFinite(options.initialLat) ? clamp(options.initialLat, -75, 75) : 20,
            target: null,
            prevCoords: null,
            flight: {
                active: false,
                startTime: 0,
                duration: FLY_DURATION_MS,
                fromLon: 65,
                fromLat: 20,
                deltaLon: 0,
                toLon: 65,
                toLat: 20,
                progress: 1,
                arcFadeStart: 0,
                onArrive: null
            },
            drag: {
                active: false,
                pointerId: null,
                lastX: 0,
                lastY: 0,
                velLon: 0,
                velLat: 0,
                lastInteractionAt: 0
            },
            rafId: null,
            lastFrameAt: 0,
            elapsedSec: 0,
            destroyed: false
        };

        function getPalette() {
            return THEMES[state.theme] || THEMES.dark;
        }

        function resize() {
            if (state.destroyed) return;
            const rect = typeof canvas.getBoundingClientRect === 'function'
                ? canvas.getBoundingClientRect()
                : { width: canvas.width || 320, height: canvas.height || 260 };
            const w = Math.max(120, Math.round(rect.width || canvas.clientWidth || 320));
            const h = Math.max(120, Math.round(rect.height || canvas.clientHeight || 260));
            const rawDpr = win && Number.isFinite(win.devicePixelRatio) ? win.devicePixelRatio : 1;
            const dpr = clamp(rawDpr, 1, 2.5);

            state.width = w;
            state.height = h;
            state.dpr = dpr;

            const targetW = Math.round(w * dpr);
            const targetH = Math.round(h * dpr);
            if (canvas.width !== targetW) canvas.width = targetW;
            if (canvas.height !== targetH) canvas.height = targetH;
        }

        function renderBackgroundAccents(pal, cx, cy, R) {
            const t = state.elapsedSec;
            const { width, height } = state;

            // Subtle twinkling star / telemetry dots
            for (let i = 0; i < STARS.length; i++) {
                const s = STARS[i];
                const sx = s.nx * width;
                const sy = s.ny * height;
                const dist = Math.hypot(sx - cx, sy - cy);
                if (dist < R * 1.12) continue;
                const twinkle = state.reducedMotion ? 0.7 : 0.45 + 0.55 * Math.sin(t * s.speed + s.phase);
                ctx.globalAlpha = twinkle;
                ctx.fillStyle = pal.starColor;
                ctx.beginPath();
                ctx.arc(sx, sy, s.r, 0, Math.PI * 2);
                ctx.fill();
            }
            ctx.globalAlpha = 1;

            // Subtle tilted orbital ring around globe
            ctx.save();
            ctx.translate(cx, cy);
            ctx.rotate(-0.24);
            ctx.strokeStyle = pal.orbitRing;
            ctx.lineWidth = 1;
            ctx.setLineDash([4, 6]);
            ctx.beginPath();
            ctx.ellipse(0, 0, R * 1.24, R * 0.34, 0, 0, Math.PI * 2);
            ctx.stroke();
            ctx.setLineDash([]);

            // Orbiting telemetry node on ring
            const orbitAngle = state.reducedMotion ? 0.7 : (t * 0.32) % (Math.PI * 2);
            const ox = Math.cos(orbitAngle) * R * 1.24;
            const oy = Math.sin(orbitAngle) * R * 0.34;
            if (Math.sin(orbitAngle) >= -0.25) {
                ctx.fillStyle = pal.orbitDot;
                ctx.beginPath();
                ctx.arc(ox, oy, 2.3, 0, Math.PI * 2);
                ctx.fill();
            }
            ctx.restore();
        }

        function renderGraticule(pal, cx, cy, R, cLon, cLat) {
            ctx.save();
            ctx.lineWidth = 0.75;

            // Parallels (-60..60 step 30)
            for (let lat = -60; lat <= 60; lat += 30) {
                ctx.strokeStyle = lat === 0 ? pal.equator : pal.graticule;
                const pts = [];
                for (let lon = -180; lon <= 180; lon += 6) {
                    pts.push([lon, lat]);
                }
                drawClippedLine(ctx, pts, cLon, cLat, cx, cy, R);
            }

            // Meridians (-180..150 step 30)
            ctx.strokeStyle = pal.graticule;
            for (let lon = -180; lon < 180; lon += 30) {
                const pts = [];
                for (let lat = -85; lat <= 85; lat += 5) {
                    pts.push([lon, lat]);
                }
                drawClippedLine(ctx, pts, cLon, cLat, cx, cy, R);
            }
            ctx.restore();
        }

        function renderContinents(pal, cx, cy, R, cLon, cLat) {
            const visiblePaths = [];
            for (let i = 0; i < DENSE_CONTINENTS.length; i++) {
                // Pass 1: Outer coastline glow
                ctx.save();
                if (traceClippedPolygon(ctx, DENSE_CONTINENTS[i].points, cLon, cLat, cx, cy, R)) {
                    ctx.strokeStyle = pal.coastGlow;
                    ctx.lineWidth = 1.9;
                    ctx.lineJoin = 'round';
                    ctx.stroke();
                    visiblePaths.push(DENSE_CONTINENTS[i].points);
                }
                ctx.restore();
            }

            // Pass 2: Seamless landmass fill (covers internal Eurasia region seams)
            for (let i = 0; i < visiblePaths.length; i++) {
                if (traceClippedPolygon(ctx, visiblePaths[i], cLon, cLat, cx, cy, R)) {
                    ctx.fillStyle = pal.landFill;
                    ctx.fill();
                    ctx.strokeStyle = pal.landFill;
                    ctx.lineWidth = 0.7;
                    ctx.stroke();
                }
            }

            // Subtle upper-left solar land sheen
            if (visiblePaths.length > 0) {
                const sheen = ctx.createRadialGradient(
                    cx - R * 0.35, cy - R * 0.35, R * 0.05,
                    cx, cy, R
                );
                sheen.addColorStop(0, pal.landHighlight);
                sheen.addColorStop(0.65, 'rgba(0,0,0,0)');
                ctx.save();
                ctx.beginPath();
                ctx.arc(cx, cy, R, 0, Math.PI * 2);
                ctx.clip();
                ctx.fillStyle = sheen;
                for (let i = 0; i < visiblePaths.length; i++) {
                    if (traceClippedPolygon(ctx, visiblePaths[i], cLon, cLat, cx, cy, R)) {
                        ctx.fill();
                    }
                }
                ctx.restore();
            }
        }

        function renderFlightArc(pal, cx, cy, R, cLon, cLat, now) {
            const prev = state.prevCoords;
            const target = state.target;
            if (!prev || !target) return;

            const distDeg = Math.hypot(wrapDeltaLon(prev.longitude, target.longitude), target.latitude - prev.latitude);
            if (distDeg < 1.2) return;

            let alpha = 1;
            let progress = state.flight.progress;
            if (!state.flight.active) {
                if (!state.flight.arcFadeStart || state.reducedMotion) return;
                const fadeElapsed = now - state.flight.arcFadeStart;
                if (fadeElapsed >= ARC_FADE_MS) return;
                alpha = 1 - fadeElapsed / ARC_FADE_MS;
                progress = 1;
            }

            const v0 = latLonToVec3(prev.longitude, prev.latitude);
            const v1 = latLonToVec3(target.longitude, target.latitude);
            const dot = clamp(v0.x * v1.x + v0.y * v1.y + v0.z * v1.z, -1, 1);
            const omega = Math.acos(dot);
            if (omega < 1e-4) return;

            const sinOmega = Math.sin(omega);
            const steps = 40;
            const maxStep = Math.max(1, Math.round(steps * progress));
            const phi0 = cLat * DEG2RAD;
            const cLonRad = cLon * DEG2RAD;
            const cosPhi0 = Math.cos(phi0);
            const sinPhi0 = Math.sin(phi0);

            // Orthogonal fallback axis if v0 and v1 are nearly antipodal
            let ortho = null;
            if (sinOmega < 1e-4) {
                const up = Math.abs(v0.y) < 0.9 ? { x: 0, y: 1, z: 0 } : { x: 1, y: 0, z: 0 };
                const cxp = v0.y * up.z - v0.z * up.y;
                const cyp = v0.z * up.x - v0.x * up.z;
                const czp = v0.x * up.y - v0.y * up.x;
                const clen = Math.hypot(cxp, cyp, czp) || 1;
                ortho = { x: cxp / clen, y: cyp / clen, z: czp / clen };
            }

            const pts = [];
            for (let i = 0; i <= maxStep; i++) {
                const t = i / steps;
                const s = t / Math.max(progress, 0.001);
                let vx;
                let vy;
                let vz;
                if (ortho) {
                    const ang = t * Math.PI;
                    const ca = Math.cos(ang);
                    const sa = Math.sin(ang);
                    vx = v0.x * ca + ortho.x * sa;
                    vy = v0.y * ca + ortho.y * sa;
                    vz = v0.z * ca + ortho.z * sa;
                } else {
                    const k0 = Math.sin((1 - t) * omega) / sinOmega;
                    const k1 = Math.sin(t * omega) / sinOmega;
                    vx = k0 * v0.x + k1 * v1.x;
                    vy = k0 * v0.y + k1 * v1.y;
                    vz = k0 * v0.z + k1 * v1.z;
                }

                // Rotate to camera space
                const cosC = Math.cos(-cLonRad);
                const sinC = Math.sin(-cLonRad);
                const rx = vx * cosC + vz * sinC;
                const rz0 = -vx * sinC + vz * cosC;
                const ry = vy;

                const x = rx;
                const y = ry * cosPhi0 - rz0 * sinPhi0;
                const z = ry * sinPhi0 + rz0 * cosPhi0;
                const lift = 1 + 0.08 * Math.sin(Math.PI * t);
                pts.push({
                    x: cx + x * R * lift,
                    y: cy - y * R * lift,
                    z,
                    s
                });
            }

            ctx.save();
            ctx.globalAlpha = alpha;
            ctx.lineCap = 'round';
            const head = pts[pts.length - 1];
            const tail = pts[0];
            const grad = ctx.createLinearGradient(tail.x, tail.y, head.x, head.y);
            grad.addColorStop(0, pal.arcStart);
            grad.addColorStop(1, pal.arcEnd);

            ctx.strokeStyle = grad;
            ctx.lineWidth = 2.4;
            ctx.shadowColor = pal.arcGlow;
            ctx.shadowBlur = 10;

            ctx.beginPath();
            let penDown = false;
            for (let i = 0; i < pts.length; i++) {
                if (pts[i].z >= -0.02) {
                    if (!penDown) {
                        ctx.moveTo(pts[i].x, pts[i].y);
                        penDown = true;
                    } else {
                        ctx.lineTo(pts[i].x, pts[i].y);
                    }
                } else {
                    penDown = false;
                }
            }
            ctx.stroke();

            // Glowing flight head comet during active flight
            if (state.flight.active && head && head.z >= 0) {
                ctx.fillStyle = pal.arcEnd;
                ctx.beginPath();
                ctx.arc(head.x, head.y, 3.8, 0, Math.PI * 2);
                ctx.fill();
            }
            ctx.restore();
        }

        function renderLocationBeacon(pal, cx, cy, R, cLon, cLat) {
            const target = state.target;
            if (!target) return;

            const p = projectPoint(target.longitude, target.latitude, cLon, cLat);
            if (p.z < -0.04) return;

            const visibility = p.z < 0.14 ? clamp((p.z + 0.04) / 0.18, 0, 1) : 1;
            const bx = cx + p.x * R;
            const by = cy - p.y * R;

            ctx.save();
            ctx.globalAlpha = visibility;

            // Concentric pulsing rings (respect reduced motion)
            if (!state.reducedMotion) {
                for (let ring = 0; ring < 2; ring++) {
                    const phase = ((state.elapsedSec * 0.72 + ring * 0.5) % 1);
                    const ringRadius = 5 + phase * 18;
                    ctx.strokeStyle = ring === 0 ? pal.beaconRing : pal.beaconOuter;
                    ctx.globalAlpha = visibility * (1 - phase) * 0.85;
                    ctx.lineWidth = 1.6;
                    ctx.beginPath();
                    ctx.arc(bx, by, ringRadius, 0, Math.PI * 2);
                    ctx.stroke();
                }
            }

            ctx.globalAlpha = visibility;
            // Core glowing beacon dot
            ctx.shadowColor = pal.beaconCore;
            ctx.shadowBlur = 10;
            ctx.fillStyle = pal.beaconCore;
            ctx.beginPath();
            ctx.arc(bx, by, 4.3, 0, Math.PI * 2);
            ctx.fill();

            ctx.shadowBlur = 0;
            ctx.strokeStyle = '#ffffff';
            ctx.lineWidth = 1.4;
            ctx.beginPath();
            ctx.arc(bx, by, 4.3, 0, Math.PI * 2);
            ctx.stroke();

            // Floating label pill (City + tempText)
            const cityText = target.name || `${target.latitude.toFixed(1)}°, ${target.longitude.toFixed(1)}°`;
            const tempText = target.tempText ? String(target.tempText) : '';
            if (cityText) {
                ctx.font = '600 11.5px "Inter", "Plus Jakarta Sans", system-ui, -apple-system, sans-serif';
                const cityW = ctx.measureText(cityText).width;
                let tempW = 0;
                if (tempText) {
                    ctx.font = '700 11.5px "Inter", "Plus Jakarta Sans", system-ui, -apple-system, sans-serif';
                    tempW = ctx.measureText(tempText).width + 10;
                }
                const padX = 10;
                const pillW = padX * 2 + cityW + tempW;
                const pillH = 24;

                let px = bx + 11;
                let py = by - pillH - 8;
                if (px + pillW > state.width - 8) px = bx - pillW - 11;
                if (px < 8) px = 8;
                if (py < 8) py = by + 11;
                if (py + pillH > state.height - 8) py = state.height - pillH - 8;

                // Leader tick from beacon to pill
                ctx.strokeStyle = pal.pillBorder;
                ctx.lineWidth = 1;
                ctx.beginPath();
                ctx.moveTo(bx, by);
                ctx.lineTo(px + (px > bx ? 4 : pillW - 4), py + (py < by ? pillH : 0));
                ctx.stroke();

                ctx.shadowColor = pal.pillShadow;
                ctx.shadowBlur = 12;
                ctx.shadowOffsetY = 3;
                ctx.fillStyle = pal.pillBg;
                drawRoundedRect(ctx, px, py, pillW, pillH, 12);
                ctx.fill();

                ctx.shadowBlur = 0;
                ctx.shadowOffsetY = 0;
                ctx.strokeStyle = pal.pillBorder;
                ctx.lineWidth = 1;
                ctx.stroke();

                ctx.textBaseline = 'middle';
                ctx.font = '600 11.5px "Inter", "Plus Jakarta Sans", system-ui, -apple-system, sans-serif';
                ctx.fillStyle = pal.pillText;
                ctx.fillText(cityText, px + padX, py + pillH / 2 + 0.5);

                if (tempText) {
                    ctx.font = '700 11.5px "Inter", "Plus Jakarta Sans", system-ui, -apple-system, sans-serif';
                    ctx.fillStyle = pal.pillTemp;
                    ctx.fillText(tempText, px + padX + cityW + 8, py + pillH / 2 + 0.5);
                }
            }

            ctx.restore();
        }

        function render(now = Date.now()) {
            if (state.destroyed) return;
            const { width, height, dpr } = state;
            const pal = getPalette();

            ctx.save();
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            ctx.clearRect(0, 0, width, height);

            const cx = width * 0.5;
            const cy = height * 0.52;
            const R = Math.max(54, Math.min(width, height) * 0.39);

            // Subtle breathing drift when locked on a city and idle
            let renderLon = state.centerLon;
            let renderLat = state.centerLat;
            if (state.target && !state.flight.active && !state.drag.active && !state.reducedMotion) {
                renderLon = wrapLon(state.centerLon + Math.sin(state.elapsedSec * 0.45) * 1.1);
                renderLat = clamp(state.centerLat + Math.cos(state.elapsedSec * 0.35) * 0.5, -75, 75);
            }

            // 1. Stars & orbital accents
            renderBackgroundAccents(pal, cx, cy, R);

            // 2. Atmospheric outer Fresnel halo
            const halo = ctx.createRadialGradient(cx, cy, R * 0.92, cx, cy, R * 1.32);
            halo.addColorStop(0, pal.haloInner);
            halo.addColorStop(0.55, pal.haloMid);
            halo.addColorStop(1, pal.haloOuter);
            ctx.fillStyle = halo;
            ctx.beginPath();
            ctx.arc(cx, cy, R * 1.32, 0, Math.PI * 2);
            ctx.fill();

            // 3. Clipped 3D globe sphere (ocean + graticule + continents + Fresnel rim)
            ctx.save();
            ctx.beginPath();
            ctx.arc(cx, cy, R, 0, Math.PI * 2);
            ctx.clip();

            const ocean = ctx.createRadialGradient(
                cx - R * 0.34, cy - R * 0.36, R * 0.06,
                cx, cy, R * 1.04
            );
            ocean.addColorStop(0, pal.oceanLight);
            ocean.addColorStop(0.56, pal.oceanMid);
            ocean.addColorStop(1, pal.oceanDeep);
            ctx.fillStyle = ocean;
            ctx.fillRect(cx - R, cy - R, R * 2, R * 2);

            renderGraticule(pal, cx, cy, R, renderLon, renderLat);
            renderContinents(pal, cx, cy, R, renderLon, renderLat);

            // Specular highlight & inner Fresnel atmospheric glow
            const spec = ctx.createRadialGradient(
                cx - R * 0.38, cy - R * 0.40, 0,
                cx - R * 0.38, cy - R * 0.40, R * 0.72
            );
            spec.addColorStop(0, pal.specular);
            spec.addColorStop(1, 'rgba(255,255,255,0)');
            ctx.fillStyle = spec;
            ctx.fillRect(cx - R, cy - R, R * 2, R * 2);

            const fresnel = ctx.createRadialGradient(cx, cy, R * 0.78, cx, cy, R);
            fresnel.addColorStop(0, 'rgba(0,0,0,0)');
            fresnel.addColorStop(1, pal.fresnelRim);
            ctx.fillStyle = fresnel;
            ctx.fillRect(cx - R, cy - R, R * 2, R * 2);

            ctx.restore();

            // 4. Crisp sphere limb outline
            ctx.strokeStyle = pal.sphereBorder;
            ctx.lineWidth = 1.2;
            ctx.beginPath();
            ctx.arc(cx, cy, R, 0, Math.PI * 2);
            ctx.stroke();

            // 5. Great-circle flight arc & active city beacon
            renderFlightArc(pal, cx, cy, R, renderLon, renderLat, now);
            renderLocationBeacon(pal, cx, cy, R, renderLon, renderLat);

            ctx.restore();
        }

        function step(timestamp) {
            if (state.destroyed) return;
            const dtSec = state.lastFrameAt ? Math.min(0.1, (timestamp - state.lastFrameAt) / 1000) : 0.016;
            state.lastFrameAt = timestamp;
            state.elapsedSec += dtSec;

            const nowMs = Date.now();

            if (state.flight.active) {
                const elapsed = nowMs - state.flight.startTime;
                const rawT = clamp(elapsed / state.flight.duration, 0, 1);
                const eased = easeInOutCubic(rawT);
                state.flight.progress = eased;
                state.centerLon = wrapLon(state.flight.fromLon + state.flight.deltaLon * eased);
                state.centerLat = clamp(
                    state.flight.fromLat + (state.flight.toLat - state.flight.fromLat) * eased,
                    -75,
                    75
                );
                if (rawT >= 1) {
                    state.flight.active = false;
                    state.flight.arcFadeStart = nowMs;
                    const cb = state.flight.onArrive;
                    state.flight.onArrive = null;
                    if (typeof cb === 'function') cb(state.target);
                }
            } else if (!state.drag.active) {
                if (Math.abs(state.drag.velLon) > 0.01 || Math.abs(state.drag.velLat) > 0.01) {
                    state.centerLon = wrapLon(state.centerLon + state.drag.velLon);
                    state.centerLat = clamp(state.centerLat + state.drag.velLat, -75, 75);
                    state.drag.velLon *= 0.9;
                    state.drag.velLat *= 0.9;
                } else if (!state.target) {
                    state.centerLon = wrapLon(state.centerLon + IDLE_SPIN_DEG_PER_SEC * dtSec);
                } else if (
                    state.autoRecenter &&
                    state.drag.lastInteractionAt > 0 &&
                    nowMs - state.drag.lastInteractionAt > AUTO_RECENTER_DELAY_MS
                ) {
                    const dist = Math.hypot(
                        wrapDeltaLon(state.centerLon, state.target.longitude),
                        clamp(state.target.latitude, -75, 75) - state.centerLat
                    );
                    state.drag.lastInteractionAt = 0;
                    if (dist > 3) {
                        startFlight(state.target, { duration: 900, keepPrev: true });
                    }
                }
            }

            render(nowMs);

            if (!state.reducedMotion && (!doc || doc.visibilityState !== 'hidden')) {
                state.rafId = scheduleFrame(step);
            } else {
                state.rafId = null;
            }
        }

        function scheduleFrame(fn) {
            if (win && typeof win.requestAnimationFrame === 'function') {
                return win.requestAnimationFrame(fn);
            }
            return setTimeout(() => fn(Date.now()), 16);
        }

        function cancelFrame(id) {
            if (id == null) return;
            if (win && typeof win.cancelAnimationFrame === 'function') {
                win.cancelAnimationFrame(id);
            } else {
                clearTimeout(id);
            }
        }

        function startLoop() {
            if (state.destroyed || state.reducedMotion) return;
            if (doc && doc.visibilityState === 'hidden') return;
            if (state.rafId != null) return;
            state.lastFrameAt = 0;
            state.rafId = scheduleFrame(step);
        }

        function stopLoop() {
            if (state.rafId != null) {
                cancelFrame(state.rafId);
                state.rafId = null;
            }
        }

        function startFlight(loc, opts = {}) {
            const targetLon = loc.longitude;
            const targetLat = clamp(loc.latitude, -75, 75);
            const duration = Number.isFinite(opts.duration) ? opts.duration : FLY_DURATION_MS;

            if (state.reducedMotion || duration <= 0) {
                state.flight.active = false;
                state.flight.progress = 1;
                state.flight.arcFadeStart = 0;
                state.centerLon = targetLon;
                state.centerLat = targetLat;
                render(Date.now());
                if (typeof opts.onArrive === 'function') opts.onArrive(state.target);
                return;
            }

            state.flight.active = true;
            state.flight.startTime = Date.now();
            state.flight.duration = duration;
            state.flight.fromLon = state.centerLon;
            state.flight.fromLat = state.centerLat;
            state.flight.toLon = targetLon;
            state.flight.toLat = targetLat;
            state.flight.deltaLon = wrapDeltaLon(state.centerLon, targetLon);
            state.flight.progress = 0;
            state.flight.arcFadeStart = 0;
            state.flight.onArrive = typeof opts.onArrive === 'function' ? opts.onArrive : null;
            startLoop();
        }

        function flyTo(location, flyOpts = {}) {
            if (state.destroyed) return;
            const normalized = normalizeLocation(location);
            if (!normalized) return;

            const prev = state.target
                ? { longitude: state.target.longitude, latitude: state.target.latitude }
                : { longitude: state.centerLon, latitude: state.centerLat };

            state.prevCoords = prev;
            state.target = normalized;
            state.drag.lastInteractionAt = 0;
            state.drag.velLon = 0;
            state.drag.velLat = 0;

            startFlight(normalized, flyOpts);
        }

        function setLocationMeta(meta) {
            if (state.destroyed || !meta || typeof meta !== 'object') return;
            const maybeLoc = normalizeLocation(meta);
            if (!state.target && maybeLoc) {
                state.target = maybeLoc;
                state.centerLon = maybeLoc.longitude;
                state.centerLat = clamp(maybeLoc.latitude, -75, 75);
            } else if (state.target) {
                if (meta.name != null) state.target.name = String(meta.name);
                if (meta.country != null) state.target.country = String(meta.country);
                if (meta.tempText != null) state.target.tempText = String(meta.tempText);
                if (meta.mood != null) state.target.mood = String(meta.mood);
            }
            render(Date.now());
        }

        function setTheme(theme) {
            if (state.destroyed) return;
            state.theme = theme === 'light' ? 'light' : 'dark';
            render(Date.now());
        }

        // Pointer drag-to-spin handlers
        function onPointerDown(e) {
            if (state.destroyed) return;
            state.drag.active = true;
            state.drag.pointerId = e.pointerId;
            state.drag.lastX = e.clientX;
            state.drag.lastY = e.clientY;
            state.drag.velLon = 0;
            state.drag.velLat = 0;
            state.flight.active = false;
            if (typeof canvas.setPointerCapture === 'function' && e.pointerId != null) {
                try { canvas.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ }
            }
        }

        function onPointerMove(e) {
            if (!state.drag.active || state.destroyed) return;
            const dx = e.clientX - state.drag.lastX;
            const dy = e.clientY - state.drag.lastY;
            state.drag.lastX = e.clientX;
            state.drag.lastY = e.clientY;

            const scale = 180 / Math.max(120, Math.min(state.width, state.height));
            const dLon = -dx * scale;
            const dLat = dy * scale;

            state.centerLon = wrapLon(state.centerLon + dLon);
            state.centerLat = clamp(state.centerLat + dLat, -75, 75);
            state.drag.velLon = dLon * 0.45;
            state.drag.velLat = dLat * 0.45;
            state.drag.lastInteractionAt = Date.now();
            if (state.reducedMotion) render(Date.now());
        }

        function onPointerUp(e) {
            if (!state.drag.active) return;
            state.drag.active = false;
            state.drag.lastInteractionAt = Date.now();
            if (typeof canvas.releasePointerCapture === 'function' && e && e.pointerId != null) {
                try { canvas.releasePointerCapture(e.pointerId); } catch (_) { /* ignore */ }
            }
        }

        function onVisibilityChange() {
            if (!doc || state.destroyed) return;
            if (doc.visibilityState === 'hidden') {
                stopLoop();
            } else {
                render(Date.now());
                startLoop();
            }
        }

        function onMotionChange(e) {
            state.reducedMotion = Boolean(e && e.matches);
            if (state.reducedMotion) {
                stopLoop();
                if (state.flight.active && state.target) {
                    state.flight.active = false;
                    state.centerLon = state.target.longitude;
                    state.centerLat = clamp(state.target.latitude, -75, 75);
                }
                render(Date.now());
            } else {
                startLoop();
            }
        }

        // Bind listeners cleanly
        let resizeObserver = null;
        if (typeof ResizeObserver === 'function') {
            resizeObserver = new ResizeObserver(() => {
                resize();
                render(Date.now());
            });
            resizeObserver.observe(canvas);
        }
        if (win && typeof win.addEventListener === 'function') {
            win.addEventListener('resize', resize);
        }
        if (doc && typeof doc.addEventListener === 'function') {
            doc.addEventListener('visibilitychange', onVisibilityChange);
        }
        if (motionQuery && typeof motionQuery.addEventListener === 'function') {
            motionQuery.addEventListener('change', onMotionChange);
        }
        if (typeof canvas.addEventListener === 'function') {
            canvas.addEventListener('pointerdown', onPointerDown);
            canvas.addEventListener('pointermove', onPointerMove);
            canvas.addEventListener('pointerup', onPointerUp);
            canvas.addEventListener('pointercancel', onPointerUp);
        }

        resize();
        render(Date.now());
        startLoop();

        function destroy() {
            if (state.destroyed) return;
            state.destroyed = true;
            stopLoop();
            if (resizeObserver) resizeObserver.disconnect();
            if (win && typeof win.removeEventListener === 'function') {
                win.removeEventListener('resize', resize);
            }
            if (doc && typeof doc.removeEventListener === 'function') {
                doc.removeEventListener('visibilitychange', onVisibilityChange);
            }
            if (motionQuery && typeof motionQuery.removeEventListener === 'function') {
                motionQuery.removeEventListener('change', onMotionChange);
            }
            if (typeof canvas.removeEventListener === 'function') {
                canvas.removeEventListener('pointerdown', onPointerDown);
                canvas.removeEventListener('pointermove', onPointerMove);
                canvas.removeEventListener('pointerup', onPointerUp);
                canvas.removeEventListener('pointercancel', onPointerUp);
            }
        }

        return {
            flyTo,
            setTheme,
            setLocationMeta,
            resize,
            destroy,
            getState: () => ({
                theme: state.theme,
                centerLon: state.centerLon,
                centerLat: state.centerLat,
                target: state.target ? { ...state.target } : null,
                flying: state.flight.active,
                reducedMotion: state.reducedMotion,
                width: state.width,
                height: state.height,
                dpr: state.dpr
            })
        };
    }

    return {
        mount,
        CONTINENTS,
        THEMES,
        projectPoint,
        wrapDeltaLon,
        wrapLon
    };
});
