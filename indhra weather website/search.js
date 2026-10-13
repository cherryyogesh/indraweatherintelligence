// Localized database registry covering City, Towns, and Rural Villages profiles
const regionalDatabase = {
    "visakhapatnam": {
        name: "Visakhapatnam City",
        type: "Municipal Corporation / Port Hub",
        history: "A major historical port city dating back to ancient Kalinga and Pallava dynasties. Historically known as a strategic maritime base, it evolved significantly under British East India company influence. Prone to cyclical monsoon variations and low-lying coastal tropical depressions due to its direct Bay of Bengal exposure profile.",
        temp: "31°C",
        condition: "Heavy Rain Showers",
        rainProb: "85%",
        rainfall: "1,115 mm",
        humidity: "88% Avg",
        alertStatus: "danger",
        alertText: "⚠️ Flash Flood Warning active for low coastal segments.",
        coords: [17.6868, 83.2185]
    },
    "bheemunipatnam": {
        name: "Bheemunipatnam (Bheemli)",
        type: "Historical Coastal Town",
        history: "One of the oldest municipalities in India, hosting 17th-century Dutch colonial settlements and fort remnants. Positioned at the mouth of the Gosthani River. Its climatological history records vulnerability to high wind speeds, coastal erosion, and localized surge tides.",
        temp: "29°C",
        condition: "Overcast Winds",
        rainProb: "60%",
        rainfall: "1,050 mm",
        humidity: "82% Avg",
        alertStatus: "safe",
        alertText: "✓ No active critical warnings. Maritime tracking monitored.",
        coords: [17.8894, 83.4452]
    },
    "araku": {
        name: "Araku Valley",
        type: "Hilly Tribal Region / Village Hub",
        history: "A valley region nestled within the Eastern Ghats range, inhabited primarily by indigenous tribal communities. It possesses an entirely independent microclimate compared to coastal Visakhapatnam. Historically known for high coffee plantation coverage, fog blankets, and localized flash runoff down steep valleys during southwest monsoon surges.",
        temp: "23°C",
        condition: "Misty Thunderstorms",
        rainProb: "75%",
        rainfall: "1,350 mm",
        humidity: "92% Avg",
        alertStatus: "danger",
        alertText: "⚠️ Landslide Risk warning active across major ghat roads.",
        coords: [18.2710, 82.8722]
    }
};

document.addEventListener("DOMContentLoaded", () => {
    const form = document.getElementById("search-form");
    const searchInput = document.getElementById("search-input");
    const placeholder = document.getElementById("search-placeholder");
    const resultsArea = document.getElementById("search-results");

    let activeMap = null; // Map container handle reference

    form.addEventListener("submit", (e) => {
        e.preventDefault();
        
        // Clean uniform key lookup
        const query = searchInput.value.trim().toLowerCase();
        const data = regionalDatabase[query];

        if (!data) {
            alert("Location record not found in data index. For testing try: 'Visakhapatnam', 'Bheemunipatnam', or 'Araku'.");
            return;
        }

        // 1. Swap visibility wrappers
        placeholder.classList.add("dashboard-hidden");
        resultsArea.classList.remove("dashboard-hidden");

        // 2. Populate textual structural parameters dynamically
        document.getElementById("res-location-name").innerText = data.name;
        document.getElementById("res-region-type").innerText = data.type;
        document.getElementById("res-history-text").innerText = data.history;
        document.getElementById("res-temp").innerText = data.temp;
        document.getElementById("res-condition").innerText = data.condition;
        document.getElementById("res-rain-prob").innerText = data.rainProb;
        document.getElementById("res-an-rainfall").innerText = data.rainfall;
        document.getElementById("res-an-humidity").innerText = data.humidity;

        // 3. Mount alert status layout banners
        const alertBox = document.getElementById("res-alerts-container");
        alertBox.innerHTML = `<div class="alert-banner ${data.alertStatus}">${data.alertText}</div>`;

        // 4. Mount / update dynamic map mapping canvas data structures
        // Check for prior instances to prevent map object re-initialization errors
        if (activeMap) {
            activeMap.remove();
        }

        activeMap = L.map('regional-map').setView(data.coords, 12);

        L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
            attribution: '&copy; OpenStreetMap &copy; CARTO'
        }).addTo(activeMap);

        L.marker(data.coords).addTo(activeMap)
            .bindPopup(`<b>${data.name}</b><br>Telemetry monitoring active.`)
            .openPopup();
    });
});